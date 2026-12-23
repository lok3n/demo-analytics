from contextlib import asynccontextmanager
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Cookie, FastAPI, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StringConstraints, model_validator

from . import db, operations
from .marketplaces import kopecks
from .reports import build_report

COOKIE = "demo_visitor"
STATIC = Path(__file__).parent.parent / "static"

Visitor = Annotated[str | None, Cookie(alias=COOKIE)]
Day = Annotated[date, Field(ge=date(2020, 1, 1), le=date(2099, 12, 31))]
Qty = Annotated[int, Field(gt=0, le=1_000_000)]
Rubles = Annotated[Decimal, Field(ge=0, le=100_000_000, decimal_places=2)]
ProductName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]


class NewReceipt(BaseModel):
    received_on: Day
    product_id: int | None = None
    new_product: ProductName | None = None
    qty: Qty
    unit_cost: Rubles

    @model_validator(mode="after")
    def one_product(self):
        if (self.product_id is None) == (self.new_product is None):
            raise ValueError("укажите либо товар из каталога, либо название нового")
        return self


class NewSale(BaseModel):
    sold_on: Day
    marketplace: Literal["ozon", "wb"]
    product_id: int
    qty: Qty
    unit_price: Rubles
    commission: Rubles = Decimal(0)
    logistics: Rubles = Decimal(0)
    ads: Rubles = Decimal(0)


FIELD_NAMES = {
    "received_on": "Дата",
    "sold_on": "Дата",
    "from": "Начало периода",
    "to": "Конец периода",
    "marketplace": "Площадка",
    "product_id": "Товар",
    "new_product": "Название товара",
    "qty": "Количество",
    "unit_cost": "Цена закупки",
    "unit_price": "Цена за единицу",
    "commission": "Комиссия",
    "logistics": "Логистика",
    "ads": "Реклама",
}


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.prepare()
    yield


app = FastAPI(title="Управленческая аналитика", lifespan=lifespan)


@app.middleware("http")
async def always_revalidate(request: Request, call_next):
    """После обновления версии браузер не должен держать старый интерфейс."""
    response = await call_next(request)
    response.headers.setdefault("Cache-Control", "no-cache")
    return response


@app.exception_handler(operations.OperationError)
def operation_error(_: Request, error: operations.OperationError):
    return JSONResponse({"detail": str(error)}, status_code=409)


@app.exception_handler(RequestValidationError)
def validation_error(_: Request, error: RequestValidationError):
    # У проверки «товар из каталога или новый» нет своего поля, она относится к товару.
    names = {FIELD_NAMES.get(str(e["loc"][-1]), "Товар") for e in error.errors()}
    return JSONResponse(
        {"detail": f"Проверьте значения: {', '.join(sorted(names))}."}, status_code=422
    )


@app.get("/api/health")
def health():
    with db.reading(None) as conn:
        conn.execute("SELECT 1 FROM products LIMIT 1")
    return {"status": "ok"}


@app.get("/api/report")
def report(
    date_from: Annotated[Day | None, Query(alias="from")] = None,
    date_to: Annotated[Day | None, Query(alias="to")] = None,
    visitor: Visitor = None,
):
    with db.reading(visitor) as conn:
        return {
            **build_report(conn, _iso(date_from), _iso(date_to)),
            "sandbox": db.SANDBOX,
            "changed": db.is_changed(visitor),
        }


@app.post("/api/receipts", status_code=201)
def create_receipt(body: NewReceipt, response: Response, visitor: Visitor = None):
    with db.writing(visitor) as (conn, visitor):
        product_id = body.product_id
        if body.new_product:
            product_id = operations.product_id_by_name(conn, body.new_product)
        receipt_id = operations.add_receipt(
            conn,
            product_id=product_id,
            received_on=_iso(body.received_on),
            qty=body.qty,
            unit_cost=kopecks(body.unit_cost),
        )
    _remember(response, visitor)
    return {"id": receipt_id}


@app.post("/api/sales", status_code=201)
def create_sale(body: NewSale, response: Response, visitor: Visitor = None):
    with db.writing(visitor) as (conn, visitor):
        sale_id = operations.add_sale(
            conn,
            marketplace=body.marketplace,
            product_id=body.product_id,
            sold_on=_iso(body.sold_on),
            qty=body.qty,
            unit_price=kopecks(body.unit_price),
            expenses={
                "commission": kopecks(body.commission),
                "logistics": kopecks(body.logistics),
                "ads": kopecks(body.ads),
            },
        )
    _remember(response, visitor)
    return {"id": sale_id}


@app.post("/api/reset", status_code=204)
def reset(visitor: Visitor = None):
    """Возвращает исходные данные задания."""
    db.reset(visitor)


def _iso(day: date | None) -> str | None:
    return day.isoformat() if day else None


def _remember(response: Response, visitor: str | None) -> None:
    if visitor:
        response.set_cookie(
            COOKIE, visitor, max_age=db.COPY_LIFETIME, httponly=True, samesite="lax"
        )


app.mount("/", StaticFiles(directory=STATIC, html=True))
