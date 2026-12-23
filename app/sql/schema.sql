-- Все деньги хранятся в копейках (INTEGER), чтобы суммы сходились без ошибок округления.

CREATE TABLE products (
    id    INTEGER PRIMARY KEY,
    name  TEXT NOT NULL UNIQUE
);

CREATE TABLE marketplaces (
    code  TEXT PRIMARY KEY,          -- 'ozon', 'wb'
    name  TEXT NOT NULL
);

-- Один товар на разных площадках имеет разные идентификаторы.
CREATE TABLE listings (
    marketplace  TEXT    NOT NULL REFERENCES marketplaces (code),
    external_id  TEXT    NOT NULL,
    product_id   INTEGER NOT NULL REFERENCES products (id),
    PRIMARY KEY (marketplace, external_id)
);

-- Поступление = партия товара со своей закупочной ценой.
CREATE TABLE receipts (
    id           INTEGER PRIMARY KEY,
    product_id   INTEGER NOT NULL REFERENCES products (id),
    received_on  TEXT    NOT NULL,   -- ISO-дата
    qty          INTEGER NOT NULL CHECK (qty > 0),
    unit_cost    INTEGER NOT NULL CHECK (unit_cost >= 0)
);
CREATE INDEX receipts_by_product ON receipts (product_id, received_on);

CREATE TABLE sales (
    id           INTEGER PRIMARY KEY,
    marketplace  TEXT    NOT NULL REFERENCES marketplaces (code),
    product_id   INTEGER NOT NULL REFERENCES products (id),
    external_id  TEXT,               -- номер операции на площадке; NULL у ручного ввода
    sold_on      TEXT    NOT NULL,
    qty          INTEGER NOT NULL CHECK (qty > 0),
    unit_price   INTEGER NOT NULL CHECK (unit_price >= 0),
    UNIQUE (marketplace, external_id)  -- повторная загрузка обновляет строку, а не дублирует
);
CREATE INDEX sales_by_date ON sales (sold_on);
CREATE INDEX sales_by_product ON sales (product_id, sold_on);

-- Расходы лежат строками: новый вид расхода не требует менять таблицу.
CREATE TABLE sale_expenses (
    sale_id  INTEGER NOT NULL REFERENCES sales (id) ON DELETE CASCADE,
    kind     TEXT    NOT NULL,       -- 'commission', 'logistics', 'ads'
    amount   INTEGER NOT NULL CHECK (amount >= 0),
    PRIMARY KEY (sale_id, kind)
);

-- Результат FIFO: сколько штук какой партии ушло в какую продажу.
-- Таблица производная, её всегда можно пересчитать из receipts и sales.
CREATE TABLE fifo_allocations (
    sale_id     INTEGER NOT NULL REFERENCES sales (id) ON DELETE CASCADE,
    receipt_id  INTEGER NOT NULL REFERENCES receipts (id) ON DELETE CASCADE,
    qty         INTEGER NOT NULL CHECK (qty > 0),
    PRIMARY KEY (sale_id, receipt_id)
);
CREATE INDEX allocations_by_receipt ON fifo_allocations (receipt_id);
