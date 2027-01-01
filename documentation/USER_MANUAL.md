# Restora — User Manual

## 1. Super Admin (Jayesh)
- **Sign in** at `/admin/login`.
- **Create Restaurants & Branches:** Use **Restaurants** and **Branches** to create restaurants (e.g., *Prabhu Egg Center*) and unlimited dynamic branches (e.g., *Dhruv*, *Nitin*, *Dad*).
- **Financial Privacy:** Super Admin sees operational metadata and platform dashboards only. Viewing a branch's private financial records requires an explicit `FinancialAccessGrant` issued by that branch's Owner.

## 2. Branch Owners (e.g., Dhruv, Nitin, Dad)
- Each Owner has an independent login and sees **only their assigned branch's** financials, orders, staff, inventory, and reports.
- **UPI & Delivery Settings:** Configure each branch's UPI VPA (`upiVpa`), payee name, coordinates, `isAcceptingOnlineOrders`, and delivery rule (`perKmRate`, `minimumFee`, `maxRadiusKm`, `roundingMode`) under **Branches**.
- **Operations:** Record Daily Sales, Expenses, Staff & Attendance, Payroll, Inventory, Suppliers/Purchases, Recipes, and Single-Branch P&L Reports.
- **Grants:** Owners can issue view-only non-financial `CrossBranchViewGrant` or explicit `FinancialAccessGrant` from **Financial Grants**.

## 3. Orders & Manual UPI Verification (`/admin/orders`)
- Incoming online orders arrive with status `NEW` and payment status `PENDING` (or `CUSTOMER_CLAIMED` once the customer taps **I have paid**).
- **Verify UPI Manually:** Click **Verify UPI Payment**, check that the amount arrived in your branch bank/UPI app, and click **Confirm Verified** or **Reject Payment**. Restora never auto-marks UPI orders as paid from customer claims or screenshots.
- **Order Workflow:** `NEW → ACCEPTED → PREPARING → READY → DISPATCHED → COMPLETED`. Orders cannot be casually deleted or cancelled; use **Record Correction / Refund** for auditable adjustments.
- **Advance Orders:** Filter by **Advance Orders Only** and click **Check Due Reminders** to trigger branch notifications for upcoming scheduled orders.
- **WhatsApp:** Click **WhatsApp Customer** to open a prefilled user-initiated WhatsApp message.

## 4. Kitchen Display Queue (`/admin/kitchen`)
- Displays active own-branch tickets (`NEW`, `ACCEPTED`, `PREPARING`, `READY`) with order numbers, items, quantities, special instructions, and scheduled times.
- Kitchen staff progress tickets via **Start Preparing** (`ACCEPTED → PREPARING`) and **Mark Ready** (`PREPARING → READY`).

## 5. Delivery Dispatch (`/admin/delivery`)
- When an order reaches `READY`, staff manually book **Porter**, **Rapido**, **Uber**, or a self-rider, then click **Record Dispatch** to enter the partner, booking reference, and rider contact (`READY → DISPATCHED`), and later **Mark Completed**.

## 6. Customer Ordering PWA (`/:restaurantSlug`)
- Customers open `https://your-domain.com/<restaurant-slug>` (e.g., `/prabhu-egg-center`) or scan the restaurant QR code—no app install required.
- Browse categories, add dishes to cart, choose **Delivery** or **Self Pickup** (plus optional **Advance Order** date/time), enter delivery address to compute road-distance fee from the nearest active branch, and pay via **UPI QR**, **Google Pay**, **PhonePe**, **Paytm**, or generic **UPI App**, then tap **I have paid** and track live order status.
