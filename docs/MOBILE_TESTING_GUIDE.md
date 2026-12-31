# Restora — Mobile Testing Guide (Android Chrome + APK)

## 1. Android Chrome Browser Testing
1. **Admin Panel (`https://<admin-pages-domain>`):**
   - Test login as Super Admin, Dhruv (Branch 1), Nitin (Branch 2), Dad (Branch 3), Kitchen Staff.
   - Verify `BRANCH_OWNER` sees only their branch financials; verify cross-branch access is view-only and blocks financial reports; verify `375px` mobile layout has no horizontal scroll.
2. **Customer PWA (`https://<pwa-pages-domain>/prabhu-egg-center`):**
   - Test Add-to-Home-Screen prompt, category browsing, cart, address entry, OSRM road-distance fee calculation, UPI checkout (GPay/PhonePe/Paytm/QR), UTR claim (`CUSTOMER_CLAIMED`), and order tracking.

## 2. Android APK Testing (Once Phase 3 M1–M4 Built)
1. Enable **USB Debugging** on your Android phone or transfer `app-release.apk` privately (`adb install -r apps/mobile/build/app/outputs/flutter-apk/app-release.apk`).
2. Verify **identical RBAC** between Android Chrome and Android APK.
3. Verify **live data sync**: create/update an order or expense on the APK and confirm it appears immediately in Android Chrome Admin Panel (and vice versa).
