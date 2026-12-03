CREATE TABLE catalog_snapshot (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    as_of date NOT NULL
);

CREATE TABLE catalog_products (
    id text PRIMARY KEY,
    position integer NOT NULL UNIQUE,
    name text NOT NULL,
    pack text NOT NULL,
    unit text NOT NULL,
    category text NOT NULL,
    source text NOT NULL,
    image text,
    nutrition jsonb
);

CREATE TABLE shifts (
    scope text PRIMARY KEY CHECK (scope IN ('demo', 'work')),
    version integer NOT NULL CHECK (version > 0),
    name text NOT NULL,
    warehouse_address text NOT NULL,
    warehouse_point jsonb
);

CREATE TABLE stock_products (
    scope text NOT NULL REFERENCES shifts ON DELETE CASCADE,
    id text NOT NULL,
    position integer NOT NULL,
    name text NOT NULL,
    unit text NOT NULL,
    stock integer NOT NULL CHECK (stock BETWEEN 0 AND 10000),
    base integer NOT NULL CHECK (base BETWEEN 0 AND 100),
    product_group text,
    expires_on date,
    lot_of text,
    pack text,
    catalog_id text REFERENCES catalog_products,
    category text,
    source text,
    image text,
    nutrition jsonb,
    PRIMARY KEY (scope, id),
    UNIQUE (scope, position)
);

-- Manual items have no catalog identity and can share an expiry date.
CREATE UNIQUE INDEX stock_catalog_lot ON stock_products (scope, catalog_id, expires_on)
    NULLS NOT DISTINCT WHERE catalog_id IS NOT NULL;

CREATE TABLE families (
    scope text NOT NULL REFERENCES shifts ON DELETE CASCADE,
    id text NOT NULL,
    position integer NOT NULL,
    name text NOT NULL,
    size integer NOT NULL CHECK (size BETWEEN 1 AND 30),
    address text NOT NULL,
    point jsonb,
    delivery_window text NOT NULL,
    notes text,
    picks jsonb NOT NULL,
    excluded jsonb,
    needs jsonb,
    PRIMARY KEY (scope, id),
    UNIQUE (scope, position)
);

CREATE TABLE packages (
    scope text NOT NULL REFERENCES shifts ON DELETE CASCADE,
    id text NOT NULL,
    position integer NOT NULL,
    number integer NOT NULL CHECK (number > 0),
    family_id text NOT NULL,
    status text NOT NULL CHECK (status IN ('planned', 'approved', 'packed', 'handedOff')),
    extra_id text,
    needs jsonb,
    PRIMARY KEY (scope, id),
    UNIQUE (scope, position),
    UNIQUE (scope, number),
    FOREIGN KEY (scope, family_id) REFERENCES families,
    FOREIGN KEY (scope, extra_id) REFERENCES stock_products
);

CREATE TABLE package_items (
    scope text NOT NULL,
    package_id text NOT NULL,
    product_id text NOT NULL,
    position integer NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (scope, package_id, product_id),
    UNIQUE (scope, package_id, position),
    FOREIGN KEY (scope, package_id) REFERENCES packages ON DELETE CASCADE,
    FOREIGN KEY (scope, product_id) REFERENCES stock_products
);

CREATE TABLE tickets (
    scope text NOT NULL REFERENCES shifts ON DELETE CASCADE,
    id text NOT NULL,
    position integer NOT NULL,
    product_group text NOT NULL,
    kind text,
    resolved boolean NOT NULL,
    comment text,
    suggested jsonb NOT NULL,
    pending jsonb,
    PRIMARY KEY (scope, id),
    UNIQUE (scope, position)
);

CREATE TABLE ticket_packages (
    scope text NOT NULL,
    ticket_id text NOT NULL,
    package_id text NOT NULL,
    position integer NOT NULL,
    PRIMARY KEY (scope, ticket_id, package_id),
    UNIQUE (scope, ticket_id, position),
    FOREIGN KEY (scope, ticket_id) REFERENCES tickets ON DELETE CASCADE,
    FOREIGN KEY (scope, package_id) REFERENCES packages
);

CREATE TABLE handoffs (
    scope text NOT NULL REFERENCES shifts ON DELETE CASCADE,
    id text NOT NULL,
    position integer NOT NULL,
    share_key text NOT NULL,
    volunteer text NOT NULL,
    created_at timestamptz NOT NULL,
    PRIMARY KEY (scope, id),
    UNIQUE (scope, position),
    UNIQUE (scope, share_key)
);

CREATE TABLE handoff_packages (
    scope text NOT NULL,
    handoff_id text NOT NULL,
    package_id text NOT NULL,
    position integer NOT NULL,
    PRIMARY KEY (scope, handoff_id, position),
    FOREIGN KEY (scope, handoff_id) REFERENCES handoffs ON DELETE CASCADE,
    FOREIGN KEY (scope, package_id) REFERENCES packages
);

CREATE TABLE shift_history (
    scope text NOT NULL REFERENCES shifts ON DELETE CASCADE,
    position integer NOT NULL,
    name text NOT NULL,
    families integer NOT NULL CHECK (families >= 0),
    handed_off integer NOT NULL CHECK (handed_off >= 0),
    completed_at timestamptz NOT NULL,
    PRIMARY KEY (scope, position)
);

CREATE TABLE courier_sheets (
    scope text NOT NULL REFERENCES shifts ON DELETE CASCADE,
    share_key text NOT NULL,
    volunteer text NOT NULL,
    origin jsonb NOT NULL,
    stops jsonb NOT NULL,
    PRIMARY KEY (scope, share_key)
);
