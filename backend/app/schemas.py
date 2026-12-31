from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, Field

LanguageCode = Literal["ja", "en", "de"]
StorageType = Literal["binder", "box"]


class SetSummary(BaseModel):
    id: str
    tcgdex_id: str
    language: str
    code: Optional[str] = None
    name: str
    english_name: Optional[str] = None
    series: Optional[str] = None
    release_date: Optional[str] = None
    card_count_total: int
    card_count_official: int
    logo_url: Optional[str] = None
    symbol_url: Optional[str] = None
    preview_images: list[str] = []
    owned_unique_count: int = 0
    owned_total_count: int = 0
    completion_pct: float = 0.0


class AttackOut(BaseModel):
    cost: str = ""
    name: str
    damage: Optional[str] = None
    effect: Optional[str] = None


class AbilityOut(BaseModel):
    type: str = "Ability"
    name: str
    effect: Optional[str] = None


class CardOut(BaseModel):
    id: str
    tcgdex_id: str
    set_id: str
    set_name: Optional[str] = None
    set_code: Optional[str] = None
    language: str
    local_id: str
    name: str
    english_name: Optional[str] = None
    supertype: Optional[str] = None
    hp: Optional[int] = None
    dex_id: Optional[int] = None
    types: list[str] = []
    weaknesses: list[dict] = []
    resistances: list[dict] = []
    retreat_cost: Optional[int] = None
    attacks_en: list[AttackOut] = []
    abilities_en: list[AbilityOut] = []
    rarity: Optional[str] = None
    illustrator: Optional[str] = None
    image_url: Optional[str] = None
    fallback_image_url: Optional[str] = None
    price_eur: Optional[float] = None
    price_eur_low: Optional[float] = None
    price_eur_holo: Optional[float] = None
    price_usd: Optional[float] = None
    price_source: Optional[str] = None
    price_updated_at: Optional[datetime] = None
    owned_quantity: int = 0
    collection_item_id: Optional[int] = None
    storage: Optional[StorageType] = None


class BinderResponse(BaseModel):
    set: SetSummary
    cards: list[CardOut]


class CollectionAddRequest(BaseModel):
    card_id: str
    quantity: int = Field(default=1, ge=1)
    storage: Optional[StorageType] = None
    notes: Optional[str] = None


class CollectionUpdateRequest(BaseModel):
    quantity: Optional[int] = Field(default=None, ge=0)
    storage: Optional[StorageType] = None
    notes: Optional[str] = None


class CollectionItemOut(BaseModel):
    id: int
    card_id: str
    language: str
    quantity: int
    storage: StorageType = "box"
    notes: Optional[str] = None
    added_at: datetime
    updated_at: datetime
    card: CardOut


class CollectionStats(BaseModel):
    total_cards: int
    unique_cards: int
    sets_started: int
    estimated_value_eur: float = 0.0
    priced_cards_count: int = 0
    by_language: dict[str, dict[str, int]]
    by_storage: dict[str, int] = {}


class PokedexEntry(BaseModel):
    dex_id: int
    english_name: str
    artwork_url: str
    unique_cards: int
    total_copies: int
    cards: list[CardOut]


class PokedexResponse(BaseModel):
    total_pokemon: int
    total_cards: int
    unenriched_count: int
    entries: list[PokedexEntry]
