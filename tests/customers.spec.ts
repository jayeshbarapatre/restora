import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Needs only the Super Admin created by apps/api/prisma/seed-e2e.ts; makes its own restaurant.
const PASSWORD = 'Restora@2026Strong!';
const RUN = Date.now().toString(36);
const PHONE = '9876511111';

async function api<T>(
  request: APIRequestContext,
  method: 'POST' | 'GET',
  path: string,
  token?: string,
  data?: unknown
): Promise<T> {
  const res = await request.fetch(`/api/v1${path}`, {
    method,
    data,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const json = await res.json();
  expect(res.ok(), `${method} ${path}: ${JSON.stringify(json.error)}`).toBe(true);
  return json.data as T;
}

const apiLogin = async (request: APIRequestContext, identifier: string) =>
  (
    await api<{ accessToken: string }>(request, 'POST', '/auth/login', undefined, {
      identifier,
      password: PASSWORD,
      clientPlatform: 'MOBILE_APP',
    })
  ).accessToken;

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email or Phone').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe('Branch customers page', () => {
  const email = (who: string) => `${who}-${RUN}@customers.local`;
  const branchIds: Record<string, string> = {};
  let restaurantId = '';

  test.beforeAll(async ({ playwright, baseURL }) => {
    const request = await playwright.request.newContext({ baseURL });
    const admin = await apiLogin(request, 'jayesh@restora.local');
    const slug = `customers-${RUN}`;
    restaurantId = (
      await api<{ id: string }>(request, 'POST', '/platform/restaurants', admin, {
        name: `Customers ${RUN}`,
        slug,
        code: `C${RUN}`.toUpperCase(),
      })
    ).id;

    for (const who of ['dhruv', 'nitin']) {
      const branch = await api<{ id: string }>(
        request, 'POST', `/restaurants/${restaurantId}/branches`, admin,
        {
          name: who, slug: who, code: who.toUpperCase(), addressLine1: '1 Road', city: 'Ahmedabad',
          state: 'Gujarat', postalCode: '380001', latitude: 23, longitude: 72, phone: '9000000001',
          upiVpa: 'test@upi', upiPayeeName: 'Test',
        }
      );
      branchIds[who] = branch.id;
      const addUser = (name: string, roleCode: string, isOwner: boolean) =>
        api(request, 'POST', `/restaurants/${restaurantId}/branches/${branch.id}/users`, admin, {
          fullName: name, email: email(name), password: PASSWORD, roleCode, isOwner,
        });
      await addUser(who, 'BRANCH_OWNER', true);
      if (who === 'dhruv') await addUser('rider', 'DELIVERY_RIDER', false);
    }

    const owner = await apiLogin(request, email('dhruv'));
    const item = await api<{ id: string }>(
      request, 'POST', `/restaurants/${restaurantId}/menu-items`, owner,
      { name: 'Egg Roll', categoryName: 'Rolls', sellingPrice: 100 }
    );
    const order = (who: string, customerName: string, customerPhone: string) =>
      api(request, 'POST', `/public/r/${slug}/orders`, undefined, {
        orderType: 'PICKUP', paymentMethod: 'UPI', branchId: branchIds[who], customerName, customerPhone,
        items: [{ menuItemId: item.id, quantity: 1 }],
      });
    await order('dhruv', 'Asha At Dhruv', PHONE);
    await order('dhruv', 'Bharat Only Dhruv', '9876522222');
    await order('nitin', 'Asha At Nitin', PHONE);
    await request.dispose();
  });

  test('Dhruv sees and searches only his branch customers, on desktop and mobile', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, email('dhruv'));
    await page.getByRole('link', { name: 'Customers' }).click();

    await expect(page.getByRole('heading', { name: 'Customers', exact: true })).toBeVisible();
    const table = page.getByRole('table');
    await expect(table.getByText('Asha At Dhruv')).toBeVisible();
    await expect(table.getByText('Bharat Only Dhruv')).toBeVisible();
    await expect(page.getByText('2 total')).toBeVisible();
    await expect(page.getByText('Asha At Nitin')).toHaveCount(0);

    await page.getByLabel('Search customers').fill('98765222');
    await expect(table.getByText('Bharat Only Dhruv')).toBeVisible();
    await expect(table.getByText('Asha At Dhruv')).toHaveCount(0);
    await page.getByLabel('Search customers').fill('nobody');
    await expect(page.getByText('No customers matched')).toBeVisible();
    await page.getByLabel('Search customers').fill('');

    await page.setViewportSize({ width: 320, height: 700 });
    await expect(page.locator('div.md\\:hidden').getByText('Asha At Dhruv')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    ).toBe(false);
  });

  test('Nitin sees his own record for the same phone, and the API refuses Dhruv\'s branch', async ({
    page,
    request,
  }) => {
    await signIn(page, email('nitin'));
    await page.getByRole('link', { name: 'Customers' }).click();
    const table = page.getByRole('table');
    await expect(table.getByText('Asha At Nitin')).toBeVisible();
    await expect(table.getByText(PHONE)).toBeVisible();
    await expect(page.getByText('1 total')).toBeVisible();

    const token = await apiLogin(request, email('nitin'));
    const res = await request.get(
      `/api/v1/restaurants/${restaurantId}/branches/${branchIds.dhruv}/customers`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    expect(res.status()).toBe(403);
  });

  test('a rider has no Customers link and is refused by the page', async ({ page }) => {
    await signIn(page, email('rider'));
    await expect(page.getByRole('link', { name: 'Orders & UPI' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Customers' })).toHaveCount(0);
    await page.goto('/customers');
    await expect(page.getByRole('alert')).toContainText(/cannot view the branch customer list/i);
  });
});
