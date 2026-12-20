CREATE TABLE "admins" (
	"admin_id" varchar(20) PRIMARY KEY NOT NULL,
	"username" varchar(128) NOT NULL,
	"password" varchar(256) NOT NULL,
	"admin_name" varchar(128) NOT NULL,
	"email" varchar(128) NOT NULL,
	"session_version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cart_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" varchar(20) NOT NULL,
	"item_id" varchar(20) NOT NULL,
	"name" varchar(128) NOT NULL,
	"qty_g" integer NOT NULL,
	"price_per_1000g" numeric(12, 2) NOT NULL,
	"is_free" boolean DEFAULT false NOT NULL,
	CONSTRAINT "uq_cart_user_item" UNIQUE("user_id","item_id"),
	CONSTRAINT "qty_g_positive" CHECK ("cart_items"."qty_g" > 0)
);
--> statement-breakpoint
CREATE TABLE "delivery_boys" (
	"boy_id" varchar(20) PRIMARY KEY NOT NULL,
	"name" varchar(128) NOT NULL,
	"phone" varchar(128) NOT NULL,
	"vehicle_no" varchar(128) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_assigned" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "free_items" (
	"vf_id" varchar(20) PRIMARY KEY NOT NULL,
	"name" varchar(128) NOT NULL,
	"stock_g" integer DEFAULT 0 NOT NULL,
	"free_qty_g" integer NOT NULL,
	CONSTRAINT "stock_g_nonneg" CHECK ("free_items"."stock_g" >= 0)
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" varchar(20) NOT NULL,
	"item_id" varchar(20) NOT NULL,
	"name" varchar(128) NOT NULL,
	"qty_g" integer NOT NULL,
	"price_at_order" numeric(12, 2) NOT NULL,
	"is_free" boolean DEFAULT false NOT NULL,
	CONSTRAINT "qty_g_positive" CHECK ("order_items"."qty_g" > 0)
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"order_id" varchar(20) PRIMARY KEY NOT NULL,
	"user_id" varchar(20) NOT NULL,
	"total_amount" numeric(12, 2) NOT NULL,
	"delivery_slot" varchar(128) NOT NULL,
	"delivery_boy_id" varchar(20),
	"status" varchar(128) DEFAULT 'Order Placed' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"razorpay_payment_id" varchar(128),
	"deleted_at" timestamp with time zone,
	"deleted_by" varchar(20),
	CONSTRAINT "uq_orders_razorpay_payment_id" UNIQUE("razorpay_payment_id")
);
--> statement-breakpoint
CREATE TABLE "otp_verifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_token" varchar(48) NOT NULL,
	"flow_key" varchar(128) NOT NULL,
	"full_key" varchar(200) NOT NULL,
	"otp_hash" varchar(128) NOT NULL,
	"otp_salt" varchar(32) NOT NULL,
	"recipient" varchar(256) NOT NULL,
	"purpose" varchar(32) NOT NULL,
	"reference" varchar(128),
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "uq_otp_full_key" UNIQUE("full_key")
);
--> statement-breakpoint
CREATE TABLE "products" (
	"veg_id" varchar(20) PRIMARY KEY NOT NULL,
	"category" varchar(128) NOT NULL,
	"name" varchar(128) NOT NULL,
	"stock_g" integer DEFAULT 0 NOT NULL,
	"price_per_1000g" numeric(12, 2) NOT NULL,
	"tag" varchar(128),
	"validity_days" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "stock_g_nonneg" CHECK ("products"."stock_g" >= 0)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"user_id" varchar(20) PRIMARY KEY NOT NULL,
	"username" varchar(128) NOT NULL,
	"password" varchar(256) NOT NULL,
	"full_name" varchar(128) NOT NULL,
	"email" varchar(128) NOT NULL,
	"phone" varchar(128) NOT NULL,
	"address" varchar(256) NOT NULL,
	"reset_token_hash" varchar(128),
	"reset_token_expires" timestamp with time zone,
	"session_version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_user_id_users_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("order_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_delivery_boy_id_delivery_boys_boy_id_fk" FOREIGN KEY ("delivery_boy_id") REFERENCES "public"."delivery_boys"("boy_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_deleted_by_admins_admin_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."admins"("admin_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_admins_username" ON "admins" USING btree ("username");--> statement-breakpoint
CREATE INDEX "ix_cart_items_user_id" ON "cart_items" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "ix_delivery_boys_phone" ON "delivery_boys" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "ix_order_items_order_id" ON "order_items" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "ix_orders_user_id" ON "orders" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "ix_orders_status" ON "orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ix_orders_created_at" ON "orders" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ix_otp_expires" ON "otp_verifications" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "ix_products_category" ON "products" USING btree ("category");--> statement-breakpoint
CREATE INDEX "ix_products_stock" ON "products" USING btree ("stock_g");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_users_username" ON "users" USING btree ("username");--> statement-breakpoint
CREATE INDEX "ix_users_email" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "ix_users_reset_token" ON "users" USING btree ("reset_token_hash");