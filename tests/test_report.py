"""Ожидаемые числа посчитаны вручную по таблицам из задания."""

from dataclasses import replace

import pytest

from app.marketplaces import from_ozon
from app.operations import OperationError, _read_seed, add_receipt, add_sale, import_sales
from app.reports import build_report

RUB = 100


def product_id(db, name):
    return db.execute("SELECT id FROM products WHERE name = ?", (name,)).fetchone()[0]


def test_totals_match_the_assignment(db):
    totals = build_report(db, None, None)["totals"]

    assert totals["revenue"] == 6900 * RUB
    assert totals["cogs"] == 4000 * RUB
    assert totals["commission"] == 690 * RUB
    assert totals["logistics"] == 270 * RUB
    assert totals["ads"] == 330 * RUB
    assert totals["profit"] == 1610 * RUB
    assert totals["margin"] == pytest.approx(0.2333, abs=1e-4)


def test_profit_by_product_and_marketplace(db):
    rows = build_report(db, None, None)["rows"]

    assert {(r["product"], r["marketplace"]): (r["cogs"], r["profit"]) for r in rows} == {
        ("Товар А", "ozon"): (1800 * RUB, 650 * RUB),
        ("Товар А", "wb"): (1000 * RUB, 200 * RUB),
        ("Товар Б", "ozon"): (1200 * RUB, 760 * RUB),
    }


def test_stock_is_valued_at_remaining_batches(db):
    stock = build_report(db, None, None)["stock"]

    left = {(b["product"], b["unit_cost"]): (b["qty_left"], b["value_left"]) for b in stock}
    assert left == {
        ("Товар А", 800 * RUB): (0, 0),
        ("Товар А", 1000 * RUB): (1, 1000 * RUB),
        ("Товар Б", 600 * RUB): (3, 1800 * RUB),
    }


def test_period_keeps_fifo_history_and_shows_stock_on_its_last_day(db):
    report = build_report(db, "2026-12-06", "2026-12-06")

    # Партия по 800 ₽ ушла днём раньше, поэтому себестоимость 1000, а не 800.
    assert report["totals"]["cogs"] == 1000 * RUB
    assert report["totals"]["profit"] == 200 * RUB
    # Продажа Товара Б от 07.12 ещё не случилась.
    assert sum(b["value_left"] for b in report["stock"]) == (1000 + 5 * 600) * RUB


def test_every_total_equals_the_sum_of_its_operations(db):
    report = build_report(db, None, None)

    for measure in ("qty", "revenue", "cogs", "commission", "logistics", "ads", "profit"):
        assert report["totals"][measure] == sum(s[measure] for s in report["sales"]), measure


def test_backdated_receipt_changes_cost_of_later_sales(db):
    add_receipt(
        db,
        product_id=product_id(db, "Товар А"),
        received_on="2026-11-30",
        qty=1,
        unit_cost=500 * RUB,
    )

    # Партии: 500 и 800 ушли в первую продажу, 1000 во вторую.
    totals = build_report(db, None, None)["totals"]
    assert totals["cogs"] == (500 + 800 + 1000 + 1200) * RUB


def test_repeated_and_corrected_marketplace_data(db):
    operations = list(from_ozon(_read_seed("ozon_postings.json")))

    import_sales(db, operations)
    assert build_report(db, None, None)["totals"]["revenue"] == 6900 * RUB

    # Площадка задним числом исправила комиссию первой продажи: 300 → 350 ₽.
    corrected = {**operations[0].expenses, "commission": 350 * RUB}
    import_sales(db, [replace(operations[0], expenses=corrected)])

    report = build_report(db, None, None)
    assert len(report["sales"]) == 3
    assert report["totals"]["commission"] == 740 * RUB
    assert report["totals"]["profit"] == 1560 * RUB


def test_sale_above_stock_is_rejected(db):
    with pytest.raises(OperationError, match="на складе 1 шт"):
        add_sale(
            db,
            marketplace="wb",
            product_id=product_id(db, "Товар А"),
            sold_on="2026-12-08",
            qty=2,
            unit_price=1500 * RUB,
            expenses={},
        )
