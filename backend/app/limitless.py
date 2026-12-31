from datetime import datetime
import html
import re
from typing import Optional
import httpx

LIMITLESS_BASE_URL = "https://limitlesstcg.com/cards"


def _strip_leading_zeros(card_number: str) -> str:
    match = re.match(r"^0*(\d+)([A-Za-z]*)$", card_number.strip())
    if match:
        return f"{match.group(1)}{match.group(2)}"
    return card_number.strip()


class LimitlessClient:
    """Lightweight fallback client for LimitlessTCG public card pages (metadata + card scans)."""

    def __init__(self, timeout: float = 10.0) -> None:
        self.timeout = timeout

    async def fetch_card(
        self,
        language: str,
        set_code: str,
        card_number: str,
        translate_en: bool = False,
    ) -> Optional[dict[str, Optional[str]]]:
        """
        Fetch card name, set name, and scan URL from LimitlessTCG.
        Supports 'ja' (/cards/jp/{SET}/{NUM}) and 'en' (/cards/{SET}/{NUM}).
        """
        if language not in ("ja", "en"):
            return None

        num = _strip_leading_zeros(card_number)
        code = set_code.strip()
        if language == "ja":
            url = f"{LIMITLESS_BASE_URL}/jp/{code}/{num}"
            if translate_en:
                url = f"{url}?translate=en"
        else:
            url = f"{LIMITLESS_BASE_URL}/{code}/{num}"

        try:
            async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=True) as client:
                resp = await client.get(url)
                if resp.status_code != 200:
                    return None
                body = resp.text
        except httpx.HTTPError:
            return None

        og_title_match = re.search(
            r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)["\']',
            body,
        )
        og_image_match = re.search(
            r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']',
            body,
        )

        if not og_title_match and not og_image_match:
            return None

        title_raw = html.unescape(og_title_match.group(1)) if og_title_match else ""
        image_url = html.unescape(og_image_match.group(1)) if og_image_match else None

        # Format: "タギングル - Shiny Treasure ex (SV4a) #128 – Limitless"
        name = title_raw.split(" - ", 1)[0].strip() if " - " in title_raw else title_raw.strip()

        # Parse HP and Types from <p class="card-text-title">... - Darkness - 90 HP</p>
        hp: Optional[int] = None
        types: list[str] = []
        title_block = re.search(r'<p class="card-text-title">(.*?)</p>', body, re.S)
        if title_block:
            clean_title = html.unescape(re.sub(r"<[^>]+>", " ", title_block.group(1)))
            clean_title = re.sub(r"\s+", " ", clean_title).strip()
            hp_match = re.search(r"-\s*([A-Za-z]+)\s*-\s*(\d+)\s*HP\b", clean_title)
            if hp_match:
                types = [hp_match.group(1)]
                hp = int(hp_match.group(2))

        # Parse Supertype from <p class="card-text-type"> Pokémon - Stage 1 ...</p>
        supertype: Optional[str] = None
        type_block = re.search(r'<p class="card-text-type">(.*?)</p>', body, re.S)
        if type_block:
            clean_type = html.unescape(re.sub(r"<[^>]+>", " ", type_block.group(1)))
            clean_type = re.sub(r"\s+", " ", clean_type).strip()
            if clean_type:
                supertype = clean_type.split(" - ", 1)[0].strip()

        # Parse Illustrator from <div class="card-text-section card-text-artist"> Illustrated by <a>...</a></div>
        illustrator: Optional[str] = None
        artist_block = re.search(r'<div class="[^"]*card-text-artist[^"]*">(.*?)</div>', body, re.S)
        if artist_block:
            clean_artist = html.unescape(re.sub(r"<[^>]+>", " ", artist_block.group(1)))
            clean_artist = re.sub(r"\s+", " ", clean_artist).strip()
            illustrator = re.sub(r"^Illustrated by\s*", "", clean_artist, flags=re.I).strip() or None

        # Parse first USD and EUR market prices from <a class="card-price usd">$0.55</a> / eur 0.56€
        price_usd: Optional[float] = None
        price_eur: Optional[float] = None
        usd_match = re.search(r'class="card-price usd"[^>]*>\s*\$?([\d.,]+)\s*</a>', body)
        if usd_match:
            try:
                price_usd = float(usd_match.group(1).replace(",", ""))
            except ValueError:
                pass
        eur_match = re.search(r'class="card-price eur"[^>]*>\s*([\d.,]+)\s*€?\s*</a>', body)
        if eur_match:
            try:
                price_eur = float(eur_match.group(1).replace(",", ""))
            except ValueError:
                pass

        # Parse attacks from <div class="card-text-attack"> blocks
        attacks: list[dict[str, Optional[str]]] = []
        for atk_html in re.findall(r'<div class="card-text-attack">(.*?)</div>', body, re.S):
            info_match = re.search(r'<p class="card-text-attack-info">(.*?)</p>', atk_html, re.S)
            effect_match = re.search(r'<p class="card-text-attack-effect">(.*?)</p>', atk_html, re.S)
            if not info_match:
                continue
            info_raw = info_match.group(1)
            cost_match = re.search(r'<span class="ptcg-symbol">([^<]+)</span>', info_raw)
            cost = cost_match.group(1).strip() if cost_match else ""
            rest = re.sub(r'<span class="ptcg-symbol">[^<]*</span>', "", info_raw)
            rest = html.unescape(re.sub(r"<[^>]+>", " ", rest))
            rest = re.sub(r"\s+", " ", rest).strip()

            damage: Optional[str] = None
            dmg_match = re.match(r"^(.*?)\s+(\d+[+\-×x?]*)$", rest)
            if dmg_match:
                atk_name = dmg_match.group(1).strip()
                damage = dmg_match.group(2).strip()
            else:
                atk_name = rest

            effect: Optional[str] = None
            if effect_match:
                eff = html.unescape(re.sub(r"<[^>]+>", "", effect_match.group(1)))
                eff = re.sub(r"\s+", " ", eff).strip()
                effect = eff or None

            if atk_name:
                attacks.append({
                    "cost": cost,
                    "name": atk_name,
                    "damage": damage,
                    "effect": effect,
                })

        # Parse abilities from <div class="card-text-ability"> blocks
        abilities: list[dict[str, Optional[str]]] = []
        for ab_html in re.findall(r'<div class="card-text-ability">(.*?)</div>', body, re.S):
            info_m = re.search(r'<p class="card-text-ability-info">(.*?)</p>', ab_html, re.S)
            eff_m = re.search(r'<p class="card-text-ability-effect">(.*?)</p>', ab_html, re.S)
            if not info_m:
                continue
            info_text = html.unescape(re.sub(r"<[^>]+>", " ", info_m.group(1)))
            info_text = re.sub(r"\s+", " ", info_text).strip()
            ab_type = "Ability"
            ab_name = info_text
            if ":" in info_text:
                prefix, rest_name = info_text.split(":", 1)
                ab_type = prefix.strip() or "Ability"
                ab_name = rest_name.strip()
            ab_eff: Optional[str] = None
            if eff_m:
                eff_text = html.unescape(re.sub(r"<[^>]+>", "", eff_m.group(1)))
                ab_eff = re.sub(r"\s+", " ", eff_text).strip() or None
            if ab_name:
                abilities.append({"type": ab_type, "name": ab_name, "effect": ab_eff})

        return {
            "name": name or f"{code} #{num}",
            "image_url": image_url,
            "local_id": num.zfill(3) if num.isdigit() else num,
            "hp": hp,
            "types": types,
            "supertype": supertype,
            "illustrator": illustrator,
            "price_usd": price_usd,
            "price_eur": price_eur,
            "attacks": attacks,
            "abilities": abilities,
        }

    async def fetch_japanese_sets_metadata(self) -> dict[str, dict[str, Optional[str]]]:
        """
        Fetch Japanese set symbols, English set names, and era names from LimitlessTCG /cards/jp.
        Returns a mapping keyed by lowercase set code (e.g. 'sv2a', 'm3').
        """
        try:
            async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=True) as client:
                resp = await client.get(f"{LIMITLESS_BASE_URL}/jp")
                if resp.status_code != 200:
                    return {}
                body = resp.text
        except httpx.HTTPError:
            return {}

        result: dict[str, dict[str, Optional[str]]] = {}
        current_series: Optional[str] = None
        for tr in re.findall(r"<tr>(.*?)</tr>", body, re.S):
            sub = re.search(r'<th[^>]*class="[^"]*sub-heading[^"]*"[^>]*>(.*?)</th>', tr, re.S)
            if sub:
                current_series = html.unescape(re.sub(r"<[^>]+>", " ", sub.group(1))).strip()
                continue

            link = re.search(r'<a[^>]+href="/cards/jp/([^"?/]+)"[^>]*>(.*?)</a>', tr, re.S)
            if not link:
                continue
            code = link.group(1).strip()
            inner = link.group(2)
            img_match = re.search(r'<img[^>]+src="([^"]+)"', inner)
            symbol_url = img_match.group(1) if img_match else None
            # Remove <span class="code annotation">CODE</span> to extract clean English set name
            text_only = re.sub(r'<span[^>]*class="[^"]*annotation[^"]*"[^>]*>.*?</span>', "", inner, flags=re.S)
            english_name = html.unescape(re.sub(r"<[^>]+>", " ", text_only))
            english_name = re.sub(r"\s+", " ", english_name).strip() or None

            # Parse release date from second <td> (e.g. "27 Nov 26" -> "2026-11-27")
            release_date: Optional[str] = None
            tds = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)
            if len(tds) >= 2:
                date_text = html.unescape(re.sub(r"<[^>]+>", " ", tds[1]))
                date_text = re.sub(r"\s+", " ", date_text).strip()
                try:
                    release_date = datetime.strptime(date_text, "%d %b %y").strftime("%Y-%m-%d")
                except ValueError:
                    pass

            result[code.lower()] = {
                "code": code,
                "english_name": english_name,
                "symbol_url": symbol_url,
                "series": current_series,
                "release_date": release_date,
            }
        return result
