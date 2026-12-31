from pathlib import Path
from sqlalchemy import text
from sqlmodel import SQLModel, Session, create_engine

DB_PATH = Path(__file__).resolve().parent.parent / "pokemon_cards.db"
DATABASE_URL = f"sqlite:///{DB_PATH}"

engine = create_engine(
    DATABASE_URL,
    echo=False,
    connect_args={"check_same_thread": False},
)


def init_db() -> None:
    """Create database tables if they do not exist and apply lightweight migrations."""
    SQLModel.metadata.create_all(engine)
    with engine.connect() as conn:
        card_cols = [row[1] for row in conn.execute(text("PRAGMA table_info(cachedcard)")).fetchall()]
        if "dex_id" not in card_cols:
            conn.execute(text("ALTER TABLE cachedcard ADD COLUMN dex_id INTEGER"))
            conn.commit()
        if "english_name" not in card_cols:
            conn.execute(text("ALTER TABLE cachedcard ADD COLUMN english_name TEXT"))
            conn.commit()
        for col_name, col_type in [
            ("price_eur", "REAL"),
            ("price_eur_low", "REAL"),
            ("price_eur_holo", "REAL"),
            ("price_usd", "REAL"),
            ("price_source", "TEXT"),
            ("price_updated_at", "TIMESTAMP"),
            ("attacks_en_json", "TEXT"),
            ("abilities_en_json", "TEXT"),
            ("weaknesses_json", "TEXT"),
            ("resistances_json", "TEXT"),
            ("retreat_cost", "INTEGER"),
        ]:
            if col_name not in card_cols:
                conn.execute(text(f"ALTER TABLE cachedcard ADD COLUMN {col_name} {col_type}"))
                conn.commit()
        set_cols = [row[1] for row in conn.execute(text("PRAGMA table_info(cachedset)")).fetchall()]
        if "english_name" not in set_cols:
            conn.execute(text("ALTER TABLE cachedset ADD COLUMN english_name TEXT"))
            conn.commit()
        collection_cols = [row[1] for row in conn.execute(text("PRAGMA table_info(collectionitem)")).fetchall()]
        if "storage" not in collection_cols:
            conn.execute(text("ALTER TABLE collectionitem ADD COLUMN storage TEXT NOT NULL DEFAULT 'box'"))
            conn.commit()


def get_session():
    """FastAPI dependency yielding a SQLModel database session."""
    with Session(engine) as session:
        yield session
