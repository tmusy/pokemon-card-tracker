from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from fastapi.staticfiles import StaticFiles
from sqlmodel import Session

from app.database import get_session, init_db
from app.models import CollectionItem
from app.schemas import (
    BinderResponse,
    CardOut,
    CollectionAddRequest,
    CollectionItemOut,
    CollectionStats,
    CollectionUpdateRequest,
    PokedexResponse,
    SetSummary,
)
from app.services import (
    add_to_collection,
    export_collection_csv,
    get_card_detail,
    get_collection_stats,
    get_pokedex,
    get_set_binder,
    get_sets_with_stats,
    list_collection,
    search_cards,
    sync_owned_dex_ids,
    sync_owned_prices,
    sync_sets,
    update_collection_item,
)
from app.tcgdex import SUPPORTED_LANGUAGES, TCGdexClient


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="PokéBinder API",
    description="Multi-language (JA, EN, DE) Pokemon TCG collection & set-overview backend",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_tcgdex_client() -> TCGdexClient:
    return TCGdexClient()


@app.get("/api/health")
def health_check():
    return {"status": "ok", "supported_languages": list(SUPPORTED_LANGUAGES)}


@app.post("/api/sets/sync")
async def api_sync_sets(
    language: str = Query(default="ja", pattern="^(ja|en|de|all)$"),
    session: Session = Depends(get_session),
    client: TCGdexClient = Depends(get_tcgdex_client),
):
    langs = list(SUPPORTED_LANGUAGES) if language == "all" else [language]
    synced: dict[str, int] = {}
    for lang in langs:
        synced[lang] = await sync_sets(session, client, lang)
    return {"synced": synced}


@app.get("/api/sets", response_model=list[SetSummary])
def api_list_sets(
    language: Optional[str] = Query(default=None),
    owned_only: bool = Query(default=False),
    session: Session = Depends(get_session),
):
    return get_sets_with_stats(session, language=language, owned_only=owned_only)


@app.get("/api/sets/{set_id}/binder", response_model=BinderResponse)
async def api_get_set_binder(
    set_id: str,
    session: Session = Depends(get_session),
    client: TCGdexClient = Depends(get_tcgdex_client),
):
    try:
        return await get_set_binder(session, client, set_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to load set binder: {exc}") from exc


@app.get("/api/cards/search", response_model=list[CardOut])
async def api_search_cards(
    q: str = Query(..., min_length=1),
    language: str = Query(default="ja", pattern="^(ja|en|de)$"),
    limit: int = Query(default=40, ge=1, le=100),
    session: Session = Depends(get_session),
    client: TCGdexClient = Depends(get_tcgdex_client),
):
    return await search_cards(session, client, q=q, language=language, limit=limit)


@app.get("/api/cards/{card_id}", response_model=CardOut)
async def api_get_card_detail(
    card_id: str,
    session: Session = Depends(get_session),
    client: TCGdexClient = Depends(get_tcgdex_client),
):
    card = await get_card_detail(session, client, card_id)
    if not card:
        raise HTTPException(status_code=404, detail="Card not found")
    return card


@app.get("/api/collection", response_model=list[CollectionItemOut])
def api_list_collection(
    language: Optional[str] = Query(default=None),
    storage: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    session: Session = Depends(get_session),
):
    return list_collection(session, language=language, storage=storage, search=search)


@app.get("/api/collection/stats", response_model=CollectionStats)
def api_collection_stats(session: Session = Depends(get_session)):
    return get_collection_stats(session)


@app.get("/api/pokedex", response_model=PokedexResponse)
def api_get_pokedex(session: Session = Depends(get_session)):
    return get_pokedex(session)


@app.post("/api/pokedex/sync")
async def api_sync_pokedex(
    session: Session = Depends(get_session),
    client: TCGdexClient = Depends(get_tcgdex_client),
):
    return await sync_owned_dex_ids(session, client)


@app.post("/api/collection/sync-prices")
async def api_sync_prices(
    session: Session = Depends(get_session),
    client: TCGdexClient = Depends(get_tcgdex_client),
):
    return await sync_owned_prices(session, client)


@app.post("/api/collection", response_model=CollectionItemOut, status_code=201)
def api_add_to_collection(
    payload: CollectionAddRequest,
    session: Session = Depends(get_session),
):
    try:
        return add_to_collection(session, payload)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.patch("/api/collection/{item_id}", response_model=Optional[CollectionItemOut])
def api_update_collection_item(
    item_id: int,
    payload: CollectionUpdateRequest,
    session: Session = Depends(get_session),
):
    item = session.get(CollectionItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Collection item not found")
    return update_collection_item(session, item_id, payload)


@app.delete("/api/collection/{item_id}")
def api_delete_collection_item(
    item_id: int,
    session: Session = Depends(get_session),
):
    item = session.get(CollectionItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Collection item not found")
    session.delete(item)
    session.commit()
    return {"deleted": True, "id": item_id}


@app.get("/api/collection/export")
def api_export_collection(session: Session = Depends(get_session)):
    csv_text = export_collection_csv(session)
    return PlainTextResponse(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=pokemon_collection.csv"},
    )


FRONTEND_DIR = Path(__file__).resolve().parent.parent.parent / "frontend"
if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
