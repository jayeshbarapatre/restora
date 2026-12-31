# Restora — Database Entity Relationship Diagram

```mermaid
erDiagram
  RESTAURANTS ||--o{ BRANCHES : owns
  RESTAURANTS ||--o{ MENU_ITEMS : defines
  RESTAURANTS ||--o{ CUSTOMERS : isolates

  USERS ||--o{ USER_BRANCH_ASSIGNMENTS : holds
  ROLES ||--o{ USER_BRANCH_ASSIGNMENTS : grants
  BRANCHES ||--o{ USER_BRANCH_ASSIGNMENTS : scopes

  BRANCHES ||--o| BRANCH_DELIVERY_CONFIGS : configures
  BRANCHES ||--o{ BRANCH_MENU_ITEMS : overrides
  MENU_ITEMS ||--o{ BRANCH_MENU_ITEMS : maps

  BRANCHES ||--o{ ORDERS : fulfills
  CUSTOMERS ||--o{ ORDERS : places
  ORDERS ||--|{ ORDER_ITEMS : contains
  ORDERS ||--|{ ORDER_STATUS_HISTORIES : tracks
  ORDERS ||--o{ PAYMENT_TRANSACTIONS : records
  ORDERS ||--o| ORDER_DELIVERY_DISPATCHES : dispatches
  ORDERS ||--o{ ORDER_CORRECTIONS : adjusts
  ORDERS ||--o{ ADVANCE_ORDER_REMINDERS : schedules

  BRANCHES ||--o{ MANUAL_SALE_ENTRIES : records
  BRANCHES ||--o{ EXPENSES : incurs
  BRANCHES ||--o{ STAFF_PROFILES : employs
  STAFF_PROFILES ||--o{ ATTENDANCE_RECORDS : logs
  BRANCHES ||--o{ PAYROLL_RUNS : runs
  PAYROLL_RUNS ||--o{ PAYROLL_ENTRIES : computes
  PAYROLL_ENTRIES ||--o{ PAYROLL_PAYMENTS : pays

  BRANCHES ||--o{ INVENTORY_ITEMS : stocks
  INVENTORY_ITEMS ||--o{ INVENTORY_LEDGER : moves
  BRANCHES ||--o{ PURCHASE_ORDERS : orders
  SUPPLIERS ||--o{ PURCHASE_ORDERS : supplies
```
