import asyncio
import csv
import io
import json
import re
from typing import Optional
from sqlalchemy import or_
from sqlmodel import Session, select, func

from app.limitless import LimitlessClient
from app.models import CachedCard, CachedSet, CollectionItem, SpeciesCache, utc_now
from app.schemas import (
    AbilityOut,
    AttackOut,
    BinderResponse,
    CardOut,
    CollectionAddRequest,
    CollectionItemOut,
    CollectionStats,
    CollectionUpdateRequest,
    PokedexEntry,
    PokedexResponse,
    SetSummary,
)
from app.tcgdex import (
    SUPPORTED_LANGUAGES,
    TCGdexClient,
    format_asset_url,
    format_image_url,
)


def _natural_card_sort_key(local_id: str) -> tuple[int, str]:
    """Sort card numbers naturally: '1' < '2' < '025' < '165' < '166a'."""
    match = re.match(r"^(\d+)(.*)$", local_id.strip())
    if match:
        return (int(match.group(1)), match.group(2).lower())
    return (999999, local_id.lower())


def _parse_types(types_json: Optional[str]) -> list[str]:
    if not types_json:
        return []
    try:
        parsed = json.loads(types_json)
        return parsed if isinstance(parsed, list) else []
    except json.JSONDecodeError:
        return []


def _parse_json_list(value: Optional[str]) -> list[dict]:
    try:
        parsed = json.loads(value or "[]")
        return parsed if isinstance(parsed, list) else []
    except (json.JSONDecodeError, TypeError):
        return []
def _parse_attacks(attacks_en_json: Optional[str]) -> list[AttackOut]:
    if not attacks_en_json:
        return []
    try:
        parsed = json.loads(attacks_en_json)
        if not isinstance(parsed, list):
            return []
        return [AttackOut(**item) for item in parsed if isinstance(item, dict) and item.get("name")]
    except (json.JSONDecodeError, TypeError):
        return []


def _parse_abilities(abilities_en_json: Optional[str]) -> list[AbilityOut]:
    if not abilities_en_json:
        return []
    try:
        parsed = json.loads(abilities_en_json)
        if not isinstance(parsed, list):
            return []
        return [AbilityOut(**item) for item in parsed if isinstance(item, dict) and item.get("name")]
    except (json.JSONDecodeError, TypeError):
        return []


def _format_tcgdex_abilities(raw_abilities: object) -> list[dict]:
    if not isinstance(raw_abilities, list):
        return []
    formatted: list[dict] = []
    for ab in raw_abilities:
        if not isinstance(ab, dict) or not ab.get("name"):
            continue
        formatted.append({
            "type": str(ab.get("type") or "Ability"),
            "name": str(ab["name"]),
            "effect": ab.get("effect"),
        })
    return formatted


def _format_tcgdex_attacks(raw_attacks: object) -> list[dict]:
    if not isinstance(raw_attacks, list):
        return []
    type_letters = {
        "Grass": "G", "Fire": "R", "Water": "W", "Lightning": "L",
        "Psychic": "P", "Fighting": "F", "Darkness": "D", "Metal": "M",
        "Colorless": "C", "Dragon": "N", "Fairy": "Y",
    }
    formatted: list[dict] = []
    for atk in raw_attacks:
        if not isinstance(atk, dict) or not atk.get("name"):
            continue
        cost_list = atk.get("cost") if isinstance(atk.get("cost"), list) else []
        cost_str = "".join(type_letters.get(c, str(c)[:1]) for c in cost_list)
        dmg = atk.get("damage")
        formatted.append({
            "cost": cost_str,
            "name": str(atk["name"]),
            "damage": str(dmg) if dmg is not None else None,
            "effect": atk.get("effect"),
        })
    return formatted


def _card_to_out(
    card: CachedCard,
    set_obj: Optional[CachedSet] = None,
    collection_item: Optional[CollectionItem] = None,
) -> CardOut:
    fallback_url = (
        f"https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/{card.dex_id}.png"
        if not card.image_url and card.dex_id and card.dex_id > 0
        else None
    )
    return CardOut(
        id=card.id,
        tcgdex_id=card.tcgdex_id,
        set_id=card.set_id,
        set_name=set_obj.name if set_obj else None,
        set_code=set_obj.code if set_obj else None,
        language=card.language,
        local_id=card.local_id,
        name=card.name,
        english_name=card.english_name,
        supertype=card.supertype,
        hp=card.hp,
        dex_id=card.dex_id,
        types=_parse_types(card.types_json),
        weaknesses=_parse_json_list(card.weaknesses_json),
        resistances=_parse_json_list(card.resistances_json),
        retreat_cost=card.retreat_cost,
        attacks_en=_parse_attacks(card.attacks_en_json),
        abilities_en=_parse_abilities(card.abilities_en_json),
        rarity=card.rarity,
        illustrator=card.illustrator,
        image_url=card.image_url,
        fallback_image_url=fallback_url,
        price_eur=card.price_eur,
        price_eur_low=card.price_eur_low,
        price_eur_holo=card.price_eur_holo,
        price_usd=card.price_usd,
        price_source=card.price_source,
        price_updated_at=card.price_updated_at,
        owned_quantity=collection_item.quantity if collection_item else 0,
        collection_item_id=collection_item.id if collection_item else None,
        storage=collection_item.storage if collection_item else None,
    )


def _apply_tcgdex_pricing(card: CachedCard, raw: dict) -> bool:
    """Extract Cardmarket (EUR) and TCGplayer (USD) pricing from TCGdex card JSON."""
    pricing = raw.get("pricing")
    if not isinstance(pricing, dict):
        return False
    sources: list[str] = []
    cm = pricing.get("cardmarket")
    if isinstance(cm, dict):
        eur = cm.get("trend") or cm.get("avg") or cm.get("avg7") or cm.get("avg30")
        if eur is not None:
            card.price_eur = float(eur)
        if cm.get("low") is not None:
            card.price_eur_low = float(cm["low"])
        holo = cm.get("trend-holo") or cm.get("avg-holo") or cm.get("avg7-holo")
        if holo is not None:
            card.price_eur_holo = float(holo)
        if card.price_eur is not None or card.price_eur_holo is not None:
            sources.append("Cardmarket")

    tp = pricing.get("tcgplayer")
    if isinstance(tp, dict):
        for variant in ("normal", "holofoil", "reverse-holofoil", "1st-edition-holofoil", "unlimited-holofoil"):
            vdata = tp.get(variant)
            if isinstance(vdata, dict):
                usd = vdata.get("marketPrice") or vdata.get("midPrice") or vdata.get("lowPrice")
                if usd is not None:
                    card.price_usd = float(usd)
                    sources.append("TCGplayer")
                    break

    if sources:
        card.price_source = " + ".join(sources)
        card.price_updated_at = utc_now()
        return True
    return False


async def _enrich_card_metadata(
    session: Session,
    client: TCGdexClient,
    card: CachedCard,
    limitless: Optional[LimitlessClient] = None,
) -> CachedCard:
    """Fetch full card details from TCGdex (and LimitlessTCG / PokeAPI fallbacks)."""
    needs_english = card.language != "en" and card.english_name is None
    needs_dex = (not card.image_url or needs_english) and card.dex_id is None
    needs_details = card.illustrator is None or card.weaknesses_json is None or card.resistances_json is None or card.retreat_cost is None or (card.hp is None and card.supertype in (None, "Pokemon", "Pokémon"))
    needs_price = card.price_updated_at is None
    needs_attacks = card.attacks_en_json is None and card.supertype not in ("Trainer", "Energy")
    needs_abilities = card.abilities_en_json is None and card.supertype not in ("Trainer", "Energy")
    if card.rarity is not None and not needs_dex and not needs_details and card.image_url is not None and not needs_english and not needs_price and not needs_attacks and not needs_abilities:
        return card
    try:
        raw = await client.get_card(card.language, card.tcgdex_id)
        card.supertype = raw.get("category") or card.supertype
        card.hp = raw.get("hp") if raw.get("hp") is not None else card.hp
        dex_ids = raw.get("dexId")
        if isinstance(dex_ids, list) and dex_ids:
            card.dex_id = int(dex_ids[0])
        elif card.dex_id is None:
            # Mark 0 so non-Pokemon cards (Trainers/Energy) are not re-fetched repeatedly
            card.dex_id = 0
        types = raw.get("types")
        if isinstance(types, list):
            card.types_json = json.dumps(types)
        if isinstance(raw.get("weaknesses"), list):
            card.weaknesses_json = json.dumps(raw["weaknesses"])
        if isinstance(raw.get("resistances"), list):
            card.resistances_json = json.dumps(raw["resistances"])
        if raw.get("retreat") is not None:
            card.retreat_cost = raw["retreat"]
        if card.language == "en" and card.attacks_en_json is None:
            card.attacks_en_json = json.dumps(_format_tcgdex_attacks(raw.get("attacks")))
        if card.language == "en" and card.abilities_en_json is None:
            card.abilities_en_json = json.dumps(_format_tcgdex_abilities(raw.get("abilities")))
        card.rarity = raw.get("rarity") or card.rarity
        card.illustrator = raw.get("illustrator") or card.illustrator
        card.image_url = format_image_url(raw.get("image")) or card.image_url
        _apply_tcgdex_pricing(card, raw)
        card.synced_at = utc_now()
        session.add(card)
        session.commit()
        session.refresh(card)
    except Exception:
        pass

    set_obj = session.get(CachedSet, card.set_id)
    set_code = set_obj.tcgdex_id if set_obj else card.set_id.split(":", 1)[-1]
    l_client = limitless or LimitlessClient()

    if not card.image_url or card.illustrator is None or (card.hp is None and card.supertype in (None, "Pokemon", "Pokémon")) or card.price_updated_at is None:
        fallback = await l_client.fetch_card(card.language, set_code, card.local_id)
        if fallback:
            changed = False
            if not card.image_url and fallback.get("image_url"):
                card.image_url = fallback["image_url"]
                changed = True
            if card.hp is None and fallback.get("hp") is not None:
                card.hp = fallback["hp"]
                changed = True
            if not _parse_types(card.types_json) and fallback.get("types"):
                card.types_json = json.dumps(fallback["types"])
                changed = True
            if card.supertype is None and fallback.get("supertype"):
                card.supertype = fallback["supertype"]
                changed = True
            if card.illustrator is None and fallback.get("illustrator"):
                card.illustrator = fallback["illustrator"]
                changed = True
            if card.price_eur is None and fallback.get("price_eur") is not None:
                card.price_eur = fallback["price_eur"]
                card.price_source = card.price_source or "LimitlessTCG"
                card.price_updated_at = utc_now()
                changed = True
            if card.price_usd is None and fallback.get("price_usd") is not None:
                card.price_usd = fallback["price_usd"]
                card.price_source = card.price_source or "LimitlessTCG"
                card.price_updated_at = utc_now()
                changed = True
            if changed:
                card.synced_at = utc_now()
                session.add(card)
                session.commit()
                session.refresh(card)

    if (card.language != "en" and card.english_name is None) or ((card.attacks_en_json is None or card.abilities_en_json is None) and card.supertype not in ("Trainer", "Energy")):
        en_name: Optional[str] = card.english_name
        attacks_list: Optional[list[dict]] = None
        abilities_list: Optional[list[dict]] = None
        if card.language == "ja":
            en_data = await l_client.fetch_card("ja", set_code, card.local_id, translate_en=True)
            if en_data:
                if not en_name and en_data.get("name") and en_data["name"].isascii():
                    en_name = en_data["name"]
                if en_data.get("attacks") is not None:
                    attacks_list = en_data["attacks"]
                if en_data.get("abilities") is not None:
                    abilities_list = en_data["abilities"]
        elif card.language == "de" and (card.attacks_en_json is None or card.abilities_en_json is None):
            try:
                en_raw = await client.get_card("en", card.tcgdex_id)
                attacks_list = _format_tcgdex_attacks(en_raw.get("attacks"))
                abilities_list = _format_tcgdex_abilities(en_raw.get("abilities"))
                if not en_name and en_raw.get("name"):
                    en_name = en_raw["name"]
            except Exception:
                pass
        if not en_name and card.dex_id and card.dex_id > 0:
            species_en = await client.get_english_species_name(card.dex_id)
            if species_en:
                suffix_match = re.search(r"(VMAX|VSTAR|ex|GX|V)$", card.name)
                en_name = f"{species_en} {suffix_match.group(1)}" if suffix_match else species_en

        changed_en = False
        if en_name and card.english_name != en_name:
            card.english_name = en_name
            changed_en = True
        if card.attacks_en_json is None and attacks_list is not None:
            card.attacks_en_json = json.dumps(attacks_list)
            changed_en = True
        if card.abilities_en_json is None and abilities_list is not None:
            card.abilities_en_json = json.dumps(abilities_list)
            changed_en = True
        if changed_en:
            card.synced_at = utc_now()
            session.add(card)
            session.commit()
            session.refresh(card)

    return card


async def sync_sets(
    session: Session,
    client: TCGdexClient,
    language: str,
) -> int:
    """Fetch and cache all sets for a given language from TCGdex (plus LimitlessTCG JP visuals)."""
    if language not in SUPPORTED_LANGUAGES:
        raise ValueError(f"Unsupported language: {language}")

    raw_sets = await client.get_sets(language)
    jp_meta: dict[str, dict[str, Optional[str]]] = {}
    if language == "ja":
        try:
            jp_meta = await LimitlessClient().fetch_japanese_sets_metadata()
        except Exception:
            jp_meta = {}

    count = 0
    for item in raw_sets:
        tcgdex_id = item.get("id")
        if not tcgdex_id:
            continue
        composite_id = f"{language}:{tcgdex_id}"
        card_count = item.get("cardCount") or {}
        meta = jp_meta.get(tcgdex_id.lower(), {})
        existing = session.get(CachedSet, composite_id)
        if existing:
            existing.name = item.get("name") or existing.name
            existing.code = item.get("id") or existing.code
            existing.english_name = meta.get("english_name") or existing.english_name
            existing.series = existing.series or meta.get("series")
            existing.release_date = existing.release_date or meta.get("release_date")
            existing.card_count_total = card_count.get("total", existing.card_count_total)
            existing.card_count_official = card_count.get("official", existing.card_count_official)
            existing.logo_url = format_asset_url(item.get("logo")) or existing.logo_url
            existing.symbol_url = format_asset_url(item.get("symbol")) or meta.get("symbol_url") or existing.symbol_url
            existing.synced_at = utc_now()
            session.add(existing)
        else:
            new_set = CachedSet(
                id=composite_id,
                tcgdex_id=tcgdex_id,
                language=language,
                code=tcgdex_id.upper(),
                name=item.get("name") or tcgdex_id,
                english_name=meta.get("english_name"),
                series=meta.get("series"),
                release_date=meta.get("release_date"),
                card_count_total=card_count.get("total", 0),
                card_count_official=card_count.get("official", 0),
                logo_url=format_asset_url(item.get("logo")),
                symbol_url=format_asset_url(item.get("symbol")) or meta.get("symbol_url"),
            )
            session.add(new_set)
        count += 1
    session.commit()
    return count


async def sync_set_cards(
    session: Session,
    client: TCGdexClient,
    set_id: str,
    force: bool = False,
) -> CachedSet:
    """Fetch and cache all cards in a set from TCGdex."""
    cached_set = session.get(CachedSet, set_id)
    if not cached_set:
        if ":" not in set_id:
            raise ValueError(f"Invalid set_id format: {set_id}")
        lang, tcgdex_set_id = set_id.split(":", 1)
    else:
        if cached_set.cards_synced and not force:
            return cached_set
        lang, tcgdex_set_id = cached_set.language, cached_set.tcgdex_id

    raw_set = await client.get_set(lang, tcgdex_set_id)
    card_count = raw_set.get("cardCount") or {}
    serie = raw_set.get("serie") or {}

    if not cached_set:
        cached_set = CachedSet(
            id=f"{lang}:{tcgdex_set_id}",
            tcgdex_id=tcgdex_set_id,
            language=lang,
            code=tcgdex_set_id.upper(),
            name=raw_set.get("name") or tcgdex_set_id,
        )

    cached_set.name = raw_set.get("name") or cached_set.name
    cached_set.series = serie.get("name") or cached_set.series
    cached_set.release_date = raw_set.get("releaseDate") or cached_set.release_date
    cached_set.card_count_total = card_count.get("total", len(raw_set.get("cards", [])))
    cached_set.card_count_official = card_count.get("official", cached_set.card_count_official)
    cached_set.logo_url = format_asset_url(raw_set.get("logo")) or cached_set.logo_url
    cached_set.symbol_url = format_asset_url(raw_set.get("symbol")) or cached_set.symbol_url
    cached_set.cards_synced = True
    cached_set.synced_at = utc_now()
    session.add(cached_set)

    for raw_card in raw_set.get("cards", []):
        c_tcgdex_id = raw_card.get("id")
        if not c_tcgdex_id:
            continue
        c_id = f"{lang}:{c_tcgdex_id}"
        existing_card = session.get(CachedCard, c_id)
        image_url = format_image_url(raw_card.get("image"))
        if existing_card:
            existing_card.name = raw_card.get("name") or existing_card.name
            existing_card.local_id = str(raw_card.get("localId") or existing_card.local_id)
            existing_card.image_url = image_url or existing_card.image_url
            existing_card.synced_at = utc_now()
            session.add(existing_card)
        else:
            session.add(
                CachedCard(
                    id=c_id,
                    tcgdex_id=c_tcgdex_id,
                    set_id=cached_set.id,
                    language=lang,
                    local_id=str(raw_card.get("localId") or ""),
                    name=raw_card.get("name") or c_tcgdex_id,
                    image_url=image_url,
                )
            )
    session.commit()
    session.refresh(cached_set)
    return cached_set


def get_sets_with_stats(
    session: Session,
    language: Optional[str] = None,
    owned_only: bool = False,
) -> list[SetSummary]:
    """Return cached sets with owned unique/total counts and completion percentage."""
    stmt = select(CachedSet)
    if language and language != "all":
        stmt = stmt.where(CachedSet.language == language)
    sets = session.exec(stmt).all()

    # Aggregate collection counts grouped by set_id
    agg_stmt = (
        select(
            CachedCard.set_id,
            func.count(func.distinct(CollectionItem.card_id)),
            func.coalesce(func.sum(CollectionItem.quantity), 0),
        )
        .join(CollectionItem, CollectionItem.card_id == CachedCard.id)
        .group_by(CachedCard.set_id)
    )
    stats_by_set: dict[str, tuple[int, int]] = {}
    for set_id, unique_cnt, total_cnt in session.exec(agg_stmt).all():
        stats_by_set[set_id] = (int(unique_cnt), int(total_cnt))

    # Collect up to 3 preview card images per set (prioritizing owned cards)
    previews_by_set: dict[str, list[str]] = {}
    owned_preview_rows = session.exec(
        select(CachedCard.set_id, CachedCard.image_url)
        .join(CollectionItem, CollectionItem.card_id == CachedCard.id)
        .where(CachedCard.image_url.is_not(None))
        .order_by(CollectionItem.updated_at.desc())
    ).all()
    for s_id, img_url in owned_preview_rows:
        bucket = previews_by_set.setdefault(s_id, [])
        if img_url and img_url not in bucket and len(bucket) < 3:
            bucket.append(img_url)

    cached_preview_rows = session.exec(
        select(CachedCard.set_id, CachedCard.image_url)
        .where(CachedCard.image_url.is_not(None))
    ).all()
    for s_id, img_url in cached_preview_rows:
        bucket = previews_by_set.setdefault(s_id, [])
        if img_url and img_url not in bucket and len(bucket) < 3:
            bucket.append(img_url)

    summaries: list[SetSummary] = []
    for s in sets:
        owned_unique, owned_total = stats_by_set.get(s.id, (0, 0))
        if owned_only and owned_unique == 0:
            continue
        denom = s.card_count_total or s.card_count_official or 0
        pct = round((owned_unique / denom) * 100, 1) if denom > 0 else 0.0
        summaries.append(
            SetSummary(
                id=s.id,
                tcgdex_id=s.tcgdex_id,
                language=s.language,
                code=s.code,
                name=s.name,
                english_name=s.english_name,
                series=s.series,
                release_date=s.release_date,
                card_count_total=s.card_count_total,
                card_count_official=s.card_count_official,
                logo_url=s.logo_url,
                symbol_url=s.symbol_url,
                preview_images=previews_by_set.get(s.id, []),
                owned_unique_count=owned_unique,
                owned_total_count=owned_total,
                completion_pct=pct,
            )
        )

    # Sort sets with owned cards first, then by release date descending
    summaries.sort(
        key=lambda x: (
            x.owned_unique_count > 0,
            x.completion_pct,
            x.release_date or "",
            x.name,
        ),
        reverse=True,
    )
    return summaries


async def get_set_binder(
    session: Session,
    client: TCGdexClient,
    set_id: str,
) -> BinderResponse:
    """Return all cards in a set merged with owned quantities for the Virtual Binder."""
    cached_set = await sync_set_cards(session, client, set_id)

    cards = session.exec(
        select(CachedCard).where(CachedCard.set_id == cached_set.id)
    ).all()
    cards_sorted = sorted(cards, key=lambda c: _natural_card_sort_key(c.local_id))

    collection_rows = session.exec(
        select(CollectionItem)
        .join(CachedCard, CollectionItem.card_id == CachedCard.id)
        .where(CachedCard.set_id == cached_set.id)
    ).all()
    owned_by_card: dict[str, CollectionItem] = {item.card_id: item for item in collection_rows}

    for c in cards_sorted:
        if c.id in owned_by_card and not c.image_url and c.dex_id is None:
            await _enrich_card_metadata(session, client, c)

    card_outs = [
        _card_to_out(c, cached_set, owned_by_card.get(c.id))
        for c in cards_sorted
    ]
    owned_unique = sum(1 for c in card_outs if c.owned_quantity > 0)
    owned_total = sum(c.owned_quantity for c in card_outs)
    denom = cached_set.card_count_total or len(card_outs)
    pct = round((owned_unique / denom) * 100, 1) if denom > 0 else 0.0

    summary = SetSummary(
        id=cached_set.id,
        tcgdex_id=cached_set.tcgdex_id,
        language=cached_set.language,
        code=cached_set.code,
        name=cached_set.name,
        english_name=cached_set.english_name,
        series=cached_set.series,
        release_date=cached_set.release_date,
        card_count_total=cached_set.card_count_total or len(card_outs),
        card_count_official=cached_set.card_count_official,
        logo_url=cached_set.logo_url,
        symbol_url=cached_set.symbol_url,
        owned_unique_count=owned_unique,
        owned_total_count=owned_total,
        completion_pct=pct,
    )
    return BinderResponse(set=summary, cards=card_outs)


async def search_cards(
    session: Session,
    client: TCGdexClient,
    q: str,
    language: str = "ja",
    limit: int = 40,
) -> list[CardOut]:
    """
    Search cards by:
    1) Set code + card number (e.g. 'SV2a 025' or 'sv2a-25' or '151 25')
    2) Card name (including EN/DE -> JA species translation for Japanese mode)
    """
    query = q.strip()
    if not query:
        return []

    # Check for Set Code + Number pattern, e.g. "SV2a 025", "sv2a-25", "SV2a/25"
    code_num_match = re.match(r"^([A-Za-z0-9._-]+)[\s\-/]+#?(\d+[A-Za-z]?)$", query)
    results: list[CachedCard] = []

    if code_num_match:
        set_query, num_query = code_num_match.groups()
        num_stripped = num_query.lstrip("0") or "0"

        matching_sets = session.exec(
            select(CachedSet).where(
                CachedSet.language == language,
                (func.lower(CachedSet.tcgdex_id) == set_query.lower())
                | (func.lower(CachedSet.code) == set_query.lower())
                | (CachedSet.name.ilike(f"%{set_query}%")),
            )
        ).all()

        if not matching_sets:
            # Ensure sets are synced at least once for this language
            await sync_sets(session, client, language)
            matching_sets = session.exec(
                select(CachedSet).where(
                    CachedSet.language == language,
                    (func.lower(CachedSet.tcgdex_id) == set_query.lower())
                    | (func.lower(CachedSet.code) == set_query.lower())
                    | (CachedSet.name.ilike(f"%{set_query}%")),
                )
            ).all()

        for s in matching_sets[:3]:
            await sync_set_cards(session, client, s.id)
            set_cards = session.exec(
                select(CachedCard).where(CachedCard.set_id == s.id)
            ).all()
            for c in set_cards:
                c_num_stripped = c.local_id.lstrip("0") or "0"
                if c.local_id.lower() == num_query.lower() or c_num_stripped.lower() == num_stripped.lower():
                    results.append(c)

        # Fallback to LimitlessTCG when TCGdex is missing this set/number (e.g. SV4a 128)
        if not results:
            target_set = matching_sets[0] if matching_sets else None
            target_code = target_set.tcgdex_id if target_set else set_query
            l_data = await LimitlessClient().fetch_card(language, target_code, num_query)
            if l_data:
                target_set_id = target_set.id if target_set else f"{language}:{target_code}"
                if not target_set and not session.get(CachedSet, target_set_id):
                    session.add(
                        CachedSet(
                            id=target_set_id,
                            tcgdex_id=target_code,
                            language=language,
                            code=target_code.upper(),
                            name=target_code.upper(),
                        )
                    )
                local_id = l_data["local_id"] or num_query
                c_tcgdex_id = f"{target_code}-{local_id}"
                c_id = f"{language}:{c_tcgdex_id}"
                existing = session.get(CachedCard, c_id)
                if not existing:
                    existing = CachedCard(
                        id=c_id,
                        tcgdex_id=c_tcgdex_id,
                        set_id=target_set_id,
                        language=language,
                        local_id=local_id,
                        name=l_data["name"] or c_tcgdex_id,
                        supertype=l_data.get("supertype"),
                        hp=l_data.get("hp"),
                        types_json=json.dumps(l_data["types"]) if l_data.get("types") else None,
                        illustrator=l_data.get("illustrator"),
                        image_url=l_data.get("image_url"),
                    )
                    session.add(existing)
                    session.commit()
                    session.refresh(existing)
                results.append(existing)

    if not results:
        search_term = query
        if language == "ja" and query.isascii():
            translated = await client.resolve_japanese_name(query)
            if translated:
                search_term = translated

        # Search local cache first
        results = list(
            session.exec(
                select(CachedCard)
                .where(
                    CachedCard.language == language,
                    CachedCard.name.ilike(f"%{search_term}%"),
                )
                .limit(limit)
            ).all()
        )

        # If local cache has few/no hits, query TCGdex API directly and cache
        if len(results) < 5:
            remote_cards = await client.search_cards_by_name(language, search_term)
            for raw in remote_cards[:limit]:
                tcgdex_id = raw.get("id")
                if not tcgdex_id:
                    continue
                c_id = f"{language}:{tcgdex_id}"
                existing = session.get(CachedCard, c_id)
                if not existing:
                    # Derive set prefix from tcgdex_id (e.g. 'sv2a-025' -> 'sv2a')
                    inferred_set_tcgdex = tcgdex_id.rsplit("-", 1)[0] if "-" in tcgdex_id else "unknown"
                    inferred_set_id = f"{language}:{inferred_set_tcgdex}"
                    if not session.get(CachedSet, inferred_set_id):
                        session.add(
                            CachedSet(
                                id=inferred_set_id,
                                tcgdex_id=inferred_set_tcgdex,
                                language=language,
                                code=inferred_set_tcgdex.upper(),
                                name=inferred_set_tcgdex.upper(),
                            )
                        )
                    existing = CachedCard(
                        id=c_id,
                        tcgdex_id=tcgdex_id,
                        set_id=inferred_set_id,
                        language=language,
                        local_id=str(raw.get("localId") or ""),
                        name=raw.get("name") or tcgdex_id,
                        image_url=format_image_url(raw.get("image")),
                    )
                    session.add(existing)
                results.append(existing)
            session.commit()

    # Deduplicate while preserving order
    seen_ids: set[str] = set()
    unique_cards: list[CachedCard] = []
    for c in results:
        if c.id not in seen_ids:
            seen_ids.add(c.id)
            unique_cards.append(c)

    # Enrich cards missing an image_url (up to 10) so PokéAPI artwork fallback is available
    for c in unique_cards[:10]:
        if not c.image_url and c.dex_id is None:
            await _enrich_card_metadata(session, client, c)

    card_ids = [c.id for c in unique_cards[:limit]]
    if not card_ids:
        return []

    sets_map = {
        s.id: s
        for s in session.exec(select(CachedSet)).all()
    }
    owned_map = {
        item.card_id: item
        for item in session.exec(
            select(CollectionItem).where(CollectionItem.card_id.in_(card_ids))
        ).all()
    }

    return [
        _card_to_out(c, sets_map.get(c.set_id), owned_map.get(c.id))
        for c in unique_cards[:limit]
    ]


async def get_card_detail(
    session: Session,
    client: TCGdexClient,
    card_id: str,
) -> Optional[CardOut]:
    """Fetch full card metadata (enriching HP, dexId, types, rarity, illustrator from TCGdex if missing)."""
    card = session.get(CachedCard, card_id)
    if not card:
        return None

    await _enrich_card_metadata(session, client, card)

    set_obj = session.get(CachedSet, card.set_id)
    owned = session.exec(
        select(CollectionItem).where(CollectionItem.card_id == card.id)
    ).first()
    return _card_to_out(card, set_obj, owned)


def add_to_collection(session: Session, payload: CollectionAddRequest) -> CollectionItemOut:
    """Add a card to the collection or increment quantity if already owned."""
    card = session.get(CachedCard, payload.card_id)
    if not card:
        raise ValueError(f"Card not found in cache: {payload.card_id}")

    existing = session.exec(
        select(CollectionItem).where(CollectionItem.card_id == payload.card_id)
    ).first()

    if existing:
        existing.quantity += payload.quantity
        if payload.storage is not None:
            existing.storage = payload.storage
        if payload.notes is not None:
            existing.notes = payload.notes
        existing.updated_at = utc_now()
        session.add(existing)
        session.commit()
        session.refresh(existing)
        item = existing
    else:
        item = CollectionItem(
            card_id=card.id,
            language=card.language,
            quantity=payload.quantity,
            storage=payload.storage or "box",
            notes=payload.notes,
        )
        session.add(item)
        session.commit()
        session.refresh(item)

    set_obj = session.get(CachedSet, card.set_id)
    return CollectionItemOut(
        id=item.id,
        card_id=item.card_id,
        language=item.language,
        quantity=item.quantity,
        storage=item.storage,
        notes=item.notes,
        added_at=item.added_at,
        updated_at=item.updated_at,
        card=_card_to_out(card, set_obj, item),
    )


def update_collection_item(
    session: Session,
    item_id: int,
    payload: CollectionUpdateRequest,
) -> Optional[CollectionItemOut]:
    """Update quantity/storage/notes; deletes item if quantity <= 0."""
    item = session.get(CollectionItem, item_id)
    if not item:
        return None

    if payload.quantity is not None and payload.quantity <= 0:
        session.delete(item)
        session.commit()
        return None

    if payload.quantity is not None:
        item.quantity = payload.quantity
    if payload.storage is not None:
        item.storage = payload.storage
    if payload.notes is not None:
        item.notes = payload.notes
    item.updated_at = utc_now()
    session.add(item)
    session.commit()
    session.refresh(item)

    card = session.get(CachedCard, item.card_id)
    set_obj = session.get(CachedSet, card.set_id) if card else None
    return CollectionItemOut(
        id=item.id,
        card_id=item.card_id,
        language=item.language,
        quantity=item.quantity,
        storage=item.storage,
        notes=item.notes,
        added_at=item.added_at,
        updated_at=item.updated_at,
        card=_card_to_out(card, set_obj, item),
    )


def list_collection(
    session: Session,
    language: Optional[str] = None,
    storage: Optional[str] = None,
    search: Optional[str] = None,
) -> list[CollectionItemOut]:
    stmt = (
        select(CollectionItem, CachedCard, CachedSet)
        .join(CachedCard, CollectionItem.card_id == CachedCard.id)
        .join(CachedSet, CachedCard.set_id == CachedSet.id)
    )
    if language and language != "all":
        stmt = stmt.where(CollectionItem.language == language)
    if storage and storage != "all":
        stmt = stmt.where(CollectionItem.storage == storage)
    if search:
        term = f"%{search}%"
        stmt = stmt.where(or_(
            CachedCard.name.ilike(term),
            CachedCard.english_name.ilike(term),
            CachedSet.code.ilike(term),
            CachedSet.tcgdex_id.ilike(term),
        ))

    stmt = stmt.order_by(CollectionItem.updated_at.desc())
    rows = session.exec(stmt).all()
    return [
        CollectionItemOut(
            id=item.id,
            card_id=item.card_id,
            language=item.language,
            quantity=item.quantity,
            storage=item.storage,
            notes=item.notes,
            added_at=item.added_at,
            updated_at=item.updated_at,
            card=_card_to_out(card, set_obj, item),
        )
        for item, card, set_obj in rows
    ]


def get_collection_stats(session: Session) -> CollectionStats:
    items = session.exec(
        select(CollectionItem, CachedCard)
        .join(CachedCard, CollectionItem.card_id == CachedCard.id)
    ).all()

    total_cards = sum(item.quantity for item, _ in items)
    unique_cards = len(items)
    sets_started = len({card.set_id for _, card in items})

    by_language: dict[str, dict[str, int]] = {}
    by_storage: dict[str, int] = {}
    estimated_value_eur = 0.0
    priced_cards_count = 0

    for item, card in items:
        lang_bucket = by_language.setdefault(item.language, {"unique": 0, "total": 0})
        lang_bucket["unique"] += 1
        lang_bucket["total"] += item.quantity
        by_storage[item.storage] = by_storage.get(item.storage, 0) + item.quantity
        unit_eur = card.price_eur if card.price_eur is not None else card.price_eur_holo
        if unit_eur is not None:
            estimated_value_eur += unit_eur * item.quantity
            priced_cards_count += 1

    return CollectionStats(
        total_cards=total_cards,
        unique_cards=unique_cards,
        sets_started=sets_started,
        estimated_value_eur=round(estimated_value_eur, 2),
        priced_cards_count=priced_cards_count,
        by_language=by_language,
        by_storage=by_storage,
    )


def export_collection_csv(session: Session) -> str:
    items = list_collection(session)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        ["card_id", "language", "set_id", "set_name", "local_id", "card_name", "quantity", "storage", "notes"]
    )
    for row in items:
        writer.writerow([
            row.card_id,
            row.language,
            row.card.set_id,
            row.card.set_name or "",
            row.card.local_id,
            row.card.name,
            row.quantity,
            row.storage,
            row.notes or "",
        ])
    return buf.getvalue()


async def sync_owned_dex_ids(session: Session, client: TCGdexClient) -> dict[str, int]:
    """
    Concurrently enrich dex_id and SpeciesCache English names for all owned cards
    that haven't been resolved yet.
    """
    missing_cards = session.exec(
        select(CachedCard)
        .join(CollectionItem, CollectionItem.card_id == CachedCard.id)
        .where(CachedCard.dex_id.is_(None))
    ).all()

    sem = asyncio.Semaphore(10)

    async def fetch_one(card: CachedCard):
        async with sem:
            try:
                raw = await client.get_card(card.language, card.tcgdex_id)
                return card.id, raw
            except Exception:
                return card.id, None

    results = await asyncio.gather(*(fetch_one(c) for c in missing_cards))
    card_by_id = {c.id: c for c in missing_cards}
    updated_cards = 0
    for c_id, raw in results:
        if not raw:
            continue
        card = card_by_id[c_id]
        card.supertype = raw.get("category") or card.supertype
        card.hp = raw.get("hp") if raw.get("hp") is not None else card.hp
        dex_ids = raw.get("dexId")
        if isinstance(dex_ids, list) and dex_ids:
            card.dex_id = int(dex_ids[0])
        else:
            card.dex_id = 0
        types = raw.get("types")
        if isinstance(types, list):
            card.types_json = json.dumps(types)
        card.rarity = raw.get("rarity") or card.rarity
        card.illustrator = raw.get("illustrator") or card.illustrator
        card.image_url = format_image_url(raw.get("image")) or card.image_url
        card.synced_at = utc_now()
        session.add(card)
        updated_cards += 1
    session.commit()

    # Populate SpeciesCache for any dex_id > 0 not yet cached
    all_dex_ids = {
        d for d in session.exec(
            select(CachedCard.dex_id)
            .join(CollectionItem, CollectionItem.card_id == CachedCard.id)
            .where(CachedCard.dex_id > 0)
        ).all()
        if d
    }
    cached_species = {s.dex_id for s in session.exec(select(SpeciesCache)).all()}
    missing_species = sorted(all_dex_ids - cached_species)

    async def fetch_species(dex_id: int):
        async with sem:
            name = await client.get_english_species_name(dex_id)
            return dex_id, name

    species_results = await asyncio.gather(*(fetch_species(d) for d in missing_species))
    added_species = 0
    for dex_id, name in species_results:
        if name:
            session.add(SpeciesCache(dex_id=dex_id, english_name=name))
            added_species += 1
    session.commit()
    return {"updated_cards": updated_cards, "added_species": added_species}


def get_pokedex(session: Session) -> PokedexResponse:
    """Group all owned Pokemon cards by National Pokedex ID (dex_id > 0)."""
    rows = session.exec(
        select(CollectionItem, CachedCard, CachedSet)
        .join(CachedCard, CollectionItem.card_id == CachedCard.id)
        .join(CachedSet, CachedCard.set_id == CachedSet.id)
    ).all()

    species_map = {s.dex_id: s.english_name for s in session.exec(select(SpeciesCache)).all()}
    grouped: dict[int, list[tuple[CollectionItem, CachedCard, CachedSet]]] = {}
    unenriched_count = 0

    for item, card, set_obj in rows:
        if card.dex_id is None:
            unenriched_count += 1
            continue
        if card.dex_id <= 0:
            continue
        grouped.setdefault(card.dex_id, []).append((item, card, set_obj))

    entries: list[PokedexEntry] = []
    total_cards = 0
    for dex_id in sorted(grouped.keys()):
        group_rows = grouped[dex_id]
        card_outs = [
            _card_to_out(card, set_obj, item)
            for item, card, set_obj in group_rows
        ]
        total_copies = sum(c.owned_quantity for c in card_outs)
        total_cards += total_copies
        fallback_name = next((c.english_name for c in card_outs if c.english_name), None) or card_outs[0].name
        entries.append(
            PokedexEntry(
                dex_id=dex_id,
                english_name=species_map.get(dex_id) or fallback_name,
                artwork_url=f"https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/{dex_id}.png",
                unique_cards=len(card_outs),
                total_copies=total_copies,
                cards=card_outs,
            )
        )

    return PokedexResponse(
        total_pokemon=len(entries),
        total_cards=total_cards,
        unenriched_count=unenriched_count,
        entries=entries,
    )


async def sync_owned_prices(session: Session, client: TCGdexClient) -> dict[str, int]:
    """Concurrently fetch Cardmarket/TCGplayer/Limitless market prices for owned cards."""
    owned_cards = session.exec(
        select(CachedCard)
        .join(CollectionItem, CollectionItem.card_id == CachedCard.id)
        .where(CachedCard.price_updated_at.is_(None))
    ).all()

    sem = asyncio.Semaphore(10)

    async def fetch_one(card: CachedCard):
        async with sem:
            try:
                raw = await client.get_card(card.language, card.tcgdex_id)
                return card.id, raw
            except Exception:
                return card.id, None

    results = await asyncio.gather(*(fetch_one(c) for c in owned_cards))
    card_by_id = {c.id: c for c in owned_cards}
    updated = 0
    for c_id, raw in results:
        if not raw:
            continue
        card = card_by_id[c_id]
        if _apply_tcgdex_pricing(card, raw):
            session.add(card)
            updated += 1
    session.commit()
    return {"checked_cards": len(owned_cards), "updated_prices": updated}
