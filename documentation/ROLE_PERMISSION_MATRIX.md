# Role & Permission Matrix — Restora

**Document Status:** Phase 0 Blueprint (Awaiting Approval)  
**Enforcement Principle:** Identical permissions enforced on the backend API and reflected in both **Restora Admin Panel (Desktop/Mobile Web)** and **Restora Mobile App (Flutter)**. Frontend checks are purely UX hints; backend middleware and PostgreSQL scoping are authoritative.

---

## 1. Core Access & Isolation Laws (Non-Negotiable)

1. **Jayesh (Super Admin):** Can create and configure restaurants, platform settings, system backups, and non-financial platform metadata. **Cannot** automatically view financial records of any restaurant or branch. Requires an active, non-expired `FinancialAccessGrant` issued by that branch's owner.
2. **Branch Owners (e.g., Dhruv, Nitin, Dad):** Hold full operational and financial authority strictly within their assigned `branchId`. Cannot view another branch's financial records—even within the same restaurant.
3. **Cross-Branch Access (`CrossBranchViewGrant`):** Must be explicitly granted, is strictly **view-only**, and **never** includes financial modules (`isFinancial = true`).
4. **No Consolidated Financial Reports:** No role—including `SUPER_ADMIN` or `RESTAURANT_ADMIN`—can query aggregated financial sums across multiple branches.
5. **Client Parity:** Both Admin Panel and Mobile App invoke `GET /api/v1/auth/me`, receiving a normalized `effectivePermissions` map per `branchId`.

---

## 2. Role Definitions

| Code | Scope | Default Role Nature |
| :--- | :--- | :--- |
| `SUPER_ADMIN` | Platform | Platform owner (Jayesh). Restaurant provisioning, platform health, backup admin. Zero automatic financial access. |
| `RESTAURANT_ADMIN` | Restaurant | Optional shared non-financial coordinator (restaurant branding, base menu setup, customer directory). No automatic branch financial access. |
| `BRANCH_OWNER` | Branch | Full operational + financial owner of assigned branch(es); can issue `FinancialAccessGrant` and `CrossBranchViewGrant` for their own branch. |
| `BRANCH_MANAGER` | Branch | Day-to-day operational manager (orders, kitchen, delivery, inventory, attendance, menu availability). No P&L/Payroll by default unless granted. |
| `BRANCH_ACCOUNTANT` | Branch | Branch financial specialist (daily sales verification, expenses, purchase invoices, payroll runs, P&L, financial exports) for assigned branch only. |
| `CASHIER` | Branch | Counter POS operations: walk-in orders (cash/UPI), UPI payment manual verification, own shift cash summary. |
| `KITCHEN_STAFF` | Branch | Own-branch Kitchen Display queue (`ACCEPTED` → `PREPARING` → `READY`) and branch menu stock-out toggle (if enabled). |
| `DELIVERY_RIDER` | Branch | Own-branch assigned deliveries (`DISPATCHED` → `COMPLETED`) and delivery proof notes. |
| `CUSTOMER` | Restaurant Public | Public Customer PWA: browse menu, quote delivery fee, place UPI online/advance order, submit UTR claim, track own order via `trackingToken`. |

---

## 3. Granular Permission Matrix

Legend:
- **F** = `isFinancial = true` (Blocked for Super Admin without `FinancialAccessGrant`; strictly forbidden in `CrossBranchViewGrant`; single `branchId` only).
- **CRUD / R / W / A** = Create-Read-Update-Delete / Read / Write (Create-Update) / Approve-Action.
- **Grant** = Allowed only when an explicit active `FinancialAccessGrant` or `CrossBranchViewGrant` exists.
- **—** = Denied.

| Permission Code | Financial? | SUPER ADMIN | RESTAURANT ADMIN | BRANCH OWNER | BRANCH MANAGER | BRANCH ACCOUNTANT | CASHIER | KITCHEN STAFF | DELIVERY RIDER |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `platform.restaurant:manage` | No | CRUD | — | — | — | — | — | — | — |
| `restaurant.profile:manage` | No | R / Config | R / W | R | R | R | R | R | R |
| `branch:create_manage` | No | W (Initial) | W | W (Own) | — | — | — | — | — |
| `branch.settings:delivery_upi` | No | R | — | R / W | R | — | — | — | — |
| `user.branch:manage` | No | W (Owners) | W (Non-Owner) | CRUD (Own Branch) | — | — | — | — | — |
| `grant.cross_branch:manage` | No | — | — | CRUD (Own Branch) | — | — | — | — | — |
| `grant.financial:manage` | **Yes** | — | — | CRUD (Own Branch) | — | — | — | — | — |
| `customer:read_manage` | No | — | R / W | R / W | R / W | R | R / W | — | R (Delivery Addr) |
| `menu.catalog:manage` | No | — | CRUD | CRUD *(UD-03)* | R | R | R | R | — |
| `menu.branch_override:manage` | No | — | — | R / W | R / W | R | R | R / Toggle Stock | — |
| `order.online:read` | No | — | — | R | R | R | R | R (Accepted+) | R (Assigned) |
| `order.walkin:create` | No | — | — | W | W | — | W | — | — |
| `order.status:accept_dispatch` | No | — | — | A | A | — | A | — | A (`DISPATCHED→COMPLETED`) |
| `order.kitchen:progress` | No | — | — | A | A | — | — | A (`ACCEPTED→READY`) | — |
| `order.advance:manage` | No | — | — | R / W | R / W | R | R / W | R | — |
| `order.correction:create_approve` | **Yes** | Grant | — | A | — | R | — | — | — |
| `delivery.assign_track` | No | — | — | R / W | R / W | — | R / W | — | R / Own Status |
| `payment.upi:verify` | **Yes** | Grant | — | A | A *(if permitted)* | A | A | — | — |
| `daily_sales:read_close` | **Yes** | Grant | — | R / W / Close | R *(Ops)* | R / W / Close | W (Shift) | — | — |
| `expense:manage` | **Yes** | Grant | — | CRUD | W (Draft) | CRUD | — | — | — |
| `staff:manage` | No | — | — | CRUD | R / W | R | — | — | — |
| `attendance:manage` | No | — | — | CRUD | R / W | R | — | — | — |
| `payroll:manage` | **Yes** | Grant | — | CRUD / Finalize | — | CRUD | — | — | — |
| `inventory:manage` | No | — | — | CRUD | R / W | R | — | R | — |
| `recipe.costing:read_manage` | **Yes** | Grant | — | CRUD | R (Recipe only) | R | — | R (Recipe only) | — |
| `supplier:manage` | No | — | — | CRUD | R / W | R | — | — | — |
| `purchase:manage` | **Yes** | Grant | — | CRUD | W (Receipt) | CRUD | — | — | — |
| `financial.pnl:read` | **Yes** | Grant | — | R (Own Branch) | — | R (Own Branch) | — | — | — |
| `reports.operational:export` | No | — | R | R | R | R | — | — | — |
| `reports.financial:export` | **Yes** | Grant | — | R (Own Branch) | — | R (Own Branch) | — | — | — |
| `notification:read` | No | R (Platform) | R | R | R | R | R | R | R |
| `audit_log:read` | Mixed | R (Platform/Non-Fin) | R (Non-Fin) | R (Own Branch) | — | R (Financial Only) | — | — | — |
| `backup.platform:manage` | No | R / Trigger | — | — | — | — | — | — | — |
| `backup.branch:export` | **Yes** | Grant | — | R / Trigger | — | — | — | — | — |

> **Note on `UD-03`:** Shared menu governance among multiple branch owners (e.g., whether Dhruv, Nitin, or Dad can all update restaurant-wide `menu_items` or require a shared `RESTAURANT_ADMIN` / quorum rule) is flagged in `SRS.md` (`UD-03`) for explicit confirmation prior to Menu module implementation.

---

## 4. Special Access Evaluation Algorithm (Backend Guard)

For every branch-scoped request targeting `(restaurantId, branchId, requiredPermission)`:

1. Authenticate user (`userId`, `tokenVersion` valid, `status === 'ACTIVE'`).
2. Look up `requiredPermission.isFinancial`:
   - **If `isFinancial === true`:**
     - Check whether user holds an active `UserBranchAssignment` for `(restaurantId, branchId)` whose role includes `requiredPermission`.
     - If not (including `isSuperAdmin === true` or an owner of a *different* branch): require an active, unrevoked, non-expired `FinancialAccessGrant` for `(restaurantId, branchId, userId)` matching the required `accessLevel` (`READ_ONLY` vs `READ_WRITE`).
     - Cross-branch grants (`CrossBranchViewGrant`) are **explicitly ignored** when `isFinancial === true`.
   - **If `isFinancial === false`:**
     - Allow if user holds active `UserBranchAssignment` for `(restaurantId, branchId)` with `requiredPermission`.
     - Or if HTTP method is read-only (`GET`/`HEAD`) and user holds an active `CrossBranchViewGrant` for `(restaurantId, branchId)` whose `allowedModules` includes the permission's module.
     - Or if `isSuperAdmin === true` AND permission is a platform/restaurant/branch non-financial setup permission.
3. Reject all multi-branch financial requests with `403 FORBIDDEN` (`CONSOLIDATED_FINANCIALS_PROHIBITED`).
4. Write an `AuditLog` record whenever access is granted via `FinancialAccessGrant` / `CrossBranchViewGrant` or whenever a `403` security denial occurs on sensitive endpoints.

---

## 5. Desktop & Mobile Permission Parity Contract

`GET /api/v1/auth/me` returns:
```json
{
  "user": { "id": "...", "fullName": "...", "isSuperAdmin": false },
  "assignments": [
    {
      "restaurantId": "...",
      "restaurantName": "Prabhu Egg Center",
      "branchId": "...",
      "branchName": "Dhruv",
      "roleCode": "BRANCH_OWNER",
      "isOwner": true,
      "permissions": ["order.online:read", "financial.pnl:read", "..."]
    }
  ],
  "crossBranchViewGrants": [],
  "financialAccessGrants": []
}
```
Both `apps/admin-web` (`usePermission(branchId, code)`) and `apps/mobile` (`permissionProvider(branchId, code)`) evaluate **the exact same permission codes** from this manifest, ensuring zero privilege discrepancy between desktop browser and Flutter mobile app.
