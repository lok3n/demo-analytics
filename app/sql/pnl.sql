-- Прибыль и убытки по товарам и площадкам за период :date_from – :date_to.
-- Себестоимость и расходы сначала сворачиваются до одной строки на продажу,
-- иначе соединение «многие ко многим» размножило бы выручку.
WITH cost AS (
    SELECT a.sale_id, SUM(a.qty * r.unit_cost) AS cogs
    FROM fifo_allocations a
    JOIN receipts r ON r.id = a.receipt_id
    GROUP BY a.sale_id
),
expense AS (
    SELECT sale_id,
           SUM(CASE WHEN kind = 'commission' THEN amount ELSE 0 END) AS commission,
           SUM(CASE WHEN kind = 'logistics'  THEN amount ELSE 0 END) AS logistics,
           SUM(CASE WHEN kind = 'ads'        THEN amount ELSE 0 END) AS ads,
           SUM(amount) AS total
    FROM sale_expenses
    GROUP BY sale_id
)
SELECT p.id                                AS product_id,
       p.name                              AS product,
       m.code                              AS marketplace,
       SUM(s.qty)                          AS qty,
       SUM(s.qty * s.unit_price)           AS revenue,
       SUM(COALESCE(c.cogs, 0))            AS cogs,
       SUM(COALESCE(e.commission, 0))      AS commission,
       SUM(COALESCE(e.logistics, 0))       AS logistics,
       SUM(COALESCE(e.ads, 0))             AS ads,
       SUM(COALESCE(e.total, 0))           AS expenses,
       SUM(s.qty * s.unit_price - COALESCE(c.cogs, 0) - COALESCE(e.total, 0)) AS profit
FROM sales s
JOIN products p      ON p.id = s.product_id
JOIN marketplaces m  ON m.code = s.marketplace
LEFT JOIN cost c     ON c.sale_id = s.id
LEFT JOIN expense e  ON e.sale_id = s.id
WHERE s.sold_on BETWEEN :date_from AND :date_to
GROUP BY p.id, p.name, m.code
ORDER BY p.name, m.name;
