-- =====================================================================
-- Baseline migration: all 9 tables for Fresh Picks
-- =====================================================================

-- ─── users ───────────────────────────────────────────────────────────
CREATE TABLE users (
    user_id VARCHAR(20) PRIMARY KEY,
    username VARCHAR(128) NOT NULL,
    password VARCHAR(256) NOT NULL,
    full_name VARCHAR(128) NOT NULL,
    email VARCHAR(128) NOT NULL,
    phone VARCHAR(128) NOT NULL,
    address VARCHAR(256) NOT NULL,
    reset_token_hash VARCHAR(128),
    reset_token_expires TIMESTAMPTZ,
    session_version INTEGER NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX uq_users_username ON users (username);
CREATE INDEX ix_users_email ON users (email);
CREATE INDEX ix_users_reset_token ON users (reset_token_hash);

-- ─── admins ──────────────────────────────────────────────────────────
CREATE TABLE admins (
    admin_id VARCHAR(20) PRIMARY KEY,
    username VARCHAR(128) NOT NULL,
    password VARCHAR(256) NOT NULL,
    admin_name VARCHAR(128) NOT NULL,
    email VARCHAR(128) NOT NULL,
    session_version INTEGER NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX uq_admins_username ON admins (username);

-- ─── products ────────────────────────────────────────────────────────
CREATE TABLE products (
    veg_id VARCHAR(20) PRIMARY KEY,
    category VARCHAR(128) NOT NULL,
    name VARCHAR(128) NOT NULL,
    stock_g INTEGER NOT NULL DEFAULT 0,
    price_per_1000g DECIMAL(12, 2) NOT NULL,
    tag VARCHAR(128),
    validity_days INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT stock_g_nonneg CHECK (stock_g >= 0)
);

CREATE INDEX ix_products_category ON products (category);
CREATE INDEX ix_products_stock ON products (stock_g);

-- ─── free_items ──────────────────────────────────────────────────────
CREATE TABLE free_items (
    vf_id VARCHAR(20) PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    stock_g INTEGER NOT NULL DEFAULT 0,
    free_qty_g INTEGER NOT NULL,
    CONSTRAINT stock_g_nonneg CHECK (stock_g >= 0)
);

-- ─── delivery_boys ───────────────────────────────────────────────────
CREATE TABLE delivery_boys (
    boy_id VARCHAR(20) PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    phone VARCHAR(128) NOT NULL,
    vehicle_no VARCHAR(128) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_assigned TIMESTAMPTZ
);

CREATE INDEX ix_delivery_boys_phone ON delivery_boys (phone);

-- ─── orders ──────────────────────────────────────────────────────────
CREATE TABLE orders (
    order_id VARCHAR(20) PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    total_amount DECIMAL(12, 2) NOT NULL,
    delivery_slot VARCHAR(128) NOT NULL,
    delivery_boy_id VARCHAR(20),
    status VARCHAR(128) NOT NULL DEFAULT 'Order Placed',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    razorpay_payment_id VARCHAR(128),
    deleted_at TIMESTAMPTZ,
    deleted_by VARCHAR(20),
    CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users (user_id),
    CONSTRAINT fk_orders_boy FOREIGN KEY (delivery_boy_id) REFERENCES delivery_boys (boy_id),
    CONSTRAINT fk_orders_deleted_by FOREIGN KEY (deleted_by) REFERENCES admins (admin_id),
    CONSTRAINT uq_orders_razorpay_payment_id UNIQUE (razorpay_payment_id)
);

CREATE INDEX ix_orders_user_id ON orders (user_id);
CREATE INDEX ix_orders_status ON orders (status);
CREATE INDEX ix_orders_created_at ON orders (created_at);

-- ─── order_items ─────────────────────────────────────────────────────
CREATE TABLE order_items (
    id SERIAL PRIMARY KEY,
    order_id VARCHAR(20) NOT NULL,
    item_id VARCHAR(20) NOT NULL,
    name VARCHAR(128) NOT NULL,
    qty_g INTEGER NOT NULL,
    price_at_order DECIMAL(12, 2) NOT NULL,
    is_free BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders (order_id),
    CONSTRAINT qty_g_positive CHECK (qty_g > 0)
);

CREATE INDEX ix_order_items_order_id ON order_items (order_id);

-- ─── cart_items ──────────────────────────────────────────────────────
CREATE TABLE cart_items (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    item_id VARCHAR(20) NOT NULL,
    name VARCHAR(128) NOT NULL,
    qty_g INTEGER NOT NULL,
    price_per_1000g DECIMAL(12, 2) NOT NULL,
    is_free BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT fk_cart_items_user FOREIGN KEY (user_id) REFERENCES users (user_id),
    CONSTRAINT uq_cart_user_item UNIQUE (user_id, item_id),
    CONSTRAINT qty_g_positive CHECK (qty_g > 0)
);

CREATE INDEX ix_cart_items_user_id ON cart_items (user_id);

-- ─── otp_verifications ───────────────────────────────────────────────
CREATE TABLE otp_verifications (
    id SERIAL PRIMARY KEY,
    client_token VARCHAR(48) NOT NULL,
    flow_key VARCHAR(128) NOT NULL,
    full_key VARCHAR(200) NOT NULL,
    otp_hash VARCHAR(128) NOT NULL,
    otp_salt VARCHAR(32) NOT NULL,
    recipient VARCHAR(256) NOT NULL,
    purpose VARCHAR(32) NOT NULL,
    reference VARCHAR(128),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    attempts INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT uq_otp_full_key UNIQUE (full_key)
);

CREATE INDEX ix_otp_expires ON otp_verifications (expires_at);
