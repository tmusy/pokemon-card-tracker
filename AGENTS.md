# Repository Guidelines

## Project Structure & Module Organization

`backend/` contains the FastAPI service, SQLModel database models, integration clients, and business logic. Core modules live in `backend/app/` (`main.py` defines routes; `models.py`, `schemas.py`, `database.py`, and `services.py` support them). Backend API tests are in `backend/tests/`. `frontend/` is a static browser client: `index.html` loads the UI and `app.js` contains its React-based interface. Static era artwork lives in `frontend/assets/eras/`. The local SQLite database is `backend/pokemon_cards.db`; avoid committing personal or generated database changes.

## Build, Test, and Development Commands

Run commands from the indicated directory:

- `cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000` starts the API and serves the app locally at `http://localhost:8000`; API docs are at `/docs`.
- `cd backend && .venv/bin/pytest -v` runs the backend API tests.
- `cd backend && uv sync --extra dev` installs project and development dependencies from `pyproject.toml` and `uv.lock` when `uv` is available.

The frontend has no separate build or test script; it is served by the backend.

## Coding Style & Naming Conventions

Follow the existing Python style: four-space indentation, type annotations on API-facing functions, snake_case for modules, functions, and variables, and PascalCase for classes. Keep route handlers in `main.py` focused and move reusable data or service logic into the existing modules. Tests use descriptive `test_...` function names. In `frontend/app.js`, use two-space indentation, camelCase for functions and values, and PascalCase for React components. Keep UI changes compatible with the existing browser-loaded React and HTML templating setup.

## Testing Guidelines

Use pytest for backend changes. Add or update tests in `backend/tests/` for route behavior and regression cases; the existing API tests use `TestClient`, an isolated in-memory SQLite database, and a fake TCGdex client so tests do not depend on network access. Run `cd backend && .venv/bin/pytest -v` before submitting backend changes. No coverage threshold or frontend test framework is configured.

## Commit & Pull Request Guidelines

This checkout does not expose Git history, so no repository-specific commit format can be confirmed. Use a short imperative commit subject that names the change (for example, `Handle missing card images`). Pull requests should summarize user-visible and API changes, mention relevant tests and results, link related issues when available, and include screenshots for visual frontend changes.

## Configuration & Data

Keep credentials and local overrides out of source control. External card data comes from TCGdex; retain or extend the offline test fakes when changing integration behavior. Treat the SQLite file as local application data and do not use real collection data in tests.
