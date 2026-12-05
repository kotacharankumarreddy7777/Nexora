import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

# Load backend/.env (DATABASE_URL etc.) — never commit real secrets.
load_dotenv(Path(__file__).resolve().parent.parent / ".env")

_raw_url = os.getenv("DATABASE_URL", "sqlite:///./workspace.db").strip()
# Normalise common Neon/Postgres URLs for SQLAlchemy + psycopg.
if _raw_url.startswith("postgres://"):
    _raw_url = "postgresql+psycopg://" + _raw_url[len("postgres://"):]
elif _raw_url.startswith("postgresql://") and "psycopg" not in _raw_url:
    _raw_url = "postgresql+psycopg://" + _raw_url[len("postgresql://"):]
DATABASE_URL = _raw_url

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
