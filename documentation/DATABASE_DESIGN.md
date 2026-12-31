# Database Design — Restora

**Document Status:** Phase 0 Blueprint (Awaiting Approval)  
**Database Engine:** PostgreSQL 17/18  
**ORM:** Prisma (paired with SQL migrations for composite constraints, partial unique indexes, triggers, and RLS policies)

---

## 1. Core Database Conventions

1. **Primary Keys:** `UUID` across all operational tables to prevent enumerable ID leakage across tenants (`id UUID PRIMARY KEY DEFAULT gen_random_uuid()`).
2. **Timestamps:** Always `TIMESTAMPTZ` (`UTC` stored in PostgreSQL; formatted to `restaurant.timezone`, default `Asia/Kolkata`, at presentation/export boundaries).
3. **Monetary & Quantity Types:**
   - Currency (INR): `NUMERIC(12, 2)` — never `FLOAT` or `DOUBLE PRECISION`.
   - Inventory/Recipe quantities: `NUMERIC(12, 3)`.
   - Geographic coordinates: `NUMERIC(9, 6)` (`latitude`, `longitude`).
   - Percentages / tax rates: `NUMERIC(5, 2)`.
4. **Tenant & Branch Composite Integrity:**
   - `branches` carries `UNIQUE (restaurant_id, id)`.
   - Every branch-scoped operational or financial table includes `restaurant_id UUID NOT NULL` and `branch_id UUID NOT NULL` with a composite foreign key `FOREIGN KEY (restaurant_id, branch_id) REFERENCES branches (restaurant_id, id)`.
   - This database-level invariant makes it physically impossible for a row in Restaurant A or Branch 1 to reference a parent record in Restaurant B or Branch 2.
5. **Soft Deactivation vs Hard Delete:**
   - Master data (`restaurants`, `branches`, `users`, `menu_items`, `staff_profiles`, `suppliers`) uses status flags (`ACTIVE`, `INACTIVE`, `SUSPENDED`) rather than destructive deletes so historical orders and financial records preserve referential integrity.
   - Financial ledgers, orders, payments, inventory movements, and `audit_logs` are **never deleted**.
6. **Immutable Audit Trail:**
   - PostgreSQL role permissions revoke `UPDATE` and `DELETE` on `audit_logs` for the API runtime role (`REVOKE UPDATE, DELETE ON audit_logs FROM restora_api`), reinforced by a `BEFORE UPDATE OR DELETE` trigger raising an exception.

---

## 2. Schema Domains & Table Specifications

### 2.1 Platform, Restaurants & Branches

| Table | Key Columns | Constraints & Purpose |
| :--- | :--- | :--- |
| `restaurants` | `id`, `name`, `slug` (UNIQUE), `code` (UNIQUE), `logo_url`, `status`, `currency` (`'INR'`), `timezone` (`'Asia/Kolkata'`), `created_by_id`, `created_at`, `updated_at` | Root tenant entity. Unlimited rows. `slug` powers Customer PWA `/r/:slug` routing. |
| `branches` | `id`, `restaurant_id` (FK), `name`, `slug`, `code`, `address_line1`, `address_line2`, `city`, `state`, `postal_code`, `latitude`, `longitude`, `phone`, `status` (`ACTIVE \| INACTIVE \| MAINTENANCE \| ARCHIVED`), `is_accepting_online_orders`, `opening_hours_json` (JSONB), `upi_vpa`, `upi_payee_name`, `upi_qr_note`, `created_at`, `updated_at` | Unlimited dynamic branches per restaurant. `UNIQUE (restaurant_id, id)`, `UNIQUE (restaurant_id, slug)`, `UNIQUE (restaurant_id, code)`. Independent UPI & lifecycle status flags. |
| `branch_delivery_configs` | `id`, `restaurant_id`, `branch_id`, `per_km_rate` (default `12.00`), `minimum_fee` (default `40.00`), `max_radius_km` (default `50.00`), `rounding_mode`, `is_active`, `effective_from`, `updated_by_id`, `created_at` | Versioned or active delivery pricing rules per branch. Historical orders store a snapshot so rule updates never mutate past order fees. |

---

### 2.2 Users, Authentication, RBAC & Explicit Grants

| Table | Key Columns | Constraints & Purpose |
| :--- | :--- | :--- |
| `users` | `id`, `full_name`, `email` (UNIQUE nullable), `phone` (UNIQUE nullable), `password_hash`, `is_super_admin` (BOOLEAN default `false`), `status`, `token_version` (INT default `1`), `failed_login_count`, `locked_until`, `last_login_at`, `created_at`, `updated_at` | Global identity table (`email` or `phone` required via CHECK constraint). `password_hash` uses Argon2id. |
| `refresh_sessions` | `id`, `user_id` (FK), `token_hash` (UNIQUE), `token_family_id`, `client_type` (`ADMIN_WEB \| MOBILE_APP \| CUSTOMER_PWA \| WORKER`), `device_name`, `ip_address`, `user_agent`, `expires_at`, `revoked_at`, `created_at` | Supports refresh token rotation, reuse attack detection (revoke entire `token_family_id`), and per-device session revocation. |
| `password_reset_tokens` | `id`, `user_id` (FK), `token_hash` (UNIQUE), `issued_by_user_id`, `requested_ip`, `expires_at`, `used_at`, `created_at` | Single-use SHA-256 hashed expiring reset tokens for password reset flows without exposing raw tokens in HTTP responses. |
| `roles` | `id`, `restaurant_id` (nullable FK), `code`, `name`, `scope_level` (`PLATFORM \| RESTAURANT \| BRANCH`), `is_system`, `description`, `created_at` | System template roles (`restaurant_id IS NULL`) plus optional custom restaurant roles. |
| `permissions` | `id`, `code` (UNIQUE), `module`, `action`, `is_financial` (BOOLEAN), `description` | Authoritative list of fine-grained permissions. `is_financial` flags permissions gated by `FinancialAccessGrant` / branch owner rules. |
| `role_permissions` | `role_id` (FK), `permission_id` (FK) | `PRIMARY KEY (role_id, permission_id)`. Maps permissions to roles identically across desktop and mobile. |
| `user_branch_assignments` | `id`, `user_id` (FK), `restaurant_id` (FK), `branch_id` (nullable FK), `role_id` (FK), `is_owner` (BOOLEAN), `status`, `assigned_by_id`, `created_at`, `updated_at` | Links users to restaurants and specific branches. Owners (e.g., Dhruv, Nitin, Dad) each hold branch-scoped assignments (`is_owner = true`). |
| `cross_branch_view_grants` | `id`, `restaurant_id` (FK), `target_branch_id` (FK), `grantee_user_id` (FK), `granted_by_user_id` (FK), `allowed_modules` (TEXT[]), `reason`, `expires_at`, `revoked_at`, `created_at` | Explicit **view-only, strictly non-financial** cross-branch visibility inside the same restaurant. Backend rejects any financial module in `allowed_modules`. |
| `financial_access_grants` | `id`, `restaurant_id` (FK), `branch_id` (FK), `grantee_user_id` (FK), `granted_by_owner_id` (FK), `access_level` (`READ_ONLY \| READ_WRITE`), `reason`, `expires_at`, `revoked_at`, `created_at` | Explicit authorization required before Super Admin (Jayesh) or a non-owner can view a branch's financial records. Composite FK ensures branch belongs to restaurant. |

---

### 2.3 Customers & Menu Catalog

| Table | Key Columns | Constraints & Purpose |
| :--- | :--- | :--- |
| `customers` | `id`, `restaurant_id` (FK), `full_name`, `phone`, `email`, `notes`, `status`, `created_at`, `updated_at` | `UNIQUE (restaurant_id, phone)`. Restaurant-scoped customer identity. |
| `customer_addresses` | `id`, `restaurant_id`, `customer_id` (FK), `label`, `address_line`, `landmark`, `city`, `postal_code`, `latitude`, `longitude`, `is_default`, `created_at` | Saved delivery locations per restaurant customer. |
| `menu_categories` | `id`, `restaurant_id` (FK), `name`, `description`, `sort_order`, `is_active`, `created_at`, `updated_at` | `UNIQUE (restaurant_id, name)`. Shared restaurant menu categories. |
| `menu_items` | `id`, `restaurant_id` (FK), `category_id` (FK), `name`, `slug`, `description`, `image_path`, `food_type` (`VEG \| EGG \| NON_VEG`), `base_price` (`NUMERIC(12,2)`), `tax_rate_percent` (`NUMERIC(5,2)`), `prep_time_minutes`, `is_active`, `created_at`, `updated_at` | Shared base menu catalog (`UNIQUE (restaurant_id, slug)`). |
| `menu_item_modifiers` | `id`, `restaurant_id`, `menu_item_id` (FK), `group_name`, `option_name`, `price_delta` (`NUMERIC(12,2)`), `is_required`, `is_active` | Variants/add-ons (e.g., Extra Egg, Butter, Half/Full). |
| `branch_menu_items` | `id`, `restaurant_id`, `branch_id`, `menu_item_id` (FK), `is_available` (BOOLEAN), `price_override` (`NUMERIC(12,2)` nullable), `unavailable_reason`, `updated_at` | `UNIQUE (branch_id, menu_item_id)`. Allows branches to share initial menu & prices while toggling stock-outs or branch overrides independently. |

---

### 2.4 Orders, Advance Orders, Kitchen, Delivery & Payments

| Table | Key Columns | Constraints & Purpose |
| :--- | :--- | :--- |
| `orders` | `id`, `restaurant_id`, `branch_id`, `order_number`, `tracking_token` (UNIQUE), `customer_id` (nullable FK), `customer_name_snapshot`, `customer_phone_snapshot`, `order_channel` (`ONLINE \| WALK_IN`), `order_type` (`DELIVERY \| PICKUP \| DINE_IN`), `is_advance_order`, `scheduled_for`, `status` (`NEW \| ACCEPTED \| PREPARING \| READY \| DISPATCHED \| COMPLETED`), `payment_method` (`UPI \| CASH`), `payment_status` (`PENDING \| CUSTOMER_CLAIMED \| VERIFIED \| FAILED \| ADJUSTED`), `subtotal_amount`, `tax_amount`, `delivery_fee_amount`, `discount_amount`, `total_amount`, `delivery_distance_meters`, `delivery_rule_snapshot` (JSONB), `delivery_address_snapshot` (JSONB), `special_instructions`, `idempotency_key`, `client_sync_id`, `created_by_user_id`, `created_at`, `updated_at` | `UNIQUE (branch_id, order_number)`. `CHECK` constraint enforces online orders cannot use `CASH` (`order_channel = 'ONLINE' => payment_method = 'UPI'`). Stores permanent snapshots of delivery distance, fee, rule, and address. |
| `order_items` | `id`, `restaurant_id`, `branch_id`, `order_id` (FK), `menu_item_id` (FK), `item_name_snapshot`, `unit_price_snapshot`, `quantity` (INT `> 0`), `modifiers_snapshot` (JSONB), `line_total`, `notes` | Immutable line items locked to order creation prices. |
| `order_status_history` | `id`, `restaurant_id`, `branch_id`, `order_id` (FK), `from_status`, `to_status`, `changed_by_user_id`, `notes`, `changed_at` | Full lifecycle audit for `NEW → ACCEPTED → PREPARING → READY → DISPATCHED → COMPLETED`. |
| `advance_order_reminders` | `id`, `restaurant_id`, `branch_id`, `order_id` (FK), `remind_at`, `status` (`PENDING \| SENT \| ACKNOWLEDGED \| FAILED`), `sent_at`, `acknowledged_by_user_id`, `created_at` | Background worker queries `WHERE status = 'PENDING' AND remind_at <= NOW()`. |
| `kitchen_tickets` | `id`, `restaurant_id`, `branch_id`, `order_id` (UNIQUE FK), `ticket_number`, `status` (`QUEUED \| PREPARING \| READY \| SERVED`), `started_at`, `ready_at`, `assigned_staff_id`, `created_at`, `updated_at` | Strictly branch-scoped KDS queue. Kitchen queries always filter by authenticated user's `branch_id`. |
| `delivery_assignments` | `id`, `restaurant_id`, `branch_id`, `order_id` (UNIQUE FK), `rider_user_id` (nullable FK), `status` (`UNASSIGNED \| ASSIGNED \| OUT_FOR_DELIVERY \| DELIVERED \| DELIVERY_ISSUE`), `assigned_at`, `dispatched_at`, `delivered_at`, `delivery_note` | Rider assignment and dispatch tracking per branch. |
| `payment_transactions` | `id`, `restaurant_id`, `branch_id`, `order_id` (FK), `method` (`UPI \| CASH`), `amount`, `status` (`INITIATED \| CUSTOMER_SUBMITTED \| VERIFIED \| REJECTED`), `upi_vpa_snapshot`, `upi_txn_ref`, `utr_number`, `customer_submitted_at`, `verified_by_user_id`, `verified_at`, `rejection_reason`, `idempotency_key`, `created_at` | Tracks UPI intent/QR prefill, optional customer UTR claim, and **mandatory manual staff verification** (`verified_by_user_id`, `verified_at`). |
| `order_corrections` | `id`, `restaurant_id`, `branch_id`, `order_id` (FK), `correction_type` (`REFUND \| PRICE_ADJUSTMENT \| EXCEPTION_VOID`), `amount`, `reason`, `created_by_user_id`, `approved_by_user_id`, `audit_log_id`, `created_at` | Replaces casual deletion/cancellation with controlled, auditable records. |

---

### 2.5 Branch Financials, Staff, Attendance & Payroll

> **Isolation Rule:** Every table in Section 2.5 and 2.6 belongs strictly to a single `(restaurant_id, branch_id)` pair. Queries never aggregate across branches.

| Table | Key Columns | Constraints & Purpose |
| :--- | :--- | :--- |
| `daily_sales_closes` | `id`, `restaurant_id`, `branch_id`, `business_date`, `cash_sales_total`, `upi_sales_total`, `gross_sales_total`, `refund_adjustment_total`, `order_count`, `declared_cash_amount`, `cash_variance_amount`, `status` (`OPEN \| CLOSED`), `notes`, `closed_by_user_id`, `closed_at` | `UNIQUE (branch_id, business_date)`. End-of-day branch register reconciliation. |
| `manual_sale_entries` | `id`, `restaurant_id`, `branch_id`, `sale_date`, `channel` (`DINE_IN \| TAKEAWAY \| DELIVERY`), `payment_method` (`CASH \| UPI \| CARD \| OTHER`), `gross_amount`, `discount_amount`, `refund_amount`, `net_amount`, `order_count`, `notes`, `recorded_by_user_id` | Manual daily sales entries keeping sales channel and payment method independent. |
| `expenses` | `id`, `restaurant_id`, `branch_id`, `category` (`RAW_MATERIALS \| VEGETABLES \| GROCERY \| GAS \| ELECTRICITY \| RENT \| STAFF \| REPAIRS \| PACKAGING \| TRANSPORT \| CLEANING \| OTHER`), `expense_date`, `amount`, `payment_method`, `vendor_name`, `notes`, `receipt_image_data`, `recorded_by_user_id` | Branch-level operating expenses with optional receipt image attachment. |
| `staff_profiles` | `id`, `restaurant_id`, `branch_id`, `user_id` (nullable FK), `employee_code`, `full_name`, `phone`, `designation`, `joining_date`, `salary_type` (`MONTHLY \| DAILY \| HOURLY`), `base_salary_rate`, `employment_status` (`ACTIVE \| ON_LEAVE \| TERMINATED`), `created_at`, `updated_at` | `UNIQUE (branch_id, employee_code)`. Staff profiles with branch assignment & transfer tracking (`staff_transfer_histories`). |
| `staff_transfer_histories` | `id`, `restaurant_id`, `staff_profile_id` (FK), `from_branch_id`, `to_branch_id`, `effective_date`, `reason`, `transferred_by_user_id` | Immutable history of staff transfers between branches inside the same restaurant. |
| `attendance_records` | `id`, `restaurant_id`, `branch_id`, `staff_profile_id` (FK), `attendance_date`, `status` (`PRESENT \| ABSENT \| HALF_DAY \| LEAVE`), `overtime_minutes`, `notes`, `marked_by_user_id` | `UNIQUE (branch_id, staff_profile_id, attendance_date)`. |
| `payroll_runs` | `id`, `restaurant_id`, `branch_id`, `period_start`, `period_end`, `status` (`DRAFT \| FINALIZED \| PAID`), `total_gross`, `total_net`, `finalized_by_user_id`, `finalized_at` | `UNIQUE (branch_id, period_start, period_end)`. |
| `payroll_entries` | `id`, `restaurant_id`, `branch_id`, `payroll_run_id` (FK), `staff_profile_id` (FK), `base_salary`, `overtime_pay`, `bonuses`, `advances_deducted`, `deductions`, `net_pay`, `paid_amount`, `outstanding_amount`, `status` (`UNPAID \| PARTIAL \| PAID`) | Employee payroll calculation; `payroll_payments` tracks partial/full disbursements without double-counting in P&L. |

---

### 2.6 Inventory, Recipes, Suppliers & Purchases

| Table | Key Columns | Constraints & Purpose |
| :--- | :--- | :--- |
| `suppliers` | `id`, `restaurant_id`, `branch_id`, `name`, `contact_name`, `phone`, `email`, `gst_number`, `address`, `status`, `created_at`, `updated_at` | Branch-scoped vendors (e.g., egg wholesaler, oil supplier). |
| `inventory_items` | `id`, `restaurant_id`, `branch_id`, `sku`, `name`, `unit` (`KG \| G \| L \| ML \| PCS`), `current_stock` (`NUMERIC(12,3)`), `reorder_level`, `average_unit_cost` (`NUMERIC(12,2)`), `is_active`, `created_at`, `updated_at` | `UNIQUE (branch_id, sku)`. Current stock is updated transactionally alongside `inventory_ledger`. |
| `inventory_ledger` | `id`, `restaurant_id`, `branch_id`, `inventory_item_id` (FK), `movement_type` (`OPENING \| PURCHASE \| RECIPE_DEDUCTION \| WASTAGE \| MANUAL_ADJUSTMENT`), `quantity_delta` (`NUMERIC(12,3)`), `unit_cost_snapshot`, `reference_type`, `reference_id`, `notes`, `created_by_user_id`, `idempotency_key`, `created_at` | Immutable stock movement journal preventing lost updates during offline sync. |
| `recipes` | `id`, `restaurant_id`, `branch_id` (nullable), `menu_item_id` (FK), `yield_quantity`, `notes`, `updated_at` | Links `MenuItem` to ingredients. Costing always computes using the requesting branch's `inventory_items.average_unit_cost`. |
| `recipe_ingredients` | `id`, `recipe_id` (FK), `inventory_item_id` (nullable FK), `ingredient_name`, `quantity_required` (`NUMERIC(12,3)`), `unit` | Ingredient breakdown per menu item. |
| `purchase_orders` | `id`, `restaurant_id`, `branch_id`, `supplier_id` (FK), `invoice_number`, `purchase_date`, `subtotal_amount`, `tax_amount`, `total_amount`, `payment_status` (`UNPAID \| PARTIAL \| PAID`), `notes`, `created_by_user_id`, `idempotency_key`, `created_at` | Branch-scoped supply purchases. Receiving a purchase creates corresponding `PURCHASE` entries in `inventory_ledger`. |
| `purchase_order_items` | `id`, `restaurant_id`, `branch_id`, `purchase_order_id` (FK), `inventory_item_id` (FK), `quantity`, `unit_cost`, `line_total` | Purchase line items updating weighted average cost. |

---

### 2.7 Notifications, Audit Logs, Backups & Sync Idempotency

| Table | Key Columns | Constraints & Purpose |
| :--- | :--- | :--- |
| `notifications` | `id`, `restaurant_id` (nullable), `branch_id` (nullable), `user_id` (FK), `type`, `title`, `body`, `metadata_json` (JSONB), `is_read`, `read_at`, `created_at` | User-targeted operational/reminder notifications. |
| `audit_logs` | `id`, `restaurant_id` (nullable), `branch_id` (nullable), `actor_user_id` (nullable), `actor_role_code`, `client_platform` (`ADMIN_WEB \| MOBILE_APP \| CUSTOMER_PWA \| WORKER`), `action`, `entity_type`, `entity_id`, `before_json` (JSONB), `after_json` (JSONB), `ip_address`, `user_agent`, `correlation_id`, `created_at` | Append-only audit log. Indexed on `(restaurant_id, branch_id, created_at DESC)` and `(actor_user_id, created_at DESC)`. |
| `backup_jobs` | `id`, `scope` (`PLATFORM \| RESTAURANT \| BRANCH`), `restaurant_id` (nullable), `branch_id` (nullable), `initiated_by_user_id`, `status`, `file_path`, `checksum_sha256`, `size_bytes`, `encryption_alg`, `notes`, `created_at`, `completed_at` | Tracks automated and manual backups + checksums. |
| `idempotency_records` | `id`, `scope_key`, `idempotency_key`, `request_hash`, `response_status`, `response_body` (JSONB), `created_at`, `expires_at` | `UNIQUE (scope_key, idempotency_key)`. Guarantees safe offline replay & prevents duplicate orders/payments. |

---

## 3. Indexing & Performance Strategy

1. **Tenant-First Composite B-Tree Indexes:**
   - `orders (restaurant_id, branch_id, created_at DESC)`
   - `orders (restaurant_id, branch_id, status, scheduled_for)` (Kitchen & Advance Order queues)
   - `payment_transactions (restaurant_id, branch_id, status, created_at DESC)` (UPI Verification Queue)
   - `expenses (restaurant_id, branch_id, expense_date DESC)`
   - `inventory_ledger (restaurant_id, branch_id, inventory_item_id, created_at DESC)`
   - `audit_logs (restaurant_id, branch_id, created_at DESC)`
2. **Lookup Indexes:**
   - `restaurants (slug)`
   - `orders (tracking_token)`
   - `users (email)`, `users (phone)`
   - `advance_order_reminders (status, remind_at)` partial index `WHERE status = 'PENDING'`

---

## 4. PostgreSQL Row-Level Security (RLS) Design

As defense-in-depth behind the Express RBAC middleware:
- Application runtime connects as a non-superuser role (`restora_api`) subject to `ENABLE ROW LEVEL SECURITY` on all tenant and branch tables.
- Before executing queries inside a request-scoped Prisma transaction, the API runs:
  ```sql
  SELECT
    set_config('app.user_id', $1, true),
    set_config('app.restaurant_id', $2, true),
    set_config('app.branch_id', $3, true),
    set_config('app.has_financial_access', $4, true);
  ```
- Example RLS policy on `expenses` (financial table):
  - `USING (restaurant_id = NULLIF(current_setting('app.restaurant_id', true), '')::uuid AND branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid AND current_setting('app.has_financial_access', true) = 'true')`
- Because `SET LOCAL` (third argument `true`) scopes variables strictly to the current transaction, pooled connections never leak session variables across requests.

---

## 5. Phase 5 Public Ordering & Delivery Tables (Implemented)

Added in migration `20261231064714_phase5_customer_ordering_pwa`:
- **`menu_items` extensions:** `description`, `image_url`, `food_type` (`VEG | EGG | NON_VEG`).
- **`branch_menu_items`:** Branch-level `is_available` and optional `price_override` per `(branch_id, menu_item_id)`.
- **`branch_delivery_configs`:** Per-branch delivery rules (`per_km_rate`, `minimum_fee`, `max_radius_km`, `rounding_mode`, `is_active`).
- **`customers` & `customer_addresses`:** Restaurant-scoped customer profiles (`UNIQUE (restaurant_id, phone)`) and saved delivery coordinates.
- **`orders`, `order_items`, `order_status_histories`:** Immutable item/price/rule snapshots (`delivery_distance_meters`, `delivery_fee_amount`, `delivery_rule_snapshot`), `tracking_token`, and `UNIQUE (restaurant_id, idempotency_key)` deduplication.
- **`payment_transactions`:** Tracks UPI payment lifecycle (`INITIATED` -> `CUSTOMER_SUBMITTED` -> `VERIFIED` / `REJECTED`) with UTR reference and `customer_submitted_at`.

---

## 6. Phase 6 Order Processing, Kitchen & Delivery Dispatch Tables (Implemented)

Added in migration `20261231070626_phase6_orders_kitchen_delivery`:
- **`orders` / `order_status_histories` / `payment_transactions` extensions:** `is_advance_order`, `scheduled_for`, `actor_user_id`, `verified_by_user_id`, and `rejection_reason`.
- **`order_delivery_dispatches`:** Manual third-party / self-rider dispatch records (`PORTER | RAPIDO | UBER | SELF | OTHER`, `booking_reference`, rider contact, notes).
- **`order_corrections`:** Auditable refund and price/item adjustment records (`REFUND | PRICE_ADJUSTMENT | ITEM_ADJUSTMENT`, `amount`, `reason`) — orders cannot be casually deleted or cancelled.
- **`advance_order_reminders`:** Scheduled reminder records (`PENDING | SENT | DISMISSED`) for advance orders.
