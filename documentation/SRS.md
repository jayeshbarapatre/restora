# Software Requirements Specification (SRS) — Restora

**Document Status:** Phase 0 Blueprint (Awaiting Approval)  
**Target Platform:** Restora Multi-Tenant Restaurant Management Platform  
**Initial Reference Client:** Prabhu Egg Center (3 independent owner-operated branches: Dhruv, Nitin, Dad — configured dynamically, never hardcoded)

---

## 1. Purpose and Scope

Restora is a production-oriented, multi-tenant restaurant operations, ordering, financial, and supply-chain management platform. It supports an unlimited number of independent restaurants, each with an unlimited number of dynamically managed branches.

The platform delivers one unified backend and PostgreSQL database serving three client applications:
1. **Restora Admin Panel** (`apps/admin-web`): Responsive React + Vite + TypeScript web application for desktop and mobile browsers used by Super Admin, restaurant owners, managers, cashiers, accountants, and kitchen/operations staff.
2. **Restora Mobile App** (`apps/mobile`): Native-compiled Flutter (Android/iOS) application providing offline-resilient daily operations, order management, kitchen workflows, delivery tracking, attendance, inventory, and branch dashboards (`fl_chart`, `Drift/SQLite`).
3. **Restora Customer PWA** (`apps/customer-pwa`): Zero-install Progressive Web App accessed via restaurant-specific URL or QR code for menu browsing, cart management, address entry, nearest active branch selection, road-distance delivery fee calculation, UPI payment, order tracking, and advance ordering.

### 1.1 Out of Scope for Phase 0
- Writing application source code, database migrations, or container definitions (deferred to Phase 1+ after blueprint approval).
- Mandatory paid APIs, paid SaaS dependencies, or Google Maps API.
- Automated payment verification based on screenshot uploads or Cash on Delivery (COD).
- Multi-branch consolidated financial reports (explicitly prohibited by business rules).

---

## 2. System Actors & Roles

| Actor / Role | Scope | Core Responsibilities | Financial Visibility |
| :--- | :--- | :--- | :--- |
| **Platform Super Admin** (Jayesh) | Platform-wide | Create/configure restaurants, manage platform health, backups, system audit visibility. | **None by default.** Requires explicit time-bound/revocable `FinancialAccessGrant` from the restaurant/branch owner. |
| **Restaurant Admin** (optional shared setup role) | Single Restaurant (non-financial setup) | Manage restaurant-wide profile, shared base menu templates, restaurant customer directory settings. | **None by default** unless explicitly assigned branch financial access. |
| **Branch Owner** (e.g., Dhruv, Nitin, Dad) | Assigned Branch(es) | Full operational and financial control of own branch; manage branch staff, UPI settings, delivery config, P&L, payroll, grants. | **Own branch financial records only.** Cross-branch access (if granted) is view-only and non-financial. |
| **Branch Manager** | Assigned Branch | Day-to-day operations, orders, kitchen/delivery coordination, inventory, staff attendance. | Controlled by granular branch permissions (typically operational; financial access optional per role config). |
| **Branch Accountant** | Assigned Branch | Verify daily sales closes, expenses, purchase invoices, payroll runs, branch P&L/reports. | Assigned branch financials only (read/write per role permissions). |
| **Cashier / Counter Staff** | Assigned Branch | Walk-in orders (cash/UPI), manual UPI payment verification, shift sales summary. | Own shift/daily sales entry only (no full P&L or payroll unless granted). |
| **Kitchen Staff** | Assigned Branch | View and progress kitchen queue (`ACCEPTED` → `PREPARING` → `READY`) for own branch only. | None. |
| **Delivery Rider** | Assigned Branch | View assigned delivery orders, update dispatch/delivery status (`DISPATCHED` → `COMPLETED`). | None. |
| **Customer** | Restaurant Public PWA | Browse menu, select delivery/pickup/advance order, view nearest branch & delivery fee, pay via UPI, track order. | Own order receipt only. |

---

## 3. Functional Requirements by Module

All 25 required modules are scoped by `restaurantId` and, where operational or financial, strictly isolated by `branchId`.

### 3.1 Platform, Restaurant & Branch Administration
- **FR-01 Restaurant Management:** Super Admin can create, suspend, configure, and view non-financial metadata for unlimited restaurants (including unique slug, default timezone, currency, logo).
- **FR-02 Branch Management:** Authorized users can dynamically create and manage unlimited branches per restaurant. Each branch stores independent address, geographic coordinates (`latitude`, `longitude`), active/online-ordering status, operating hours, UPI VPA/payee configuration, and delivery rules.
- **FR-03 User & Role Management:** Create/deactivate user accounts with unique credentials, assign branch-scoped roles, enforce identical permission sets across Admin Panel and Mobile App, and manage explicit `CrossBranchViewGrant` (view-only, non-financial) and `FinancialAccessGrant` records.

### 3.2 Customer & Menu Management
- **FR-04 Customer Management:** Maintain restaurant-scoped customer profiles (name, phone, saved addresses with coordinates, order history per permitted branch, status).
- **FR-05 Menu Management:** Support restaurant-wide categories, items, food classification tags (e.g., Veg / Egg / Non-Veg), photos, modifiers/variants, and base pricing, paired with branch-level availability toggles and optional branch price overrides (`BranchMenuItem`) so Prabhu Egg Center branches can share an initial menu while operating independently.

### 3.3 Ordering, Kitchen, Delivery & Payments
- **FR-06 Customer PWA Ordering:** Zero-install mobile-first web experience via `/r/:restaurantSlug` or QR code: category browsing, images, quantity/modifier selection, persistent cart, address entry/map pin (OpenStreetMap), automatic nearest active branch selection via road distance, transparent delivery fee calculation, UPI checkout, live order tracking, and advance ordering.
- **FR-07 Online Orders & Walk-In Orders:**
  - Online orders: **UPI only** (no COD).
  - Walk-in orders: **UPI or Cash**.
  - Strict workflow states: `NEW → ACCEPTED → PREPARING → READY → DISPATCHED → COMPLETED`.
  - Customers cannot cancel placed orders. Staff/owners cannot casually delete or cancel orders; exceptional refunds/adjustments require a dedicated `OrderCorrection` record with mandatory reason, approver permission, and audit log entry.
- **FR-08 Advance Orders:** Support future `scheduledFor` timestamps and automated scheduled reminders (`AdvanceOrderReminder`) surfaced to branch staff/kitchen via notifications.
- **FR-09 Kitchen Management:** Branch-isolated Kitchen Display / queue showing only orders belonging to that branch, ordered by priority/advance schedule, advancing `ACCEPTED → PREPARING → READY`.
- **FR-10 Delivery Management & Pricing:**
  - Road distance computed via self-hosted OSRM (OpenStreetMap data), never straight-line distance and never Google Maps API.
  - Maximum delivery radius: `50 km` (configurable per branch, default `50 km`). Orders outside the radius are rejected with a clear message.
  - Initial formula: `max(₹40, ceil_rule(distanceKm) * ₹12)` (see Section 6 for rounding ambiguity to confirm).
  - Calculated delivery fee and pricing rule snapshot are permanently saved with each order; later rule changes never alter historical orders.
- **FR-11 UPI Payments & Manual Verification:**
  - Generate prefilled UPI intent URI (`upi://pay?...&am=...`) and dynamic branch QR code.
  - Payment status is independent of screenshot uploads; **never** mark paid automatically from a screenshot.
  - Staff manually verify incoming UPI payments (UTR/transaction reference + confirmation) before marking `VERIFIED`; every verification or rejection is audit-logged.

### 3.4 Branch Financials, Staff, Inventory & Reporting
- **FR-12 Daily Sales:** Branch-specific daily sales summary and end-of-day shift close reconciling cash vs verified UPI totals.
- **FR-13 Expenses:** Branch-scoped expense recording by category, date, payment mode, vendor, and receipt reference.
- **FR-14 Staff Management:** Branch employee directory linked optionally to platform login users, storing designation, pay type, and compensation rates.
- **FR-15 Attendance:** Branch staff daily attendance (`PRESENT`, `ABSENT`, `HALF_DAY`, `LEAVE`), check-in/out times, and overtime.
- **FR-16 Payroll:** Branch-scoped payroll period calculation derived from attendance and base rates, supporting draft, finalized, and paid states.
- **FR-17 Inventory:** Branch-scoped raw materials/stock items, units, reorder thresholds, and immutable `InventoryLedger` movements.
- **FR-18 Recipes & Ingredient Costing:** Link menu items to ingredient quantities to calculate theoretical food cost per item and margin insights.
- **FR-19 Suppliers & Purchase Management:** Branch supplier directory, purchase invoices/orders, stock-in ledger updates, and supplier payable tracking.
- **FR-20 Profit & Loss (P&L):** Strictly single-branch P&L computation (Sales minus COGS/Purchases, Expenses, Payroll, Refunds/Adjustments). **Never aggregated across branches.**
- **FR-21 Reports:** Branch-scoped operational and financial exports (CSV/PDF/JSON) governed by financial vs non-financial permission checks.

### 3.5 Platform Governance, Observability & Resilience
- **FR-22 Notifications:** Real-time/polled alerts for new orders, payment verification requests, advance order reminders, low-stock alerts, and access grant events.
- **FR-23 Audit Logs:** Append-only immutable record of all security-sensitive, financial, order-correction, role-grant, and data-mutation events.
- **FR-24 Backup & Restore:** Scheduled and on-demand PostgreSQL + media backups with checksum verification and documented restore procedures; branch/restaurant export options governed by permission boundaries.

---

## 4. Non-Functional Requirements

| Category | Target / Standard |
| :--- | :--- |
| **Security & Isolation** | Backend-enforced tenant (`restaurantId`) and branch (`branchId`) checks on every endpoint; Argon2id password hashing; rotating refresh tokens; zero secrets in frontend bundles; PostgreSQL defense-in-depth constraints. |
| **Permission Parity** | Admin Panel and Flutter Mobile App receive identical backend-resolved effective permission flags and obey identical API authorization rules. |
| **Performance** | REST API P95 response < 250 ms for standard CRUD/menu queries on local/VPS deployment; Customer PWA optimized for low-bandwidth 4G mobile devices (compact payloads, responsive images, minimal scrolling). |
| **Reliability & Offline Resilience** | Mobile App persists operational queues and cached catalog/orders in local SQLite (`Drift`); replay mutations safely using idempotency keys (`IdempotencyRecord`) without duplicate orders or financial double-posting. |
| **Usability & Responsiveness** | Compact, clean, WCAG 2.2 AA accessible layouts across 320px mobile viewports up to 1440px+ desktops; zero horizontal overflow; minimum 44×44 px touch targets on mobile actions. |
| **Cost & Licensing** | 100% free and open-source software stack; zero mandatory paid SaaS APIs. |

---

## 5. Business Rules & Constraints Checklist

1. **Jayesh = Platform Super Admin:** Can create/configure restaurants, cannot automatically view any restaurant or branch financial records without an explicit `FinancialAccessGrant`.
2. **Branch Financial Isolation:** Dhruv, Nitin, and Dad (and all future branch owners) view financial records strictly for their own owned branch(es).
3. **Cross-Branch Access:** Requires explicit authorization (`CrossBranchViewGrant`), is strictly **view-only**, and **never** grants financial visibility automatically.
4. **No Consolidated Financial Reports:** The system must never compute or return combined revenue, expense, payroll, or P&L totals across multiple branches.
5. **Dynamic Everything:** Zero hardcoded restaurants, branches, owners, or staff counts. Prabhu Egg Center and its three branches must be provisioned through normal admin/branch flows or documented UAT seed scripts using the standard schema.
6. **Zero Fake Integrations:** Delivery fees require genuine OSRM road routing; UPI payments require genuine manual staff verification (unless an approved free/legitimate verification integration is explicitly introduced later).

---

## 6. Unresolved Business Decisions (Requires Stakeholder Sign-Off Before Implementation)

Per Phase 0 rules, missing or ambiguous business rules are **not invented** and are recorded explicitly below:

| ID | Area | Ambiguity / Open Question | Default Blueprint Provision |
| :--- | :--- | :--- | :--- |
| **UD-01** | Delivery Fee Rounding (§8) | Does *"Round fractional kilometre charges upwards"* mean rounding **distance** up first (`ceil(distanceKm) * 12`, e.g., `4.2 km → 5 × ₹12 = ₹60`) OR rounding the **rupee total** up (`ceil(distanceKm * 12)`, e.g., `4.2 × ₹12 = ₹50.40 → ₹51`)? | `BranchDeliveryConfig.roundingMode` enum supports both (`ROUND_UP_KM` vs `ROUND_UP_RUPEE`); exact default awaits confirmation before Delivery Phase. |
| **UD-02** | Online Order Kitchen Flow (§9 & §10) | Should online orders remain in `NEW` until staff manually verify UPI payment before moving to `ACCEPTED`/`PREPARING`, or can staff accept an order while payment verification is pending? | Payment status (`paymentStatus`) and order status (`status`) are modeled separately; gating policy (`requireVerifiedPaymentBeforeAccept`) awaits confirmation. |
| **UD-03** | Shared Menu Editing Rights (§6) | When branches share a base menu (e.g., Prabhu Egg Center), who can modify restaurant-wide base items/prices, and do base price updates automatically update all branches or only branches without overrides? | `MenuItem.basePrice` + `BranchMenuItem.priceOverride` supports both models; editing governance among peer owners awaits confirmation. |
| **UD-04** | Taxes & Packaging Fees | Are menu prices GST-inclusive or GST-exclusive, and do branches require per-order packaging charges or GST breakdown fields on receipts? | `taxRatePercent` and `taxAmount` fields are reserved (default `0`); exact tax/GST rules await confirmation. |
| **UD-05** | Customer Checkout Verification (§7) | Without paid SMS OTP providers (Rule 1), what level of customer verification is desired on Customer PWA checkout (phone + unguessable tracking link, optional email/PIN, or CAPTCHA/rate-limiting)? | Designed for frictionless phone + signed tracking token + strict rate limits; CAPTCHA/PIN preference awaits confirmation. |
| **UD-06** | Advance Order Policies (§7 & §10) | What are the minimum/maximum lead times (e.g., min 2 hours, max 7 days), reminder lead window (e.g., 60 min prior), and full vs partial UPI payment rules for advance orders? | Fields `scheduledFor` and `AdvanceOrderReminder.remindAt` support arbitrary policies; concrete thresholds await confirmation. |
| **UD-07** | Walk-in Order State Machine (§10) | For counter/dine-in walk-in orders, should orders transition `READY → COMPLETED` directly (skipping `DISPATCHED`), or still pass through a handoff step? | `OrderStatus` workflow supports configurable channel transition guard (`DELIVERY` requires `DISPATCHED`; `PICKUP`/`DINE_IN` policy to confirm). |
| **UD-08** | Auto-Inventory Deduction | Should `RecipeIngredient` quantities automatically deduct from `InventoryLedger` when an order reaches `PREPARING`/`COMPLETED`, or only serve costing + manual reconciliation? | Both `RECIPE_DEDUCTION` movement type and `Recipe` costing tables are designed; auto-deduct trigger point awaits confirmation. |
| **UD-09** | Prabhu Egg Center Branch Metadata | Exact street addresses, lat/lng coordinates, opening hours, and branch UPI VPAs for Dhruv, Nitin, and Dad branches. | Created dynamically in Admin Panel during UAT using standard branch management forms. |
| **UD-10** | Financial Grant Approval Authority | When Jayesh (Super Admin) requests financial access to a specific branch, must that branch's Owner approve it, and what is the maximum grant TTL (e.g., 24h, 7 days)? | `FinancialAccessGrant` requires explicit `grantedByOwnerId` and supports `expiresAt` + instant revocation; default TTL policy awaits confirmation. |
