import sqlite3

import pytest

from app import db as database
from app.operations import load_seed


@pytest.fixture
def db():
    """База в памяти с исходными данными задания."""
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript(database.SCHEMA)
    load_seed(conn)
    yield conn
    conn.close()
