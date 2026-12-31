from typing import Any, Optional
import httpx

TCGDEX_BASE_URL = "https://api.tcgdex.net/v2"
POKEAPI_BASE_URL = "https://pokeapi.co/api/v2"
SUPPORTED_LANGUAGES = ("ja", "en", "de")

# Quick offline fallback for the most iconic Pokemon (EN/DE -> JA)
# so beginners can type "Pikachu" or "Glumanda" and find Japanese cards immediately.
COMMON_SPECIES_JA: dict[str, str] = {
    "pikachu": "ピカチュウ",
    "raichu": "ライチュウ",
    "bulbasaur": "フシギダネ",
    "bisasam": "フシギダネ",
    "charmander": "ヒトカゲ",
    "glumanda": "ヒトカゲ",
    "charmeleon": "リザード",
    "glutexo": "リザード",
    "charizard": "リザードン",
    "glurak": "リザードン",
    "squirtle": "ゼニガメ",
    "schiggy": "ゼニガメ",
    "blastoise": "カメックス",
    "turtok": "カメックス",
    "eevee": "イーブイ",
    "evoli": "イーブイ",
    "mewtwo": "ミュウツー",
    "mew": "ミュウ",
    "gengar": "ゲンガー",
    "snorlax": "カビゴン",
    "relaxo": "カビゴン",
    "lucario": "ルカリオ",
    "gyarados": "ギャラドス",
    "garados": "ギャラドス",
    "dragonite": "カイリュー",
    "dragoran": "カイリュー",
    "jigglypuff": "プリン",
    "pummeluff": "プリン",
    "meowth": "ニャース",
    "mauzi": "ニャース",
    "psyduck": "コダック",
    "enton": "コダック",
    "rayquaza": "レックウザ",
    "umbreon": "ブラッキー",
    "nachtara": "ブラッキー",
    "sylveon": "ニンフィア",
    "feelinara": "ニンフィア",
}


def format_image_url(base_url: Optional[str], quality: str = "high") -> Optional[str]:
    """TCGdex image URLs are base paths; append /high.webp or /low.webp if needed."""
    if not base_url:
        return None
    if base_url.endswith((".webp", ".png", ".jpg", ".jpeg")):
        return base_url
    return f"{base_url.rstrip('/')}/{quality}.webp"


def format_asset_url(base_url: Optional[str]) -> Optional[str]:
    """TCGdex set logo/symbol URLs append .webp if no extension is present."""
    if not base_url:
        return None
    if base_url.endswith((".webp", ".png", ".jpg", ".jpeg", ".svg")):
        return base_url
    return f"{base_url.rstrip('/')}.webp"


class TCGdexClient:
    """Async client for TCGdex v2 REST API + optional PokéAPI species lookup."""

    def __init__(self, timeout: float = 15.0) -> None:
        self.timeout = timeout

    async def get_sets(self, language: str) -> list[dict[str, Any]]:
        url = f"{TCGDEX_BASE_URL}/{language}/sets"
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            return resp.json()

    async def get_set(self, language: str, set_id: str) -> dict[str, Any]:
        url = f"{TCGDEX_BASE_URL}/{language}/sets/{set_id}"
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            return resp.json()

    async def get_card(self, language: str, card_id: str) -> dict[str, Any]:
        url = f"{TCGDEX_BASE_URL}/{language}/cards/{card_id}"
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            return resp.json()

    async def search_cards_by_name(self, language: str, name: str) -> list[dict[str, Any]]:
        url = f"{TCGDEX_BASE_URL}/{language}/cards"
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            resp = await client.get(url, params={"name": name})
            if resp.status_code == 404:
                return []
            resp.raise_for_status()
            return resp.json()

    async def resolve_japanese_name(self, query: str) -> Optional[str]:
        """Map an English/German Pokemon name to Japanese Katakana for cross-language search."""
        normalized = query.strip().lower()
        if normalized in COMMON_SPECIES_JA:
            return COMMON_SPECIES_JA[normalized]
        # Fallback to PokéAPI species endpoint (works for English names)
        if not normalized.isascii() or " " in normalized:
            return None
        try:
            url = f"{POKEAPI_BASE_URL}/pokemon-species/{normalized}"
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(url)
                if resp.status_code != 200:
                    return None
                data = resp.json()
                for entry in data.get("names", []):
                    lang_name = entry.get("language", {}).get("name")
                    if lang_name in ("ja-Hrkt", "ja"):
                        return entry.get("name")
        except httpx.HTTPError:
            return None
        return None

    async def get_english_species_name(self, dex_id: int) -> Optional[str]:
        """Fetch official English Pokemon species name from PokeAPI by National Dex ID."""
        if dex_id <= 0:
            return None
        try:
            url = f"{POKEAPI_BASE_URL}/pokemon-species/{dex_id}"
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(url)
                if resp.status_code != 200:
                    return None
                for entry in resp.json().get("names", []):
                    if entry.get("language", {}).get("name") == "en":
                        return entry.get("name")
        except httpx.HTTPError:
            return None
        return None
