"""Smoke tests for the NEXORA backend (run: python -m pytest -q)."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

os.environ.setdefault("DATABASE_URL", "sqlite:///./test-workspace.db")

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402

client = TestClient(app)


def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_projects_crud():
    r = client.post("/api/projects", json={"code": "TST-1", "name": "Test Project", "status": "Planning"})
    assert r.status_code == 200, r.text
    pid = r.json()["id"]
    r2 = client.get(f"/api/projects/{pid}")
    assert r2.status_code == 200 and r2.json()["code"] == "TST-1"
    dup = client.post("/api/projects", json={"code": "TST-1", "name": "Dup", "status": "Planning"})
    assert dup.status_code == 409
    bad = client.post("/api/projects", json={"code": "TST-2", "name": "X", "status": "Wrong"})
    assert bad.status_code == 422
    assert client.delete(f"/api/projects/{pid}").status_code == 200


def test_auth_flow():
    r = client.post("/api/auth/register", json={
        "username": "tester14", "email": "tester14@example.com",
        "password": "secret123", "role": "developer",
    })
    assert r.status_code in (200, 409), r.text
    login = client.post("/api/auth/login", json={"username": "tester14", "password": "secret123"})
    assert login.status_code == 200, login.text
    token = login.json()["token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200 and me.json()["username"] == "tester14"
    assert client.get("/api/auth/me").status_code == 401


def test_mail_status_shape():
    r = client.get("/api/auth/mail-status")
    assert r.status_code == 200, r.text
    body = r.json()
    # Booleans + preferred only — never addresses/keys.
    assert set(body) >= {"smtp_configured", "relay_configured", "brevo_configured", "resend_configured", "preferred"}
    assert body["preferred"] in (None, "brevo", "resend", "smtp", "agent-relay")


def test_tasks_and_collab():
    r = client.post("/api/tasks", json={
        "code": "TST-T1", "title": "Probe task", "status": "Todo", "priority": "High",
    })
    assert r.status_code == 200, r.text
    tid = r.json()["id"]
    c = client.post(f"/api/tasks/{tid}/comments", json={"body": "hello", "author": "Tester"})
    assert c.status_code == 200
    dep = client.post(f"/api/tasks/{tid}/dependencies", json={"depends_on_id": tid})
    assert dep.status_code == 400  # self-dependency rejected
    assert client.delete(f"/api/tasks/{tid}").status_code == 200
