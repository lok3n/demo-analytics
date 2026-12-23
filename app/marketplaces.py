"""Адаптеры площадок: переводят ответ API в общий формат операции.

Ответы в app/seed упрощены и имитируют реальные API. Всё, что специфично для
площадки, остаётся в этом файле: остальная система знает только MarketplaceSale.
"""

from collections.abc import Iterator
from dataclasses import dataclass
from decimal import Decimal


@dataclass(frozen=True)
class MarketplaceSale:
    marketplace: str
    external_id: str  # номер операции на площадке, ключ защиты от дублей
    listing_id: str  # идентификатор товара на площадке
    sold_on: str
    qty: int
    unit_price: int
    expenses: dict[str, int]


def kopecks(rubles: str | int | float | Decimal) -> int:
    return int((Decimal(str(rubles)) * 100).to_integral_value())


def from_ozon(payload: dict) -> Iterator[MarketplaceSale]:
    for posting in payload["result"]["postings"]:
        for item in posting["products"]:
            costs = item["financial_data"]
            yield MarketplaceSale(
                marketplace="ozon",
                external_id=f"{posting['posting_number']}:{item['sku']}",
                listing_id=str(item["sku"]),
                sold_on=posting["in_process_at"][:10],
                qty=item["quantity"],
                unit_price=kopecks(item["price"]),
                expenses={
                    "commission": kopecks(costs["commission_amount"]),
                    "logistics": kopecks(costs["delivery_amount"]),
                    "ads": kopecks(costs["advertising_amount"]),
                },
            )


def from_wb(payload: list[dict]) -> Iterator[MarketplaceSale]:
    for row in payload:
        yield MarketplaceSale(
            marketplace="wb",
            external_id=row["srid"],
            listing_id=str(row["nm_id"]),
            sold_on=row["sale_dt"][:10],
            qty=row["quantity"],
            unit_price=kopecks(row["retail_price"]),
            expenses={
                "commission": kopecks(row["commission_rub"]),
                "logistics": kopecks(row["delivery_rub"]),
                "ads": kopecks(row["advertising_rub"]),
            },
        )
