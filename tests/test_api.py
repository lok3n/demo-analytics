import pytest
from fastapi.testclient import TestClient

from app import db as database
from app.main import app

SALE = {
    "sold_on": "2026-12-08",
    "marketplace": "wb",
    "product_id": 1,
    "qty": 1,
    "unit_price": "1500",
    "commission": "150.50",
}


@pytest.fixture(params=[False, True], ids=["local", "public-demo"])
def client(request, tmp_path, monkeypatch):
    monkeypatch.setattr(database, "SANDBOX", request.param)
    monkeypatch.setattr(database, "MAIN", tmp_path / "app.db")
    monkeypatch.setattr(database, "COPIES", tmp_path / "copies")
    with TestClient(app) as client:
        yield client


def totals(client):
    return client.get("/api/report").json()["totals"]


def test_added_sale_recalculates_report_and_reset_restores_it(client):
    assert client.post("/api/sales", json=SALE).status_code == 201
    assert totals(client)["revenue"] == 840_000
    assert totals(client)["profit"] == 161_000 + 150_000 - 100_000 - 15_050

    assert client.post("/api/reset").status_code == 204
    assert totals(client)["revenue"] == 690_000


def test_rejected_sale_leaves_no_trace(client):
    response = client.post("/api/sales", json={**SALE, "qty": 99})

    assert response.status_code == 409
    assert "на складе 1 шт" in response.json()["detail"]
    assert totals(client)["revenue"] == 690_000
    assert not list(database.COPIES.glob("*.db"))


def test_receipt_of_a_new_product(client):
    receipt = {
        "received_on": "2026-12-08",
        "new_product": "  Товар В ",
        "qty": 2,
        "unit_cost": "99.90",
    }
    assert client.post("/api/receipts", json=receipt).status_code == 201

    batch = client.get("/api/report").json()["stock"][-1]
    assert (batch["product"], batch["value_left"]) == ("Товар В", 19_980)


@pytest.mark.parametrize(
    "change", [{"qty": 0}, {"unit_price": "-1"}, {"unit_price": "1.005"}, {"sold_on": "вчера"}]
)
def test_invalid_input_is_explained(client, change):
    response = client.post("/api/sales", json={**SALE, **change})

    assert response.status_code == 422
    assert response.json()["detail"].startswith("Проверьте значения:")


def test_public_demo_visitors_do_not_see_each_other(client):
    if not database.SANDBOX:
        pytest.skip("только для публичного демо")
    client.post("/api/sales", json=SALE)
    client.cookies.clear()

    assert totals(client)["revenue"] == 690_000
