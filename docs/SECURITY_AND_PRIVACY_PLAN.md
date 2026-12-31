# Restora — Security & Privacy Plan

## 1. Authentication & Session Security

```mermaid
sequenceDiagram
  participant C as Client (Web / Mobile)
  participant API as Restora API
  participant DB as PostgreSQL
  C->>API: POST /auth/login (identifier, password, clientPlatform)
  API->>DB: Verify Argon2id hash & lockout counter (max 5 failures)
  API-->>C: Short-lived JWT (15m) + HttpOnly Cookie / Refresh Token (30d)
  C->>API: POST /auth/refresh
  API->>DB: Rotate token_hash; revoke family on reuse detection
```

- **Password Hashing:** Argon2id (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`).
- **Session Revocation:** Password change, password reset, staff deactivation, and refresh-token reuse revoke active sessions immediately.

## 2. Tenant, Branch & Financial Privacy Controls
- Never trust `restaurantId` or `branchId` from request bodies/params without verifying an active `UserBranchAssignment`, `CrossBranchViewGrant`, or `FinancialAccessGrant`.
- PostgreSQL `SET LOCAL` RLS session variables (`withTenantScope`) and composite `(restaurant_id, branch_id)` FKs enforce isolation at DB level.

## 3. Input, Injection, XSS, CSRF & Rate Limiting
- **Input Validation:** Strict Zod schemas (`@restora/shared-validation`) on `params`, `query`, and `body`.
- **SQL Injection:** Parameterized Prisma queries only; zero raw string interpolation of user input.
- **XSS & Headers:** Helmet security headers, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, strict CORS allowlist.
- **CSRF:** `SameSite=Lax` + `HttpOnly` + `Secure` (production) refresh cookies + Bearer Authorization header on API calls.
- **Rate Limiting:** Global API rate limit + strict auth endpoint rate limit (`AUTH_RATE_LIMIT_MAX`).

## 4. Auditability & Secrets Governance
- `audit_logs` has PostgreSQL `BEFORE UPDATE OR DELETE` immutability triggers.
- Sensitive keys (`password`, `token`, `secret`) are automatically redacted before persistence.
- `.env` files, private keys, dumps, and customer PII are strictly excluded from Git via `.gitignore`.
