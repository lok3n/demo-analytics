"""Списание партий по FIFO. Чистая функция: ни базы, ни HTTP."""

from collections import deque
from dataclasses import dataclass


@dataclass(frozen=True)
class Movement:
    """Поступление или продажа одного товара."""

    id: int
    day: str  # ISO-дата, поэтому строки сравниваются в хронологическом порядке
    qty: int


@dataclass(frozen=True)
class Allocation:
    sale_id: int
    receipt_id: int
    qty: int


class NotEnoughStock(Exception):
    def __init__(self, sale: Movement, available: int):
        super().__init__(f"sale {sale.id}: need {sale.qty}, have {available}")
        self.sale = sale
        self.available = available


def allocate(receipts: list[Movement], sales: list[Movement]) -> list[Allocation]:
    """Проигрывает историю товара по дням и раскладывает продажи по партиям.

    Поступления одного дня считаются пришедшими до продаж этого дня.
    Продать товар из партии, которая ещё не поступила, нельзя.
    """
    incoming = deque(sorted(receipts, key=lambda r: (r.day, r.id)))
    layers: deque[list[int]] = deque()  # [receipt_id, остаток]
    result: list[Allocation] = []

    for sale in sorted(sales, key=lambda s: (s.day, s.id)):
        while incoming and incoming[0].day <= sale.day:
            receipt = incoming.popleft()
            layers.append([receipt.id, receipt.qty])

        available = sum(left for _, left in layers)
        if available < sale.qty:
            raise NotEnoughStock(sale, available)

        need = sale.qty
        while need:
            layer = layers[0]
            taken = min(need, layer[1])
            result.append(Allocation(sale.id, layer[0], taken))
            need -= taken
            layer[1] -= taken
            if not layer[1]:
                layers.popleft()

    return result
