from sqlalchemy import String, Integer, Text, ForeignKey, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from .database import Base

# ---------------- Users & collaboration (Prompt 13) ----------------
class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    username: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    email: Mapped[str] = mapped_column(String(240), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(160), default="")
    password_hash: Mapped[str] = mapped_column(String(300), default="")
    role: Mapped[str] = mapped_column(String(40), default="developer")  # admin|developer|reviewer|viewer
    created: Mapped[str] = mapped_column(String(80), default="")

class ProjectMember(Base):
    __tablename__ = "project_members"
    __table_args__ = (UniqueConstraint("user_id", "project_id", name="uq_member"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), index=True)
    project_id: Mapped[int] = mapped_column(Integer, ForeignKey("projects.id"), index=True)
    role: Mapped[str] = mapped_column(String(40), default="developer")

class Invitation(Base):
    __tablename__ = "invitations"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(240), index=True)
    project_id: Mapped[int] = mapped_column(Integer, ForeignKey("projects.id"), nullable=True, index=True)
    role: Mapped[str] = mapped_column(String(40), default="developer")
    token: Mapped[str] = mapped_column(String(120), unique=True, index=True)
    status: Mapped[str] = mapped_column(String(40), default="pending")  # pending|accepted|revoked
    invited_by: Mapped[str] = mapped_column(String(120), default="You")
    created: Mapped[str] = mapped_column(String(80), default="")

class Module(Base):
    __tablename__ = "modules"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    project_id: Mapped[int] = mapped_column(Integer, ForeignKey("projects.id"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text, default="")
    owner: Mapped[str] = mapped_column(String(120), default="You")

class Milestone(Base):
    __tablename__ = "milestones"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    project_id: Mapped[int] = mapped_column(Integer, ForeignKey("projects.id"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    due: Mapped[str] = mapped_column(String(80), default="")
    status: Mapped[str] = mapped_column(String(40), default="Planned")  # Planned|Active|Done

class TaskComment(Base):
    __tablename__ = "task_comments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    task_id: Mapped[int] = mapped_column(Integer, ForeignKey("tasks.id"), index=True)
    author: Mapped[str] = mapped_column(String(120), default="You")
    body: Mapped[str] = mapped_column(Text, default="")
    created: Mapped[str] = mapped_column(String(80), default="")

class TaskAttachment(Base):
    __tablename__ = "task_attachments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    task_id: Mapped[int] = mapped_column(Integer, ForeignKey("tasks.id"), index=True)
    name: Mapped[str] = mapped_column(String(300))
    # content stored as text (UTF-8) for small files; URLs for external links.
    content: Mapped[str] = mapped_column(Text, default="")
    url: Mapped[str] = mapped_column(String(2000), default="")
    size: Mapped[int] = mapped_column(Integer, default=0)
    created: Mapped[str] = mapped_column(String(80), default="")

class TaskDependency(Base):
    __tablename__ = "task_dependencies"
    __table_args__ = (UniqueConstraint("task_id", "depends_on_id", name="uq_dep"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    task_id: Mapped[int] = mapped_column(Integer, ForeignKey("tasks.id"), index=True)
    depends_on_id: Mapped[int] = mapped_column(Integer, ForeignKey("tasks.id"), index=True)

class Announcement(Base):
    __tablename__ = "announcements"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(300))
    body: Mapped[str] = mapped_column(Text, default="")
    author: Mapped[str] = mapped_column(String(120), default="You")
    created: Mapped[str] = mapped_column(String(80), default="")

# ---------------- Existing domain models ----------------
class Project(Base):
    __tablename__ = "projects"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    code: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(240))
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(40), default="Planning")
    progress: Mapped[int] = mapped_column(Integer, default=0)
    archived: Mapped[int] = mapped_column(Integer, default=0)
    template: Mapped[str] = mapped_column(String(80), default="")
    owner: Mapped[str] = mapped_column(String(120), default="You")

class Task(Base):
    __tablename__ = "tasks"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    code: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    title: Mapped[str] = mapped_column(String(240))
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(40), default="Todo")
    priority: Mapped[str] = mapped_column(String(40), default="Medium")
    assignee: Mapped[str] = mapped_column(String(120), default="You")
    due: Mapped[str] = mapped_column(String(80), default="Unscheduled")
    project_id: Mapped[int] = mapped_column(Integer, ForeignKey("projects.id"), nullable=True, index=True)
    parent_id: Mapped[int] = mapped_column(Integer, ForeignKey("tasks.id"), nullable=True, index=True)
    module_id: Mapped[int] = mapped_column(Integer, ForeignKey("modules.id"), nullable=True, index=True)
    milestone_id: Mapped[int] = mapped_column(Integer, ForeignKey("milestones.id"), nullable=True, index=True)
    start_date: Mapped[str] = mapped_column(String(80), default="")

class Subtask(Base):
    __tablename__ = "subtasks"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(240))
    done: Mapped[int] = mapped_column(Integer, default=0)
    task_id: Mapped[int] = mapped_column(Integer, ForeignKey("tasks.id"), index=True)

class Branch(Base):
    __tablename__ = "branches"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(160), unique=True, index=True)
    from_branch: Mapped[str] = mapped_column(String(160), default="main")
    ahead: Mapped[int] = mapped_column(Integer, default=0)
    behind: Mapped[int] = mapped_column(Integer, default=0)
    is_default: Mapped[int] = mapped_column(Integer, default=0)
    last_commit: Mapped[str] = mapped_column(String(300), default="")

class PullRequest(Base):
    __tablename__ = "pull_requests"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    number: Mapped[int] = mapped_column(Integer, unique=True, index=True)
    title: Mapped[str] = mapped_column(String(300))
    head_branch: Mapped[str] = mapped_column(String(160), default="feature")
    base_branch: Mapped[str] = mapped_column(String(160), default="main")
    status: Mapped[str] = mapped_column(String(40), default="Open")
    author: Mapped[str] = mapped_column(String(120), default="You")
    description: Mapped[str] = mapped_column(Text, default="")
    checks: Mapped[str] = mapped_column(String(40), default="Pending")

class Issue(Base):
    __tablename__ = "issues"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    code: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    title: Mapped[str] = mapped_column(String(300))
    kind: Mapped[str] = mapped_column(String(40), default="Bug")
    status: Mapped[str] = mapped_column(String(40), default="Open")
    priority: Mapped[str] = mapped_column(String(40), default="Medium")
    assignee: Mapped[str] = mapped_column(String(120), default="You")
    description: Mapped[str] = mapped_column(Text, default="")
    labels: Mapped[str] = mapped_column(String(300), default="")

class Doc(Base):
    __tablename__ = "docs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(240))
    category: Mapped[str] = mapped_column(String(80), default="Guide")
    content: Mapped[str] = mapped_column(Text, default="")
    updated: Mapped[str] = mapped_column(String(80), default="")
    author: Mapped[str] = mapped_column(String(120), default="You")
    project_id: Mapped[int] = mapped_column(Integer, ForeignKey("projects.id"), nullable=True, index=True)

class Discussion(Base):
    __tablename__ = "discussions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(300))
    body: Mapped[str] = mapped_column(Text, default="")
    author: Mapped[str] = mapped_column(String(120), default="You")
    replies: Mapped[int] = mapped_column(Integer, default=0)
    pinned: Mapped[int] = mapped_column(Integer, default=0)

class Notification(Base):
    __tablename__ = "notifications"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(300))
    body: Mapped[str] = mapped_column(Text, default="")
    kind: Mapped[str] = mapped_column(String(40), default="Info")
    is_read: Mapped[int] = mapped_column(Integer, default=0)
    created: Mapped[str] = mapped_column(String(80), default="")

class Activity(Base):
    __tablename__ = "activity"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    text: Mapped[str] = mapped_column(String(500))
    kind: Mapped[str] = mapped_column(String(40), default="Info")
    created: Mapped[str] = mapped_column(String(80), default="")
    actor: Mapped[str] = mapped_column(String(120), default="You")

class EmailCode(Base):
    """One-time login codes (hashed at rest; plaintext never stored)."""
    __tablename__ = "email_codes"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(240), index=True)
    code_hash: Mapped[str] = mapped_column(String(200))
    purpose: Mapped[str] = mapped_column(String(40), default="login")  # login
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[str] = mapped_column(String(80), default="")
    used_at: Mapped[str] = mapped_column(String(80), default="")
    created: Mapped[str] = mapped_column(String(80), default="")


class AiConversation(Base):
    """Floating-assistant conversation history (per user)."""
    __tablename__ = "ai_conversations"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    conv_key: Mapped[str] = mapped_column(String(80), index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), index=True)
    title: Mapped[str] = mapped_column(String(200), default="New conversation")
    created: Mapped[str] = mapped_column(String(80), default="")
    updated: Mapped[str] = mapped_column(String(80), default="")


class AiMessage(Base):
    __tablename__ = "ai_messages"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    conversation_id: Mapped[int] = mapped_column(Integer, ForeignKey("ai_conversations.id"), index=True)
    role: Mapped[str] = mapped_column(String(20), default="user")  # user|assistant|system
    content: Mapped[str] = mapped_column(Text, default="")
    provider: Mapped[str] = mapped_column(String(40), default="")
    model: Mapped[str] = mapped_column(String(80), default="")
    created: Mapped[str] = mapped_column(String(80), default="")
