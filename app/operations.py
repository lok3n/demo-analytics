"""Запись операций. Каждая запись заканчивается пересчётом FIFO затронутых товаров."""

import json
import sqlite3
from collections.abc import Iterable
from pathlib import Path

from . import marketplaces
from .fifo import Movement, NotEnoughStock, allocate
from .marketplaces import MarketplaceSale, kopecks

SEED = Path(__file__).parent / "seed"


class OperationError(Exception):
    """Операцию нельзя провести. Текст показывается пользователю."""


def recalculate(db: sqlite3.Connection, product_id: int) -> None:
    """Пересобирает списания товара с нуля.

    Полный пересчёт, а не «дописать в конец»: поступление или продажа задним числом
    меняют себестоимость всех следующих продаж.
    """
    receipts = db.execute(
        "SELECT id, received_on, qty FROM receipts WHERE product_id = ?", (product_id,)
    )
    sales = db.execute("SELECT id, sold_on, qty FROM sales WHERE product_id = ?", (product_id,))
    allocations = allocate([Movement(*r) for r in receipts], [Movement(*s) for s in sales])

    db.execute(
        "DELETE FROM fifo_allocations WHERE sale_id IN (SELECT id FROM sales WHERE product_id = ?)",
        (product_id,),
    )
    db.executemany(
        "INSERT INTO fifo_allocations (sale_id, receipt_id, qty) VALUES (?, ?, ?)",
        [(a.sale_id, a.receipt_id, a.qty) for a in allocations],
    )


def product_id_by_name(db: sqlite3.Connection, name: str) -> int:
    """Находит товар по названию или заводит новый."""
    row = db.execute("SELECT id FROM products WHERE name = ?", (name,)).fetchone()
    if row:
        return row[0]
    return db.execute("INSERT INTO products (name) VALUES (?)", (name,)).lastrowid


def add_receipt(
    db: sqlite3.Connection, *, product_id: int, received_on: str, qty: int, unit_cost: int
) -> int:
    _require_product(db, product_id)
    receipt_id = db.execute(
        "INSERT INTO receipts (product_id, received_on, qty, unit_cost) VALUES (?, ?, ?, ?)",
        (product_id, received_on, qty, unit_cost),
    ).lastrowid
    recalculate(db, product_id)
    return receipt_id


def add_sale(
    db: sqlite3.Connection,
    *,
    marketplace: str,
    product_id: int,
    sold_on: str,
    qty: int,
    unit_price: int,
    expenses: dict[str, int],
) -> int:
    _require_product(db, product_id)
    sale_id = db.execute(
        "INSERT INTO sales (marketplace, product_id, sold_on, qty, unit_price)"
        " VALUES (?, ?, ?, ?, ?)",
        (marketplace, product_id, sold_on, qty, unit_price),
    ).lastrowid
    _replace_expenses(db, sale_id, expenses)
    try:
        recalculate(db, product_id)
    except NotEnoughStock as error:
        raise OperationError(_shortage_message(error, sale_id)) from error
    return sale_id


def import_sales(db: sqlite3.Connection, operations: Iterable[MarketplaceSale]) -> None:
    """Загружает продажи площадки. Повтор той же выгрузки ничего не меняет,
    исправленная операция обновляет существующую строку."""
    changed_products = set()
    for op in operations:
        listing = db.execute(
            "SELECT product_id FROM listings WHERE marketplace = ? AND external_id = ?",
            (op.marketplace, op.listing_id),
        ).fetchone()
        if listing is None:
            raise OperationError(
                f"Товар {op.listing_id} с площадки {op.marketplace} не сопоставлен с каталогом."
            )
        previous = db.execute(
            "SELECT product_id FROM sales WHERE marketplace = ? AND external_id = ?",
            (op.marketplace, op.external_id),
        ).fetchone()
        sale_id = db.execute(
            """
            INSERT INTO sales (marketplace, external_id, product_id, sold_on, qty, unit_price)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT (marketplace, external_id) DO UPDATE SET
                product_id = excluded.product_id,
                sold_on    = excluded.sold_on,
                qty        = excluded.qty,
                unit_price = excluded.unit_price
            RETURNING id
            """,
            (op.marketplace, op.external_id, listing[0], op.sold_on, op.qty, op.unit_price),
        ).fetchone()[0]
        _replace_expenses(db, sale_id, op.expenses)
        changed_products.add(listing[0])
        if previous:
            changed_products.add(previous[0])

    for product_id in changed_products:
        recalculate(db, product_id)


def load_seed(db: sqlite3.Connection) -> None:
    """Исходные данные задания: закупки и имитация ответов Ozon и Wildberries."""
    db.executemany(
        "INSERT INTO marketplaces (code, name) VALUES (?, ?)",
        [("ozon", "Ozon"), ("wb", "Wildberries")],
    )
    purchases = _read_seed("purchases.json")
    for product in purchases["products"]:
        product_id = product_id_by_name(db, product["name"])
        db.executemany(
            "INSERT INTO listings (marketplace, external_id, product_id) VALUES (?, ?, ?)",
            [(code, external_id, product_id) for code, external_id in product["listings"].items()],
        )
    for receipt in purchases["receipts"]:
        add_receipt(
            db,
            product_id=product_id_by_name(db, receipt["product"]),
            received_on=receipt["date"],
            qty=receipt["qty"],
            unit_cost=kopecks(receipt["unit_cost"]),
        )
    import_sales(db, marketplaces.from_ozon(_read_seed("ozon_postings.json")))
    import_sales(db, marketplaces.from_wb(_read_seed("wb_sales.json")))


def _read_seed(name: str):
    return json.loads((SEED / name).read_text(encoding="utf-8"))


def _require_product(db: sqlite3.Connection, product_id: int) -> None:
    if not db.execute("SELECT 1 FROM products WHERE id = ?", (product_id,)).fetchone():
        raise OperationError("Такого товара нет в каталоге. Обновите страницу.")


def _replace_expenses(db: sqlite3.Connection, sale_id: int, expenses: dict[str, int]) -> None:
    db.execute("DELETE FROM sale_expenses WHERE sale_id = ?", (sale_id,))
    db.executemany(
        "INSERT INTO sale_expenses (sale_id, kind, amount) VALUES (?, ?, ?)",
        [(sale_id, kind, amount) for kind, amount in expenses.items() if amount],
    )


def _shortage_message(error: NotEnoughStock, new_sale_id: int) -> str:
    day = ".".join(reversed(error.sale.day.split("-")))
    if error.sale.id == new_sale_id:
        return (
            f"На {day} на складе {error.available} шт., а в продаже {error.sale.qty} шт. "
            "Уменьшите количество или сначала добавьте поступление."
        )
    return (
        f"Если провести эту продажу, товара не хватит на более позднюю продажу от {day}: "
        f"останется {error.available} шт. из {error.sale.qty}. Сначала добавьте поступление."
    )
