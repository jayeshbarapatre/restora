# Entity Relationship Diagram — Restora

**Document Status:** Phase 0 Blueprint (Awaiting Approval)  
**Scope:** Multi-tenant hierarchy, access grants, ordering/delivery/payment lifecycle, branch operations, and auditability.

---

## 1. Platform, Tenancy, RBAC & Explicit Grants

```mermaid
erDiagram
    RESTAURANT ||--o{ BRANCH : "has unlimited"
    RESTAURANT ||--o{ USER_BRANCH_ASSIGNMENT : "scopes"
    RESTAURANT ||--o{ CROSS_BRANCH_VIEW_GRANT : "scopes"
    RESTAURANT ||--o{ FINANCIAL_ACCESS_GRANT : "scopes"
    BRANCH ||--o{ BRANCH_DELIVERY_CONFIG : "configures"
    BRANCH ||--o{ USER_BRANCH_ASSIGNMENT : "assigns"
    BRANCH ||--o{ CROSS_BRANCH_VIEW_GRANT : "target branch"
    BRANCH ||--o{ FINANCIAL_ACCESS_GRANT : "grants financials for"
    USER ||--o{ REFRESH_SESSION : "holds"
    USER ||--o{ USER_BRANCH_ASSIGNMENT : "assigned to"
    USER ||--o{ CROSS_BRANCH_VIEW_GRANT : "receives view-only"
    USER ||--o{ FINANCIAL_ACCESS_GRANT : "receives financial access"
    ROLE ||--o{ ROLE_PERMISSION : "includes"
    PERMISSION ||--o{ ROLE_PERMISSION : "mapped to"
    ROLE ||--o{ USER_BRANCH_ASSIGNMENT : "defines permissions"

    RESTAURANT {
        uuid id PK
        string name
        string slug UK
        string code UK
        string status
        string currency
        string timezone
    }
    BRANCH {
        uuid id PK
        uuid restaurant_id FK
        string name
        string slug
        string code
        decimal latitude
        decimal longitude
        string upi_vpa
        string upi_payee_name
        boolean is_accepting_online_orders
        string status
    }
    BRANCH_DELIVERY_CONFIG {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        decimal per_km_rate
        decimal minimum_fee
        decimal max_radius_km
        string rounding_mode
        boolean is_active
    }
    USER {
        uuid id PK
        string full_name
        string email UK
        string phone UK
        string password_hash
        boolean is_super_admin
        int token_version
        string status
    }
    REFRESH_SESSION {
        uuid id PK
        uuid user_id FK
        string token_hash UK
        uuid token_family_id
        string client_type
        timestamptz expires_at
        timestamptz revoked_at
    }
    ROLE {
        uuid id PK
        uuid restaurant_id FK
        string code
        string scope_level
        boolean is_system
    }
    PERMISSION {
        uuid id PK
        string code UK
        string module
        string action
        boolean is_financial
    }
    USER_BRANCH_ASSIGNMENT {
        uuid id PK
        uuid user_id FK
        uuid restaurant_id FK
        uuid branch_id FK
        uuid role_id FK
        boolean is_owner
        string status
    }
    CROSS_BRANCH_VIEW_GRANT {
        uuid id PK
        uuid restaurant_id FK
        uuid target_branch_id FK
        uuid grantee_user_id FK
        uuid granted_by_user_id FK
        timestamptz expires_at
        timestamptz revoked_at
    }
    FINANCIAL_ACCESS_GRANT {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        uuid grantee_user_id FK
        uuid granted_by_owner_id FK
        string access_level
        timestamptz expires_at
        timestamptz revoked_at
    }
```

---

## 2. Customer, Menu, Orders, Kitchen, Delivery & Payments

```mermaid
erDiagram
    RESTAURANT ||--o{ CUSTOMER : "owns"
    RESTAURANT ||--o{ MENU_CATEGORY : "defines"
    MENU_CATEGORY ||--o{ MENU_ITEM : "groups"
    MENU_ITEM ||--o{ MENU_ITEM_MODIFIER : "offers"
    MENU_ITEM ||--o{ BRANCH_MENU_ITEM : "customized per branch"
    BRANCH ||--o{ BRANCH_MENU_ITEM : "availability and price override"
    CUSTOMER ||--o{ CUSTOMER_ADDRESS : "saves"
    CUSTOMER ||--o{ ORDER : "places"
    BRANCH ||--o{ ORDER : "fulfills"
    ORDER ||--o{ ORDER_ITEM : "contains"
    MENU_ITEM ||--o{ ORDER_ITEM : "referenced by"
    ORDER ||--o{ ORDER_STATUS_HISTORY : "logs transitions"
    ORDER ||--o| ADVANCE_ORDER_REMINDER : "schedules"
    ORDER ||--o| KITCHEN_TICKET : "queues"
    ORDER ||--o| DELIVERY_ASSIGNMENT : "dispatches"
    ORDER ||--o{ PAYMENT_TRANSACTION : "records payment"
    ORDER ||--o{ ORDER_CORRECTION : "audits adjustments"

    CUSTOMER {
        uuid id PK
        uuid restaurant_id FK
        string full_name
        string phone
        string status
    }
    CUSTOMER_ADDRESS {
        uuid id PK
        uuid restaurant_id FK
        uuid customer_id FK
        string address_line
        decimal latitude
        decimal longitude
    }
    MENU_CATEGORY {
        uuid id PK
        uuid restaurant_id FK
        string name
        int sort_order
        boolean is_active
    }
    MENU_ITEM {
        uuid id PK
        uuid restaurant_id FK
        uuid category_id FK
        string name
        string slug
        string food_type
        decimal base_price
        boolean is_active
    }
    BRANCH_MENU_ITEM {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        uuid menu_item_id FK
        boolean is_available
        decimal price_override
    }
    ORDER {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        string order_number
        string tracking_token UK
        uuid customer_id FK
        string order_channel
        string order_type
        boolean is_advance_order
        timestamptz scheduled_for
        string status
        string payment_method
        string payment_status
        decimal delivery_fee_amount
        int delivery_distance_meters
        decimal total_amount
        string idempotency_key
    }
    ORDER_ITEM {
        uuid id PK
        uuid order_id FK
        uuid menu_item_id FK
        string item_name_snapshot
        decimal unit_price_snapshot
        int quantity
        decimal line_total
    }
    PAYMENT_TRANSACTION {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        uuid order_id FK
        string method
        decimal amount
        string status
        string utr_number
        uuid verified_by_user_id FK
        timestamptz verified_at
    }
    ORDER_CORRECTION {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        uuid order_id FK
        string correction_type
        decimal amount
        string reason
        uuid approved_by_user_id FK
    }
```

---

## 3. Branch Operations, HR, Inventory, Costing, Financials & Governance

```mermaid
erDiagram
    BRANCH ||--o{ DAILY_SALES_CLOSE : "reconciles"
    BRANCH ||--o{ EXPENSE : "incurs"
    EXPENSE_CATEGORY ||--o{ EXPENSE : "categorizes"
    BRANCH ||--o{ STAFF_PROFILE : "employs"
    STAFF_PROFILE ||--o{ ATTENDANCE_RECORD : "logs"
    BRANCH ||--o{ PAYROLL_RUN : "processes"
    PAYROLL_RUN ||--o{ PAYROLL_ENTRY : "pays"
    STAFF_PROFILE ||--o{ PAYROLL_ENTRY : "receives"
    BRANCH ||--o{ SUPPLIER : "sources from"
    BRANCH ||--o{ INVENTORY_ITEM : "stocks"
    INVENTORY_ITEM ||--o{ INVENTORY_LEDGER : "tracks delta"
    MENU_ITEM ||--o| RECIPE : "costed via"
    RECIPE ||--o{ RECIPE_INGREDIENT : "consumes"
    INVENTORY_ITEM ||--o{ RECIPE_INGREDIENT : "used in"
    SUPPLIER ||--o{ PURCHASE_ORDER : "supplies"
    PURCHASE_ORDER ||--o{ PURCHASE_ORDER_ITEM : "lists"
    INVENTORY_ITEM ||--o{ PURCHASE_ORDER_ITEM : "replenishes"
    BRANCH ||--o{ AUDIT_LOG : "audited in"
    RESTAURANT ||--o{ BACKUP_JOB : "backed up by"

    DAILY_SALES_CLOSE {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        date business_date
        decimal cash_sales_total
        decimal upi_sales_total
        decimal gross_sales_total
        decimal cash_variance_amount
        string status
    }
    EXPENSE {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        uuid category_id FK
        date expense_date
        decimal amount
        string payment_mode
    }
    STAFF_PROFILE {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        uuid user_id FK
        string employee_code
        string salary_type
        decimal base_salary_rate
    }
    PAYROLL_RUN {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        date period_start
        date period_end
        string status
        decimal total_net_payout
    }
    INVENTORY_ITEM {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        string sku
        string unit
        decimal current_stock
        decimal average_unit_cost
    }
    INVENTORY_LEDGER {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        uuid inventory_item_id FK
        string movement_type
        decimal quantity_delta
        decimal unit_cost_snapshot
    }
    PURCHASE_ORDER {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        uuid supplier_id FK
        string invoice_number
        decimal total_amount
    }
    AUDIT_LOG {
        uuid id PK
        uuid restaurant_id FK
        uuid branch_id FK
        uuid actor_user_id FK
        string client_platform
        string action
        string entity_type
        uuid entity_id
        timestamptz created_at
    }
```
