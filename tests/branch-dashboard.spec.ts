import { expect, test, type APIRequestContext } from '@playwright/test';

// Needs only the Super Admin created by apps/api/prisma/seed-e2e.ts; makes its own restaurant.
const PASSWORD = 'Restora@2026Strong!';
const RUN = Date.now().toString(36);

async function api<T>(
  request: APIRequestContext,
  path: string,
  data: unknown,
  token?: string
): Promise<T> {
  const res = await request.post(`/api/v1${path}`, {
    data,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const json = await res.json();
  expect(res.ok(), `${path}: ${JSON.stringify(json.error)}`).toBe(true);
  return json.data as T;
}

const login = async (request: APIRequestContext, identifier: string) =>
  (
    await api<{ accessToken: string }>(request, '/auth/login', {
      identifier,
      password: PASSWORD,
      clientPlatform: 'MOBILE_APP',
    })
  ).accessToken;

test('owner completes a pickup order and sees revenue, pending orders and target progress', async ({
  page,
  request,
}) => {
  const admin = await login(request, 'jayesh@restora.local');
  const slug = `dash-${RUN}`;
  const email = `owner-${RUN}@dash.local`;
  const { id: restaurantId } = await api<{ id: string }>(
    request, '/platform/restaurants', { name: `Dash ${RUN}`, slug, code: `D${RUN}`.toUpperCase() }, admin
  );
  const { id: branchId } = await api<{ id: string }>(
    request, `/restaurants/${restaurantId}/branches`,
    {
      name: 'Main', slug: 'main', code: 'MAIN', addressLine1: '1 Road', city: 'Ahmedabad',
      state: 'Gujarat', postalCode: '380001', latitude: 23, longitude: 72, phone: '9000000001',
      upiVpa: 'test@upi', upiPayeeName: 'Test',
    },
    admin
  );
  await api(
    request, `/restaurants/${restaurantId}/branches/${branchId}/users`,
    { fullName: 'Owner', email, password: PASSWORD, roleCode: 'BRANCH_OWNER', isOwner: true }, admin
  );
  const owner = await login(request, email);
  const item = await api<{ id: string }>(
    request, `/restaurants/${restaurantId}/menu-items`,
    { name: 'Egg Roll', categoryName: 'Rolls', sellingPrice: 100 }, owner
  );
  await api(request, `/public/r/${slug}/orders`, {
    orderType: 'PICKUP', paymentMethod: 'UPI', branchId, customerName: 'Pickup Customer',
    customerPhone: '9876533333', items: [{ menuItemId: item.id, quantity: 2 }],
  });

  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/login');
  await page.getByLabel('Email or Phone').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  const card = (label: string) => page.locator('.stats', { hasText: label }).locator('.stat-value');
  await expect(card('Pending Orders')).toHaveText('1');
  await expect(card("Today's Sales")).toHaveText('₹0.00');
  await expect(page.getByText('No target set yet')).toBeVisible();

  // Kitchen, then the pickup order is completed from Orders without any delivery booking
  await page.getByRole('link', { name: 'Kitchen Display' }).click();
  for (const step of ['Accept Ticket', 'Start Preparing', 'Mark Ready']) {
    await page.getByRole('button', { name: step }).click();
  }
  await expect(page.getByText('Ready for Dispatch / Pickup')).toBeVisible();
  await page.getByRole('link', { name: 'Delivery Dispatch' }).click();
  await expect(page.getByText('No orders awaiting dispatch')).toBeVisible();
  await page.getByRole('link', { name: 'Orders & UPI' }).click();
  await page.getByRole('button', { name: 'Mark Collected' }).click();
  await expect(page.locator('article').getByText('COMPLETED')).toBeVisible();

  await page.getByRole('link', { name: 'Branch Overview' }).click();
  await expect(card('Pending Orders')).toHaveText('0');
  await expect(card('Online Orders Completed Today')).toHaveText('1');
  await expect(page.getByText('1 completed but payment not verified, so not in sales')).toBeVisible();
  await expect(card("Today's Sales")).toHaveText('₹0.00');

  await page.getByRole('link', { name: 'Orders & UPI' }).click();
  await page.getByRole('button', { name: 'Verify UPI Payment' }).click();
  await page.getByLabel('UTR / Bank Reference').fill('TEST123456');
  await page.getByRole('button', { name: 'Confirm Verified' }).click();
  await expect(page.getByText('UPI: VERIFIED')).toBeVisible();
  await page.getByRole('link', { name: 'Branch Overview' }).click();
  await expect(card("Today's Sales")).toHaveText('₹200.00');

  await page.getByRole('button', { name: 'Set Target' }).click();
  await page.getByLabel('Target for this month (₹)').fill('1000');
  await page.getByRole('button', { name: 'Save Target' }).click();
  await expect(page.getByText('of ₹1,000.00 (20%)')).toBeVisible();
  await expect(page.getByText(/₹800\.00 left to earn/)).toBeVisible();

  await page.setViewportSize({ width: 320, height: 700 });
  await expect(page.getByText(/₹800\.00 left to earn/)).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  ).toBe(false);
});
