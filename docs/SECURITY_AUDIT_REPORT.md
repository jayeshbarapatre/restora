# Security Audit Report — Restora

**Date:** 2026-12-31 · **Code audited:** `main` at `dbc387c` · **Status:** findings only; nothing has been fixed.

> **Confidential.** This report describes weaknesses that can be exploited. Do not push it while the GitHub repository is public (see S-07).

## How to read this report

| Label | Meaning |
| :--- | :--- |
| **[CODE]** | Verified by source-code inspection |
| **[TEST]** | Verified by an executed test: a real HTTP request, script or browser run against a throwaway database |
| **[NOT VERIFIED]** | Not yet verified |
| **[DECISION]** | Requires a business-owner decision |

Severity: **Critical** = breaks a core promise of the product or exposes money data to the wrong people. **High** = must be fixed before real customers. **Medium** = fix soon after. **Low** = hardening.

## Summary

| ID | Finding | Severity | Evidence |
| :--- | :--- | :--- | :--- |
| S-08 | Super Admin and Restaurant Admin can create themselves a Branch Owner login and read all financials | **Critical** | [TEST] |
| S-09 | Financial amounts leak through activity logs to every role, including riders | **Critical** | [TEST] |
| S-01 | Every role can edit the restaurant profile | High | [TEST] |
| S-03 | Rate limiting treats all users behind Nginx as one | High | [TEST] in part |
| S-04 | Backups are unencrypted, on the same server, and fail silently | High | [TEST] in part |
| S-05 | Production TLS certificates are not mounted | High | [CODE] |
| S-06 | Unpaid orders can be cooked, dispatched and completed | High | [TEST] [DECISION] |
| S-10 | Restaurant Admin, Super Admin and Manager can redirect customer UPI payments | High | [TEST] [DECISION] |
| S-11 | Cashier sees the branch's daily net profit | High | [TEST] |
| S-12 | Cross-branch grants cannot be revoked, reach other restaurants' users, and reveal salaries | High | [TEST] |
| S-13 | Restaurant Admin can remove a branch's only owner | High | [TEST] |
| S-14 | Payment and refund records can be put in wrong states | High | [TEST] |
| S-15 | Simultaneous requests corrupt stock, supplier dues and order history | High | [TEST] |
| S-16 | The test suite can wipe the development or production database | High | [CODE] |
| S-02 | Row-level security is not effective | Medium | [TEST] |
| S-07 | Repository is public | Medium | [CODE] [DECISION] |
| S-17 | Any role can list staff names, emails and phone numbers | Medium | [TEST] |
| S-18 | One refresh token can be used several times at once | Medium | [TEST] |
| S-19 | Anyone can lock a known account out | Medium | [TEST] |
| S-20 | Public ordering can be abused | Medium | [TEST] in part |
| S-21 | Known vulnerabilities in dependencies | Medium | [TEST] |
| S-22 | Smaller hardening items | Low | [CODE] |

---

## Part A — The seven reported issues

### S-01 `restaurant.profile:manage` is assigned to every role — High

- **Where:** [seed.ts](../apps/api/prisma/seed.ts) lines 25, 41, 58, 99, 123, 148, 166 and 181 (all eight roles). Used by `PATCH /restaurants/:restaurantId` at [restaurant.routes.ts:90-98](../apps/api/src/modules/restaurants/restaurant.routes.ts#L90-L98).
- **Actual behaviour [TEST]:** Restaurant Admin, Owner, Manager, Accountant, Cashier, Kitchen and Rider accounts each renamed the restaurant and changed its currency to USD (HTTP 200). Only `status` is protected: a rider trying to suspend the restaurant got 403.
- **Impact:** any employee can change the name, logo, currency and timezone shown to customers, for all branches.
- **Recommended solution:** split it into `restaurant.profile:read` (all roles) and `restaurant.profile:manage` (Super Admin, Restaurant Admin and, if approved, Owner).
- **Dependencies:** the same permission also guards three read-only screens: [branch.routes.ts:76](../apps/api/src/modules/branches/branch.routes.ts#L76), [branch.routes.ts:277](../apps/api/src/modules/branches/branch.routes.ts#L277) and the dashboard metrics in [sales-expenses.routes.ts:35](../apps/api/src/modules/operations/sales-expenses.routes.ts#L35). Simply removing it would break those screens. Needs changes to shared types, the seed, the admin menu and both matrices, then a reseed of roles. No schema migration.
- **How to test:** one PATCH test per role (expect 200 or 403), and one GET test per role to show that dashboards still load.
- **[DECISION]** Because branches are independently owned, may one Branch Owner change the restaurant-wide name, currency and timezone? The two role matrices disagree: `docs/` says yes, `documentation/` gives owners read access only.

### S-02 Row-level security (RLS) is not effective — Medium

- **Where:** [migration.sql:27-45](../apps/api/prisma/migrations/20261231060500_security_constraints_and_triggers/migration.sql#L27-L45); [docker-compose.base.yml:32](../infrastructure/compose/docker-compose.base.yml#L32); [prisma.ts](../apps/api/src/db/prisma.ts) (`withTenantScope`); [.env.example:21](../.env.example#L21).
- **Actual behaviour:**
  - RLS is on for only two tables, `branches` and `daily_sales_closes`, and is not forced on either. The 27 other tables that carry a branch ID have none. [TEST]
  - The API connects as the database owner/superuser, which ignores RLS. With the session limited to restaurant A, the owner role still saw both restaurants' branches; a non-owner role saw only A's. [TEST]
  - Even a non-owner role sees all branches when no restaurant is set, because the policy allows it. [TEST]
  - `APP_RUNTIME_DATABASE_URL` is documented but never read. Operations, HR, inventory, public and platform queries do not set the session scope. [CODE]
- **Impact:** isolation depends only on the API's own checks. Those worked in every cross-branch and cross-restaurant request tried, so this is a missing second layer, not an open leak. The documents say the layer exists.
- **Recommended solution:** (1) connect the API as a non-owner role; (2) run every tenant query inside `withTenantScope`; (3) add strict policies to all tenant tables; (4) remove the "allow when unset" rule once public and platform paths have their own policies.
- **Dependencies:** a new migration for policies, a new database role with grants, a separate URL for migrations, and code changes in most modules. Do it in stages. The existing 30 tests already pass with the API connected as a non-owner role, so step 1 looks low-risk. [TEST]
- **How to test:** run the suite as the non-owner role; for each table, query without scope and with the wrong scope and expect zero rows.

### S-03 Rate limiting behind Nginx — High

- **Where:** [app.ts:97-105](../apps/api/src/app.ts#L97-L105) (no `trust proxy` anywhere in the file); [auth.routes.ts:59-72](../apps/api/src/modules/auth/auth.routes.ts#L59-L72); [nginx.prod.conf:32](../infrastructure/nginx/nginx.prod.conf#L32); [http.ts:56](../apps/api/src/common/http.ts#L56).
- **Actual behaviour:** the API ignores the visitor address that Nginx forwards. With a limit of 5, requests from 8 different forwarded addresses were blocked from the 6th onward. With a login limit of 3, the 4th and 5th people were blocked. [TEST] The express-rate-limit library itself logged a misconfiguration error. The full Nginx and API stack was not run. [NOT VERIFIED]
- **Impact:** in production all customers and staff share 120 requests per minute and 20 login/refresh attempts per minute. A few open Orders and Kitchen screens (refreshing every 8–10 seconds) plus normal customers could block the whole platform, and one attacker could do it on purpose. Audit logs would record Nginx's address for everyone. The Compose file does not pass the `RATE_LIMIT_*` settings, so they cannot be raised through `.env`.
- **Recommended solution:** trust exactly one proxy hop (not `true`, which would let visitors fake their address); separate limits for login, refresh, public ordering and signed-in staff; limit signed-in staff per user; pass the settings through Compose.
- **Dependencies:** no migration. If a CDN is added, the hop count changes. More than one API instance needs a shared store.
- **How to test:** two forwarded addresses get separate limits; a faked extra `X-Forwarded-For` value does not bypass the limit; repeat through real Nginx.

### S-04 Backup failure and encryption handling — High

- **Where:** [docker-compose.prod.yml:43-69](../infrastructure/compose/docker-compose.prod.yml#L43-L69); [backup.sh](../infrastructure/postgres/backup.sh); [restore.ps1](../infrastructure/postgres/restore.ps1); [platform.routes.ts:561](../apps/api/src/modules/platform/platform.routes.ts#L561).
- **Actual behaviour:**
  - **Failures are hidden.** With the database unreachable, the job's commands wrote an empty file, gave it a valid checksum, deleted the 40-day-old good backup and reported success. After 30 days of failure no good backup remains. [TEST]
  - **No encryption or off-site copy** in the production job. [CODE]
  - **`backup.sh` fails with the project's own `DATABASE_URL`:** `invalid URI query parameter: "schema"`. It exits with an error and leaves an empty file. [TEST]
  - **The encrypted path works** if `?schema=public` is removed: encrypted backup, checksum and restore into an empty database gave the same 45 tables, 8 roles, 1 trigger and 2 policies. [TEST]
  - `backup.ps1` cannot encrypt, and `restore.ps1` cannot open encrypted files. [CODE]
  - **"Create backup" in the platform API does nothing.** It stores a `QUEUED` record that no worker processes. [CODE] The job was still queued with no file after the request. [TEST]
- **Impact:** a disk failure or stolen server could lose or expose everything, and nobody would be told that backups had stopped.
- **Recommended solution:** stop on error, write to a temporary name, check the file with `pg_restore --list`, encrypt, copy off-site, delete old files only after a verified success, always keep the newest good copies, and alert on failure or age. Strip `?schema=` in the scripts. Remove or implement the platform backup button.
- **Dependencies:** an off-site destination and a key kept outside the server **[DECISION]**. No migration.
- **How to test:** stop the database during a run (expect an alert and old files kept); monthly restore drill with row counts; restore on a different machine.

### S-05 TLS certificate mounting — High

- **Where:** [docker-compose.prod.yml:79-83](../infrastructure/compose/docker-compose.prod.yml#L79-L83) (a comment only); [nginx.prod.conf:11-12](../infrastructure/nginx/nginx.prod.conf#L11-L12).
- **Actual behaviour [CODE]:** Nginx needs two certificate files that are never mounted, so it should refuse to start. Port 80 only redirects, so there is no path for Let's Encrypt validation, and no renewal. Docker was not running, so the failed start itself was not observed. [NOT VERIFIED]
- **Impact:** the production site cannot start as configured. It fails safely: nothing is served over plain HTTP. A later manual fix without renewal would cause an outage when the certificate expires.
- **Recommended solution:** mount a read-only certificate folder, add an `/.well-known/acme-challenge/` location on port 80, and automate renewal and Nginx reload with an expiry alert.
- **Dependencies:** domain name, DNS and hosting **[DECISION]**. No migration.
- **How to test:** `nginx -t` in the container, a staging certificate, a renewal dry run, and an external TLS scan.

### S-06 Unpaid orders can enter the kitchen and be dispatched — High

- **Where:** [orders.routes.ts:362-472](../apps/api/src/modules/orders/orders.routes.ts#L362-L472) (status), [292-326](../apps/api/src/modules/orders/orders.routes.ts#L292-L326) (kitchen queue), [597-717](../apps/api/src/modules/orders/orders.routes.ts#L597-L717) (dispatch). None of them reads `paymentStatus`.
- **Actual behaviour [TEST]:** an order with payment `PENDING` was accepted, prepared, marked ready, dispatched and completed, and was still `PENDING` at the end.
- **Impact:** food and delivery costs for orders nobody paid for. The project offers no cash on delivery, so there is no later chance to collect.
- **Recommended solution:** allow `NEW → ACCEPTED` only when payment is `VERIFIED`, with an optional owner override that needs a reason and is audited. Hide unpaid orders from the kitchen. Check again at dispatch.
- **Dependencies:** open question UD-02 **[DECISION]**. No migration for a fixed rule; a small one if it becomes a per-branch setting. Existing tests use the paid path, so few should change. Note that the Branch Manager role cannot verify payments today, so a strict rule would need a cashier, accountant or owner present.
- **How to test:** try each transition with each payment status; test the override and its audit record.

### S-07 Public repository privacy — Medium

- **Where:** GitHub `main`. Client and owner names appear in 10 documentation files, the test files and 3 admin pages (placeholder text). Older commits also contain a company email address, and GitHub still served them by direct link when checked.
- **Actual behaviour:** the repository is public with 0 forks at the time of checking. A pattern search of the files and full history found **no real credentials**, and the current local secrets do not appear in any commit. [CODE] No dedicated secret scanner was available. [NOT VERIFIED] UPI IDs, phone numbers and passwords in the tests look like made-up samples; please confirm.
- **Impact:** publishes the client's name, the business arrangement between owners, and the full map of the weaknesses in this report.
- **Recommended solution:** make the repository private now. Later, replace real names with sample names.
- **Dependencies:** only the repository owner can change visibility **[DECISION]**. Making it private does not recall copies already taken.
- **How to test:** open the repository link in a private browser window (expect 404); run gitleaks over the full history.

---

## Part B — Additional findings

### S-08 Financial privacy can be bypassed by creating an owner account — Critical

- **Where:** [branch.routes.ts:464-548](../apps/api/src/modules/branches/branch.routes.ts#L464-L548) (create user), [551-641](../apps/api/src/modules/branches/branch.routes.ts#L551-L641) (change role).
- **Actual behaviour [TEST]:** the Super Admin and a Restaurant Admin each got 403 on the financial report. Each then created a Branch Owner account with a password they chose, logged in as it, and read the full report (200). A Branch Manager could not do this (403).
- **Impact:** defeats the main promise that the platform administrator sees no branch financials without the owner's grant.
- **Recommended solution:** only an existing owner may create or promote a role with financial permissions. For a new branch's first owner, use an invitation link so that the owner sets the password. Notify current owners of every change.
- **Dependencies:** needs a delivery channel for invitations **[DECISION]**; probably a small migration for invitations. First-owner setup must keep working.
- **How to test:** as Super Admin and Restaurant Admin, try to create or promote every financial role on a branch that has an owner (expect 403).

### S-09 Financial amounts leak through activity logs — Critical

- **Where:** exclusion lists at [branch.routes.ts:332](../apps/api/src/modules/branches/branch.routes.ts#L332), [branch.routes.ts:1045](../apps/api/src/modules/branches/branch.routes.ts#L1045), and [platform.routes.ts](../apps/api/src/modules/platform/platform.routes.ts) lines 97, 121 and 488.
- **Actual behaviour [TEST]:** the lists hide four record types but miss `manual_sale_entry`, `payroll_payment` and `supplier_payment`. Right after a sale was recorded, its amount was visible in the branch dashboard response to the **rider, kitchen, manager, cashier, Restaurant Admin and Super Admin**. Payroll and supplier payment amounts were visible to the rider and Super Admin. The Super Admin's platform log also showed the sale. `order_correction` amounts are missing from the lists too. [CODE]
- **Impact:** daily sales and salary payments are exposed to people who must never see them.
- **Recommended solution:** replace the block list with an allow list, remove before/after details from the dashboard response, and mark each audit record as financial when it is written.
- **Dependencies:** none for the allow list; a migration if a marker column is added.
- **How to test:** create one record of every type with a unique amount, then check that no non-financial role's response contains it.

### S-10 Customer UPI payments can be redirected — High

- **Where:** [branch.routes.ts:123-197](../apps/api/src/modules/branches/branch.routes.ts#L123-L197) and [363-428](../apps/api/src/modules/branches/branch.routes.ts#L363-L428).
- **Actual behaviour [TEST]:** the Restaurant Admin, who is denied `branch.settings:delivery_upi`, changed the branch's UPI ID through the general branch edit. The Super Admin could do the same, and a Manager could use the settings route. The change is audited, but the owner is not notified. [CODE]
- **Impact:** a dishonest or compromised account could send customer payments to itself.
- **Recommended solution:** remove UPI fields from the general edit; allow only the owner to change them, with password re-entry and a notification.
- **Dependencies:** who may change UPI details **[DECISION]**. No migration.
- **How to test:** each role tries both routes.

### S-11 Cashier sees daily net profit — High

- **Where:** [sales-expenses.routes.ts:47-57](../apps/api/src/modules/operations/sales-expenses.routes.ts#L47-L57); the same condition is in [branch.routes.ts:1033](../apps/api/src/modules/branches/branch.routes.ts#L1033).
- **Actual behaviour [TEST]:** the cashier got 403 on the financial report, but the dashboard returned total sales and a net profit estimate.
- **Impact:** the code treats "may close daily sales" as "may see profit".
- **Recommended solution:** require `financial.pnl:read` for profit and expenses. Show a cashier only what the owner agrees to **[DECISION]**.
- **Dependencies:** none. **How to test:** check the dashboard fields for each role.

### S-12 Cross-branch grants — High

- **Where:** [branch.routes.ts:668-721](../apps/api/src/modules/branches/branch.routes.ts#L668-L721); [hr-payroll.routes.ts:45](../apps/api/src/modules/operations/hr-payroll.routes.ts#L45).
- **Actual behaviour [TEST]:** an owner's grant to a user of a **different restaurant** was accepted, and that user then read the branch's staff list **including salary rates**. There is no way to revoke a grant (404). A Branch Manager also sees salary rates.
- **Impact:** a grant made by mistake is permanent unless it had an expiry date, and it shows pay data although such grants are described as non-financial.
- **Recommended solution:** add a revoke endpoint, restrict recipients to the same restaurant, and hide salary and stock cost unless the viewer has a financial permission.
- **Dependencies:** none; the revocation column already exists. **How to test:** grant, read, revoke, read again (403); foreign user rejected; no pay fields in the response.

### S-13 A branch can lose its only owner — High

- **Where:** [branch.routes.ts:551-641](../apps/api/src/modules/branches/branch.routes.ts#L551-L641).
- **Actual behaviour [TEST]:** a Restaurant Admin deactivated the branch's only owner (200).
- **Impact:** an owner can be locked out of their own business; together with S-08 this is a full takeover.
- **Recommended solution:** block removal of the last active owner; only owners may change owners; define an ownership transfer process **[DECISION]**.
- **Dependencies:** S-08. **How to test:** try to deactivate and to demote the last owner, by each role.

### S-14 Payment and refund records — High

- **Where:** [orders.routes.ts:475-594](../apps/api/src/modules/orders/orders.routes.ts#L475-L594) (verify), [720-800](../apps/api/src/modules/orders/orders.routes.ts#L720-L800) (corrections); [public-ordering.routes.ts:893](../apps/api/src/modules/public-ordering/public-ordering.routes.ts#L893) (customer claim).
- **Actual behaviour [TEST]:**
  - The same UTR (bank reference) verified two different orders.
  - A `VERIFIED` payment was changed to `FAILED` with no extra control.
  - Two refunds of ₹999,999 were accepted on a ₹300 order.
  - After staff marked an order `ADJUSTED`, the customer's page moved it back to `CUSTOMER_CLAIMED`.
- **Impact:** reused payment references, false refunds and unreliable payment history.
- **Recommended solution:** an explicit payment state table, a unique UTR per branch, refunds capped at the amount paid, and a second approval for large corrections **[DECISION]**.
- **Dependencies:** a migration for UTR uniqueness, after checking existing data for duplicates. **How to test:** repeat each case above and expect a 4xx response.

### S-15 Simultaneous requests lose updates — High

- **Where:** [inventory-recipes.routes.ts:181-213](../apps/api/src/modules/operations/inventory-recipes.routes.ts#L181-L213) (stock) and [512-578](../apps/api/src/modules/operations/inventory-recipes.routes.ts#L512-L578) (supplier payments); [orders.routes.ts:362-472](../apps/api/src/modules/orders/orders.routes.ts#L362-L472). Payroll payments use the same pattern. [CODE]
- **Actual behaviour [TEST]:**
  - Ten simultaneous uses of 100 units reduced stock by 500, although the ledger shows all ten.
  - Three simultaneous ₹3,000 supplier payments against ₹3,643 due were all accepted: ₹10,357 recorded in payments but ₹4,357 on the purchase.
  - Six simultaneous "accept" clicks all succeeded and wrote six history entries.
- **Impact:** wrong stock, dues and profit whenever two people work at once or someone double-clicks.
- **Recommended solution:** atomic or conditional updates or row locks, plus idempotency keys on money endpoints (the table exists but is unused).
- **Dependencies:** no migration for the locking. **How to test:** keep these three cases as permanent tests.

### S-16 Tests can wipe a real database — High

- **Where:** [test-harness.ts:20-70](../apps/api/tests/helpers/test-harness.ts#L20-L70).
- **Actual behaviour [CODE]:** every test run empties all business tables in `TEST_DATABASE_URL`, and falls back to `DATABASE_URL` if that is not set. `seed-e2e.ts` does the same.
- **Impact:** running the tests on a machine set up for development or production erases its data.
- **Recommended solution:** no fallback; refuse unless the database name ends in `_test`; refuse when `NODE_ENV=production`.
- **Dependencies:** none. **How to test:** point it at a database with another name and expect refusal.

### S-17 Staff contact details visible to any role — Medium

- **Where:** [restaurant.routes.ts:324-400](../apps/api/src/modules/restaurants/restaurant.routes.ts#L324-L400) (no permission check).
- **Actual behaviour [TEST]:** rider and kitchen accounts listed staff with phone numbers. The grant-candidates list returned 11 accounts to a rider, and also to another branch's owner. Users of another restaurant got 403.
- **Recommended solution:** require `user.branch:manage` or `grant.*:manage`, and return only the fields needed.
- **Dependencies:** none. **How to test:** call both lists as each role.

### S-18 Refresh token can be used in parallel — Medium

- **Where:** [auth.service.ts:216-268](../apps/api/src/modules/auth/auth.service.ts#L216-L268).
- **Actual behaviour [TEST]:** five simultaneous refreshes with one token all succeeded. Later reuse is detected correctly (existing test).
- **Impact:** a stolen token used at the same moment as the real one goes unnoticed.
- **Recommended solution:** revoke with a conditional update and continue only if exactly one row changed.
- **Dependencies:** none; allow for browsers with two open tabs. **How to test:** five parallel refreshes, expect one success.

### S-19 Accounts can be locked by strangers — Medium

- **Where:** [auth.service.ts:101-139](../apps/api/src/modules/auth/auth.service.ts#L101-L139).
- **Actual behaviour:** after wrong attempts by someone else, the correct password was refused (423). [TEST] The failure count is not reset when the lock expires, so one more failure locks it again. [CODE]
- **Recommended solution:** slow down by address and account instead of a hard lock, and reset the count on expiry.
- **Dependencies:** S-03 first. **How to test:** lock, wait for expiry, fail once, then log in successfully.

### S-20 Public ordering abuse — Medium

- **Where:** [public-ordering.routes.ts:398-850](../apps/api/src/modules/public-ordering/public-ordering.routes.ts#L398-L850).
- **Actual behaviour:** ordering with someone else's phone number overwrites that customer's stored name. [TEST] Reusing an idempotency key with a different basket returns the first order without an error. [TEST] Customers can submit unlimited UTR claims, each creating notifications, and there is no per-restaurant order limit. [CODE]
- **Recommended solution:** do not update stored customers from unverified orders; compare the request on replay (409 if different); limit orders and claims. Phone verification is open question UD-05 **[DECISION]**.
- **Dependencies:** S-03. **How to test:** repeat each case above.

### S-21 Dependency vulnerabilities — Medium

`pnpm audit` on 2026-12-31 reported 2 critical, 3 high, 7 moderate and 1 low. [TEST] Both critical ones are in `tinypool`, used only by the test runner. The high ones are `zod` 3.25.76, which the live API uses to check requests, and `effect` and `deepmerge-ts`, which come with the Prisma command-line tool. Whether each can really be exploited here was not studied. [NOT VERIFIED] Upgrade `vitest` and Prisma, plan the move to a fixed `zod` version (a major upgrade), and add the audit to CI.

### S-22 Smaller hardening items — Low [CODE]

- API documentation is public in production ([app.ts:130-133](../apps/api/src/app.ts#L130-L133)). [TEST]
- Nginx sends no Content-Security-Policy for the web apps, and the `/sw.js` and `/api/` locations drop the other security headers.
- The orders router relies on earlier routers for sign-in checks; it should have its own.
- Kitchen staff can record stock movements with any unit cost.
- Login reveals when an account is deactivated.
- CORS in Compose defaults to `localhost`, and `COOKIE_SECURE` is safe only when the production file is used.

---

## Controls that worked

- Cross-branch and cross-restaurant requests to orders, staff, inventory, audit logs, sales, branch details and users were all refused (403). [TEST]
- Direct financial reports were refused for Super Admin, Restaurant Admin, Manager, Cashier, Kitchen, Rider and other branches' owners. Consolidated reports are refused. [TEST]
- Audit records cannot be changed or deleted in the database. [TEST, existing suite]
- Totals and delivery fees are calculated on the server, and a customer's UTR never verifies a payment by itself. [TEST, existing suite]
- Passwords use Argon2id, refresh tokens are stored hashed, and access tokens stay in memory. [CODE]

## Suggested fix order (nothing starts without approval)

1. **Immediately, no code:** make the repository private (S-07); decide S-06 and who controls UPI details.
2. **Privacy and access:** S-08, S-09, S-11, S-13, S-01, S-10, S-12, S-17. S-16 goes first, because it protects data while the tests are extended.
3. **Money integrity:** S-06, S-14, S-15.
4. **Production readiness:** S-03, S-04, S-05, S-19, S-20.
5. **Second layer and upkeep:** S-02, S-18, S-21, S-22.
