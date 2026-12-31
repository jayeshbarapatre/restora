# Restora — Software Requirements Specification (SRS)

## 1. Scope & Actors
- **Platform Super Admin (Jayesh):** Creates/configures restaurants, manages platform settings, backups, and operational metadata; no default access to restaurant financials.
- **Restaurant Owner / Branch Owner (e.g., Dhruv, Nitin, Dad):** Full operational and financial control of their assigned branch; issues `CrossBranchViewGrant` and `FinancialAccessGrant`.
- **Branch Manager:** Operational management (orders, staff, attendance, inventory, suppliers, delivery) without default P&L or payroll access.
- **Branch Accountant:** Branch financial operations (UPI verification, daily sales, expenses, payroll, P&L, corrections).
- **Kitchen Staff:** Own-branch Kitchen Display Queue (`NEW`/`ACCEPTED` → `PREPARING` → `READY`).
- **Cashier / Delivery Rider:** Walk-in counter orders (`UPI`/`CASH`), delivery tracking.
- **Customer (Unauthenticated Public PWA):** Browses menu via `/:restaurantSlug`, calculates road-distance delivery fee, places UPI-only online orders, submits UTR, tracks status.

## 2. Functional Requirements (All 26 Modules)
1. **Dashboard:** Today's sales, expenses, net profit estimate (financial-gated), orders, pending orders, inventory alerts, attendance summary.
2. **Restaurant Management:** Create, suspend, archive, configure currency/timezone/slug.
3. **Dynamic Branch Management:** Unlimited branches per restaurant; activation, deactivation, maintenance, archiving; per-branch UPI & delivery settings.
4. **User & Role Management:** Account creation, branch assignments, ownership transfer, staff deactivation, session revocation, password reset.
5. **Daily Sales:** Manual sales entry separated by **Channel** (`DINE_IN`, `TAKEAWAY`, `DELIVERY`) and **Payment Method** (`CASH`, `UPI`, `CARD`, `OTHER`), plus daily cash close variance.
6. **Expenses:** 12 categories (`RAW_MATERIALS`, `VEGETABLES`, `GROCERY`, `GAS`, `ELECTRICITY`, `RENT`, `STAFF`, `REPAIRS`, `PACKAGING`, `TRANSPORT`, `CLEANING`, `OTHER`) with receipt metadata.
7. **Staff Management:** Profiles, designation, joining date, salary type (`MONTHLY`/`DAILY`/`HOURLY`), employment status, branch transfer history.
8. **Attendance:** `PRESENT`, `ABSENT`, `HALF_DAY`, `LEAVE`, plus overtime minutes.
9. **Salary & Payroll:** Fixed salary, advances, bonuses, deductions, overtime, partial/full payments, outstanding balance, payment history (never double-counted).
10. **Inventory & Stock Ledger:** Units (`KG`, `G`, `L`, `ML`, `PCS`), opening stock, purchases, consumption, wastage, adjustments, low-stock alerts, weighted-average valuation.
11. **Purchases:** Purchase invoices, line items, unit prices, paid/outstanding status, automatic stock ledger increments.
12. **Suppliers & Supplier Dues:** Supplier profiles, outstanding payables, payment history.
13. **Menu & Food Availability:** Shared restaurant menu (`VEG`, `EGG`, `NON_VEG`, photos, descriptions) + branch availability & price overrides.
14. **Recipe & Ingredient Costing:** Per-dish ingredient quantities and computed recipe COGS.
15. **Profit & Loss Reports:** Daily, Weekly, Monthly, Yearly, Custom date range — **single branch only, no consolidated reports**.
16. **Customer Management:** Restaurant-scoped customer profiles & delivery addresses.
17. **Customer Orders:** Online (`UPI` only) and Walk-in (`UPI`/`CASH`), no COD, immutable order/delivery snapshots.
18. **Advance Orders:** Future `scheduledFor` timestamps, admin/kitchen visibility, `AdvanceOrderReminder` generation.
19. **Kitchen Order Display:** Own-branch active tickets showing order number, items, quantities, special instructions, scheduled time, status.
20. **Delivery Management:** Manual booking of Porter, Rapido, Uber, or Self-rider; records partner, booking reference, rider info; no fake live quotes.
21. **UPI Payment Management:** Branch-specific VPA/QR, prefilled UPI intent + GPay/PhonePe/Paytm links, manual staff `VERIFIED`/`REJECTED` workflow.
22. **Notifications & Reminders:** In-app notifications for new orders, UPI claims/verification, status changes, and advance order reminders; user-initiated WhatsApp links (`https://wa.me/...`).
23. **Reports & Exports:** Separate operational vs financial exports.
24. **Audit Logs:** Immutable append-only audit trail for all sensitive/financial/permission actions.
25. **Backup & Restore:** Automated & manual `pg_dump --format=custom` with SHA-256 verification and restore scripts.
26. **Restaurant Settings:** Profile, slug, currency, timezone, delivery defaults.

## 3. Financial Calculation Rules (Zero Double-Counting)
- **Net Revenue** = Gross Sales − Discounts − Refunds.
- **Cost of Goods Sold (COGS)** = Weighted-average inventory `CONSUMPTION` + `WASTAGE` (or recipe-based consumption). **Inventory purchases are never summed with COGS in P&L** (purchases increase stock asset; consumption/wastage is the expense).
- **Gross Profit** = Net Revenue − COGS.
- **Operating Expenses:**
  - **Salaries Expense** = Finalized payroll accrual (or cash paid when no finalized run exists — never both).
  - **Rent, Utilities (`GAS` + `ELECTRICITY`), Other Operating Expenses** = Sum of `Expense` entries by category.
- **Net Profit** = Gross Profit − Total Operating Expenses.
