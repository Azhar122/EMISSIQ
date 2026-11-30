"""Test fixtures: an isolated, freshly seeded SQLite database.

DATABASE_URL must be set before `emissiq` is imported, because settings are
cached on first use.
"""

from __future__ import annotations

import os
import tempfile

import pytest

_DB = os.path.join(tempfile.mkdtemp(prefix="emissiq-test-"), "test.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_DB}"
os.environ["AI_PROVIDER_ORDER"] = "scripted"  # never call a network model in tests


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    from emissiq.db.init import init_db
    from emissiq.db.seed import seed_all
    from emissiq.main import app

    init_db(drop=True)
    seed_all()
    with TestClient(app) as c:
        yield c
