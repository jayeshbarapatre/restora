# Restora — Role & Permission Matrix

Permissions are enforced identically across **Admin Web**, **Flutter Mobile**, and **REST API** via `@restora/shared-types` `PERMISSION_DEFINITIONS`.

## Role-Permission Matrix

| Permission | Super Admin | Restaurant Admin | Branch Owner | Branch Manager | Branch Accountant | Cashier | Kitchen Staff | Delivery Rider |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `platform.restaurant:manage` | Yes | — | — | — | — | — | — | — |
| `restaurant.profile:manage` | Yes | Yes | Yes | Yes | Yes | — | — | — |
| `branch:create_manage` | Yes | Yes | Yes | — | — | — | — | — |
| `branch.settings:delivery_upi` | Yes | — | Yes | Yes | — | — | — | — |
| `user.branch:manage` | Yes | Yes | Yes | — | — | — | — | — |
| `grant.cross_branch:manage` | — | — | Yes | — | — | — | — | — |
| `grant.financial:manage` *(Financial)* | — | — | Yes | — | — | — | — | — |
| `order.online:read` | — | — | Yes | Yes | Yes | Yes | — | — |
| `order.walkin:create` | — | — | Yes | Yes | — | Yes | — | — |
| `order.status:accept_dispatch` | — | — | Yes | Yes | — | Yes | — | — |
| `order.kitchen:progress` | — | — | Yes | Yes | — | — | Yes | — |
| `order.advance:manage` | — | — | Yes | Yes | Yes | — | — | — |
| `order.correction:create_approve` *(Financial)* | — | — | Yes | — | Yes | — | — | — |
| `delivery.assign_track` | — | — | Yes | Yes | — | — | — | Yes |
| `payment.upi:verify` *(Financial)* | — | — | Yes | — | Yes | — | — | — |
| `daily_sales:read_close` *(Financial)* | — | — | Yes | — | Yes | — | — | — |
| `expense:manage` *(Financial)* | — | — | Yes | — | Yes | — | — | — |
| `staff:manage` / `attendance:manage` | — | — | Yes | Yes | — | — | — | — |
| `payroll:manage` *(Financial)* | — | — | Yes | — | Yes | — | — | — |
| `inventory:manage` / `supplier:manage` | — | — | Yes | Yes | — | — | — | — |
| `purchase:manage` *(Financial)* | — | — | Yes | — | Yes | — | — | — |
| `recipe.costing:read_manage` *(Financial)* | — | — | Yes | — | Yes | — | — | — |
| `financial.pnl:read` *(Financial)* | — | — | Yes | — | Yes | — | — | — |
| `audit_log:read` | Non-financial | Non-financial | Yes | — | — | — | — | — |
| `backup.platform:manage` | Yes | — | — | — | — | — | — | — |

## Special Access Rules
- **Cross-Branch View Grants:** Target branch Owner grants read-only access to non-financial modules only; all `POST/PATCH/PUT/DELETE` and all financial endpoints return `403`.
- **Financial Access Grants:** Super Admin or another user can read a branch's financials **only** when an active, non-expired, unrevoked `FinancialAccessGrant` exists.
- **No Consolidated Financials:** No endpoint aggregates P&L across branches.
