# Restora — Testing Strategy

| Layer | Tooling | Mandatory Coverage |
| :--- | :--- | :--- |
| **Unit & Domain Logic** | `Vitest` (TS), `flutter test` (Dart, planned) | Delivery fee formula (`0`, `3`, `4.2`, `50`, `>50 km`), P&L zero double-counting, payroll & inventory math, order state machine. |
| **Security & RBAC Isolation** | `Vitest` + `Supertest` | Cross-tenant IDOR, cross-branch view-only write blocks, financial privacy (`Super Admin` blocked without grant), `audit_logs` immutability, lockout & token reuse. |
| **Concurrency & Integrity** | `Vitest` + PostgreSQL | Concurrent identical `X-Idempotency-Key` order deduplication, 60-order & 20-concurrent-request latency checks. |
| **Browser & PWA E2E** | `Playwright` | Multi-role Admin Panel (`1280px`, `375px`, `320px`) & Customer PWA QR flow, OSRM quote, UPI links, UTR claim, manifest/SW checks. |
| **Backup & Restore Drills** | `backup.ps1` / `restore.ps1` | Real `pg_dump` + SHA-256 + `pg_restore` into clean DB with row-count verification. |
