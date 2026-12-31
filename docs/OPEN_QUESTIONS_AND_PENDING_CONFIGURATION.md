# Restora — Open Questions & Pending Configuration

## 1. Prabhu Egg Center Business Configuration (Do Not Invent)
- [ ] **Branch 1 (Dhruv):** Exact street address, landmark, PIN code, GPS latitude/longitude, opening hours, UPI VPA (`upiVpa`), payee name, and QR note.
- [ ] **Branch 2 (Nitin):** Exact street address, landmark, PIN code, GPS latitude/longitude, opening hours, UPI VPA (`upiVpa`), payee name, and QR note.
- [ ] **Branch 3 (Dad):** Exact street address, landmark, PIN code, GPS latitude/longitude, opening hours, UPI VPA (`upiVpa`), payee name, and QR note.
- [ ] **Menu Assets:** Official food item photos, descriptions, and Veg/Egg/Non-Veg classifications for Prabhu Egg Center.

## 2. Decisions Requiring Stakeholder Approval
1. **Flutter Mobile App & Android Toolchain (`apps/mobile`):** Confirm when to execute the Flutter Mobile App + SQLite/Drift offline sync phase and install Android SDK 36 + BuildTools on the build machine.
2. **Production Hosting & Domain:** Confirm target Linux VPS specs (4–8 GB RAM), domain name, TLS certificate strategy (Let's Encrypt), and off-site backup destination before provisioning.
3. **GST / Tax Rules:** Confirm whether Prabhu Egg Center requires GST breakdown on customer invoices or remains tax-inclusive initially.
4. **Advance Order Lead Time & Reminder Window:** Currently defaults to 60 minutes prior to `scheduledFor`; confirm preferred lead time per branch.
