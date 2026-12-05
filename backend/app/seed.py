"""Optional first-run seeder — creates ONE starter account and ONE welcome
announcement only. No demo projects/tasks/docs are inserted: the workspace
starts empty for real work. Run via POST /api/seed (Settings) or:
    python -m app.seed
from the backend folder, with the venv active.
"""
from .database import SessionLocal, Base, engine
from .models import Announcement, User
from .auth import hash_password, issue_token  # noqa: F401  (re-exported for CLI convenience)


def seed_data(db) -> dict:
    """Idempotent minimal seed. Returns a small report dict."""
    Base.metadata.create_all(bind=engine)
    created_owner = False
    owner = db.query(User).filter_by(username="owner").first()
    if owner is None:
        owner = User(
            username="owner",
            email="owner@nexora.local",
            display_name="Workspace Owner",
            password_hash=hash_password("nexora-owner-change-me"),
            role="admin",
            created="",
        )
        db.add(owner)
        created_owner = True
    announcement = db.query(Announcement).filter_by(title="Welcome to NEXORA").first()
    created_announcement = False
    if announcement is None:
        from .main import now_str  # local import to reuse the formatter

        announcement = Announcement(
            title="Welcome to NEXORA",
            body="One Workspace. Every Project. Unlimited Possibilities. Create your first project to get started.",
            author="NEXORA",
            created=now_str(),
        )
        db.add(announcement)
        created_announcement = True
    db.commit()
    return {"owner_created": created_owner, "announcement_created": created_announcement}


def main() -> None:
    db = SessionLocal()
    try:
        report = seed_data(db)
        print("Seed complete:", report)
        print("Default owner login: username=owner password=nexora-owner-change-me (CHANGE IT immediately after first login)")
    finally:
        db.close()


if __name__ == "__main__":
    main()
