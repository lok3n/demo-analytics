"""Чтение отчётности. Суммы считает SQL, здесь только сборка ответа."""

import sqlite3
from pathlib import Path

SQL = Path(__file__).parent / "sql"
PNL = (SQL / "pnl.sql").read_text(encoding="utf-8")
STOCK = (SQL / "stock.sql").read_text(encoding="utf-8")

MEASURES = ("qty", "revenue", "cogs", "commission", "logistics", "ads", "expenses", "profit")


def build_report(db: sqlite3.Connection, date_from: str | None, date_to: str | None) -> dict:
    period = {"date_from": date_from or "0000-01-01", "date_to": date_to or "9999-12-31"}
    rows = [dict(row) for row in db.execute(PNL, period)]
    return {
        "totals": _summarize(rows),
        "rows": [{**row, "margin": _margin(row)} for row in rows],
        "by_product": _rollup(rows, "product_id"),
        "by_marketplace": _rollup(rows, "marketplace"),
        "sales": _sales(db, period),
        "receipts": _dicts(
            db,
            """
            SELECT r.id, r.received_on, r.product_id, p.name AS product, r.qty, r.unit_cost,
                   r.qty * r.unit_cost AS total
            FROM receipts r JOIN products p ON p.id = r.product_id
            WHERE r.received_on BETWEEN :date_from AND :date_to
            ORDER BY r.received_on DESC, r.id DESC
            """,
            period,
        ),
        "stock": _dicts(db, STOCK, period),
        "stock_usage": _dicts(
            db,
            """
            SELECT a.receipt_id, s.marketplace, s.sold_on, a.qty
            FROM fifo_allocations a JOIN sales s ON s.id = a.sale_id
            WHERE s.sold_on <= :date_to
            ORDER BY s.sold_on, s.id
            """,
            period,
        ),
        "products": _dicts(
            db,
            """
            SELECT p.id, p.name,
                   COALESCE((SELECT SUM(qty) FROM receipts WHERE product_id = p.id), 0)
                   - COALESCE((SELECT SUM(qty) FROM sales WHERE product_id = p.id), 0) AS available
            FROM products p ORDER BY p.name
            """,
        ),
        "marketplaces": _dicts(db, "SELECT code, name FROM marketplaces ORDER BY name"),
    }


def _sales(db: sqlite3.Connection, period: dict) -> list[dict]:
    """Продажи периода вместе со списанными партиями и расходами."""
    sales = _dicts(
        db,
        """
        SELECT s.id, s.sold_on, s.marketplace, s.product_id, p.name AS product,
               s.qty, s.unit_price, s.qty * s.unit_price AS revenue
        FROM sales s JOIN products p ON p.id = s.product_id
        WHERE s.sold_on BETWEEN :date_from AND :date_to
        ORDER BY s.sold_on DESC, s.id DESC
        """,
        period,
    )
    by_id = {sale["id"]: sale for sale in sales}
    for sale in sales:
        sale.update(batches=[], commission=0, logistics=0, ads=0)

    batches = db.execute(
        """
        SELECT a.sale_id, a.qty, r.id AS receipt_id, r.received_on, r.unit_cost
        FROM fifo_allocations a
        JOIN receipts r ON r.id = a.receipt_id
        JOIN sales s ON s.id = a.sale_id
        WHERE s.sold_on BETWEEN :date_from AND :date_to
        ORDER BY r.received_on, r.id
        """,
        period,
    )
    for batch in map(dict, batches):
        by_id[batch.pop("sale_id")]["batches"].append(batch)

    expenses = db.execute(
        """
        SELECT e.sale_id, e.kind, e.amount
        FROM sale_expenses e JOIN sales s ON s.id = e.sale_id
        WHERE s.sold_on BETWEEN :date_from AND :date_to
        """,
        period,
    )
    for sale_id, kind, amount in expenses:
        by_id[sale_id][kind] = amount

    for sale in sales:
        sale["cogs"] = sum(b["qty"] * b["unit_cost"] for b in sale["batches"])
        sale["expenses"] = sale["commission"] + sale["logistics"] + sale["ads"]
        sale["profit"] = sale["revenue"] - sale["cogs"] - sale["expenses"]
        sale["margin"] = _margin(sale)
    return sales


def _summarize(rows: list[dict]) -> dict:
    total = {measure: sum(row[measure] for row in rows) for measure in MEASURES}
    return {**total, "margin": _margin(total)}


def _rollup(rows: list[dict], key: str) -> list[dict]:
    groups: dict = {}
    for row in rows:
        groups.setdefault(row[key], []).append(row)
    return [{key: value, **_summarize(group)} for value, group in groups.items()]


def _margin(row: dict) -> float | None:
    """Доля прибыли в выручке. Без выручки показателя нет, а не ноль."""
    return row["profit"] / row["revenue"] if row["revenue"] else None


def _dicts(db: sqlite3.Connection, sql: str, params: dict | None = None) -> list[dict]:
    return [dict(row) for row in db.execute(sql, params or {})]
