# Restora — Flutter Android App Plan & APK Build Guide

## 1. Current Status (`apps/mobile`)
- `apps/mobile/` currently contains only `README.md` (Phase 3 not started yet).
- Local workstation has:
  - Flutter `3.50.2` (Dart `3.14.2`)
  - Microsoft JDK `21` (`java`, `keytool`)
  - Android SDK (`android-35`, `build-tools` `34.0.0` & `35.0.0`, `adb.exe`, `sdkmanager.bat`)
  - Missing `android-36` platform (installable via `sdkmanager "platforms;android-36"`).

## 2. Phase 3 Implementation Milestones (Before APK Build)
1. **Milestone M1 — Core Auth, RBAC & Staging API Client:**
   - Scaffold Flutter project in `apps/mobile/` (`dio`, `flutter_secure_storage`, `go_router`, `flutter_riverpod`, `drift`, `fl_chart`).
   - Connect to live staging API (`--dart-define=API_BASE_URL=https://<staging-api-domain>/api/v1`) using `clientPlatform: MOBILE_APP` (refresh token stored in Android Keystore via `flutter_secure_storage`).
   - Mirror `PERMISSION_DEFINITIONS` from `GET /api/v1/rbac/capabilities`.
2. **Milestone M2 — Role-Aware Screens:**
   - Super Admin (non-financial restaurant/branch management)
   - Branch Owner / Manager / Accountant (Dashboard, Daily Sales, Expenses, Staff & Attendance, Payroll, Inventory, P&L Reports)
   - Orders, Manual UPI Verification, Kitchen Queue, and Delivery Dispatch.
3. **Milestone M3 — Drift SQLite Offline Queue & Sync:**
   - Cache read-only menu/reference data and queue safe additive actions (`walk-in cash order`, `attendance`, `draft expense`, monotonic `kitchen step`) with `X-Idempotency-Key`.
4. **Milestone M4 — Release APK Signing & Build:**
   ```bash
   flutter build apk --release --dart-define=API_BASE_URL=https://<staging-api-domain>/api/v1
   ```
   Output: `apps/mobile/build/app/outputs/flutter-apk/app-release.apk` (signed with a dedicated staging keystore stored outside Git).
