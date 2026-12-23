import {
  pgTable,
  varchar,
  integer,
  boolean,
  timestamp,
  decimal,
  uniqueIndex,
  index,
  unique,
  serial,
  check,
  foreignKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const timestamptz = (name: string, config?: { withTimezone?: boolean }) =>
  timestamp(name, { withTimezone: true, mode: "date", ...config });

// ─── users ───
export const users = pgTable(
  "users",
  {
    userId: varchar("user_id", { length: 20 }).primaryKey(),
    username: varchar("username", { length: 128 }).notNull(),
    password: varchar("password", { length: 256 }).notNull(),
    fullName: varchar("full_name", { length: 128 }).notNull(),
    email: varchar("email", { length: 128 }).notNull(),
    phone: varchar("phone", { length: 128 }).notNull(),
    address: varchar("address", { length: 256 }).notNull(),
    resetTokenHash: varchar("reset_token_hash", { length: 128 }),
    resetTokenExpires: timestamptz("reset_token_expires"),
    sessionVersion: integer("session_version").notNull().default(0),
  },
  (table) => ({
    usernameIdx: uniqueIndex("uq_users_username").on(table.username),
    // FU3 D7: email is UNIQUE — email-anchored flows (verify-otp lookup,
    // password-reset/request rows[0]) must never hit duplicate accounts.
    // Migration 0001_warm_xavin: drops ix_users_email, creates
    // uq_users_email. Rollback = drop-constraint migration (revert this
    // line to a plain index + re-run drizzle-kit generate; name recorded
    // in .agents/tasks/session-check-hardening.md by the coordinator).
    emailIdx: uniqueIndex("uq_users_email").on(table.email),
    resetTokenIdx: index("ix_users_reset_token").on(table.resetTokenHash),
  }),
);

// ─── admins ───
export const admins = pgTable(
  "admins",
  {
    adminId: varchar("admin_id", { length: 20 }).primaryKey(),
    username: varchar("username", { length: 128 }).notNull(),
    password: varchar("password", { length: 256 }).notNull(),
    adminName: varchar("admin_name", { length: 128 }).notNull(),
    email: varchar("email", { length: 128 }).notNull(),
    sessionVersion: integer("session_version").notNull().default(0),
  },
  (table) => ({
    usernameIdx: uniqueIndex("uq_admins_username").on(table.username),
  }),
);

// ─── products ───
export const products = pgTable(
  "products",
  {
    vegId: varchar("veg_id", { length: 20 }).primaryKey(),
    category: varchar("category", { length: 128 }).notNull(),
    name: varchar("name", { length: 128 }).notNull(),
    stockG: integer("stock_g").notNull().default(0),
    pricePer1000g: decimal("price_per_1000g", { precision: 12, scale: 2 }).notNull(),
    tag: varchar("tag", { length: 128 }),
    validityDays: integer("validity_days").notNull().default(1),
  },
  (table) => ({
    stockCheck: check("stock_g_nonneg", sql`${table.stockG} >= 0`),
    categoryIdx: index("ix_products_category").on(table.category),
    stockIdx: index("ix_products_stock").on(table.stockG),
  }),
);

// ─── free_items ───
export const freeItems = pgTable(
  "free_items",
  {
    vfId: varchar("vf_id", { length: 20 }).primaryKey(),
    name: varchar("name", { length: 128 }).notNull(),
    stockG: integer("stock_g").notNull().default(0),
    freeQtyG: integer("free_qty_g").notNull(),
  },
  (table) => ({
    stockCheck: check("stock_g_nonneg", sql`${table.stockG} >= 0`),
  }),
);

// ─── delivery_boys ───
export const deliveryBoys = pgTable(
  "delivery_boys",
  {
    boyId: varchar("boy_id", { length: 20 }).primaryKey(),
    name: varchar("name", { length: 128 }).notNull(),
    phone: varchar("phone", { length: 128 }).notNull(),
    vehicleNo: varchar("vehicle_no", { length: 128 }).notNull(),
    isActive: boolean("is_active").notNull().default(true),
    lastAssigned: timestamptz("last_assigned"),
  },
  (table) => ({
    phoneIdx: index("ix_delivery_boys_phone").on(table.phone),
  }),
);

// ─── orders ───
export const orders = pgTable(
  "orders",
  {
    orderId: varchar("order_id", { length: 20 }).primaryKey(),
    userId: varchar("user_id", { length: 20 }).notNull(),
    totalAmount: decimal("total_amount", { precision: 12, scale: 2 }).notNull(),
    deliverySlot: varchar("delivery_slot", { length: 128 }).notNull(),
    deliveryBoyId: varchar("delivery_boy_id", { length: 20 }),
    status: varchar("status", { length: 128 }).notNull().default("Order Placed"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    razorpayPaymentId: varchar("razorpay_payment_id", { length: 128 }),
    deletedAt: timestamptz("deleted_at"),
    deletedBy: varchar("deleted_by", { length: 20 }),
  },
  (table) => ({
    userFk: foreignKey({
      columns: [table.userId],
      foreignColumns: [users.userId],
    }),
    boyFk: foreignKey({
      columns: [table.deliveryBoyId],
      foreignColumns: [deliveryBoys.boyId],
    }),
    deletedByFk: foreignKey({
      columns: [table.deletedBy],
      foreignColumns: [admins.adminId],
    }),
    razorpayUq: unique("uq_orders_razorpay_payment_id").on(table.razorpayPaymentId),
    userIdx: index("ix_orders_user_id").on(table.userId),
    statusIdx: index("ix_orders_status").on(table.status),
    createdAtIdx: index("ix_orders_created_at").on(table.createdAt),
  }),
);

// ─── order_items ───
export const orderItems = pgTable(
  "order_items",
  {
    id: serial("id").primaryKey(),
    orderId: varchar("order_id", { length: 20 }).notNull(),
    itemId: varchar("item_id", { length: 20 }).notNull(),
    name: varchar("name", { length: 128 }).notNull(),
    qtyG: integer("qty_g").notNull(),
    priceAtOrder: decimal("price_at_order", { precision: 12, scale: 2 }).notNull(),
    isFree: boolean("is_free").notNull().default(false),
  },
  (table) => ({
    orderFk: foreignKey({
      columns: [table.orderId],
      foreignColumns: [orders.orderId],
    }),
    qtyCheck: check("qty_g_positive", sql`${table.qtyG} > 0`),
    orderIdIdx: index("ix_order_items_order_id").on(table.orderId),
  }),
);

// ─── cart_items ───
export const cartItems = pgTable(
  "cart_items",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id", { length: 20 }).notNull(),
    itemId: varchar("item_id", { length: 20 }).notNull(),
    name: varchar("name", { length: 128 }).notNull(),
    qtyG: integer("qty_g").notNull(),
    pricePer1000g: decimal("price_per_1000g", { precision: 12, scale: 2 }).notNull(),
    isFree: boolean("is_free").notNull().default(false),
  },
  (table) => ({
    userFk: foreignKey({
      columns: [table.userId],
      foreignColumns: [users.userId],
    }),
    userItemUq: unique("uq_cart_user_item").on(table.userId, table.itemId),
    qtyCheck: check("qty_g_positive", sql`${table.qtyG} > 0`),
    userIdx: index("ix_cart_items_user_id").on(table.userId),
  }),
);

// ─── otp_verifications ───
export const otpVerifications = pgTable(
  "otp_verifications",
  {
    id: serial("id").primaryKey(),
    clientToken: varchar("client_token", { length: 48 }).notNull(),
    flowKey: varchar("flow_key", { length: 128 }).notNull(),
    fullKey: varchar("full_key", { length: 200 }).notNull(),
    otpHash: varchar("otp_hash", { length: 128 }).notNull(),
    otpSalt: varchar("otp_salt", { length: 32 }).notNull(),
    recipient: varchar("recipient", { length: 256 }).notNull(),
    purpose: varchar("purpose", { length: 32 }).notNull(),
    reference: varchar("reference", { length: 128 }),
    expiresAt: timestamptz("expires_at").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
  },
  (table) => ({
    fullKeyUq: unique("uq_otp_full_key").on(table.fullKey),
    expiresIdx: index("ix_otp_expires").on(table.expiresAt),
  }),
);

export const tableNames = [
  "users",
  "admins",
  "products",
  "free_items",
  "delivery_boys",
  "orders",
  "order_items",
  "cart_items",
  "otp_verifications",
] as const;

export const expectedColumnCounts: Record<string, number> = {
  users: 10,
  admins: 6,
  products: 7,
  free_items: 4,
  delivery_boys: 6,
  orders: 10,
  order_items: 7,
  cart_items: 7,
  otp_verifications: 12,
};
