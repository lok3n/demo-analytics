import pytest

from app.fifo import Allocation, Movement, NotEnoughStock, allocate


def test_sale_takes_oldest_batch_first_and_splits_between_batches():
    receipts = [Movement(1, "2026-12-01", 1), Movement(2, "2026-12-03", 3)]
    sales = [Movement(10, "2026-12-05", 2), Movement(11, "2026-12-06", 1)]

    assert allocate(receipts, sales) == [
        Allocation(sale_id=10, receipt_id=1, qty=1),
        Allocation(sale_id=10, receipt_id=2, qty=1),
        Allocation(sale_id=11, receipt_id=2, qty=1),
    ]


def test_order_of_input_does_not_matter():
    receipts = [Movement(2, "2026-12-03", 3), Movement(1, "2026-12-01", 1)]
    sales = [Movement(11, "2026-12-06", 1), Movement(10, "2026-12-05", 2)]

    assert [a.receipt_id for a in allocate(receipts, sales)] == [1, 2, 2]


def test_goods_cannot_be_sold_before_they_arrive():
    receipts = [Movement(1, "2026-12-01", 1), Movement(2, "2026-12-10", 100)]

    with pytest.raises(NotEnoughStock) as error:
        allocate(receipts, [Movement(10, "2026-12-05", 2)])

    assert error.value.available == 1
