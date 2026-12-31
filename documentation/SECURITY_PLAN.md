# Security Plan & Threat Analysis — Restora

**Document Status:** Phase 0 Blueprint (Awaiting Approval)  
**Compliance Standard:** OWASP ASVS Level 2 baseline, Backend-Authoritative RBAC, Zero Frontend Secrets, Immutable Audit Trail.

---

## 1. Security Architecture Pillars

1. **Zero Frontend Trust:** Frontend role/permission checks in `admin-web` and `mobile` exist exclusively for UX clarity. Every REST endpoint independently authenticates the caller, checks RBAC permission codes, validates tenant/branch scope, and verifies explicit grants.
2. **Defense-in-Depth Data Isolation:** Application query scoping (`restaurantId`, `branchId`) reinforced by composite PostgreSQL foreign keys and transaction-local PostgreSQL Row-Level Security (`SET LOCAL`).
3. **Financial Privacy Firewall:**
   - Branch financials are inaccessible across branches (even between co-owners of the same restaurant).
   - Super Admin (`isSuperAdmin = true`) has zero automatic financial visibility; every financial query requires an active, unrevoked, unexpired `FinancialAccessGrant` issued by that branch's owner.
   - Consolidated multi-branch financial endpoints do not exist anywhere in the API.
4. **Authentic Payments & Routing:** No screenshot-based auto-paid flags, no Cash on Delivery, no client-supplied delivery fees, and no hardcoded external secrets.

---

## 2. Authentication & Session Design

| Aspect | Specification |
| :--- | :--- |
| **Password Hashing** | **Argon2id** (`memoryCost: 65536 KiB` / 64 MiB, `timeCost: 3`, `parallelism: 1` minimum, tuned per benchmark). Passwords must satisfy length/complexity policy; breached/default credentials prohibited in production. |
| **Account Lockout / Throttling** | Progressive backoff + temporary lockout after repeated failed logins (e.g., 5 failures → 15 min lock + audit log event) plus IP-based rate limiting via `express-rate-limit`. |
| **Access Tokens** | Short-lived JWT (`15 minutes`) signed with backend-only asymmetric/rotated secret (`EdDSA` or `HS256` with `kid` env secrets). Payload carries only `sub`, `sid`, `tv` (tokenVersion), `jti` — **permissions are never cached long-term inside JWTs** so role revocations take effect immediately. |
| **Refresh Tokens** | Opaque 256-bit cryptographically random secrets (`crypto.randomBytes(32)`), stored hashed (`SHA-256`) in `refresh_sessions` with `token_family_id`. **Rotation on every use:** reusing a previously rotated refresh token triggers immediate revocation of the entire token family and an audit alert. |
| **Web Token Storage (`admin-web`)** | Refresh token stored strictly in `HttpOnly; Secure; SameSite=Lax` cookie scoped to `/api/v1/auth`. Access token kept in JS memory (never `localStorage` or `sessionStorage`). |
| **Mobile Token Storage (`mobile`)** | Access & refresh tokens stored strictly in OS hardware-backed keystore via `flutter_secure_storage` (Android Keystore / iOS Keychain). |
| **Customer PWA Tracking Security** | Order tracking uses a 128-bit+ unguessable random `trackingToken` (`base64url` / UUIDv4 + HMAC or 256-bit hex) rather than sequential order numbers (`ORD-104`), preventing enumeration of other customers' orders/addresses. |

---

## 3. Security Threat Analysis (STRIDE Matrix)

| ID | Threat | Attack Vector / Scenario | Severity | Architectural Mitigation |
| :--- | :--- | :--- | :---: | :--- |
| **T-01** | **Cross-Tenant / Cross-Branch IDOR** | User in Branch Dhruv modifies `:branchId` or JSON `branchId` to read Branch Nitin's P&L or another restaurant's orders. | Critical | Never read `restaurantId`/`branchId` from client body without validating against `UserBranchAssignment` + composite FK + PostgreSQL RLS `SET LOCAL`. |
| **T-02** | **Super Admin / Cross-Branch Financial Leak** | Super Admin or cross-branch viewer requests P&L, daily sales, expenses, or payroll endpoints, or crafts a multi-branch summary query. | Critical | Explicit `isFinancial` metadata on every permission; Super Admin bypass blocked for `isFinancial = true`; `CrossBranchViewGrant` restricted to HTTP `GET` non-financial modules; zero multi-branch financial endpoints. |
| **T-03** | **Fake UPI Payment / Screenshot Spoofing** | Attacker sends `paymentStatus: "VERIFIED"`, uploads a forged screenshot, or spoofs UTR confirmation to trigger kitchen prep without paying. | Critical | Online order checkout ignores client payment status flags; customer endpoint only records `CUSTOMER_CLAIMED` + UTR string; only authenticated branch staff with `payment.upi:verify` can mark `VERIFIED` after checking bank/UPI app, writing an immutable `AuditLog`. |
| **T-04** | **Delivery Fee / Distance Tampering** | Client tampers with `deliveryFeeAmount` or straight-line distance in checkout payload to get ₹40 on a 35 km order. | High | Server strictly computes road distance via internal OSRM container from `(branch.lat/lng)` to validated customer `(lat/lng)`, rejects `> maxRadiusKm` (`50 km`), applies active `BranchDeliveryConfig`, and snapshots fee on `Order`. Client-supplied fee fields are rejected/ignored. |
| **T-05** | **Unauthorized Order Deletion / Revenue Skimming** | Staff deletes cash walk-in orders at shift close to pocket cash. | High | No `DELETE /orders/:id` endpoint exists; PostgreSQL triggers/permissions block order deletion; refunds/adjustments must create `OrderCorrection` records requiring approver role + mandatory reason + `AuditLog`. |
| **T-06** | **XSS & Token Exfiltration** | Stored XSS via menu descriptions, customer names, or order notes steals admin JWTs. | High | React automatic escaping; strict `Content-Security-Policy` headers via Helmet/Nginx; Zod sanitization; `HttpOnly` refresh cookies preventing JS cookie access; zero `dangerouslySetInnerHTML`. |
| **T-07** | **Offline Sync Replay & Privilege Drift** | Mobile device queues offline edits; user is later fired/revoked; device reconnects and syncs stale/unauthorized mutations. | High | Server validates token & live branch permissions on every sync replay; revoked user receives `403` and client quarantines items locally; valid retries are deduplicated via `IdempotencyRecord` and monotonic order state guards. |
| **T-08** | **Public PWA Spam / OSRM DoS** | Automated bot floods `/delivery-quote` or `/orders` to exhaust OSRM or pollute kitchen queue. | Medium-High | Nginx + Express per-IP & per-restaurant rate limiting, strict input bounds, quote caching for identical rounded coordinates/branch pairs, and unresolved decision `UD-05` for optional anti-bot verification (no paid CAPTCHA/SMS SaaS). |
| **T-09** | **Malicious File Upload (Menu Photos)** | Attacker uploads SVG with embedded `<script>` or disguised executable as menu photo. | Medium | Whitelist raster images only (`image/jpeg`, `image/png`, `image/webp`); inspect magic bytes (not file extension); re-encode/strip EXIF metadata (e.g. via `sharp` or canvas/open-source binary) before saving; serve via separate `/media` Nginx location with `Content-Type` enforcement & `nosniff`. |
| **T-10** | **Backup Exposure & Secret Leakage** | Database dump or `.env` leaks PII, UPI details, or Argon2 hashes. | Critical | `.env` never committed; production secrets injected via host environment/Docker secrets; backups encrypted at rest (`AES-256-GCM` / `age`) with SHA-256 checksum verification; backup keys stored independently from backup volume. |

---

## 4. Infrastructure & Network Security Controls

- **Container Network Segmentation:** PostgreSQL (`5432`) and OSRM (`5000`) bind strictly to internal Docker bridge networks in `docker-compose.prod.yml` (never exposed to public internet). Only Nginx (`80`/`443`) faces external traffic.
- **Nginx Security Headers:** `Strict-Transport-Security` (when TLS enabled), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, strict `Referrer-Policy`, request body size limits (`10m` max for photo upload routes, `1m` default JSON).
- **CORS Allowlist:** Explicit origin allowlist for `admin-web` and `customer-pwa` domains (never `*` with credentials).
- **Prisma & SQL Hygiene:** Parameterized Prisma queries by default; any raw SQL for RLS/reporting strictly uses tagged template literals (`Prisma.sql`), never string concatenation.

---

## 5. Security Verification Checklist (Mandatory Before Production)

- [ ] Automated RBAC matrix test suite verifies **every** forbidden cross-tenant, cross-branch, cross-owner financial, and Super Admin ungranted financial request returns `403`.
- [ ] Automated negative test proves `CONSOLIDATED_FINANCIALS_PROHIBITED` cannot be bypassed.
- [ ] Automated test proves screenshot/customer-claim payload cannot flip `paymentStatus` to `VERIFIED`.
- [ ] Automated test proves offline replay with stale `idempotencyKey` never creates duplicate orders/ledgers, and revoked users are blocked on sync.
- [ ] Static secret scan (`gitleaks` or grep) confirms zero credentials/keys in `apps/admin-web`, `apps/customer-pwa`, `apps/mobile`, or git history.
- [ ] Backup encryption and isolated staging restore drill pass checksum and data-integrity verification.
