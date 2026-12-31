# Documentation Consolidation Plan — Restora

**Date:** 2026-12-31 · **Status:** proposal; neither directory has been changed or deleted. "S-xx" refers to [SECURITY_AUDIT_REPORT.md](SECURITY_AUDIT_REPORT.md), "F-xx" to [EXISTING_CODEBASE_AUDIT.md](EXISTING_CODEBASE_AUDIT.md).

> Do not push this file while the GitHub repository is public.

Labels: **[CODE]** verified by comparing the documents with the source code · **[TEST]** verified by an executed test · **[NOT VERIFIED]** not yet verified · **[DECISION]** requires a business-owner decision.

## 1. Recommendation

**Make `docs/` the one official location.** It is newer, is already treated as official, and describes the project as built. `documentation/` is more detailed, but most of it still calls itself a "Phase 0 Blueprint (Awaiting Approval)".

`docs/` cannot replace it yet. It is short (15 files, 403 lines, against 13 files and 1,670 lines) and lacks details that exist only in `documentation/`. **Move that content first; archive second.** `README.md` currently links only to `documentation/`, so readers never find `docs/`.

## 2. File-by-file plan

| `documentation/` file | Goes to `docs/` | Move across before archiving |
| :--- | :--- | :--- |
| SRS.md | SOFTWARE_REQUIREMENTS_SPECIFICATION.md, OPEN_QUESTIONS_AND_PENDING_CONFIGURATION.md | Role table, non-functional targets, business rules, decisions UD-01 to UD-10 |
| ARCHITECTURE.md | SYSTEM_ARCHITECTURE.md | Offline sync design, error handling, logging. Drop the workstation details |
| DATABASE_DESIGN.md | DATABASE_DESIGN.md | Table details, index list, RLS design (marked as planned) |
| ER_DIAGRAM.md | DATABASE_ER_DIAGRAM.md | Regenerate from the schema instead of copying |
| API_SPECIFICATION.md | API_SPECIFICATION.md | Response formats, error codes. Correct the paths first |
| ROLE_PERMISSION_MATRIX.md | ROLE_PERMISSION_MATRIX.md | Missing permissions, role definitions, access evaluation rules |
| SECURITY_PLAN.md, SECURITY_CHECKLIST.md | SECURITY_AND_PRIVACY_PLAN.md | Checklist, with unproven ticks removed |
| DEPLOYMENT_GUIDE.md | DEPLOYMENT_AND_HOSTING_PLAN.md, BACKUP_AND_DISASTER_RECOVERY.md | Step-by-step commands, after testing them |
| DEVELOPMENT_ROADMAP.md | DEVELOPMENT_ROADMAP.md, TESTING_STRATEGY.md | Risk table, test layers, exit conditions |
| TECHNOLOGY_DECISIONS.md | TECHNICAL_DECISIONS.md | Reasons for choices. Remove packages not in use |
| FINAL_TESTING_REPORT.md | TESTING_STRATEGY.md | Keep as a dated historical record |
| USER_MANUAL.md | New: `docs/USER_MANUAL.md` | Whole file, after F-02 and F-03 are fixed |

`PROJECT_OVERVIEW.md` and `PAYMENT_AND_DELIVERY_ARCHITECTURE.md` exist only in `docs/` and stay.

## 3. Contradictions and corrections

### 3.1 Between the two directories

| # | Topic | `docs/` | `documentation/` | Actual code | Correction |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Project status | Phases 1, 2, 4–7 implemented | Mostly "Phase 0, awaiting approval" | Implemented, with the gaps in the audit | One status table with dates and commit |
| 2 | Phase numbers | Mobile is Phase 3 | Mobile is Phase 9 | Not started | Use the `docs/` numbering everywhere |
| 3 | Who may edit the restaurant profile | Admins, Owner, Manager, Accountant | Super Admin and Restaurant Admin edit; others read | All 8 roles edit (S-01) | **[DECISION]**, then fix both |
| 4 | Who may change UPI and delivery settings | Super Admin, Owner, Manager | Owner only; Super Admin and Manager read | Those three, plus Restaurant Admin through a side route (S-10) | **[DECISION]** |
| 5 | Who may create users | Super Admin, Restaurant Admin, Owner, no limits stated | Super Admin: owners only. Restaurant Admin: non-owners only | No such limits (S-08) | **[DECISION]** |
| 6 | Cashier: UPI verification and daily sales | Not allowed | Allowed (own shift for sales) | Allowed, and also sees profit (S-11) | **[DECISION]** |
| 7 | Orders shown to the kitchen | From `NEW` | From `ACCEPTED` in the matrix and SRS, from `NEW` in the API document and manual | From `NEW`, even if unpaid (S-06) | **[DECISION]** |
| 8 | Open decisions | 4 listed | 10 listed (UD-01 to UD-10) | Several settled by default in code | One list with status, owner and date |
| 9 | Server memory | 4–8 GB | 4 GB minimum, 8 GB recommended | [NOT VERIFIED] | State one figure after a staging test |

### 3.2 Between the documents and the code

| Claim | Reality | Correction |
| :--- | :--- | :--- |
| RLS protects data at database level (both; ticked in the security checklist) | Active on 2 tables and bypassed by the API's login (S-02) | Mark as "planned" |
| Financial privacy enforcement is verified (checklist) | Direct endpoints are protected; S-08 and S-09 bypass it | Remove the tick until fixed |
| Encrypted backups, 7/4/3 retention (`documentation/`) | Production job is unencrypted and keeps 30 days (S-04) | Describe what runs; list the rest as planned |
| Staff deactivation ends sessions immediately (`docs/` security plan) | It does not | Mark as planned |
| Content-Security-Policy, key IDs, quote caching, photo upload, background worker (`documentation/`) | Not implemented | Mark as planned or remove |
| P&L covers sales, refunds and adjustments | Only hand-typed sales count (F-01) | Correct after the revenue decision |
| Finalized payroll is the salary expense | Advances are subtracted from the expense (F-06) | Fix the code; keep the rule |
| Manual: admin sign-in at `/admin/login` | Blank page in the production layout (F-02) | Update after the fix |
| Guide: `pnpm exec prisma migrate deploy` inside the API container | The image lacks these tools [CODE; container not run] | Write and test a real procedure, including role creation |
| Manual backup with `backup.sh` | Fails with the project's `DATABASE_URL` [TEST] | Update after the fix |
| Customer address `/r/:restaurantSlug` (SRS, app README) | `/:restaurantSlug` | Correct |
| App READMEs: "Scheduled for Phase 3+/4+" | Both web apps are built | Rewrite |

### 3.3 Role matrix: `docs/` compared with the code

The code has 34 permissions. All 13 mismatched cells go the same way: **the code allows what `docs/` denies.** [CODE]

| Role | Allowed in code, denied in `docs/` |
| :--- | :--- |
| Cashier | `restaurant.profile:manage`, `order.advance:manage`, `delivery.assign_track`, `payment.upi:verify`, `daily_sales:read_close` |
| Kitchen Staff | `restaurant.profile:manage`, `order.online:read`, `order.advance:manage`, `inventory:manage` |
| Delivery Rider | `restaurant.profile:manage`, `order.online:read`, `order.status:accept_dispatch` |
| Branch Accountant | `audit_log:read` |

`docs/` also omits 7 permissions: `customer:read_manage`, `menu.catalog:manage`, `menu.branch_override:manage`, `reports.operational:export`, `reports.financial:export`, `notification:read` and `backup.branch:export`.

Neither matrix should simply be copied from the code, because some code permissions are themselves findings (S-01, S-11).

### 3.4 API paths that do not exist as documented [CODE]

| Documented | Real |
| :--- | :--- |
| `/rbac/capabilities` | `/rbac/roles`, `/rbac/permissions`, `/auth/me` |
| `PATCH /auth/me` | `PATCH /auth/profile` |
| `POST /platform/backups/:id/verify` | None |
| `…/dashboard` | `…/dashboard-metrics`, `…/operational-dashboard` |
| `…/daily-sales` | `…/sales` |
| `…/inventory/:itemId/movements` | `…/inventory/movements` |
| `…/reports/financial` | `…/financial-reports` |
| `…/branches/:branchId/menu-items`, `…/recipes/:menuItemId` | `/restaurants/:restaurantId/menu-items`, `…/recipes` |
| `documentation/`: walk-in orders, customers, menu categories, exports, delivery assignments, pending UPI list | None |

## 4. Steps (each needs approval)

1. **Decide** rows 3–7 of section 3.1. Without these, the documents would only repeat the uncertainty.
2. **Correct `docs/`** with sections 3.1 to 3.4, marking each feature "Implemented", "Partial" or "Planned".
3. **Move the unique content** listed in section 2.
4. **Generate what can be generated:** the role matrix from the seed, the ER diagram from the schema and the API list from the routes, with a test that fails when they differ.
5. **Update links** in `README.md` (line 26 and lines 93–101) and the three app READMEs.
6. **Review** by Jayesh: nothing unique remains only in `documentation/`.
7. **Archive** `documentation/`, only after separate approval: either move it to `docs/archive/` with a "superseded" note, or remove it and rely on Git history. The first is recommended.

**Rules from then on:** one document per topic; a status and "last checked at commit" line at the top; code and document change in the same pull request; no control is ticked as done without a test or dated evidence.

## 5. Privacy
Ten files name the client or the branch owners. If the repository will ever be public again, replace these with sample names during step 2 (S-07) **[DECISION]**. The four audit reports should stay private in every case.
