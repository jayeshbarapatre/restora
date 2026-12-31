# Testing Gap Report — Restora

**Date:** 2026-12-31 · **Code tested:** `main` at `dbc387c`. "S-xx" refers to [SECURITY_AUDIT_REPORT.md](SECURITY_AUDIT_REPORT.md), "F-xx" to [EXISTING_CODEBASE_AUDIT.md](EXISTING_CODEBASE_AUDIT.md).

> Do not push this file while the GitHub repository is public.

**In short:** all 34 existing tests pass, but they mostly check that the intended path works. They did not catch any of the 22 security findings or the main functional defects.

## 1. Verified by executed tests

All runs used throwaway PostgreSQL 18.1 databases created for this audit and since stopped.

| Check | Result |
| :--- | :--- |
| API tests (Vitest, 8 files) | **30 of 30 passed** |
| Same API tests with a non-owner database role | **30 of 30 passed** |
| Admin panel browser tests (Playwright, Chrome) | **3 of 3 passed** |
| Customer app browser test (Playwright, Chrome) | **1 of 1 passed**, with a simulated map server |
| Type checks, 6 projects | Passed |
| Production builds of both web apps | Completed, and used for the browser tests |
| 6 migrations on an empty database | Applied |
| Schema compared with migrations | No difference |
| `backup.sh` with the project's `DATABASE_URL` | **Failed** (S-04) |
| Encrypted backup and restore, URL corrected | Passed; same table, role, trigger and policy counts |
| Production backup commands with the database down | **Failed silently** (S-04) |
| Admin panel under simulated Nginx routing | **Failed**: blank page (F-02) |
| Dependency audit | 13 advisories (S-21) |
| Extra audit probes through real API requests | Confirmed the items marked [TEST] in the two reports |

The probes were temporary scripts and are not in the repository. They should be rewritten as permanent tests, listed in section 4.

## 2. Verified by source-code inspection only

Unprotected test database reset (S-16), UTC day boundary, password reset delivery, missing TLS mount, Docker and database start-up problems, reminders without a scheduler, opening hours, and the missing features in section 6 of the codebase audit.

## 3. Not yet verified

| Item | Why | Needed |
| :--- | :--- | :--- |
| Docker images, Compose, real Nginx, TLS | Docker was not running | Docker, a test domain |
| Real delivery distances | No map data | Map extract for the region |
| Real UPI apps and payments | Needs phones and accounts | A small real payment on each app |
| Load and long-running behaviour | Out of scope | A staging server |
| Firefox, Safari, iPhone, Android | Only Chrome was used | Other browsers and devices |
| Accessibility | Not run | Automated and manual check |
| Full secret scan of Git history | gitleaks not installed; only a pattern search was done | gitleaks |
| `restore.ps1` and `backup.ps1` | Not run in this audit | Windows drill |
| Earlier test results in `documentation/FINAL_TESTING_REPORT.md` | Not reproduced beyond the runs above | Replace with dated results |

## 4. Test gaps

### Priority 1 — write together with the fixes

| Area | Missing test | Covers |
| :--- | :--- | :--- |
| Test safety | Refuse to reset a database whose name does not end in `_test` | S-16 |
| Permissions | Every endpoint × all 8 roles, generated from one approved matrix | S-01, S-11, S-17, F-03, F-07 |
| Financial privacy | No admin can create or promote a financial role on an owned branch | S-08 |
| Financial privacy | A unique amount in every record type never appears in a non-financial role's responses | S-09 |
| Ownership | The last owner cannot be removed or demoted | S-13 |
| UPI settings | Each role on both routes | S-10 |
| Grants | Revoke, foreign restaurant user, pay fields hidden | S-12 |
| Orders | Every status × payment status × role | S-06, F-03 |
| Payments | Duplicate UTR, reversing a verified payment, claim after adjustment, refund above the amount paid | S-14 |
| Accounting | A paid online order, delivery fee and refund appear correctly in the P&L | F-01 |
| Pricing | The price shown equals the price charged when a branch price exists | F-04 |

### Priority 2 — before launch

| Area | Missing test | Covers |
| :--- | :--- | :--- |
| Simultaneous use | Stock, supplier payments, payroll payments, order status, token refresh | S-15, S-18 |
| Dates | Sales and orders at 00:30 and 05:29 India time; impossible dates | F-06 |
| Calculations | Costs per gram and millilitre, payroll advances, overlapping periods, discount above sale | F-06 |
| Rate limits | Separate visitors through a proxy, faked addresses | S-03 |
| Production setup | Start the full Compose stack; load `/admin/` and a restaurant page; check headers | F-02, F-09, S-05 |
| Backup | Failure alert, encryption, off-site copy, restore drill | S-04 |
| Database isolation | Run the suite as a non-owner role; query each table without scope | S-02 |
| Public ordering | Replayed key with a different basket, repeated claims, large requests | S-20 |

### Priority 3 — ongoing
Unit tests for both web apps (none exist), accessibility, other browsers, load, and map service failure during checkout.

## 5. Problems in the test setup

- **No CI.** Tests run only when someone remembers.
- **Two Playwright configurations** ([root](../playwright.config.ts) and [tests/](../tests/playwright.config.ts)) with different settings; keep one.
- **Undocumented set-up for browser tests.** They need running servers, seeded data and a map server. The customer app test needs a restaurant that no script in the repository creates.
- **Browser tests depend on order:** the three admin tests share data and must run in sequence.
- **`lint` is only a type check.** There are no code style or security lint rules.
- **`docs/TESTING_STRATEGY.md` is too short** to say what must pass before a release.

## 6. Requires business-owner decision
Permission, payment and accounting tests need approved rules first: decisions 1–7 and 9–11 in [section 8 of the codebase audit](EXISTING_CODEBASE_AUDIT.md#8-business-owner-decisions-needed). Writing these tests earlier would lock in guesses.

## 7. Suggested release gate
1. All tests pass in CI on a fresh database, connected as a non-owner role.
2. No open Critical or High finding.
3. The full production stack has started on a staging server, with HTTPS.
4. A backup has been restored on a different machine within the last 30 days.
5. Results are recorded with date, commit and command.
