import re
import secrets
from datetime import datetime
from typing import Literal

from fastapi import FastAPI, Depends, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.orm import Session
from .auth import hash_password, verify_password, issue_token, user_id_for_token, revoke_token
from .mail import mail_configured, send_otp_email
from .google_auth import google_configured, verify_google_id_token
from .ai import ai_chat as _ai_chat_impl, ai_ping as _ai_ping_impl, ai_status as _ai_status_impl, history_key as _ai_history_key, new_conversation_id as _ai_new_id
import logging
from slowapi import Limiter
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from starlette.requests import Request
from starlette.responses import JSONResponse
import hashlib
import os
from datetime import timedelta

from .database import Base, engine, get_db
from .models import Activity, Announcement, Branch, Discussion, Doc, Invitation, Issue, Milestone, Module, Notification, Project, ProjectMember, PullRequest, Subtask, Task, TaskAttachment, TaskComment, TaskDependency, User, EmailCode, AiConversation, AiMessage

app = FastAPI(title="NEXORA Workspace API", version="1.2.0", docs_url=None, redoc_url=None, openapi_url="/openapi.json")

# Rate limiting (optional; generous defaults, strict on auth).
limiter = Limiter(key_func=get_remote_address)
app.state.limiter = limiter


@app.exception_handler(RateLimitExceeded)
async def rate_limit_handler(request: Request, exc: RateLimitExceeded):
    return JSONResponse(status_code=429, content={"detail": "Rate limit exceeded. Slow down and retry shortly."})


# Structured logging (stderr; ready for journald/container log shipping).
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("md1106")
# CORS: localhost dev origins always; production origins only when listed
# in CORS_ORIGINS (comma-separated env, e.g. https://<domain>). Same-origin
# deploys (Render/FastAPI serving frontend/dist) need no CORS at all.
_cors_origins = ["http://localhost:5173", "http://127.0.0.1:5173"]
for _origin in (os.getenv("CORS_ORIGINS") or "").split(","):
    _origin = _origin.strip().rstrip("/")
    if _origin and _origin not in _cors_origins:
        _cors_origins.append(_origin)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Requested-With"],
)
Base.metadata.create_all(bind=engine)

PROJECT_STATUSES = {"Planning", "In progress", "Active", "On hold", "Done"}
TASK_STATUSES = {"Todo", "In Progress", "Review", "Done"}
PRIORITIES = {"Low", "Medium", "High"}
ISSUE_KINDS = {"Bug", "Feature", "Task", "Question"}
ISSUE_STATUSES = {"Open", "In Progress", "Closed"}
PR_STATUSES = {"Open", "Merged", "Closed"}
ROLES = {"admin", "developer", "reviewer", "viewer"}
PROJECT_TEMPLATES = {"Blank", "Web App", "API Service", "Mobile", "Research"}


def now_str() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M")


def log_activity(db: Session, text: str, kind: str = "Info") -> None:
    db.add(Activity(text=text, kind=kind, created=now_str()))


def notify(db: Session, title: str, body: str = "", kind: str = "Info") -> None:
    db.add(Notification(title=title, body=body, kind=kind, is_read=0, created=now_str()))


def slug_code(prefix: str) -> str:
    return f"{prefix}-{secrets.token_hex(2).upper()}"


def check_enum(value: str, allowed: set) -> str:
    if value not in allowed:
        raise ValueError(f"Must be one of: {', '.join(sorted(allowed))}")
    return value


def project_health(db: Session, project: Project) -> dict:
    tasks = db.query(Task).filter_by(project_id=project.id).all()
    total = len(tasks)
    done = sum(1 for t in tasks if t.status == "Done")
    overdue = sum(1 for t in tasks if t.status != "Done" and t.due not in ("", "Unscheduled") and "today" in t.due.lower())
    modules = db.query(Module).filter_by(project_id=project.id).count()
    milestones = db.query(Milestone).filter_by(project_id=project.id).count()
    score = 100
    if total and done / total < 0.3:
        score -= 25
    score -= min(30, overdue * 10)
    if project.status == "On hold":
        score -= 20
    if not tasks:
        score -= 10
    label = "Healthy" if score >= 75 else "At risk" if score >= 45 else "Critical"
    return {"score": max(0, score), "label": label, "tasks": total, "done": done, "overdue_today": overdue, "modules": modules, "milestones": milestones}


def current_user(db: Session = Depends(get_db), authorization: str | None = Header(default=None)):
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    uid = user_id_for_token(authorization.split(" ", 1)[1].strip())
    if uid is None:
        return None
    return db.get(User, uid)


def require_admin(db: Session = Depends(get_db), authorization: str | None = Header(default=None)):
    user = current_user(db, authorization)
    if user is None or user.role != "admin":
        raise HTTPException(403, "Admin role required")
    return user


def user_label(user) -> str:
    return (user.display_name or user.username or "You") if user else "You"

# ---------------- Schemas ----------------
class ProjectIn(BaseModel):
    code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=2, max_length=240)
    description: str = ""
    status: str = "Planning"
    progress: int = Field(default=0, ge=0, le=100)
    template: str = ""
    owner: str = "You"

    @field_validator("status")
    @classmethod
    def _status(cls, v: str) -> str:
        return check_enum(v, PROJECT_STATUSES)


class ProjectPatch(BaseModel):
    code: str | None = Field(default=None, min_length=2, max_length=40)
    name: str | None = Field(default=None, min_length=2, max_length=240)
    description: str | None = None
    status: str | None = None
    progress: int | None = Field(default=None, ge=0, le=100)
    template: str | None = None
    owner: str | None = None
    archived: int | None = None

    @field_validator("status")
    @classmethod
    def _status(cls, v):  # type: ignore[no-untyped-def]
        return check_enum(v, PROJECT_STATUSES) if v is not None else v


class TaskIn(BaseModel):
    code: str = Field(min_length=2, max_length=40)
    title: str = Field(min_length=2, max_length=240)
    description: str = ""
    status: str = "Todo"
    priority: str = "Medium"
    assignee: str = "You"
    due: str = "Unscheduled"
    project_id: int | None = None
    parent_id: int | None = None
    module_id: int | None = None
    milestone_id: int | None = None
    start_date: str = ""

    @field_validator("status")
    @classmethod
    def _status(cls, v: str) -> str:
        return check_enum(v, TASK_STATUSES)

    @field_validator("priority")
    @classmethod
    def _priority(cls, v: str) -> str:
        return check_enum(v, PRIORITIES)


class TaskPatch(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=240)
    description: str | None = None
    status: str | None = None
    priority: str | None = None
    assignee: str | None = None
    due: str | None = None
    project_id: int | None = None

    @field_validator("status")
    @classmethod
    def _status(cls, v):  # type: ignore[no-untyped-def]
        return check_enum(v, TASK_STATUSES) if v is not None else v

    @field_validator("priority")
    @classmethod
    def _priority(cls, v):  # type: ignore[no-untyped-def]
        return check_enum(v, PRIORITIES) if v is not None else v


class SubtaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    done: bool = False


class BranchIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    from_branch: str = "main"
    ahead: int = Field(default=0, ge=0)
    behind: int = Field(default=0, ge=0)
    last_commit: str = ""


class PullRequestIn(BaseModel):
    title: str = Field(min_length=2, max_length=300)
    head_branch: str = Field(min_length=1, max_length=160)
    base_branch: str = "main"
    status: str = "Open"
    author: str = "You"
    description: str = ""
    checks: str = "Pending"

    @field_validator("status")
    @classmethod
    def _status(cls, v: str) -> str:
        return check_enum(v, PR_STATUSES)


class PullRequestPatch(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=300)
    status: str | None = None

    @field_validator("status")
    @classmethod
    def _status(cls, v):  # type: ignore[no-untyped-def]
        return check_enum(v, PR_STATUSES) if v is not None else v


class IssueIn(BaseModel):
    code: str = Field(min_length=2, max_length=40)
    title: str = Field(min_length=2, max_length=300)
    kind: str = "Bug"
    status: str = "Open"
    priority: str = "Medium"
    assignee: str = "You"
    description: str = ""
    labels: str = ""

    @field_validator("kind")
    @classmethod
    def _kind(cls, v: str) -> str:
        return check_enum(v, ISSUE_KINDS)

    @field_validator("status")
    @classmethod
    def _status(cls, v: str) -> str:
        return check_enum(v, ISSUE_STATUSES)

    @field_validator("priority")
    @classmethod
    def _priority(cls, v: str) -> str:
        return check_enum(v, PRIORITIES)


class IssuePatch(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=300)
    kind: str | None = None
    status: str | None = None
    priority: str | None = None
    assignee: str | None = None
    description: str | None = None
    labels: str | None = None

    @field_validator("kind")
    @classmethod
    def _kind(cls, v):  # type: ignore[no-untyped-def]
        return check_enum(v, ISSUE_KINDS) if v is not None else v

    @field_validator("status")
    @classmethod
    def _status(cls, v):  # type: ignore[no-untyped-def]
        return check_enum(v, ISSUE_STATUSES) if v is not None else v

    @field_validator("priority")
    @classmethod
    def _priority(cls, v):  # type: ignore[no-untyped-def]
        return check_enum(v, PRIORITIES) if v is not None else v


class DocIn(BaseModel):
    title: str = Field(min_length=2, max_length=240)
    category: str = "Guide"
    content: str = ""


class DiscussionIn(BaseModel):
    title: str = Field(min_length=2, max_length=300)
    body: str = ""
    author: str = "You"
    pinned: bool = False


# ---------------- Schemas: users, projects+, tasks+, collab ----------------
class RegisterIn(BaseModel):
    username: str = Field(min_length=2, max_length=80)
    email: str = Field(min_length=3, max_length=240)
    display_name: str = ""
    password: str = Field(min_length=6, max_length=200)
    role: str = "developer"

    @field_validator("role")
    @classmethod
    def _role(cls, v: str) -> str:
        return check_enum(v, ROLES)


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=200)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    username: str
    email: str
    display_name: str
    role: str
    created: str


class MemberIn(BaseModel):
    user_id: int = Field(gt=0)
    role: str = "developer"

    @field_validator("role")
    @classmethod
    def _role(cls, v: str) -> str:
        return check_enum(v, ROLES)


class InviteIn(BaseModel):
    email: str = Field(min_length=3, max_length=240)
    project_id: int | None = None
    role: str = "developer"

    @field_validator("role")
    @classmethod
    def _role(cls, v: str) -> str:
        return check_enum(v, ROLES)


class AcceptInviteIn(BaseModel):
    username: str = Field(min_length=2, max_length=80)
    password: str = Field(min_length=6, max_length=200)
    display_name: str = ""


class ModuleIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    description: str = ""
    owner: str = "You"


class MilestoneIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    due: str = ""
    status: str = "Planned"

    @field_validator("status")
    @classmethod
    def _status(cls, v: str) -> str:
        return check_enum(v, {"Planned", "Active", "Done"})


class CommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=5000)
    author: str = "You"


class AttachmentIn(BaseModel):
    name: str = Field(min_length=1, max_length=300)
    content: str = ""
    url: str = ""


class DependencyIn(BaseModel):
    depends_on_id: int = Field(gt=0)


class AnnouncementIn(BaseModel):
    title: str = Field(min_length=2, max_length=300)
    body: str = ""
    author: str = "You"


class TemplateIn(BaseModel):
    template: str = "Blank"

    @field_validator("template")
    @classmethod
    def _template(cls, v: str) -> str:
        return check_enum(v, PROJECT_TEMPLATES)


# ---------------- Auth & users ----------------
@app.post("/api/auth/register")
@limiter.limit("10/minute")
def register(request: Request, data: RegisterIn, db: Session = Depends(get_db)):
    if db.query(User).filter_by(username=data.username).first() or db.query(User).filter_by(email=data.email).first():
        raise HTTPException(409, "Username or email already registered")
    user = User(username=data.username, email=data.email, display_name=data.display_name or data.username,
                password_hash=hash_password(data.password), role=data.role, created=now_str())
    db.add(user); db.flush()
    token = issue_token(user.id)
    log_activity(db, f"User registered: {user.username} ({user.role})", "Team")
    db.commit(); db.refresh(user)
    return {"token": token, "user": UserOut.model_validate(user)}


@app.post("/api/auth/login")
@limiter.limit("10/minute")
def login(request: Request, data: LoginIn, db: Session = Depends(get_db)):
    user = db.query(User).filter_by(username=data.username).first()
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(401, "Invalid username or password")
    token = issue_token(user.id)
    return {"token": token, "user": UserOut.model_validate(user)}


# ---------------- Email OTP login (Google/Gmail only) ----------------
class GoogleLoginIn(BaseModel):
    id_token: str = Field(min_length=10, max_length=4000)


class OtpRequestIn(BaseModel):
    email: str = Field(min_length=3, max_length=240)


class OtpVerifyIn(BaseModel):
    email: str = Field(min_length=3, max_length=240)
    code: str = Field(min_length=6, max_length=6)


def _otp_hash(email: str, code: str) -> str:
    return hashlib.sha256(f"{email.strip().lower()}:{code.strip()}".encode("utf-8")).hexdigest()


def _otp_expiry_iso() -> str:
    return (datetime.utcnow() + timedelta(minutes=10)).isoformat() + "Z"


@app.post("/api/auth/otp/request")
@limiter.limit("5/minute")
def otp_request(request: Request, data: OtpRequestIn, db: Session = Depends(get_db)):
    email = data.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(422, "Enter a valid email address")
    cfg = mail_configured()
    if not cfg.get("preferred"):
        raise HTTPException(503, "Email sending is not configured on the server (on Render set BREVO_API_KEY; locally set SMTP_USER/SMTP_PASS in backend/.env).")
    # Invalidate older unused codes for this email/purpose.
    now_iso = datetime.utcnow().isoformat() + "Z"
    db.query(EmailCode).filter_by(email=email, purpose="login", used_at="").update({EmailCode.used_at: now_iso})
    code = f"{secrets.randbelow(1_000_000):06d}"
    row = EmailCode(email=email, code_hash=_otp_hash(email, code), purpose="login", attempts=0,
                    expires_at=_otp_expiry_iso(), used_at="", created=now_str())
    db.add(row)
    db.commit()
    try:
        via = send_otp_email(email, code)
    except Exception as e:
        log.warning("OTP send failed to %s: %s", email, e)
        raise HTTPException(502, f"Could not send the email ({e}). Check SMTP settings in backend/.env.")
    log.info("OTP issued to %s via %s", email, via.get("via"))
    return {"ok": True, "message": "Code sent. Check your inbox (expires in 10 minutes).", "via": via.get("via")}


@app.post("/api/auth/otp/verify")
@limiter.limit("10/minute")
def otp_verify(request: Request, data: OtpVerifyIn, db: Session = Depends(get_db)):
    email = data.email.strip().lower()
    row = (
        db.query(EmailCode)
        .filter_by(email=email, purpose="login", used_at="")
        .order_by(EmailCode.id.desc())
        .first()
    )
    if not row:
        raise HTTPException(400, "No active code for this email. Request a new code.")
    if datetime.utcnow().isoformat() + "Z" > row.expires_at:
        raise HTTPException(400, "Code expired. Request a new code.")
    if row.attempts >= 5:
        raise HTTPException(429, "Too many wrong attempts. Request a new code.")
    if not secrets.compare_digest(row.code_hash, _otp_hash(email, data.code)):
        row.attempts += 1
        db.commit()
        raise HTTPException(401, "Incorrect code. Try again.")
    row.used_at = datetime.utcnow().isoformat() + "Z"
    user = db.query(User).filter_by(email=email).first()
    created_now = False
    if user is None:
        base = email.split("@")[0] or "user"
        username = base
        suffix = 1
        while db.query(User).filter_by(username=username).first():
            suffix += 1
            username = f"{base}{suffix}"
        user = User(username=username, email=email, display_name=username,
                    password_hash="", role="developer", created=now_str())
        db.add(user); db.flush()
        created_now = True
    token = issue_token(user.id)
    log_activity(db, f"OTP login: {user.username}" + (" (account created)" if created_now else ""), "Team")
    db.commit(); db.refresh(user)
    return {"token": token, "user": UserOut.model_validate(user), "created_account": created_now}


@app.post("/api/auth/google")
@limiter.limit("10/minute")
def google_login(request: Request, data: GoogleLoginIn, db: Session = Depends(get_db)):
    try:
        profile = verify_google_id_token(data.id_token)
    except ValueError as e:
        raise HTTPException(401, str(e))
    email = profile["email"]
    user = db.query(User).filter_by(email=email).first()
    created_now = False
    if user is None:
        base = email.split("@")[0] or "user"
        username = base
        suffix = 1
        while db.query(User).filter_by(username=username).first():
            suffix += 1
            username = f"{base}{suffix}"
        display = (profile.get("name") or username).strip()[:160]
        user = User(username=username, email=email, display_name=display, password_hash="", role="developer", created=now_str())
        db.add(user); db.flush()
        created_now = True
    token = issue_token(user.id)
    log_activity(db, f"Google login: {user.username}" + (" (account created)" if created_now else ""), "Team")
    db.commit(); db.refresh(user)
    return {"token": token, "user": UserOut.model_validate(user), "created_account": created_now}


@app.get("/api/auth/google/status")
def google_status():
    return google_configured()

@app.get("/api/auth/mail-status")
def mail_status():
    cfg = mail_configured()
    # Privacy: booleans only — never expose sender addresses or credentials.
    return {
        "smtp_configured": cfg["smtp"],
        "relay_configured": cfg.get("relay", False),
        "brevo_configured": cfg.get("brevo", False),
        "resend_configured": cfg.get("resend", False),
        "preferred": cfg.get("preferred"),
    }

@app.post("/api/auth/logout")
def logout(authorization: str | None = Header(default=None)):
    if authorization and authorization.lower().startswith("bearer "):
        revoke_token(authorization.split(" ", 1)[1].strip())
    return {"ok": True}


@app.get("/api/auth/me")
def me(user=Depends(current_user)):
    if user is None:
        raise HTTPException(401, "Not authenticated")
    return UserOut.model_validate(user)


@app.get("/api/users")
def list_users(db: Session = Depends(get_db)):
    return [UserOut.model_validate(u) for u in db.query(User).order_by(User.id).all()]


@app.get("/api/users/{user_id}")
def get_user(user_id: int, db: Session = Depends(get_db)):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    return UserOut.model_validate(user)


@app.patch("/api/users/{user_id}")
def patch_user(user_id: int, data: RegisterIn, db: Session = Depends(get_db), _admin=Depends(require_admin)):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    user.display_name = data.display_name or user.display_name
    user.role = data.role
    db.commit(); db.refresh(user)
    return user


@app.delete("/api/users/{user_id}")
def delete_user(user_id: int, db: Session = Depends(get_db), _admin=Depends(require_admin)):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    db.query(ProjectMember).filter_by(user_id=user_id).delete()
    db.delete(user); db.commit()
    return {"deleted": user_id}


# ---------------- Project members, invitations, health ----------------
@app.get("/api/projects/{project_id}/members")
def list_members(project_id: int, db: Session = Depends(get_db)):
    return db.query(ProjectMember).filter_by(project_id=project_id).all()


@app.post("/api/projects/{project_id}/members")
def add_member(project_id: int, data: MemberIn, db: Session = Depends(get_db)):
    if not db.get(Project, project_id):
        raise HTTPException(404, "Project not found")
    if not db.get(User, data.user_id):
        raise HTTPException(404, "User not found")
    existing = db.query(ProjectMember).filter_by(project_id=project_id, user_id=data.user_id).first()
    if existing:
        existing.role = data.role
        db.commit(); db.refresh(existing)
        return existing
    member = ProjectMember(project_id=project_id, user_id=data.user_id, role=data.role)
    db.add(member)
    log_activity(db, f"Member added to project {project_id}: user {data.user_id} ({data.role})", "Team")
    db.commit(); db.refresh(member)
    return member


@app.delete("/api/projects/{project_id}/members/{member_id}")
def remove_member(project_id: int, member_id: int, db: Session = Depends(get_db)):
    member = db.get(ProjectMember, member_id)
    if not member or member.project_id != project_id:
        raise HTTPException(404, "Member not found")
    db.delete(member); db.commit()
    return {"deleted": member_id}


@app.post("/api/invitations")
def create_invitation(data: InviteIn, db: Session = Depends(get_db)):
    token = secrets.token_urlsafe(24)
    inv = Invitation(email=data.email, project_id=data.project_id, role=data.role, token=token,
                     status="pending", invited_by="You", created=now_str())
    db.add(inv)
    log_activity(db, f"Invitation created for {data.email} ({data.role})", "Team")
    notify(db, f"Invitation sent to {data.email}", data.role, "Team")
    db.commit(); db.refresh(inv)
    return inv


@app.get("/api/invitations")
def list_invitations(db: Session = Depends(get_db)):
    return db.query(Invitation).order_by(Invitation.id.desc()).all()


@app.post("/api/invitations/{token}/accept")
def accept_invitation(token: str, data: AcceptInviteIn, db: Session = Depends(get_db)):
    inv = db.query(Invitation).filter_by(token=token).first()
    if not inv or inv.status != "pending":
        raise HTTPException(404, "Invitation not found or already used")
    if db.query(User).filter_by(username=data.username).first():
        raise HTTPException(409, "Username already registered")
    user = User(username=data.username, email=inv.email, display_name=data.display_name or data.username,
                password_hash=hash_password(data.password), role=inv.role, created=now_str())
    db.add(user); db.flush()
    if inv.project_id:
        db.add(ProjectMember(project_id=inv.project_id, user_id=user.id, role=inv.role))
    inv.status = "accepted"
    auth_token = issue_token(user.id)
    log_activity(db, f"Invitation accepted: {user.username} joined ({inv.role})", "Team")
    db.commit(); db.refresh(user)
    return {"token": auth_token, "user": UserOut.model_validate(user)}


@app.post("/api/invitations/{inv_id}/revoke")
def revoke_invitation(inv_id: int, db: Session = Depends(get_db)):
    inv = db.get(Invitation, inv_id)
    if not inv:
        raise HTTPException(404, "Invitation not found")
    inv.status = "revoked"
    db.commit(); db.refresh(inv)
    return inv


@app.get("/api/projects/{project_id}/health")
def get_health(project_id: int, db: Session = Depends(get_db)):
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    return {"project_id": project_id, **project_health(db, project)}


@app.post("/api/projects/{project_id}/duplicate")
def duplicate_project(project_id: int, data: TemplateIn, db: Session = Depends(get_db)):
    src = db.get(Project, project_id)
    if not src:
        raise HTTPException(404, "Project not found")
    stamp = secrets.token_hex(2).upper()
    code = f"{src.code}-C{stamp}"[:40]
    while db.query(Project).filter_by(code=code).first():
        code = f"{src.code}-C{secrets.token_hex(2).upper()}"[:40]
    copy = Project(code=code, name=f"{src.name} (copy)", description=src.description,
                   status="Planning", progress=0, archived=0, template=data.template, owner=src.owner)
    db.add(copy); db.flush()
    for mod in db.query(Module).filter_by(project_id=src.id).all():
        db.add(Module(project_id=copy.id, name=mod.name, description=mod.description, owner=mod.owner))
    for ms in db.query(Milestone).filter_by(project_id=src.id).all():
        db.add(Milestone(project_id=copy.id, name=ms.name, due=ms.due, status="Planned"))
    for task in db.query(Task).filter_by(project_id=src.id).all():
        db.add(Task(code=f"{task.code}-C{stamp}"[:40], title=task.title, description=task.description,
                    status="Todo", priority=task.priority, assignee=task.assignee, due=task.due,
                    project_id=copy.id, start_date=task.start_date))
    log_activity(db, f"Project duplicated: {src.code} -> {code}", "Project")
    db.commit(); db.refresh(copy)
    return copy


@app.post("/api/projects/{project_id}/archive")
def archive_project(project_id: int, db: Session = Depends(get_db)):
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    project.archived = 0 if project.archived else 1
    log_activity(db, f"Project {'unarchived' if not project.archived else 'archived'}: {project.code}", "Project")
    db.commit(); db.refresh(project)
    return project


# ---------------- Modules & milestones ----------------
@app.get("/api/projects/{project_id}/modules")
def list_modules(project_id: int, db: Session = Depends(get_db)):
    return db.query(Module).filter_by(project_id=project_id).order_by(Module.id).all()


@app.post("/api/projects/{project_id}/modules")
def create_module(project_id: int, data: ModuleIn, db: Session = Depends(get_db)):
    if not db.get(Project, project_id):
        raise HTTPException(404, "Project not found")
    item = Module(project_id=project_id, **data.model_dump())
    db.add(item); db.flush()
    log_activity(db, f"Module created in project {project_id}: {item.name}", "Project")
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/modules/{module_id}")
def delete_module(module_id: int, db: Session = Depends(get_db)):
    item = db.get(Module, module_id)
    if not item:
        raise HTTPException(404, "Module not found")
    db.query(Task).filter_by(module_id=module_id).update({Task.module_id: None})
    db.delete(item); db.commit()
    return {"deleted": module_id}


@app.get("/api/projects/{project_id}/milestones")
def list_milestones(project_id: int, db: Session = Depends(get_db)):
    return db.query(Milestone).filter_by(project_id=project_id).order_by(Milestone.id).all()


@app.post("/api/projects/{project_id}/milestones")
def create_milestone(project_id: int, data: MilestoneIn, db: Session = Depends(get_db)):
    if not db.get(Project, project_id):
        raise HTTPException(404, "Project not found")
    item = Milestone(project_id=project_id, **data.model_dump())
    db.add(item); db.flush()
    log_activity(db, f"Milestone created in project {project_id}: {item.name}", "Project")
    db.commit(); db.refresh(item)
    return item


@app.patch("/api/milestones/{milestone_id}")
def patch_milestone(milestone_id: int, data: MilestoneIn, db: Session = Depends(get_db)):
    item = db.get(Milestone, milestone_id)
    if not item:
        raise HTTPException(404, "Milestone not found")
    item.name = data.name; item.due = data.due; item.status = data.status
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/milestones/{milestone_id}")
def delete_milestone(milestone_id: int, db: Session = Depends(get_db)):
    item = db.get(Milestone, milestone_id)
    if not item:
        raise HTTPException(404, "Milestone not found")
    db.query(Task).filter_by(milestone_id=milestone_id).update({Task.milestone_id: None})
    db.delete(item); db.commit()
    return {"deleted": milestone_id}


# ---------------- Task collaboration ----------------
@app.get("/api/tasks/{task_id}/comments")
def list_comments(task_id: int, db: Session = Depends(get_db)):
    return db.query(TaskComment).filter_by(task_id=task_id).order_by(TaskComment.id).all()


@app.post("/api/tasks/{task_id}/comments")
def create_comment(task_id: int, data: CommentIn, db: Session = Depends(get_db)):
    if not db.get(Task, task_id):
        raise HTTPException(404, "Task not found")
    item = TaskComment(task_id=task_id, author=data.author, body=data.body, created=now_str())
    db.add(item); db.flush()
    log_activity(db, f"Comment on task {task_id} by {data.author}", "Task")
    notify(db, f"New comment on task {task_id}", data.body[:120], "Task")
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/comments/{comment_id}")
def delete_comment(comment_id: int, db: Session = Depends(get_db)):
    item = db.get(TaskComment, comment_id)
    if not item:
        raise HTTPException(404, "Comment not found")
    db.delete(item); db.commit()
    return {"deleted": comment_id}


@app.get("/api/tasks/{task_id}/attachments")
def list_attachments(task_id: int, db: Session = Depends(get_db)):
    items = db.query(TaskAttachment).filter_by(task_id=task_id).order_by(TaskAttachment.id.desc()).all()
    return [{"id": a.id, "task_id": a.task_id, "name": a.name, "url": a.url, "size": a.size, "created": a.created,
             "content_preview": a.content[:200]} for a in items]


@app.post("/api/tasks/{task_id}/attachments")
def create_attachment(task_id: int, data: AttachmentIn, db: Session = Depends(get_db)):
    if not db.get(Task, task_id):
        raise HTTPException(404, "Task not found")
    content = data.content or ""
    if len(content) > 200_000:
        raise HTTPException(413, "Attachment content too large (max 200KB text)")
    item = TaskAttachment(task_id=task_id, name=data.name, content=content, url=data.url,
                          size=len(content.encode("utf-8")), created=now_str())
    db.add(item); db.flush()
    log_activity(db, f"Attachment added to task {task_id}: {item.name}", "Task")
    db.commit(); db.refresh(item)
    return {"id": item.id, "task_id": item.task_id, "name": item.name, "url": item.url, "size": item.size, "created": item.created}


@app.delete("/api/attachments/{attachment_id}")
def delete_attachment(attachment_id: int, db: Session = Depends(get_db)):
    item = db.get(TaskAttachment, attachment_id)
    if not item:
        raise HTTPException(404, "Attachment not found")
    db.delete(item); db.commit()
    return {"deleted": attachment_id}


@app.get("/api/tasks/{task_id}/dependencies")
def list_dependencies(task_id: int, db: Session = Depends(get_db)):
    if not db.get(Task, task_id):
        raise HTTPException(404, "Task not found")
    deps = db.query(TaskDependency).filter_by(task_id=task_id).all()
    blocked = []
    for d in deps:
        other = db.get(Task, d.depends_on_id)
        if other:
            blocked.append({"id": d.id, "depends_on_id": d.depends_on_id, "code": other.code, "title": other.title, "status": other.status})
    return blocked


@app.post("/api/tasks/{task_id}/dependencies")
def create_dependency(task_id: int, data: DependencyIn, db: Session = Depends(get_db)):
    task = db.get(Task, task_id)
    other = db.get(Task, data.depends_on_id)
    if not task or not other:
        raise HTTPException(404, "Task not found")
    if task_id == data.depends_on_id:
        raise HTTPException(400, "A task cannot depend on itself")
    existing = db.query(TaskDependency).filter_by(task_id=task_id, depends_on_id=data.depends_on_id).first()
    if existing:
        return existing
    item = TaskDependency(task_id=task_id, depends_on_id=data.depends_on_id)
    db.add(item); db.flush()
    log_activity(db, f"Dependency: {task.code} depends on {other.code}", "Task")
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/dependencies/{dep_id}")
def delete_dependency(dep_id: int, db: Session = Depends(get_db)):
    item = db.get(TaskDependency, dep_id)
    if not item:
        raise HTTPException(404, "Dependency not found")
    db.delete(item); db.commit()
    return {"deleted": dep_id}


# ---------------- Announcements & contributions ----------------
@app.get("/api/announcements")
def list_announcements(db: Session = Depends(get_db)):
    return db.query(Announcement).order_by(Announcement.id.desc()).all()


@app.post("/api/announcements")
def create_announcement(data: AnnouncementIn, db: Session = Depends(get_db)):
    item = Announcement(title=data.title, body=data.body, author=data.author, created=now_str())
    db.add(item); db.flush()
    log_activity(db, f"Announcement: {item.title}", "Team")
    notify(db, f"Announcement: {item.title}", item.body[:120], "Team")
    db.commit(); db.refresh(item)
    return item


@app.get("/api/users/{user_id}/contributions")
def contributions(user_id: int, db: Session = Depends(get_db)):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    label = user.display_name or user.username
    return {
        "user": UserOut.model_validate(user),
        "tasks_assigned": db.query(Task).filter_by(assignee=label).count(),
        "tasks_done": db.query(Task).filter_by(assignee=label, status="Done").count(),
        "comments": db.query(TaskComment).filter_by(author=label).count(),
        "issues_assigned": db.query(Issue).filter_by(assignee=label).count(),
        "projects_owned": db.query(Project).filter_by(owner=label).count(),
        "memberships": db.query(ProjectMember).filter_by(user_id=user_id).count(),
    }

# ---------------- Health ----------------
@app.get("/api/health")
@limiter.limit("120/minute")
def health_api(request: Request):
    return {"status": "ok", "service": "md1106-workspace-api"}




@app.get("/health")
def health():
    return {"status": "ok", "service": "md1106-workspace-api"}




# ---------------- Floating AI assistant (Groq-first) ----------------
class AiChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=12000)
    conversation_id: str | None = Field(default=None, max_length=80)
    page: str = Field(default="", max_length=200)


class AiHistoryIn(BaseModel):
    conversation_id: str = Field(min_length=1, max_length=80)


def _get_or_create_conversation(db: Session, user, conv_key: str) -> AiConversation:
    conv = db.query(AiConversation).filter_by(conv_key=conv_key, user_id=user.id).first()
    if conv is None:
        conv = AiConversation(conv_key=conv_key, user_id=user.id, title="New conversation", created=now_str(), updated=now_str())
        db.add(conv); db.flush()
    return conv


@app.get("/api/ai/status")
def ai_status_endpoint(user=Depends(current_user)):
    _status = _ai_status_impl

    st = _status()
    return {**st, "authenticated": user is not None}


@app.post("/api/ai/ping")
@limiter.limit("10/minute")
def ai_ping_endpoint(request: Request, user=Depends(current_user)):
    if user is None:
        raise HTTPException(401, "Sign in to use the AI assistant.")
    _ping = _ai_ping_impl

    return _ping()


@app.post("/api/ai/chat")
@limiter.limit("20/minute")
def ai_chat_endpoint(request: Request, data: AiChatIn, db: Session = Depends(get_db), user=Depends(current_user)):
    if user is None:
        raise HTTPException(401, "Sign in to use the AI assistant.")
    _chat = _ai_chat_impl
    _new_id = _ai_new_id

    conv_key = (data.conversation_id or "").strip() or _new_id()
    conv = _get_or_create_conversation(db, user, conv_key)
    db.add(AiMessage(conversation_id=conv.id, role="user", content=data.message, created=now_str()))
    db.commit()
    history = (
        db.query(AiMessage)
        .filter_by(conversation_id=conv.id)
        .order_by(AiMessage.id.desc())
        .limit(12)
        .all()
    )
    history.reverse()
    system = (
        "You are the NEXORA built-in assistant. Help the signed-in user "
        "across projects, tasks, code, Git, databases, API testing, Docker and DevOps. "
        "Be concise and practical. Current page: " + (data.page or "workspace") + "."
    )
    messages = [{"role": "system", "content": system}] + [
        {"role": m.role, "content": m.content} for m in history
    ]
    try:
        out = _chat(messages)
    except ValueError as e:
        raise HTTPException(422, str(e))
    except RuntimeError as e:
        raise HTTPException(502, str(e))
    reply = AiMessage(conversation_id=conv.id, role="assistant", content=out["content"],
                      provider=out["provider"], model=out["model"], created=now_str())
    db.add(reply)
    if conv.title == "New conversation":
        conv.title = data.message.strip().split("\n")[0][:80] or "New conversation"
    conv.updated = now_str()
    db.commit()
    return {
        "conversation_id": conv_key,
        "provider": out["provider"],
        "model": out["model"],
        "content": out["content"],
    }


@app.post("/api/ai/history")
def ai_history_endpoint(data: AiHistoryIn, db: Session = Depends(get_db), user=Depends(current_user)):
    if user is None:
        raise HTTPException(401, "Sign in to use the AI assistant.")
    conv = db.query(AiConversation).filter_by(conv_key=data.conversation_id, user_id=user.id).first()
    if conv is None:
        return {"conversation_id": data.conversation_id, "messages": []}
    rows = db.query(AiMessage).filter_by(conversation_id=conv.id).order_by(AiMessage.id).all()
    return {
        "conversation_id": conv.conv_key,
        "title": conv.title,
        "messages": [{"role": r.role, "content": r.content, "created": r.created} for r in rows],
    }


@app.get("/api/ai/conversations")
def ai_conversations_endpoint(db: Session = Depends(get_db), user=Depends(current_user)):
    if user is None:
        raise HTTPException(401, "Sign in to use the AI assistant.")
    rows = (
        db.query(AiConversation)
        .filter_by(user_id=user.id)
        .order_by(AiConversation.updated.desc())
        .limit(20)
        .all()
    )
    return [{"conversation_id": r.conv_key, "title": r.title, "updated": r.updated} for r in rows]


# ---------------- Static frontend (single-service deploy) ----------------
# IMPORTANT: this block is registered at the END of main.py (appended at the
# bottom) so every /api/* route keeps priority. When the built frontend is
# present (Render Docker image), "/" and SPA routes serve it; otherwise "/"
# shows friendly JSON info. See the registration at the end of this file.
from pathlib import Path as _Path

from fastapi.responses import FileResponse as _FileResponse

_FRONTEND_DIST = _Path(os.getenv("FRONTEND_DIST", "")).resolve() if os.getenv("FRONTEND_DIST") else _Path(__file__).resolve().parents[2] / "frontend" / "dist"
_INDEX_HTML = _FRONTEND_DIST / "index.html"
_HAS_FRONTEND = _INDEX_HTML.is_file()


def _wants_html(request: Request) -> bool:
    accept = (request.headers.get("accept") or "").lower()
    return "text/html" in accept


def _root_payload() -> dict:
    return {
        "service": "NEXORA API",
        "tagline": "One Workspace. Every Project. Unlimited Possibilities.",
        "status": "ok",
        "health": "/api/health",
        "projects": "/api/projects",
        "tasks": "/api/tasks",
        "frontend": "built-in (open this URL in a browser)" if _HAS_FRONTEND else "not built into this service",
    }

# ---------------- Projects ----------------
@app.get("/api/projects")
def list_projects(db: Session = Depends(get_db)):
    return db.query(Project).order_by(Project.id.desc()).all()


@app.get("/api/projects/{project_id}")
def get_project(project_id: int, db: Session = Depends(get_db)):
    item = db.get(Project, project_id)
    if not item:
        raise HTTPException(404, "Project not found")
    return item


@app.post("/api/projects")
def create_project(data: ProjectIn, db: Session = Depends(get_db)):
    if db.query(Project).filter_by(code=data.code).first():
        raise HTTPException(409, "Project code already exists")
    item = Project(**data.model_dump())
    db.add(item); db.flush()
    log_activity(db, f"Project created: {item.code} — {item.name}", "Project")
    notify(db, f"Project created: {item.name}", item.code, "Project")
    db.commit(); db.refresh(item)
    return item


@app.patch("/api/projects/{project_id}")
def patch_project(project_id: int, data: ProjectPatch, db: Session = Depends(get_db)):
    item = db.get(Project, project_id)
    if not item:
        raise HTTPException(404, "Project not found")
    updates = data.model_dump(exclude_unset=True)
    if "code" in updates and updates["code"] != item.code:
        if db.query(Project).filter_by(code=updates["code"]).first():
            raise HTTPException(409, "Project code already exists")
    for k, v in updates.items():
        setattr(item, k, v)
    log_activity(db, f"Project updated: {item.code} — {item.name}", "Project")
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/projects/{project_id}")
def delete_project(project_id: int, db: Session = Depends(get_db)):
    item = db.get(Project, project_id)
    if not item:
        raise HTTPException(404, "Project not found")
    _task_ids = db.query(Task.id).filter_by(project_id=project_id)
    db.query(TaskComment).filter(TaskComment.task_id.in_(_task_ids)).delete(synchronize_session=False)
    db.query(TaskAttachment).filter(TaskAttachment.task_id.in_(_task_ids)).delete(synchronize_session=False)
    db.query(TaskDependency).filter(TaskDependency.task_id.in_(_task_ids)).delete(synchronize_session=False)
    db.query(Subtask).filter(Subtask.task_id.in_(_task_ids)).delete(synchronize_session=False)
    db.query(Task).filter_by(project_id=project_id).delete(synchronize_session=False)
    db.query(Module).filter_by(project_id=project_id).delete(synchronize_session=False)
    db.query(Milestone).filter_by(project_id=project_id).delete(synchronize_session=False)
    db.query(ProjectMember).filter_by(project_id=project_id).delete(synchronize_session=False)
    db.query(Invitation).filter_by(project_id=project_id).update({Invitation.project_id: None})
    db.query(Doc).filter_by(project_id=project_id).update({Doc.project_id: None})
    db.delete(item)
    log_activity(db, f"Project deleted: {item.code}", "Project")
    db.commit()
    return {"deleted": project_id}


# ---------------- Tasks & subtasks ----------------
@app.get("/api/tasks")
def list_tasks(project_id: int | None = None, db: Session = Depends(get_db)):
    q = db.query(Task)
    if project_id is not None:
        q = q.filter_by(project_id=project_id)
    return q.order_by(Task.id.desc()).all()


@app.get("/api/tasks/{task_id}")
def get_task(task_id: int, db: Session = Depends(get_db)):
    item = db.get(Task, task_id)
    if not item:
        raise HTTPException(404, "Task not found")
    return item


@app.post("/api/tasks")
def create_task(data: TaskIn, db: Session = Depends(get_db)):
    if db.query(Task).filter_by(code=data.code).first():
        raise HTTPException(409, "Task code already exists")
    item = Task(**data.model_dump())
    db.add(item); db.flush()
    log_activity(db, f"Task created: {item.code} — {item.title}", "Task")
    notify(db, f"Task created: {item.title}", item.code, "Task")
    db.commit(); db.refresh(item)
    return item


@app.patch("/api/tasks/{task_id}")
def patch_task(task_id: int, data: TaskPatch, db: Session = Depends(get_db)):
    item = db.get(Task, task_id)
    if not item:
        raise HTTPException(404, "Task not found")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(item, k, v)
    log_activity(db, f"Task updated: {item.code} — {item.title} ({item.status})", "Task")
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/tasks/{task_id}")
def delete_task(task_id: int, db: Session = Depends(get_db)):
    item = db.get(Task, task_id)
    if not item:
        raise HTTPException(404, "Task not found")
    db.query(TaskComment).filter_by(task_id=task_id).delete(synchronize_session=False)
    db.query(TaskAttachment).filter_by(task_id=task_id).delete(synchronize_session=False)
    db.query(TaskDependency).filter((TaskDependency.task_id == task_id) | (TaskDependency.depends_on_id == task_id)).delete(synchronize_session=False)
    db.query(Subtask).filter_by(task_id=task_id).delete(synchronize_session=False)
    db.query(Task).filter_by(parent_id=task_id).update({Task.parent_id: None})
    db.delete(item)
    log_activity(db, f"Task deleted: {item.code}", "Task")
    db.commit()
    return {"deleted": task_id}


@app.get("/api/tasks/{task_id}/subtasks")
def list_subtasks(task_id: int, db: Session = Depends(get_db)):
    if not db.get(Task, task_id):
        raise HTTPException(404, "Task not found")
    return db.query(Subtask).filter_by(task_id=task_id).order_by(Subtask.id).all()


@app.post("/api/tasks/{task_id}/subtasks")
def create_subtask(task_id: int, data: SubtaskIn, db: Session = Depends(get_db)):
    if not db.get(Task, task_id):
        raise HTTPException(404, "Task not found")
    item = Subtask(title=data.title, done=1 if data.done else 0, task_id=task_id)
    db.add(item); db.commit(); db.refresh(item)
    return item


@app.patch("/api/subtasks/{subtask_id}")
def patch_subtask(subtask_id: int, data: SubtaskIn, db: Session = Depends(get_db)):
    item = db.get(Subtask, subtask_id)
    if not item:
        raise HTTPException(404, "Subtask not found")
    item.title = data.title
    item.done = 1 if data.done else 0
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/subtasks/{subtask_id}")
def delete_subtask(subtask_id: int, db: Session = Depends(get_db)):
    item = db.get(Subtask, subtask_id)
    if not item:
        raise HTTPException(404, "Subtask not found")
    db.delete(item); db.commit()
    return {"deleted": subtask_id}


# ---------------- Branches ----------------
@app.get("/api/branches")
def list_branches(db: Session = Depends(get_db)):
    return db.query(Branch).order_by(Branch.is_default.desc(), Branch.name).all()


@app.post("/api/branches")
def create_branch(data: BranchIn, db: Session = Depends(get_db)):
    if db.query(Branch).filter_by(name=data.name).first():
        raise HTTPException(409, "Branch already exists")
    item = Branch(**data.model_dump(), is_default=0)
    db.add(item); db.flush()
    log_activity(db, f"Branch created: {item.name} (from {item.from_branch})", "Git")
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/branches/{branch_id}")
def delete_branch(branch_id: int, db: Session = Depends(get_db)):
    item = db.get(Branch, branch_id)
    if not item:
        raise HTTPException(404, "Branch not found")
    if item.is_default:
        raise HTTPException(400, "Cannot delete the default branch")
    db.delete(item)
    log_activity(db, f"Branch deleted: {item.name}", "Git")
    db.commit()
    return {"deleted": branch_id}


# ---------------- Pull requests ----------------
@app.get("/api/pull-requests")
def list_prs(db: Session = Depends(get_db)):
    return db.query(PullRequest).order_by(PullRequest.number.desc()).all()


@app.post("/api/pull-requests")
def create_pr(data: PullRequestIn, db: Session = Depends(get_db)):
    last = db.query(PullRequest).order_by(PullRequest.number.desc()).first()
    number = (last.number + 1) if last else 1
    item = PullRequest(number=number, **data.model_dump())
    db.add(item); db.flush()
    log_activity(db, f"Pull request #{number} opened: {item.title}", "Git")
    notify(db, f"PR #{number} opened", item.title, "Git")
    db.commit(); db.refresh(item)
    return item


@app.patch("/api/pull-requests/{pr_id}")
def patch_pr(pr_id: int, data: PullRequestPatch, db: Session = Depends(get_db)):
    item = db.get(PullRequest, pr_id)
    if not item:
        raise HTTPException(404, "Pull request not found")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(item, k, v)
    log_activity(db, f"Pull request #{item.number} updated: {item.status}", "Git")
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/pull-requests/{pr_id}")
def delete_pr(pr_id: int, db: Session = Depends(get_db)):
    item = db.get(PullRequest, pr_id)
    if not item:
        raise HTTPException(404, "Pull request not found")
    number = item.number
    db.delete(item)
    log_activity(db, f"Pull request #{number} deleted", "Git")
    db.commit()
    return {"deleted": pr_id}


# ---------------- Issues ----------------
@app.get("/api/issues")
def list_issues(db: Session = Depends(get_db)):
    return db.query(Issue).order_by(Issue.id.desc()).all()


@app.post("/api/issues")
def create_issue(data: IssueIn, db: Session = Depends(get_db)):
    if db.query(Issue).filter_by(code=data.code).first():
        raise HTTPException(409, "Issue code already exists")
    item = Issue(**data.model_dump())
    db.add(item); db.flush()
    log_activity(db, f"Issue created: {item.code} — {item.title}", "Issue")
    notify(db, f"{item.kind} reported: {item.title}", item.code, "Issue")
    db.commit(); db.refresh(item)
    return item


@app.patch("/api/issues/{issue_id}")
def patch_issue(issue_id: int, data: IssuePatch, db: Session = Depends(get_db)):
    item = db.get(Issue, issue_id)
    if not item:
        raise HTTPException(404, "Issue not found")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(item, k, v)
    log_activity(db, f"Issue updated: {item.code} ({item.status})", "Issue")
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/issues/{issue_id}")
def delete_issue(issue_id: int, db: Session = Depends(get_db)):
    item = db.get(Issue, issue_id)
    if not item:
        raise HTTPException(404, "Issue not found")
    db.delete(item)
    log_activity(db, f"Issue deleted: {item.code}", "Issue")
    db.commit()
    return {"deleted": issue_id}


# ---------------- Docs ----------------
@app.get("/api/docs")
def list_docs(db: Session = Depends(get_db)):
    return db.query(Doc).order_by(Doc.id.desc()).all()


@app.post("/api/docs")
def create_doc(data: DocIn, db: Session = Depends(get_db)):
    item = Doc(**data.model_dump(), updated=now_str())
    db.add(item); db.flush()
    log_activity(db, f"Document created: {item.title}", "Docs")
    db.commit(); db.refresh(item)
    return item


@app.patch("/api/docs/{doc_id}")
def patch_doc(doc_id: int, data: DocIn, db: Session = Depends(get_db)):
    item = db.get(Doc, doc_id)
    if not item:
        raise HTTPException(404, "Document not found")
    item.title = data.title
    item.category = data.category
    item.content = data.content
    item.updated = now_str()
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/docs/{doc_id}")
def delete_doc(doc_id: int, db: Session = Depends(get_db)):
    item = db.get(Doc, doc_id)
    if not item:
        raise HTTPException(404, "Document not found")
    db.delete(item); db.commit()
    return {"deleted": doc_id}


# ---------------- Discussions ----------------
@app.get("/api/discussions")
def list_discussions(db: Session = Depends(get_db)):
    return db.query(Discussion).order_by(Discussion.pinned.desc(), Discussion.id.desc()).all()


@app.post("/api/discussions")
def create_discussion(data: DiscussionIn, db: Session = Depends(get_db)):
    item = Discussion(title=data.title, body=data.body, author=data.author,
                      replies=0, pinned=1 if data.pinned else 0)
    db.add(item); db.flush()
    log_activity(db, f"Discussion started: {item.title}", "Discussion")
    db.commit(); db.refresh(item)
    return item


@app.post("/api/discussions/{disc_id}/reply")
def reply_discussion(disc_id: int, db: Session = Depends(get_db)):
    item = db.get(Discussion, disc_id)
    if not item:
        raise HTTPException(404, "Discussion not found")
    item.replies += 1
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/discussions/{disc_id}")
def delete_discussion(disc_id: int, db: Session = Depends(get_db)):
    item = db.get(Discussion, disc_id)
    if not item:
        raise HTTPException(404, "Discussion not found")
    db.delete(item); db.commit()
    return {"deleted": disc_id}


# ---------------- Notifications & activity ----------------
@app.get("/api/notifications")
def list_notifications(db: Session = Depends(get_db)):
    return db.query(Notification).order_by(Notification.id.desc()).limit(50).all()


@app.post("/api/notifications/read-all")
def read_all_notifications(db: Session = Depends(get_db)):
    db.query(Notification).update({Notification.is_read: 1})
    db.commit()
    return {"ok": True}


@app.post("/api/notifications/{notif_id}/read")
def read_notification(notif_id: int, db: Session = Depends(get_db)):
    item = db.get(Notification, notif_id)
    if not item:
        raise HTTPException(404, "Notification not found")
    item.is_read = 1
    db.commit(); db.refresh(item)
    return item


@app.delete("/api/notifications/{notif_id}")
def delete_notification(notif_id: int, db: Session = Depends(get_db)):
    item = db.get(Notification, notif_id)
    if not item:
        raise HTTPException(404, "Notification not found")
    db.delete(item); db.commit()
    return {"deleted": notif_id}


@app.get("/api/activity")
def list_activity(db: Session = Depends(get_db)):
    return db.query(Activity).order_by(Activity.id.desc()).limit(100).all()


# ---------------- Seed ----------------
@app.post("/api/seed")
def seed_demo(db: Session = Depends(get_db)):
    from .seed import seed_data
    report = seed_data(db)
    return {"ok": True, "seeded": True, "message": "Starter account + welcome announcement created. Workspace is otherwise empty.", **report}

# ---------------- Overview ----------------
@app.get("/api/overview")
def overview(db: Session = Depends(get_db)):
    return {
        "projects": db.query(Project).count(),
        "tasks": db.query(Task).count(),
        "open_tasks": db.query(Task).filter(Task.status != "Done").count(),
        "done_tasks": db.query(Task).filter_by(status="Done").count(),
        "issues_open": db.query(Issue).filter_by(status="Open").count(),
        "pull_requests_open": db.query(PullRequest).filter_by(status="Open").count(),
        "notifications_unread": db.query(Notification).filter_by(is_read=0).count(),
        "branches": db.query(Branch).count(),
    }
# ---------------- Static frontend registration (MUST stay last) ----------------
@app.get("/")
def root(request: Request):
    if _HAS_FRONTEND and _wants_html(request):
        return _FileResponse(_INDEX_HTML)
    return _root_payload()


@app.get("/{full_path:path}")
def spa_fallback(full_path: str, request: Request):
    # API + docs paths are handled by their own routes (404 JSON if missing).
    if full_path.startswith("api/") or full_path in ("openapi.json", "docs", "redoc"):
        raise HTTPException(404, "Not Found")
    if _HAS_FRONTEND:
        candidate = (_FRONTEND_DIST / full_path).resolve()
        try:
            candidate.relative_to(_FRONTEND_DIST)
        except ValueError:
            candidate = _INDEX_HTML
        if candidate.is_file():
            return _FileResponse(candidate)
        return _FileResponse(_INDEX_HTML)
    if _wants_html(request):
        base = (os.getenv("FRONTEND_URL", "https://nexora-web.onrender.com")).rstrip("/")
        html = (
            "<!doctype html><html><head><meta charset='utf-8'>"
            "<meta name='viewport' content='width=device-width, initial-scale=1'>"
            "<title>NEXORA API</title>"
            "<style>body{font-family:system-ui;background:#f7fbf6;color:#111d14;display:grid;place-items:center;min-height:100vh;margin:0}"
            ".c{background:#fff;border:1px solid #c8dbc6;border-radius:14px;padding:28px;max-width:480px;margin:16px}"
            "a{color:#0e7f00;font-weight:600}</style></head><body><div class='c'>"
            "<h1>NEXORA API</h1><p>One Workspace. Every Project. Unlimited Possibilities.</p>"
            f"<p>This service is the API only. Open the web app at <a href='{base}'>{base}</a>.</p>"
            "<p><a href='/api/health'>API health</a> · <a href='/openapi.json'>OpenAPI</a></p>"
            "</div></body></html>"
        )
        from fastapi.responses import HTMLResponse as _HTMLResponse

        return _HTMLResponse(html)
    raise HTTPException(404, "Not Found")
