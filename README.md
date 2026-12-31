# PokéBinder — Multi-Language Pokémon Card Tracker

A family-friendly Pokémon TCG collection manager built around a **dedicated Python (FastAPI) REST API** and a **React web client**, supporting **Japanese (`ja`)**, **English (`en`)**, and **German (`de`)** cards via [TCGdex](https://tcgdex.dev).

## Project Structure

- `backend/` — FastAPI + SQLModel + SQLite REST API (`/api/*` + Swagger UI at `/docs`)
- `frontend/` — Decoupled React + Tailwind web client consuming `/api/*`

## Quick Start

```bash
cd backend
.venv/bin/uvicorn app.main:app --reload --port 8000
```

Then open:
- **Web App**: http://localhost:8000
- **Interactive API Docs (Swagger)**: http://localhost:8000/docs

## First-Time Setup in the App

1. Click **Sync Sets from TCGdex** in the **Sets Overview** tab to cache Japanese, English, and German expansions locally.
2. Use **Search & Add** with either:
   - **Set Code + Number** (e.g., `SV2a 025` — no Japanese keyboard needed!)
   - **Pokémon Name** (supports English/German names like `Pikachu` or `Glumanda` even when searching Japanese cards)
3. Click any set in **Sets Overview** to open the **Virtual Set Binder** with **Quick-Tap Mode** (`+1`/`-1`) for fast bulk cataloging.

## Running Tests

```bash
cd backend
.venv/bin/pytest -v
```
