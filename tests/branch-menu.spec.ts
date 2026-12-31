import { expect, test, type APIRequestContext } from '@playwright/test';

// Needs only the Super Admin created by apps/api/prisma/seed-e2e.ts; makes its own restaurant.
const PASSWORD = 'Restora@2026Strong!';
const RUN = Date.now().toString(36);

async function api<T>(request: APIRequestContext, path: string, data: unknown, token?: string) {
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
      identifier, password: PASSWORD, clientPlatform: 'MOBILE_APP',
    })
  ).accessToken;

test('owner adds, edits, hides and deletes menu items for their branch', async ({ page, request }) => {
  const admin = await login(request, 'jayesh@restora.local');
  const email = `owner-${RUN}@menu.local`;
  const { id: r } = await api<{ id: string }>(
    request, '/platform/restaurants',
    { name: `Menu ${RUN}`, slug: `menu-${RUN}`, code: `M${RUN}`.toUpperCase() }, admin
  );
  const { id: b } = await api<{ id: string }>(
    request, `/restaurants/${r}/branches`,
    {
      name: 'Main', slug: 'main', code: 'MAIN', addressLine1: '1 Road', city: 'Ahmedabad',
      state: 'Gujarat', postalCode: '380001', latitude: 23, longitude: 72, phone: '9000000001',
      upiVpa: 'test@upi', upiPayeeName: 'Test',
    },
    admin
  );
  await api(
    request, `/restaurants/${r}/branches/${b}/users`,
    { fullName: 'Owner', email, password: PASSWORD, roleCode: 'BRANCH_OWNER', isOwner: true }, admin
  );
  await api(
    request, `/restaurants/${r}/menu-items`,
    { name: 'Egg Roll', categoryName: 'Rolls', sellingPrice: 100 }, await login(request, email)
  );

  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/login');
  await page.getByLabel('Email or Phone').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole('link', { name: 'Menu', exact: true }).click();

  const item = (name: string) => page.getByRole('listitem', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await expect(item('Egg Roll')).toBeVisible();

  // Add
  await page.getByRole('button', { name: 'Add Item' }).click();
  await dialog.getByLabel('Item Name').fill('Maggi');
  await dialog.getByLabel('Category').fill('Snacks');
  await dialog.getByLabel('Price (₹)').fill('60');
  await dialog.getByLabel('Food Type').selectOption('VEG');
  await dialog.getByRole('button', { name: 'Save Item' }).click();
  await expect(item('Maggi')).toContainText('₹60.00');
  await expect(item('Maggi')).toContainText('This branch only');

  // The same name again is refused and the form stays open
  await page.getByRole('button', { name: 'Add Item' }).click();
  await dialog.getByLabel('Item Name').fill('maggi');
  await dialog.getByLabel('Category').fill('Snacks');
  await dialog.getByLabel('Price (₹)').fill('10');
  await dialog.getByRole('button', { name: 'Save Item' }).click();
  await expect(dialog.getByText(/already on this branch/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  // Edit
  await item('Maggi').getByRole('button', { name: 'Edit' }).click();
  await expect(dialog.getByLabel('Item Name')).toHaveValue('Maggi');
  await dialog.getByLabel('Item Name').fill('Cheese Maggi');
  await dialog.getByLabel('Price (₹)').fill('80');
  await dialog.getByRole('button', { name: 'Save Item' }).click();
  await expect(item('Cheese Maggi')).toContainText('₹80.00');

  // Hide and put back
  await item('Cheese Maggi').getByRole('button', { name: 'Hide' }).click();
  await expect(page.getByText('Not on the menu (1)')).toBeVisible();
  await item('Cheese Maggi').getByRole('button', { name: 'Put Back' }).click();
  await expect(page.getByText('On the menu (2)')).toBeVisible();

  await page.setViewportSize({ width: 320, height: 700 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  ).toBe(false);
  await page.setViewportSize({ width: 1280, height: 850 });

  // Delete asks first
  await item('Cheese Maggi').getByRole('button', { name: 'Delete' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(item('Cheese Maggi')).toBeVisible();
  await item('Cheese Maggi').getByRole('button', { name: 'Delete' }).click();
  await dialog.getByRole('button', { name: 'Delete Item' }).click();
  await expect(item('Cheese Maggi')).toHaveCount(0);

  const publicMenu = await (await request.get(`/api/v1/public/r/menu-${RUN}/menu`)).json();
  expect(publicMenu.data.items.map((i: { name: string }) => i.name)).toEqual(['Egg Roll']);
});
