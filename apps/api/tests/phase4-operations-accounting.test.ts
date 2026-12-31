import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/modules/auth/password.service.js';
import { seedRbacCatalog } from '../prisma/seed.js';
import {
  createTestContext,
  resetTestDatabase,
  type TestContext,
} from './helpers/test-harness.js';

describe('Phase 4 Restaurant Modules: Accounting, Inventory, Payroll, Recipes & Isolation', () => {
  let ctx: TestContext;
  const password = 'Restora@2026Strong!';
  let jayeshToken: string;
  let dhruvToken: string;
  let nitinToken: string;
  let restaurantId: string;
  let dhruvBranchId: string;
  let nitinBranchId: string;

  async function loginAs(email: string): Promise<string> {
    const res = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: email,
      password,
      clientPlatform: 'MOBILE_APP',
    });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await seedRbacCatalog(ctx.prisma);

    await ctx.prisma.user.create({
      data: {
        fullName: 'Jayesh',
        email: 'jayesh@restora.local',
        passwordHash: await hashPassword(password),
        isSuperAdmin: true,
      },
    });
    jayeshToken = await loginAs('jayesh@restora.local');

    const rRes = await request(ctx.app)
      .post('/api/v1/platform/restaurants')
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({ name: 'Prabhu Egg Center', slug: 'prabhu', code: 'PRABHU' });
    restaurantId = rRes.body.data.id;

    const b1 = await request(ctx.app)
      .post(`/api/v1/restaurants/${restaurantId}/branches`)
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        name: 'Dhruv',
        slug: 'dhruv',
        code: 'PEC-DHRUV',
        addressLine1: '101 Main',
        city: 'Pune',
        state: 'MH',
        postalCode: '411001',
        latitude: 18.52,
        longitude: 73.85,
        phone: '9800000001',
      });
    dhruvBranchId = b1.body.data.id;

    const b2 = await request(ctx.app)
      .post(`/api/v1/restaurants/${restaurantId}/branches`)
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        name: 'Nitin',
        slug: 'nitin',
        code: 'PEC-NITIN',
        addressLine1: '202 East',
        city: 'Pune',
        state: 'MH',
        postalCode: '411002',
        latitude: 18.53,
        longitude: 73.87,
        phone: '9800000002',
      });
    nitinBranchId = b2.body.data.id;

    await request(ctx.app)
      .post(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/users`)
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        fullName: 'Dhruv',
        email: 'dhruv@prabhu.local',
        password,
        roleCode: 'BRANCH_OWNER',
        isOwner: true,
      });
    dhruvToken = await loginAs('dhruv@prabhu.local');

    await request(ctx.app)
      .post(`/api/v1/restaurants/${restaurantId}/branches/${nitinBranchId}/users`)
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        fullName: 'Nitin',
        email: 'nitin@prabhu.local',
        password,
        roleCode: 'BRANCH_OWNER',
        isOwner: true,
      });
    nitinToken = await loginAs('nitin@prabhu.local');
  });

  afterAll(async () => {
    await ctx.prisma.$disconnect();
  });

  it('computes accurate P&L, COGS, payroll, weighted avg inventory, and recipe costing without double counting', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const baseUrl = `/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}`;

    // 1. Manual Sale (separate channel & payment method)
    const saleRes = await request(ctx.app)
      .post(`${baseUrl}/sales`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        saleDate: today,
        channel: 'DINE_IN',
        paymentMethod: 'UPI',
        grossAmount: 10000,
        discountAmount: 500,
        refundAmount: 200,
        orderCount: 25,
      });
    expect(saleRes.status).toBe(201);
    expect(saleRes.body.data.netAmount).toBe('9300');

    // 2. Inventory Items (Eggs & Oil)
    const eggsRes = await request(ctx.app)
      .post(`${baseUrl}/inventory`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        sku: 'INV-EGG',
        name: 'Eggs',
        unit: 'PCS',
        openingStock: 100,
        reorderLevel: 150,
        initialUnitCost: 6,
      });
    expect(eggsRes.status).toBe(201);
    const eggsId = eggsRes.body.data.id as string;

    const oilRes = await request(ctx.app)
      .post(`${baseUrl}/inventory`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        sku: 'INV-OIL',
        name: 'Cooking Oil',
        unit: 'L',
        openingStock: 10,
        reorderLevel: 2,
        initialUnitCost: 150,
      });
    expect(oilRes.status).toBe(201);
    const oilId = oilRes.body.data.id as string;

    // 3. Supplier & Purchase Order (auto-updates weighted avg cost: (100*6 + 200*7.50)/300 = 7.00)
    const supRes = await request(ctx.app)
      .post(`${baseUrl}/suppliers`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({ name: 'Pune Egg Farm', phone: '9876500001' });
    expect(supRes.status).toBe(201);

    const poRes = await request(ctx.app)
      .post(`${baseUrl}/purchases`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        supplierId: supRes.body.data.id,
        invoiceNumber: 'INV-1001',
        purchaseDate: today,
        paidAmount: 500,
        paymentMethod: 'CASH',
        items: [{ inventoryItemId: eggsId, quantity: 200, unitPrice: 7.5 }],
      });
    expect(poRes.status).toBe(201);
    expect(poRes.body.data.outstandingAmount).toBe('1000');

    // Pay remaining supplier balance
    const poPayRes = await request(ctx.app)
      .post(`${baseUrl}/purchases/${poRes.body.data.id}/payments`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({ amount: 1000, paymentDate: today, paymentMethod: 'UPI' });
    expect(poPayRes.status).toBe(201);
    expect(poPayRes.body.data.purchaseOrder.paymentStatus).toBe('PAID');

    // 4. Inventory Consumption & Wastage (COGS = 100*7.00 + 2*150 = 700 + 300 = 1000)
    const consRes = await request(ctx.app)
      .post(`${baseUrl}/inventory/movements`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({ inventoryItemId: eggsId, movementType: 'CONSUMPTION', quantity: 100 });
    expect(consRes.status).toBe(201);

    const wasteRes = await request(ctx.app)
      .post(`${baseUrl}/inventory/movements`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({ inventoryItemId: oilId, movementType: 'WASTAGE', quantity: 2 });
    expect(wasteRes.status).toBe(201);

    // 5. Staff, Attendance & Payroll (NetPay = 15000 + 500 + 500 - 1000 - 200 = 14800)
    const staffRes = await request(ctx.app)
      .post(`${baseUrl}/staff`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        employeeCode: 'EMP-01',
        fullName: 'Raju Chef',
        designation: 'Cook',
        joiningDate: today,
        salaryType: 'MONTHLY',
        baseSalaryRate: 15000,
      });
    expect(staffRes.status).toBe(201);
    const staffId = staffRes.body.data.id as string;

    const attRes = await request(ctx.app)
      .put(`${baseUrl}/attendance`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        staffProfileId: staffId,
        attendanceDate: today,
        status: 'PRESENT',
        overtimeMinutes: 60,
      });
    expect(attRes.status).toBe(200);

    const runRes = await request(ctx.app)
      .post(`${baseUrl}/payroll-runs`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        periodStart: today,
        periodEnd: today,
        entries: [
          {
            staffProfileId: staffId,
            baseSalary: 15000,
            overtimePay: 500,
            bonuses: 500,
            advancesDeducted: 1000,
            deductions: 200,
          },
        ],
      });
    expect(runRes.status).toBe(201);
    const runId = runRes.body.data.id as string;
    const entryId = runRes.body.data.entries[0].id as string;

    const finRun = await request(ctx.app)
      .post(`${baseUrl}/payroll-runs/${runId}/finalize`)
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(finRun.status).toBe(200);

    // Partial + Final payroll payments (must NOT double count in P&L!)
    const pay1 = await request(ctx.app)
      .post(`${baseUrl}/payroll-entries/${entryId}/payments`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({ amount: 5000, paymentDate: today, paymentMethod: 'CASH', isAdvance: false });
    expect(pay1.status).toBe(201);
    expect(pay1.body.data.entry.status).toBe('PARTIAL');

    const pay2 = await request(ctx.app)
      .post(`${baseUrl}/payroll-entries/${entryId}/payments`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({ amount: 9800, paymentDate: today, paymentMethod: 'UPI', isAdvance: false });
    expect(pay2.status).toBe(201);
    expect(pay2.body.data.entry.status).toBe('PAID');

    // 6. Operating Expenses (Rent 2000, Gas 600, Electricity 400, Packaging 300)
    for (const [category, amount] of [
      ['RENT', 2000],
      ['GAS', 600],
      ['ELECTRICITY', 400],
      ['PACKAGING', 300],
    ] as const) {
      const expRes = await request(ctx.app)
        .post(`${baseUrl}/expenses`)
        .set('Authorization', `Bearer ${dhruvToken}`)
        .send({ category, expenseDate: today, amount, paymentMethod: 'CASH' });
      expect(expRes.status).toBe(201);
    }

    // 7. Verify Financial Report across periods (DAILY & CUSTOM)
    const reportRes = await request(ctx.app)
      .get(`${baseUrl}/financial-reports?period=DAILY&date=${today}`)
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(reportRes.status).toBe(200);
    const r = reportRes.body.data;
    expect(r.revenue).toBe('10000.00');
    expect(r.discounts).toBe('500.00');
    expect(r.refunds).toBe('200.00');
    expect(r.netRevenue).toBe('9300.00');
    expect(r.costOfGoodsSold).toBe('1000.00');
    expect(r.grossProfit).toBe('8300.00');
    expect(r.salaries).toBe('14800.00');
    expect(r.rent).toBe('2000.00');
    expect(r.utilities).toBe('1000.00');
    expect(r.otherOperatingExpenses).toBe('300.00');
    expect(r.totalOperatingExpenses).toBe('18100.00');
    expect(r.netProfit).toBe('-9800.00');
    expect(r.notes.inventoryPurchasesTotal).toBe('1500.00');
    expect(r.notes.payrollCashPaidTotal).toBe('14800.00');

    // 8. Recipes & Ingredient Costing (4 PCS Eggs * 7.00 + 50 ML Oil * 150/1000 = 28 + 7.50 = 35.50)
    const dishRes = await request(ctx.app)
      .post(`/api/v1/restaurants/${restaurantId}/menu-items`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({ name: 'Egg Bhurji', categoryName: 'Eggs', sellingPrice: 120 });
    expect(dishRes.status).toBe(201);

    const recPut = await request(ctx.app)
      .put(`${baseUrl}/recipes`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        menuItemId: dishRes.body.data.id,
        yieldPortions: 1,
        ingredients: [
          { inventoryItemId: eggsId, quantityRequired: 4, unit: 'PCS' },
          { inventoryItemId: oilId, quantityRequired: 50, unit: 'ML' },
        ],
      });
    expect(recPut.status).toBe(200);

    const recGet = await request(ctx.app)
      .get(`${baseUrl}/recipes`)
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(recGet.status).toBe(200);
    expect(recGet.body.data[0].totalRecipeCost).toBe('35.50');
    expect(recGet.body.data[0].grossMarginPercent).toBe('70.4');

    // 9. Staff Transfer History
    const transferRes = await request(ctx.app)
      .post(`${baseUrl}/staff/${staffId}/transfer`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({ toBranchId: nitinBranchId, effectiveDate: today, reason: 'Peak support' });
    expect(transferRes.status).toBe(201);

    const nitinStaff = await request(ctx.app)
      .get(`/api/v1/restaurants/${restaurantId}/branches/${nitinBranchId}/staff`)
      .set('Authorization', `Bearer ${nitinToken}`);
    expect(nitinStaff.status).toBe(200);
    expect(nitinStaff.body.data).toHaveLength(1);
    expect(nitinStaff.body.data[0].transfers).toHaveLength(1);
  });

  it('strictly isolates branch financial reports, dashboard financials, and forbids consolidated reports', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const dhruvBase = `/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}`;

    // Nitin (Branch 2 Owner) CANNOT view Dhruv's financial reports, sales, expenses, or payroll
    const nitinReport = await request(ctx.app)
      .get(`${dhruvBase}/financial-reports?period=DAILY&date=${today}`)
      .set('Authorization', `Bearer ${nitinToken}`);
    expect(nitinReport.status).toBe(403);

    const nitinSales = await request(ctx.app)
      .get(`${dhruvBase}/sales`)
      .set('Authorization', `Bearer ${nitinToken}`);
    expect(nitinSales.status).toBe(403);

    const nitinExpenses = await request(ctx.app)
      .get(`${dhruvBase}/expenses`)
      .set('Authorization', `Bearer ${nitinToken}`);
    expect(nitinExpenses.status).toBe(403);

    // Super Admin Jayesh CANNOT view Dhruv financial reports or dashboard financials without grant
    const jayeshReport = await request(ctx.app)
      .get(`${dhruvBase}/financial-reports?period=DAILY&date=${today}`)
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(jayeshReport.status).toBe(403);
    expect(jayeshReport.body.error.code).toBe('FINANCIAL_ACCESS_GRANT_REQUIRED');

    const jayeshDash = await request(ctx.app)
      .get(`${dhruvBase}/dashboard-metrics`)
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(jayeshDash.status).toBe(200);
    expect(jayeshDash.body.data.financialAccess).toBe(false);
    expect(jayeshDash.body.data.salesToday).toBeNull();
    expect(jayeshDash.body.data.expensesToday).toBeNull();
    expect(jayeshDash.body.data.netProfitEstimate).toBeNull();

    // Consolidated financial reports strictly prohibited
    const consolidated = await request(ctx.app)
      .get(`/api/v1/restaurants/${restaurantId}/financials/consolidated`)
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(consolidated.status).toBe(403);
    expect(consolidated.body.error.code).toBe('CONSOLIDATED_FINANCIALS_PROHIBITED');
  });
});
