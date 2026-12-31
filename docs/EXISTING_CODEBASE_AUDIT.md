# Existing Codebase Audit — Restora

**Date:** 2026-12-31 · **Code audited:** `main` at `dbc387c` · **Status:** audit only; no application code, schema, migration or Git history was changed.

> Do not push this file while the GitHub repository is public.

Labels: **[CODE]** verified by source-code inspection · **[TEST]** verified by an executed test · **[NOT VERIFIED]** not yet verified · **[DECISION]** requires a business-owner decision. "S-xx" refers to [SECURITY_AUDIT_REPORT.md](SECURITY_AUDIT_REPORT.md).

## 1. Conclusion

The repository holds a working application, not a blueprint: an API, an admin panel and a customer ordering app, on 44 database models. All 34 existing automated tests pass. The base is sound and worth keeping; nothing suggests a rewrite.

It is **not ready for real customers**. The main reasons are:

1. Financial privacy can be bypassed (S-08) and amounts leak to all roles (S-09).
2. Online orders never appear in the profit and loss report (F-01).
3. The admin panel shows a blank page under the production web server setup (F-02).
4. Cashiers and riders cannot move orders (F-03), and unpaid orders can be cooked (S-06).
5. Backups, HTTPS and rate limits are not production-ready (S-03, S-04, S-05).

## 2. Protection of existing work (Task 1)

| Check | Result |
| :--- | :--- |
| Current branch | `main` at `dbc387c`, identical to GitHub `main` |
| Uncommitted changes before this audit | None; no stashes |
| `main` history | 9 commits, all under `jayeshbarapatre` |
| `backup-main` | At `8d3fc70`: the original 8 commits. **Exists on this computer only** |
| Repository integrity | `git fsck` reported no errors |
| GitHub | One branch, `main`, unprotected; the repository is public |

- **Is the original history recoverable? Yes**, from the local `backup-main` branch. Its files are identical to commit `87f7611` on `main`; the only later change is the 15 files in `docs/`. GitHub also still served the old commit by direct link when checked, but may remove it at any time.
- **Does the current code have a safe backup? Yes for the code:** it is on this computer and on GitHub. **Not for the original history:** if this computer is lost, so is `backup-main`.
- History before 2026-12-31 13:23 cannot be established; the first commit was made then.
- **Recommended, needs approval:** save a `git bundle` of all branches to another device or a private repository, and turn on branch protection for `main`.

## 3. What exists

| Part | Size (lines) | State |
| :--- | ---: | :--- |
| API (`apps/api`, with tests and SQL) | 15,037 | Implemented |
| Admin panel (`apps/admin-web`) | 8,813 | Implemented |
| Customer app (`apps/customer-pwa`) | 1,676 | Implemented |
| Shared packages | 1,468 | Implemented |
| Mobile app (`apps/mobile`) | 0 | README only; not started, as instructed |

## 4. Area-by-area result (Task 3)

| Area | Verdict | Main points |
| :--- | :--- | :--- |
| Backend authentication | Good, gaps | Login, refresh, logout and sessions work [TEST]. Password reset cannot work in production (F-07). See S-18, S-19 |
| Tenant isolation | Good at API level | All cross-restaurant requests tried were refused, except through grants (S-12) [TEST]. No effective database layer (S-02) |
| Branch isolation | Good at API level | All cross-branch requests tried were refused [TEST] |
| Role permissions | **Needs work** | S-01, S-08 to S-13, S-17, F-03 |
| Admin panel | Works in development, **fails in the production layout** | F-02. No menu management page |
| Customer app | Works, with a pricing defect | F-04, F-05 |
| Schema and migrations | Good | 6 migrations apply cleanly to an empty database; schema and migrations match exactly [TEST] |
| Payment workflow | **Needs work** | Manual verification works; state rules are missing (S-14) |
| Order workflow | **Needs work** | S-06, F-03, F-08 |
| Delivery pricing | Good | Matches the documented rule; no straight-line fallback [TEST, simulated distances]. Real map data [NOT VERIFIED] |
| Financial calculations | **Needs work** | F-01, F-06 |
| Backup and restore | **Needs work** | S-04 |
| Automated tests | Good start, wide gaps | [TESTING_GAP_REPORT.md](TESTING_GAP_REPORT.md) |

## 5. Potentially broken functionality

### F-01 Online orders are missing from the P&L — Critical
[accounting.service.ts:96-163](../apps/api/src/modules/operations/accounting.service.ts#L96-L163). A paid and completed ₹300 online order added ₹0 to revenue; only hand-typed sales count. [TEST] Delivery fees, order refunds and delivery partner costs are also ignored. [CODE] Staff would have to retype every online order, and could easily count it twice or not at all. **[DECISION]** On which event does an order become revenue, and who keeps the delivery fee?

### F-02 Admin panel is blank in production — High
[nginx.prod.conf:39-42](../infrastructure/nginx/nginx.prod.conf#L39-L42) serves it at `/admin/`, but [vite.config.ts](../apps/admin-web/vite.config.ts) builds it for `/`. In a browser test that copied the Nginx routing rules, the page stayed empty because its script file could not be found. After the customer app had been opened once, `/admin/` showed the **customer app** instead, because that app's offline worker takes over the address. [TEST, simulated routing; real Nginx not run] Fix: a separate admin subdomain (simplest), or a `/admin/` base path plus an exclusion in the offline worker.

### F-03 Cashier and rider cannot move orders — High
[orders.routes.ts:368](../apps/api/src/modules/orders/orders.routes.ts#L368) requires the kitchen permission for every status change. Cashier and rider got 403 when accepting or completing an order, although both hold `order.status:accept_dispatch`. [TEST] The cashier cannot accept orders and the rider cannot mark a delivery complete.

### F-04 Customer may be charged a different price than shown — High
The customer menu is requested without a branch ([RestaurantMenuPage.tsx:47](../apps/customer-pwa/src/pages/RestaurantMenuPage.tsx#L47)), so branch prices are not applied. With a ₹222 branch price, the menu showed ₹150 and two items were charged ₹444 instead of ₹300. [TEST] Items unavailable at a branch also look available, and the cart keeps old prices. [CODE]

### F-05 Address entry is impractical — Medium
There is no map or address search; customers use device location or type latitude and longitude. [CODE]

### F-06 Calculation defects

| Defect | Evidence | Severity |
| :--- | :--- | :--- |
| Salary cost is reduced by advances: ₹10,000 salary with a ₹3,000 advance shows ₹7,000 expense, and the advance is not counted elsewhere | [TEST] | High |
| Small unit costs are rounded to 2 decimals: ₹0.045 becomes ₹0.05, ₹0.004 becomes ₹0. This breaks costing per gram or millilitre | [TEST] | High |
| "Today" uses UTC, so work from 00:00 to 05:30 in India falls on the previous day | [CODE] | High |
| Overlapping payroll periods are accepted, so a salary can be counted twice | [TEST] | High |
| A discount above the sale amount gives negative revenue (₹10 sale, ₹500 discount = −₹490) | [TEST] | Medium |
| 31 February is saved as 3 March; month 99 returns a server error | [TEST] | Medium |
| Pending orders on the dashboard is always 0 | [CODE] | Medium |
| Daily close is typed by hand and not compared with recorded sales | [CODE] | Medium |

### F-07 Other functions that do not work

| Function | Evidence | Severity |
| :--- | :--- | :--- |
| Password reset: in production the reset link is created but never sent | [CODE] | High |
| Restaurant Admin and Branch Owner cannot create a branch (403) although they hold `branch:create_manage` | [TEST] | Medium |
| Kitchen staff cannot mark items out of stock (403) although they hold `menu.branch_override:manage` | [TEST] | Medium |
| Branch Manager cannot verify UPI payments | [CODE] [DECISION] | Medium |
| A person cannot be assigned to a second branch: the form always creates a new user, and a repeated email or phone is refused | [CODE] | Medium |
| Receipt photos above 1 MB return a server error although 1.5 MB is allowed | [TEST] | Medium |
| Advance order reminders appear only when staff press a button | [CODE] | Medium |
| Platform backup button creates a job that never runs (S-04) | [TEST] | High |

### F-08 Order flow gaps
- Pickup orders must be "dispatched", and a pickup order was accepted by the delivery dispatch screen's endpoint. [TEST] [DECISION: UD-07]
- Orders are accepted outside opening hours; opening hours cannot be set. [CODE]
- Notes on individual items and the customer's email are accepted and then lost. [CODE]

### F-09 Production setup
- [api.Dockerfile](../infrastructure/docker/api.Dockerfile) installs without the lock file, so builds can differ. The final image lacks the tools that the deployment guide uses for migrations. No step creates roles in production. [CODE]
- [init.sql](../infrastructure/postgres/init.sql) names the database `restora_dev`; another name should make first start-up fail. [CODE]
- The map preparation script does not pin its tool version. [CODE]
- Docker images, Compose and Nginx were never run in this audit. [NOT VERIFIED]

## 6. Missing compared with the requirements

| Requirement in `docs/` | State |
| :--- | :--- |
| Walk-in orders (module 17) | Missing; only the permission exists |
| Menu management (13) | Partial: items can be created with name, category and price. No edit, delete, photo, description, food type or admin page |
| Customer management (16) | Missing: customers are stored, but there is no screen or endpoint |
| Reports and exports (23) | P&L on screen only; no exports |
| Ownership transfer, account deactivation (4) | Missing; only branch assignments can be switched off, and sessions are not ended |
| Inventory consumption (10) | Manual only; recipes do not reduce stock [DECISION: UD-08] |
| GST and packaging charges | No fields [DECISION: UD-04] |
| Encrypted off-site backup (25) | Missing in the production job |
| Editing or correcting a sale or expense (5, 6) | Missing |
| Mobile app and offline mode | Not started, as instructed |

All rows in this table are [CODE].

## 7. Contradictions between code and documents
The main ones are the role matrix, the RLS claims, revenue rules, the API paths and the phase status. They are listed with corrections in [DOCUMENTATION_CONSOLIDATION_PLAN.md](DOCUMENTATION_CONSOLIDATION_PLAN.md).

## 8. Business-owner decisions needed

| # | Decision | Affects |
| :--- | :--- | :--- |
| 1 | Must UPI payment be verified before the kitchen starts? Who may override? (UD-02) | S-06 |
| 2 | Who may change UPI details, and must the owner be notified? | S-10 |
| 3 | Who may create owners, and how is ownership transferred? | S-08, S-13 |
| 4 | When does an online order count as revenue? Is the delivery fee revenue? | F-01 |
| 5 | May a branch owner change restaurant-wide settings and shared menu prices? (UD-03) | S-01, menu |
| 6 | What may a cashier see: own entries, branch sales, or more? | S-11 |
| 7 | May managers verify UPI payments and see salaries? | F-07, S-12 |
| 8 | GST and packaging charges (UD-04) | Schema |
| 9 | Pickup and walk-in order steps (UD-07) | F-08 |
| 10 | Automatic stock reduction from recipes (UD-08) | Inventory |
| 11 | Refund limits and second approval | S-14 |
| 12 | Advance order lead times (UD-06), customer verification (UD-05), grant duration (UD-10) | Orders, S-20, grants |
| 13 | Hosting, domain, off-site backup location, email or SMS channel | S-04, S-05, F-07 |
| 14 | Repository visibility | S-07 |

Also outstanding: branch addresses, coordinates, opening hours, UPI details and menu content (UD-09).

## 9. Recommended order of work (each step needs approval)

1. Make the repository private; save an off-computer copy of `backup-main`.
2. Protect the tests from wiping real data (S-16); fix access and privacy (S-08, S-09, S-11, S-13, S-01, S-10, S-12, S-17, F-03).
3. Fix money: F-01, F-04, F-06, S-06, S-14, S-15.
4. Fix production setup: F-02, F-09, S-03, S-04, S-05, password reset.
5. Fill the missing features in section 6.
6. Start the mobile app only after the above is stable, since it relies on the same API.

## 10. Limits of this audit
Tests ran on a throwaway database on a Windows computer. The development database was not used. Docker, real Nginx, real map data, real UPI payments, load, other browsers and physical phones were not tested.
