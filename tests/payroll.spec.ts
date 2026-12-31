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

test('owner creates payroll from attendance and replaces the draft', async ({ page, request }) => {
  const admin = await login(request, 'jayesh@restora.local');
  const email = `owner-${RUN}@pay.local`;
  const { id: r } = await api<{ id: string }>(
    request, '/platform/restaurants',
    { name: `Pay ${RUN}`, slug: `pay-${RUN}`, code: `P${RUN}`.toUpperCase() }, admin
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
  const token = await login(request, email);
  const base = `/restaurants/${r}/branches/${b}`;
  const add = (fullName: string, employeeCode: string, salaryType: string, baseSalaryRate: number) =>
    api<{ id: string }>(
      request, `${base}/staff`,
      { employeeCode, fullName, designation: 'Cook', joiningDate: '2026-01-01', salaryType, baseSalaryRate },
      token
    );
  const ravi = await add('Ravi Cook', 'E1', 'MONTHLY', 24000);
  const sunil = await add('Sunil Helper', 'E2', 'DAILY', 600);
  const mark = async (staffProfileId: string, attendanceDate: string, status: string, overtimeMinutes = 0) => {
    const res = await request.put(`/api/v1${base}/attendance`, {
      data: { staffProfileId, attendanceDate, status, overtimeMinutes },
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.ok()).toBe(true);
  };
  await mark(ravi.id, '2026-06-01', 'PRESENT', 90);
  await mark(ravi.id, '2026-06-02', 'ABSENT');
  await mark(sunil.id, '2026-06-01', 'PRESENT');

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/login');
  await page.getByLabel('Email or Phone').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole('link', { name: 'Payroll' }).click();

  const dialog = page.getByRole('dialog', { name: 'New Payroll Run' });
  const open = async () => {
    await page.getByRole('button', { name: 'New Payroll Run' }).click();
    await dialog.getByLabel('Period Start').fill('2026-06-01');
    await dialog.getByLabel('Period End').fill('2026-06-30');
  };
  const row = (name: string) => dialog.getByRole('listitem', { name });
  await open();

  // June: 800 a day, 100 an hour
  await expect(row('Ravi Cook').getByLabel('Salary (₹)')).toHaveValue('24000.00');
  await expect(row('Ravi Cook').getByLabel('Overtime (₹)')).toHaveValue('150.00');
  await expect(row('Ravi Cook').getByLabel('Deductions (₹)')).toHaveValue('800.00');
  await expect(row('Ravi Cook').getByText('28 days have no attendance — counted as paid days.')).toBeVisible();
  await expect(row('Sunil Helper').getByText('Net ₹600.00')).toBeVisible();

  await row('Ravi Cook').getByLabel('Bonus (₹)').fill('500');
  await dialog.getByLabel('Overtime rate').selectOption('2');
  await expect(row('Ravi Cook').getByLabel('Overtime (₹)')).toHaveValue('300.00');
  await expect(row('Ravi Cook').getByText('Net ₹24,000.00')).toBeVisible();
  await row('Sunil Helper').getByRole('checkbox').uncheck();
  await expect(dialog.getByText('1 staff · Total to pay ₹24,000.00')).toBeVisible();
  await row('Ravi Cook').getByLabel('Advance taken (₹)').fill('99999');
  await expect(dialog.getByRole('button', { name: 'Create Draft Run' })).toBeDisabled();
  await row('Ravi Cook').getByLabel('Advance taken (₹)').fill('1000');
  await dialog.getByRole('button', { name: 'Create Draft Run' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/Net Payable ₹23000/)).toBeVisible();

  await open();
  await expect(dialog.getByText(/A draft for these dates already exists/)).toBeVisible();
  await expect(row('Ravi Cook').getByLabel('Bonus (₹)')).toHaveValue('500.00');
  await expect(row('Ravi Cook').getByLabel('Advance taken (₹)')).toHaveValue('1000.00');

  await page.setViewportSize({ width: 320, height: 700 });
  expect(
    await page.evaluate(() => {
      const box = document.querySelector('.modal-box')!;
      return document.documentElement.scrollWidth > window.innerWidth || box.scrollWidth > box.clientWidth;
    })
  ).toBe(false);
  await page.setViewportSize({ width: 1280, height: 800 });

  await dialog.getByRole('button', { name: 'Replace Draft' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/Net Payable ₹23450/)).toBeVisible(); // now 1x overtime + Sunil
  await page.getByRole('button', { name: 'Finalize Run' }).click();
  await expect(page.getByRole('button', { name: 'Record Payment' })).toHaveCount(2);

  await open();
  await expect(dialog.getByText(/already finalized and cannot be changed/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Create Draft Run' })).toBeDisabled();
});
