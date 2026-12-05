import os
import subprocess
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
BACKEND = os.path.join(os.path.dirname(__file__), "..")


def _run(args):
    return subprocess.run(args, cwd=BACKEND, capture_output=True, text=True, timeout=120)


def test_python_compile():
    py = sys.executable
    r = _run([py, "-m", "py_compile", "app/main.py", "app/models.py", "app/auth.py", "app/database.py"])
    assert r.returncode == 0, r.stderr


def test_migrate_idempotent():
    py = sys.executable
    r1 = _run([py, "-m", "app.migrate"])
    assert r1.returncode == 0, r1.stderr
    r2 = _run([py, "-m", "app.migrate"])
    assert r2.returncode == 0, r2.stderr
