"""Файлы SQLite.

Обычный запуск: одна база data/app.db.
Публичное демо (DEMO_SANDBOX=1): исходные данные общие, а при первом изменении
посетитель получает собственную копию базы, поэтому гости не портят цифры друг другу.
"""

import os
import re
import secrets
import shutil
import sqlite3
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from .operations import load_seed

SCHEMA = (Path(__file__).parent / "sql" / "schema.sql").read_text(encoding="utf-8")
DATA = Path(os.getenv("DATA_DIR", "data"))
SANDBOX = os.getenv("DEMO_SANDBOX") == "1"
MAIN = DATA / "app.db"
COPIES = DATA / "copies"
COPY_LIFETIME = 7 * 24 * 3600
MAX_COPIES = 500


@contextmanager
def connect(path: Path, begin: str) -> Iterator[sqlite3.Connection]:
    """Одно соединение, одна транзакция: операция и пересчёт FIFO сохраняются только вместе."""
    db = sqlite3.connect(path, timeout=5, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    try:
        db.execute(begin)
        yield db
        db.execute("COMMIT")
    except BaseException:
        if db.in_transaction:
            db.execute("ROLLBACK")
        raise
    finally:
        db.close()


def create(path: Path) -> None:
    """Создаёт базу с исходными данными и подменяет файл целиком."""
    path.parent.mkdir(parents=True, exist_ok=True)
    draft = path.with_suffix(f".{secrets.token_hex(4)}.tmp")
    db = sqlite3.connect(draft)
    try:
        db.executescript(SCHEMA)
        db.row_factory = sqlite3.Row
        load_seed(db)
        db.commit()
    finally:
        db.close()
    draft.replace(path)


def prepare() -> None:
    if SANDBOX or not MAIN.exists():
        create(MAIN)


def is_changed(visitor: str | None) -> bool:
    copy = _copy_path(visitor)
    return bool(copy and copy.exists())


@contextmanager
def reading(visitor: str | None) -> Iterator[sqlite3.Connection]:
    path = _copy_path(visitor) if is_changed(visitor) else MAIN
    with connect(path, "BEGIN") as db:
        yield db


@contextmanager
def writing(visitor: str | None) -> Iterator[tuple[sqlite3.Connection, str | None]]:
    """Отдаёт соединение и идентификатор посетителя, который надо запомнить в cookie."""
    if not SANDBOX:
        with connect(MAIN, "BEGIN IMMEDIATE") as db:
            yield db, None
        return

    is_new = not is_changed(visitor)
    if is_new:
        visitor = secrets.token_hex(16)
        COPIES.mkdir(parents=True, exist_ok=True)
        _drop_old_copies()
        shutil.copyfile(MAIN, _copy_path(visitor))
    try:
        with connect(_copy_path(visitor), "BEGIN IMMEDIATE") as db:
            yield db, visitor
    except BaseException:
        if is_new:  # операция не прошла, посетитель остаётся на исходных данных
            _copy_path(visitor).unlink(missing_ok=True)
        raise


def reset(visitor: str | None) -> None:
    if not SANDBOX:
        create(MAIN)
    elif copy := _copy_path(visitor):
        copy.unlink(missing_ok=True)


def _copy_path(visitor: str | None) -> Path | None:
    if SANDBOX and visitor and re.fullmatch(r"[0-9a-f]{32}", visitor):
        return COPIES / f"{visitor}.db"
    return None


def _drop_old_copies() -> None:
    copies = sorted(COPIES.glob("*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
    for index, copy in enumerate(copies):
        if index >= MAX_COPIES - 1 or time.time() - copy.stat().st_mtime > COPY_LIFETIME:
            copy.unlink(missing_ok=True)
