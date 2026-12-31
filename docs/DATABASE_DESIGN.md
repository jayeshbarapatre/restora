# Restora — Database Design

## 1. Design Conventions
- **Engine:** PostgreSQL 17+ (`uuid` primary keys, `timestamptz(6)` timestamps, `Decimal(12,2)` for currency, `Decimal(12,3)` for quantities).
- **Multi-Tenant Keys:** Every restaurant-scoped table carries `restaurant_id`; every branch-scoped table carries both `restaurant_id` and `branch_id` with composite FK `(restaurant_id, branch_id) REFERENCES branches(restaurant_id, id)`.

## 2. Core Table Groups

| Domain | Tables | Key Constraints & Indexes |
| :--- | :--- | :--- |
| **Platform & Identity** | `users`, `refresh_sessions`, `password_reset_tokens` | `UNIQUE(email)`, `UNIQUE(phone)`, `token_hash` indexed for reuse detection |
| **Tenants & Branches** | `restaurants`, `branches`, `branch_delivery_configs` | `UNIQUE(slug)`, `UNIQUE(code)`, `UNIQUE(restaurant_id, id)`, `UNIQUE(branch_id)` on delivery config |
| **RBAC & Grants** | `roles`, `permissions`, `role_permissions`, `user_branch_assignments`, `cross_branch_view_grants`, `financial_access_grants` | `expires_at`, `revoked_at`, `allowed_modules` |
| **Sales & Expenses** | `manual_sale_entries`, `daily_sales_closes`, `expenses` | `UNIQUE(branch_id, business_date)` on close; channel & payment method kept separate |
| **Staff & Payroll** | `staff_profiles`, `staff_transfer_histories`, `attendance_records`, `payroll_runs`, `payroll_entries`, `payroll_payments` | `UNIQUE(branch_id, employee_code)`, `UNIQUE(branch_id, staff_profile_id, attendance_date)` |
| **Inventory & Recipes** | `inventory_items`, `inventory_ledger`, `suppliers`, `purchase_orders`, `purchase_order_items`, `supplier_payments`, `menu_items`, `branch_menu_items`, `recipes`, `recipe_ingredients` | `UNIQUE(branch_id, sku)`, `UNIQUE(branch_id, menu_item_id)` |
| **Orders, UPI & Dispatch** | `customers`, `customer_addresses`, `orders`, `order_items`, `order_status_histories`, `payment_transactions`, `order_delivery_dispatches`, `order_corrections`, `advance_order_reminders` | `UNIQUE(restaurant_id, phone)`, `UNIQUE(branch_id, order_number)`, `UNIQUE(restaurant_id, idempotency_key)`, `UNIQUE(tracking_token)` |
| **Governance & Reliability** | `audit_logs`, `notifications`, `backup_jobs`, `idempotency_records` | `audit_logs` protected by `BEFORE UPDATE OR DELETE` PostgreSQL immutability trigger |

## 3. Historical Immutability Rules
- `orders` snapshots `delivery_distance_meters`, `delivery_fee_amount`, `delivery_rule_snapshot`, and `delivery_address_snapshot`.
- `order_items` snapshots `item_name_snapshot` and `unit_price_snapshot`.
- Future changes to `branch_delivery_configs` or `menu_items` never alter historical orders.
