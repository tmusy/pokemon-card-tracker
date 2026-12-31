import pytest
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, Session, create_engine

from app.database import get_session
from app.main import app, get_tcgdex_client


class FakeTCGdexClient:
    """Offline mock of TCGdexClient for deterministic unit/API tests."""

    async def get_sets(self, language: str):
        if language == "ja":
            return [
                {
                    "id": "sv2a",
                    "name": "ポケモンカード151",
                    "cardCount": {"total": 165, "official": 165},
                    "logo": "https://assets.tcgdex.net/ja/sv/sv2a/logo",
                    "symbol": "https://assets.tcgdex.net/ja/sv/sv2a/symbol",
                },
                {
                    "id": "sv4a",
                    "name": "シャイニートレジャーex",
                    "cardCount": {"total": 190, "official": 190},
                },
            ]
        if language == "de":
            return [
                {
                    "id": "sv03.5",
                    "name": "Karmesin & Purpur — 151",
                    "cardCount": {"total": 165, "official": 165},
                }
            ]
        return []

    async def get_set(self, language: str, set_id: str):
        if language == "ja" and set_id == "sv2a":
            return {
                "id": "sv2a",
                "name": "ポケモンカード151",
                "releaseDate": "2023-06-16",
                "serie": {"name": "スカーレット&バイオレット"},
                "cardCount": {"total": 3, "official": 3},
                "cards": [
                    {"id": "sv2a-025", "localId": "025", "name": "ピカチュウ", "image": "https://assets.tcgdex.net/ja/sv/sv2a/025"},
                    {"id": "sv2a-004", "localId": "004", "name": "ヒトカゲ", "image": "https://assets.tcgdex.net/ja/sv/sv2a/004"},
                    {"id": "sv2a-001", "localId": "001", "name": "フシギダネ", "image": "https://assets.tcgdex.net/ja/sv/sv2a/001"},
                ],
            }
        raise ValueError(f"Unknown set {language}:{set_id}")

    async def get_card(self, language: str, card_id: str):
        return {
            "id": card_id,
            "localId": card_id.split("-")[-1],
            "name": "ピカチュウ",
            "category": "Pokémon",
            "hp": 60,
            "types": ["Lightning"],
            "rarity": "Common",
            "illustrator": "Atsuko Nishida",
            "image": "https://assets.tcgdex.net/ja/sv/sv2a/025",
        }

    async def search_cards_by_name(self, language: str, name: str):
        if language == "ja" and "ピカチュウ" in name:
            return [{"id": "sv2a-025", "localId": "025", "name": "ピカチュウ", "image": "https://assets.tcgdex.net/ja/sv/sv2a/025"}]
        if language == "ja" and "ヒトカゲ" in name:
            return [{"id": "sv2a-004", "localId": "004", "name": "ヒトカゲ", "image": "https://assets.tcgdex.net/ja/sv/sv2a/004"}]
        return []

    async def resolve_japanese_name(self, query: str):
        mapping = {"pikachu": "ピカチュウ", "glumanda": "ヒトカゲ", "charmander": "ヒトカゲ"}
        return mapping.get(query.strip().lower())


@pytest.fixture(name="client")
def client_fixture():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)

    def get_session_override():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_session] = get_session_override
    app.dependency_overrides[get_tcgdex_client] = lambda: FakeTCGdexClient()
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()


def test_health(client: TestClient):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


def test_sync_search_add_and_set_overview(client: TestClient):
    # 1. Sync Japanese and German sets
    resp = client.post("/api/sets/sync?language=ja")
    assert resp.status_code == 200
    assert resp.json()["synced"]["ja"] == 2

    resp_de = client.post("/api/sets/sync?language=de")
    assert resp_de.status_code == 200
    assert resp_de.json()["synced"]["de"] == 1

    # 2. Search by Set Code + Number (no Kanji needed!)
    search_resp = client.get("/api/cards/search", params={"q": "SV2a 25", "language": "ja"})
    assert search_resp.status_code == 200
    cards = search_resp.json()
    assert len(cards) == 1
    assert cards[0]["id"] == "ja:sv2a-025"
    assert cards[0]["name"] == "ピカチュウ"

    # 3. Cross-language search: German "Glumanda" finds Japanese ヒトカゲ
    de_to_ja = client.get("/api/cards/search", params={"q": "Glumanda", "language": "ja"})
    assert de_to_ja.status_code == 200
    assert de_to_ja.json()[0]["id"] == "ja:sv2a-004"

    # 4. Add Pikachu (x2, bulk) and Charmander (x1, booster)
    add1 = client.post("/api/collection", json={"card_id": "ja:sv2a-025", "quantity": 2})
    assert add1.status_code == 201
    item1_id = add1.json()["id"]

    add2 = client.post("/api/collection", json={"card_id": "ja:sv2a-004", "quantity": 1})
    assert add2.status_code == 201

    # 5. Check Set-by-Set Overview (owned_only=True)
    sets_resp = client.get("/api/sets", params={"language": "ja", "owned_only": "true"})
    assert sets_resp.status_code == 200
    owned_sets = sets_resp.json()
    assert len(owned_sets) == 1
    assert owned_sets[0]["id"] == "ja:sv2a"
    assert owned_sets[0]["owned_unique_count"] == 2
    assert owned_sets[0]["owned_total_count"] == 3
    assert owned_sets[0]["completion_pct"] == 66.7

    # 6. Check Virtual Set Binder ordering (001, 004, 025)
    binder_resp = client.get("/api/sets/ja:sv2a/binder")
    assert binder_resp.status_code == 200
    binder_cards = binder_resp.json()["cards"]
    assert [c["local_id"] for c in binder_cards] == ["001", "004", "025"]
    assert binder_cards[0]["owned_quantity"] == 0
    assert binder_cards[1]["owned_quantity"] == 1
    assert binder_cards[2]["owned_quantity"] == 2

    # 7. Check stats & CSV export
    stats_resp = client.get("/api/collection/stats")
    assert stats_resp.status_code == 200
    assert stats_resp.json()["total_cards"] == 3
    assert stats_resp.json()["unique_cards"] == 2

    csv_resp = client.get("/api/collection/export")
    assert csv_resp.status_code == 200
    assert "ja:sv2a-025" in csv_resp.text

    # 8. Update quantity to 0 removes item
    del_resp = client.patch(f"/api/collection/{item1_id}", json={"quantity": 0})
    assert del_resp.status_code == 200
    assert client.get("/api/collection/stats").json()["total_cards"] == 1
