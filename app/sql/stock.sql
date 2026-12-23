-- Остаток каждой партии на конец дня :date_to.
-- Продажи после этой даты не учитываются, поэтому отчёт за прошлый период
-- показывает склад таким, каким он был тогда.
SELECT p.id                                         AS product_id,
       p.name                                       AS product,
       r.id                                         AS receipt_id,
       r.received_on,
       r.qty,
       r.unit_cost,
       r.qty - COALESCE(SUM(used.qty), 0)           AS qty_left,
       (r.qty - COALESCE(SUM(used.qty), 0)) * r.unit_cost AS value_left
FROM receipts r
JOIN products p ON p.id = r.product_id
LEFT JOIN (
    SELECT a.receipt_id, a.qty
    FROM fifo_allocations a
    JOIN sales s ON s.id = a.sale_id
    WHERE s.sold_on <= :date_to
) AS used ON used.receipt_id = r.id
WHERE r.received_on <= :date_to
GROUP BY r.id
ORDER BY p.name, r.received_on, r.id;
