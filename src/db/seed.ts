// Seed script for Fresh Picks — synthetic data only
// Run with: npx tsx src/db/seed.ts

// Force module context for top-level await
export {};

const DB_URL =
  process.env.DATABASE_URL ??
  `postgresql://${process.env.POSTGRES_USER ?? "freshpicks"}:${process.env.POSTGRES_PASSWORD ?? ""}@${process.env.POSTGRES_HOST ?? "localhost"}:${process.env.POSTGRES_PORT ?? 5432}/${process.env.POSTGRES_DB ?? "freshpicks"}`;

const postgres = (await import("postgres")).default;

const client = postgres(DB_URL, { max: 1 });

// Shared bcrypt hash prefix for seed data (not a real working hash)
const PW = "$2b$12$LZm3g3m1F25Yy2Q7k8g4W.XW0Q8Lq3X7Z5R9J4K6M8N0P2Q4S6U";

const PRODUCTS = [
  // Leafy Greens (8)
  { id: "V1001", category: "Leafy Greens", name: "Spinach", stockG: 5000, price: "40.00", tag: "organic" },
  { id: "V1002", category: "Leafy Greens", name: "Cabbage", stockG: 8000, price: "25.00", tag: null },
  { id: "V1003", category: "Leafy Greens", name: "Lettuce", stockG: 3000, price: "60.00", tag: "organic" },
  { id: "V1004", category: "Leafy Greens", name: "Amaranthus", stockG: 4000, price: "30.00", tag: null },
  { id: "V1005", category: "Leafy Greens", name: "Methi", stockG: 2000, price: "35.00", tag: "organic" },
  { id: "V1006", category: "Leafy Greens", name: "Pumpkin Leaves", stockG: 3000, price: "20.00", tag: null },
  { id: "V1045", category: "Leafy Greens", name: "Drumstick Leaves", stockG: 1500, price: "25.00", tag: null },
  { id: "V1046", category: "Leafy Greens", name: "Shanku Pushpa", stockG: 1500, price: "30.00", tag: null },
  // Root Vegetables (6)
  { id: "V1007", category: "Root Vegetables", name: "Carrot", stockG: 10000, price: "30.00", tag: null },
  { id: "V1008", category: "Root Vegetables", name: "Beetroot", stockG: 7000, price: "35.00", tag: null },
  { id: "V1009", category: "Root Vegetables", name: "Radish", stockG: 8000, price: "20.00", tag: null },
  { id: "V1010", category: "Root Vegetables", name: "Sweet Potato", stockG: 12000, price: "40.00", tag: "organic" },
  { id: "V1011", category: "Root Vegetables", name: "Yam", stockG: 9000, price: "50.00", tag: null },
  { id: "V1012", category: "Root Vegetables", name: "Tapioca", stockG: 6000, price: "25.00", tag: null },
  // Beans & Peas (6)
  { id: "V1013", category: "Beans & Peas", name: "Green Beans", stockG: 5000, price: "60.00", tag: null },
  { id: "V1014", category: "Beans & Peas", name: "Broad Beans", stockG: 4000, price: "70.00", tag: null },
  { id: "V1015", category: "Beans & Peas", name: "Peas", stockG: 3000, price: "80.00", tag: null },
  { id: "V1016", category: "Beans & Peas", name: "French Beans", stockG: 4500, price: "65.00", tag: null },
  { id: "V1017", category: "Beans & Peas", name: "Cluster Beans", stockG: 3500, price: "55.00", tag: null },
  { id: "V1018", category: "Beans & Peas", name: "Horse Gram", stockG: 6000, price: "45.00", tag: null },
  // Fruits (6)
  { id: "V1019", category: "Fruits", name: "Tomato", stockG: 15000, price: "30.00", tag: null },
  { id: "V1020", category: "Fruits", name: "Brinjal", stockG: 8000, price: "35.00", tag: null },
  { id: "V1021", category: "Fruits", name: "Lady's Finger", stockG: 5000, price: "40.00", tag: "organic" },
  { id: "V1022", category: "Fruits", name: "Capsicum", stockG: 4000, price: "80.00", tag: null },
  { id: "V1023", category: "Fruits", name: "Cucumber", stockG: 10000, price: "25.00", tag: null },
  { id: "V1024", category: "Fruits", name: "Bitter Gourd", stockG: 3000, price: "45.00", tag: null },
  // Alliums (4)
  { id: "V1025", category: "Alliums", name: "Onion", stockG: 20000, price: "20.00", tag: null },
  { id: "V1026", category: "Alliums", name: "Garlic", stockG: 5000, price: "120.00", tag: "organic" },
  { id: "V1027", category: "Alliums", name: "Ginger", stockG: 5000, price: "80.00", tag: null },
  { id: "V1028", category: "Alliums", name: "Spring Onion", stockG: 3000, price: "30.00", tag: null },
  // Gourds (6)
  { id: "V1029", category: "Gourds", name: "Raw Papaya", stockG: 6000, price: "15.00", tag: null },
  { id: "V1030", category: "Gourds", name: "Snake Gourd", stockG: 4000, price: "30.00", tag: null },
  { id: "V1031", category: "Gourds", name: "Bottle Gourd", stockG: 7000, price: "25.00", tag: null },
  { id: "V1032", category: "Gourds", name: "Ash Gourd", stockG: 8000, price: "20.00", tag: null },
  { id: "V1033", category: "Gourds", name: "Ridge Gourd", stockG: 4000, price: "35.00", tag: null },
  { id: "V1034", category: "Gourds", name: "Ash Gourd White", stockG: 6000, price: "22.00", tag: null },
  // Spices & Herbs (6)
  { id: "V1035", category: "Spices & Herbs", name: "Curry Leaves", stockG: 2000, price: "20.00", tag: null },
  { id: "V1036", category: "Spices & Herbs", name: "Coriander Leaves", stockG: 2000, price: "20.00", tag: null },
  { id: "V1037", category: "Spices & Herbs", name: "Green Chilli", stockG: 5000, price: "30.00", tag: null },
  { id: "V1038", category: "Spices & Herbs", name: "Red Chilli", stockG: 3000, price: "80.00", tag: null },
  { id: "V1039", category: "Spices & Herbs", name: "Turmeric", stockG: 3000, price: "100.00", tag: "organic" },
  { id: "V1040", category: "Spices & Herbs", name: "Cinnamon", stockG: 2000, price: "150.00", tag: null },
  // Exotic (4)
  { id: "V1041", category: "Exotic", name: "French Beans", stockG: 3000, price: "90.00", tag: "imported" },
  { id: "V1042", category: "Exotic", name: "Corn", stockG: 5000, price: "40.00", tag: null },
  { id: "V1043", category: "Exotic", name: "Olives", stockG: 1000, price: "300.00", tag: "imported" },
  { id: "V1044", category: "Exotic", name: "Olive Oil", stockG: 2000, price: "250.00", tag: "imported" },
  // Miscellaneous (2)
  { id: "V1047", category: "Miscellaneous", name: "Lemon", stockG: 8000, price: "40.00", tag: null },
  { id: "V1048", category: "Miscellaneous", name: "Coconut", stockG: 3000, price: "35.00", tag: null },
];

async function run(): Promise<void> {
  console.log("Connecting to database...");

  try {
    // Clear existing data (reverse FK order)
    console.log("Clearing existing data...");
    await client`DELETE FROM order_items`;
    await client`DELETE FROM cart_items`;
    await client`DELETE FROM orders`;
    await client`DELETE FROM free_items`;
    await client`DELETE FROM products`;
    await client`DELETE FROM delivery_boys`;
    await client`DELETE FROM admins`;
    await client`DELETE FROM users`;

    // ─── Admins (2) ───
    console.log("Seeding 2 admins...");
    await client`INSERT INTO admins (admin_id, username, password, admin_name, email, session_version) VALUES
      ('A1001', 'admin', ${PW + 'A'}, 'Super Admin', 'admin@freshpicks.local', 0),
      ('A1002', 'operator', ${PW + 'B'}, 'Operator', 'operator@freshpicks.local', 0)`;

    // ─── Users (5) ───
    console.log("Seeding 5 users...");
    await client`INSERT INTO users (user_id, username, password, full_name, email, phone, address, session_version) VALUES
      ('U1001', 'arun', ${PW + '1'}, 'Arun Kumar', 'arun@example.com', '9876543210', '123, Main St, Chennai, 600001', 0),
      ('U1002', 'bella', ${PW + '2'}, 'Bella Rose', 'bella@example.com', '9876543211', '456, Anna Nagar, Chennai, 600040', 0),
      ('U1003', 'charles', ${PW + '3'}, 'Charles Dsouza', 'charles@example.com', '9876543212', '789, T Nagar, Chennai, 600017', 0),
      ('U1004', 'diana', ${PW + '4'}, 'Diana Priya', 'diana@example.com', '9876543213', '321, Velachery, Chennai, 600042', 0),
      ('U1005', 'emil', ${PW + '5'}, 'Emil John', 'emil@example.com', '9876543214', '654, Adyar, Chennai, 600020', 0)`;

    // ─── Products (48) ───
    console.log("Seeding 48 products...");
    const productValues = PRODUCTS.map(p =>
      `('${p.id}', '${p.category}', '${p.name}', ${p.stockG}, ${p.price}, ${p.tag ? `'${p.tag}'` : 'NULL'}, 1)`
    ).join(",\n      ");
    await client`INSERT INTO products (veg_id, category, name, stock_g, price_per_1000g, tag, validity_days) VALUES
      ${productValues}`;

    // ─── Free Items (2) ───
    console.log("Seeding 2 free items...");
    await client`INSERT INTO free_items (vf_id, name, stock_g, free_qty_g) VALUES
      ('VF1001', 'Curry Leaves', 24250, 50),
      ('VF1002', 'Coriander Leaves', 24250, 50)`;

    // ─── Delivery Boys (4) ───
    console.log("Seeding 4 delivery boys...");
    await client`INSERT INTO delivery_boys (boy_id, name, phone, vehicle_no, is_active, last_assigned) VALUES
      ('D1001', 'Kumar', '9999900001', 'TN01AB1234', true, NULL),
      ('D1002', 'Suresh', '9999900002', 'TN01CD5678', true, NULL),
      ('D1003', 'Ravi', '9999900003', 'TN01EF9012', true, NULL),
      ('D1004', 'Prakash', '9999900004', 'TN01GH3456', false, NULL)`;

    // ─── Orders (25) ───
    console.log("Seeding 25 orders...");
    const ORDER_STATUSES: string[] = [];
    for (let i = 0; i < 12; i++) ORDER_STATUSES.push("Order Placed");
    for (let i = 0; i < 4; i++) ORDER_STATUSES.push("Out for Delivery");
    for (let i = 0; i < 7; i++) ORDER_STATUSES.push("Delivered");
    for (let i = 0; i < 2; i++) ORDER_STATUSES.push("Cancelled");

    const SLOTS = ["Morning", "Afternoon", "Evening"];
    const ORDERS_ROWS: string[] = [];
    for (let i = 0; i < 25; i++) {
      const num = i + 1;
      const orderId = `ORD${String(num).padStart(4, "0")}`;
      const userId = `U100${((num - 1) % 5) + 1}`;
      const totalAmount = (200 + num * 50).toFixed(2);
      const deliverySlot = SLOTS[num % 3];
      const deliveryBoyId = num % 4 === 0 ? "NULL" : `'D100${(num % 3) + 1}'`;
      const status = ORDER_STATUSES[i];
      const createdAt = new Date(Date.now() - (25 - i) * 86400000).toISOString();
      const razorpayPaymentId = num <= 20 ? `'rzp_test_${num}'` : "NULL";
      ORDERS_ROWS.push(`('${orderId}', '${userId}', ${totalAmount}, '${deliverySlot}', ${deliveryBoyId}, '${status}', '${createdAt}', ${razorpayPaymentId}, NULL, NULL)`);
    }
    await client`INSERT INTO orders (order_id, user_id, total_amount, delivery_slot, delivery_boy_id, status, created_at, razorpay_payment_id, deleted_at, deleted_by) VALUES
      ${ORDERS_ROWS.join(",\n      ")}`;

    // ─── Order Items ───
    console.log("Seeding order items...");
    const ORDER_ITEM_ROWS: string[] = [];
    for (let i = 0; i < 60; i++) {
      const orderNum = (i % 25) + 1;
      const prodIdx = i % PRODUCTS.length;
      const prod = PRODUCTS[prodIdx];
      const orderId = `ORD${String(orderNum).padStart(4, "0")}`;
      const qtyG = 500 + (i * 100) % 2000;
      ORDER_ITEM_ROWS.push(`(DEFAULT, '${orderId}', '${prod.id}', '${prod.name}', ${qtyG}, ${prod.price}, false)`);
    }
    await client`INSERT INTO order_items (id, order_id, item_id, name, qty_g, price_at_order, is_free) VALUES
      ${ORDER_ITEM_ROWS.join(",\n      ")}`;

    // ─── Cart Items (3) ───
    console.log("Seeding cart items...");
    await client`INSERT INTO cart_items (id, user_id, item_id, name, qty_g, price_per_1000g, is_free) VALUES
      (DEFAULT, 'U1001', 'V1001', 'Spinach', 500, 40.00, false),
      (DEFAULT, 'U1001', 'V1025', 'Onion', 1000, 20.00, false),
      (DEFAULT, 'U1002', 'V1019', 'Tomato', 750, 30.00, false)`;

    console.log("Seed complete!");
  } catch (err) {
    console.error("Seed failed:", err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

run();
