from datetime import datetime, timezone
from typing import Optional
from sqlmodel import Field, SQLModel


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class CachedSet(SQLModel, table=True):
    """Cached Pokemon TCG expansion/set metadata from TCGdex."""

    id: str = Field(primary_key=True, description="Composite ID: '{lang}:{tcgdex_id}'")
    tcgdex_id: str = Field(index=True)
    language: str = Field(index=True, description="ISO language code: ja, en, de")
    code: Optional[str] = Field(default=None, index=True)
    name: str = Field(index=True)
    english_name: Optional[str] = Field(default=None)
    series: Optional[str] = Field(default=None)
    release_date: Optional[str] = Field(default=None)
    card_count_total: int = Field(default=0)
    card_count_official: int = Field(default=0)
    logo_url: Optional[str] = Field(default=None)
    symbol_url: Optional[str] = Field(default=None)
    cards_synced: bool = Field(default=False)
    synced_at: datetime = Field(default_factory=utc_now)


class CachedCard(SQLModel, table=True):
    """Cached Pokemon TCG card metadata from TCGdex."""

    id: str = Field(primary_key=True, description="Composite ID: '{lang}:{tcgdex_id}'")
    tcgdex_id: str = Field(index=True)
    set_id: str = Field(foreign_key="cachedset.id", index=True)
    language: str = Field(index=True)
    local_id: str = Field(index=True, description="Card number printed on card, e.g. '025'")
    name: str = Field(index=True)
    english_name: Optional[str] = Field(default=None)
    supertype: Optional[str] = Field(default=None)
    hp: Optional[int] = Field(default=None)
    dex_id: Optional[int] = Field(default=None)
    types_json: Optional[str] = Field(default=None, description="JSON-encoded list of types")
    weaknesses_json: Optional[str] = Field(default=None, description="JSON-encoded weaknesses")
    resistances_json: Optional[str] = Field(default=None, description="JSON-encoded resistances")
    retreat_cost: Optional[int] = Field(default=None)
    attacks_en_json: Optional[str] = Field(default=None, description="JSON-encoded English attacks")
    abilities_en_json: Optional[str] = Field(default=None, description="JSON-encoded English abilities")
    rarity: Optional[str] = Field(default=None)
    illustrator: Optional[str] = Field(default=None)
    image_url: Optional[str] = Field(default=None)
    price_eur: Optional[float] = Field(default=None)
    price_eur_low: Optional[float] = Field(default=None)
    price_eur_holo: Optional[float] = Field(default=None)
    price_usd: Optional[float] = Field(default=None)
    price_source: Optional[str] = Field(default=None)
    price_updated_at: Optional[datetime] = Field(default=None)
    synced_at: datetime = Field(default_factory=utc_now)


class CollectionItem(SQLModel, table=True):
    """A user-owned card entry in the collection."""

    id: Optional[int] = Field(default=None, primary_key=True)
    card_id: str = Field(foreign_key="cachedcard.id", index=True)
    language: str = Field(index=True)
    quantity: int = Field(default=1, ge=1)
    source: str = Field(default="bulk")
    storage: str = Field(default="box", description="binder | box")
    notes: Optional[str] = Field(default=None)
    added_at: datetime = Field(default_factory=utc_now)
    updated_at: datetime = Field(default_factory=utc_now)


class SpeciesCache(SQLModel, table=True):
    """Cached National Pokedex ID -> English species name mapping."""

    dex_id: int = Field(primary_key=True)
    english_name: str
