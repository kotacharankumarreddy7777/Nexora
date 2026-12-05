"""One-time migration for the Prompt 3 schema upgrade.

Adds columns that did not exist in the previous tables and creates the new
tables (subtasks, branches, pull_requests, issues, docs, discussions,
notifications, activity). Safe to run repeatedly. Run from backend/ with the
venv active:
    python -m app.migrate
"""
import sqlite3

from .database import DATABASE_URL
from .models import Base
from .database import engine

NEW_COLUMNS = {
    "tasks": [
        ("description", "TEXT DEFAULT ''"),
        ("assignee", "VARCHAR(120) DEFAULT 'You'"),
        ("project_id", "INTEGER"),
        ("parent_id", "INTEGER"),
        ("module_id", "INTEGER"),
        ("milestone_id", "INTEGER"),
        ("start_date", "VARCHAR(80) DEFAULT ''"),
    ],
    "projects": [
        ("archived", "INTEGER DEFAULT 0"),
        ("template", "VARCHAR(80) DEFAULT ''"),
        ("owner", "VARCHAR(120) DEFAULT 'You'"),
    ],
    "docs": [
        ("author", "VARCHAR(120) DEFAULT 'You'"),
        ("project_id", "INTEGER"),
    ],
    "activity": [
        ("actor", "VARCHAR(120) DEFAULT 'You'"),
    ],
}


def migrate() -> None:
    Base.metadata.create_all(bind=engine)
    if not DATABASE_URL.startswith("sqlite"):
        print("Non-SQLite DATABASE_URL — table creation done, column backfill skipped.")
        return
    path = DATABASE_URL.replace("sqlite:///", "").replace("sqlite://", "")
    conn = sqlite3.connect(path)
    try:
        for table, cols in NEW_COLUMNS.items():
            existing = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
            for name, decl in cols:
                if name not in existing:
                    conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {decl}")
                    print(f"Added {table}.{name}")
        conn.commit()
        tables = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
        print("Tables now:", tables)
    finally:
        conn.close()


if __name__ == "__main__":
    migrate()
