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

test('owner enters overtime and it survives status clicks', async ({ page, request }) => {
  const admin = await login(request, 'jayesh@restora.local');
  const email = `owner-${RUN}@att.local`;
  const { id: r } = await api<{ id: string }>(
    request, '/platform/restaurants',
    { name: `Att ${RUN}`, slug: `att-${RUN}`, code: `A${RUN}`.toUpperCase() }, admin
  );
  const { id: b } = await api<{ id: string }>(
    request, `/restaurants/${r}/branches`,
    {
      name: 'Main', slug: 'main', code: 'MAIN', addressLine1: '1 Road', city: 'Ahmedabad',
      state: 'Gujarat', postalCode: '380001', latitude: 23, longitude: 72, phone: '9000000001',
    },
    admin
  );
  await api(
    request, `/restaurants/${r}/branches/${b}/users`,
    { fullName: 'Owner', email, password: PASSWORD, roleCode: 'BRANCH_OWNER', isOwner: true }, admin
  );
  await api(
    request, `/restaurants/${r}/branches/${b}/staff`,
    {
      employeeCode: 'E1', fullName: 'Ravi Cook', designation: 'Cook', joiningDate: '2026-01-01',
      salaryType: 'MONTHLY', baseSalaryRate: 22000,
    },
    await login(request, email)
  );

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/login');
  await page.getByLabel('Email or Phone').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole('link', { name: 'Staff & Attendance' }).click();
  await page.getByRole('button', { name: 'Daily Attendance' }).click();

  const box = page.getByLabel('Overtime minutes for Ravi Cook');
  const status = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(box).toBeDisabled();
  await expect(page.getByText('Mark attendance first')).toBeVisible();

  await status('PRESENT').click();
  await box.fill('800');
  await expect(status('Save')).toBeDisabled();
  await box.fill('90');
  await expect(page.getByText('1h 30m')).toBeVisible();
  await status('Save').click();
  await expect(status('Save')).toHaveCount(0);

  await status('ABSENT').click();
  await expect(status('ABSENT')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/Marked ABSENT but has overtime/)).toBeVisible();
  await status('PRESENT').click();
  await expect(status('PRESENT')).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await page.getByRole('button', { name: 'Daily Attendance' }).click();
  await expect(box).toHaveValue('90');

  // Another day must not show this day's overtime
  await page.getByLabel('Attendance Date').fill('2026-02-02');
  await expect(box).toHaveValue('0');

  await page.setViewportSize({ width: 320, height: 700 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  ).toBe(false);
});
