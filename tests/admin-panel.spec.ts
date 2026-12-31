import { expect, test, type Page } from '@playwright/test';

const PASSWORD = 'Restora@2026Strong!';

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth > window.innerWidth;
  });
  expect(overflow, `Horizontal overflow detected on ${contextLabel}`).toBe(false);
}

async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email or Phone').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe.serial('Restora Admin Panel — Multi-Role & Responsive E2E', () => {
  test('Super Admin Jayesh flows on desktop (1280px) & mobile (375px / 320px)', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const serverErrors: number[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(res.status());
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, 'jayesh@restora.local');

    // 1. Super Admin Dashboard loads live non-financial data
    await expect(
      page.getByRole('heading', { name: 'Super Admin Dashboard' })
    ).toBeVisible();
    await expect(page.getByText('Financial Privacy Boundary Active')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Super Admin Dashboard 1280px');

    // 2. Create Prabhu Egg Center restaurant
    await page.getByRole('link', { name: 'Restaurants' }).click();
    await expect(
      page.getByRole('heading', { name: 'Restaurants', exact: true })
    ).toBeVisible();
    await page.getByRole('button', { name: 'New Restaurant' }).click();
    const restDialog = page.getByRole('dialog', {
      name: 'Create Independent Restaurant',
    });
    await restDialog.getByLabel('Restaurant Name').fill('Prabhu Egg Center');
    await restDialog.getByLabel('Short Code').fill('PRABHU');
    await restDialog
      .getByRole('button', { name: 'Create Restaurant', exact: true })
      .click();
    await expect(page.getByText('Prabhu Egg Center').first()).toBeVisible();

    // 3. Configure restaurant settings
    await page.getByRole('link', { name: 'Restaurant Config' }).click();
    await expect(
      page.getByRole('heading', { name: 'Restaurant Configuration' })
    ).toBeVisible();
    await page.getByLabel('Restaurant Display Name').fill('Prabhu Egg Center Pune');
    await page.getByRole('button', { name: 'Save Configuration' }).click();
    await expect(
      page.getByText('Restaurant configuration saved and logged.')
    ).toBeVisible();

    // 4. Create branches Dhruv & Old Kiosk; test Deactivate -> Activate -> Archive
    await page.getByRole('link', { name: 'Branches' }).click();
    await expect(page.getByRole('heading', { name: 'Branch Management' })).toBeVisible();

    await page.getByRole('button', { name: 'Add Branch' }).click();
    const branchDialog = page.getByRole('dialog', { name: 'Create Branch' });
    await branchDialog.getByLabel('Branch Name').fill('Dhruv');
    await branchDialog.getByLabel('Branch Code').fill('PEC-DHRUV');
    await branchDialog.getByLabel('Address Line 1').fill('101 Main Road');
    await branchDialog.getByLabel('City').fill('Pune');
    await branchDialog.getByLabel('Postal Code').fill('411001');
    await branchDialog.getByLabel('Branch Phone').fill('9800000001');
    await branchDialog.getByLabel('Branch UPI VPA').fill('dhruv.pec@upi');
    await branchDialog
      .getByRole('button', { name: 'Create Branch', exact: true })
      .click();
    await expect(page.getByText('PEC-DHRUV').first()).toBeVisible();

    // Deactivate & re-activate Dhruv branch
    const dhruvRow = page.locator('tr', { hasText: 'PEC-DHRUV' });
    await dhruvRow.getByRole('button', { name: 'Deactivate', exact: true }).click();
    await page.getByLabel('Reason (Audit Log)').fill('Evening maintenance');
    await page.getByRole('button', { name: 'Confirm INACTIVE' }).click();
    await expect(dhruvRow.getByText('INACTIVE')).toBeVisible();

    await dhruvRow.getByRole('button', { name: 'Activate', exact: true }).click();
    await page.getByLabel('Reason (Audit Log)').fill('Maintenance completed');
    await page.getByRole('button', { name: 'Confirm ACTIVE' }).click();
    await expect(dhruvRow.getByText('ACTIVE')).toBeVisible();

    // Create a second branch and archive it
    await page.getByRole('button', { name: 'Add Branch' }).click();
    const branchDialog2 = page.getByRole('dialog', { name: 'Create Branch' });
    await branchDialog2.getByLabel('Branch Name').fill('Old Kiosk');
    await branchDialog2.getByLabel('Branch Code').fill('PEC-OLD');
    await branchDialog2.getByLabel('Address Line 1').fill('202 East Ave');
    await branchDialog2.getByLabel('City').fill('Pune');
    await branchDialog2.getByLabel('Postal Code').fill('411002');
    await branchDialog2.getByLabel('Branch Phone').fill('9800000002');
    await branchDialog2
      .getByRole('button', { name: 'Create Branch', exact: true })
      .click();
    await expect(page.getByText('PEC-OLD').first()).toBeVisible();

    const oldRow = page.locator('tr', { hasText: 'PEC-OLD' });
    await oldRow.getByRole('button', { name: 'Archive', exact: true }).click();
    await page.getByLabel('Reason (Audit Log)').fill('Consolidated into Dhruv');
    await page.getByRole('button', { name: 'Confirm ARCHIVED' }).click();
    await expect(oldRow.getByText('ARCHIVED')).toBeVisible();

    // 5. Create Branch Owner account for Dhruv
    await page.getByRole('link', { name: 'Owner Accounts' }).click();
    await expect(
      page.getByRole('heading', { name: 'Branch Owner Accounts' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Create Owner Account' }).click();
    const ownerDialog = page.getByRole('dialog', {
      name: 'Create Branch Owner Account',
    });
    await ownerDialog
      .getByLabel('Assigned Branch')
      .selectOption({ label: 'Dhruv (PEC-DHRUV)' });
    await ownerDialog.getByLabel('Owner Full Name').fill('Dhruv');
    await ownerDialog.getByLabel('Email').fill('dhruv@prabhu.local');
    await ownerDialog.getByLabel('Phone').fill('9800000011');
    await ownerDialog.getByLabel('Initial Password').fill(PASSWORD);
    await ownerDialog
      .getByRole('button', { name: 'Create Owner', exact: true })
      .click();
    await expect(page.getByText('dhruv@prabhu.local').first()).toBeVisible();

    // 6. Verify Roles & Permissions, Audit Logs, Notifications, Profile & Security
    await page.getByRole('link', { name: 'Roles & Permissions' }).click();
    await expect(
      page.getByRole('heading', { name: 'Roles & Permissions Matrix' })
    ).toBeVisible();
    await expect(page.getByText('financial.pnl:read').first()).toBeVisible();

    await page.getByRole('link', { name: 'Audit Logs' }).click();
    await expect(
      page.getByRole('heading', { name: 'Immutable Audit Logs' })
    ).toBeVisible();
    await expect(page.getByText('BRANCH_CREATED').first()).toBeVisible();

    await page.getByRole('link', { name: 'Profile & Security' }).click();
    await expect(
      page.getByRole('heading', { name: 'Profile & Security Settings' })
    ).toBeVisible();
    await expect(page.getByText('Current Session')).toBeVisible();

    // 7. Verify Super Admin cannot automatically see branch financial records on Dashboard
    await page.getByRole('link', { name: 'Super Admin Dashboard' }).click();
    await page
      .getByLabel('Active branch')
      .selectOption({ label: 'Dhruv (ACTIVE)' });
    await expect(page.getByText(/FINANCIAL_ACCESS_GRANT_REQUIRED/)).toBeVisible();

    // 8. Responsive Mobile Layout Verification (375px and 320px)
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 700 });
      await assertNoHorizontalOverflow(page, `Dashboard at ${width}px`);

      await page.getByRole('button', { name: 'Open navigation menu' }).click();
      const navDrawer = page.getByRole('dialog', { name: 'Navigation menu' });
      await expect(navDrawer).toBeVisible();
      await navDrawer.getByRole('link', { name: 'Branches' }).click();
      await expect(
        page.locator('div.md\\:hidden').getByText(/PEC-DHRUV/).first()
      ).toBeVisible();
      await assertNoHorizontalOverflow(page, `Branches mobile cards at ${width}px`);
    }

    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });

  test('Branch Owner Dhruv permissions, backend 403 enforcement, staff creation, and explicit financial grant flow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signIn(page, 'dhruv@prabhu.local');

    // Super Admin nav items are hidden for Branch Owner
    await expect(page.getByRole('link', { name: 'Restaurants' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Owner Accounts' })).toHaveCount(0);

    // Direct URL navigation proves backend still blocks restricted endpoints (hidden button != security)
    await page.goto('/restaurants');
    await expect(
      page.getByText(/Platform Super Admin privileges are required/i)
    ).toBeVisible();

    // Navigate to Staff & Users and create a Kitchen Staff user
    await page.getByRole('link', { name: 'Staff & Users' }).click();
    await page.getByRole('button', { name: 'Add Branch User' }).click();
    const userDialog = page.getByRole('dialog', { name: 'Add Branch User' });
    await userDialog.getByLabel('Full Name').fill('Chef Ramesh');
    await userDialog.getByLabel('Email').fill('chef@prabhu.local');
    await userDialog.getByLabel('Branch Role').selectOption('KITCHEN_STAFF');
    await userDialog.getByLabel('Initial Strong Password').fill(PASSWORD);
    await userDialog
      .getByRole('button', { name: 'Create User', exact: true })
      .click();
    await expect(page.getByText('chef@prabhu.local').first()).toBeVisible();

    // Issue explicit FinancialAccessGrant to Jayesh and revoke it
    await page.getByRole('link', { name: 'Financial Grants' }).click();
    await page.getByRole('button', { name: 'Issue Financial Grant' }).click();
    const grantDialog = page.getByRole('dialog', {
      name: 'Grant Explicit Branch Financial Access',
    });
    await grantDialog.getByLabel('Recipient User').selectOption({
      label: 'Jayesh (jayesh@restora.local) [Super Admin]',
    });
    await grantDialog.getByLabel('Audit Reason').fill('Monthly audit verification');
    await grantDialog
      .getByRole('button', { name: 'Grant Access', exact: true })
      .click();
    const grantRow = page.locator('tr', { hasText: 'jayesh@restora.local' }).first();
    await expect(grantRow.getByText('READ_ONLY')).toBeVisible();

    await grantRow.getByRole('button', { name: 'Revoke', exact: true }).click();
    await expect(grantRow.getByText('REVOKED')).toBeVisible();

    // Verify Phase 4 Operational & Financial UI modules for Branch Owner Dhruv
    await page.getByRole('link', { name: 'Daily Sales' }).click();
    await expect(
      page.getByRole('heading', { name: 'Daily Sales', exact: true })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Record Sale' }).click();
    const saleDialog = page.getByRole('dialog', { name: 'Manual Daily Sale Entry' });
    await saleDialog.getByLabel('Gross Amount (₹)').fill('1500');
    await saleDialog.getByRole('button', { name: 'Save Sale' }).click();
    await expect(page.getByText(/₹1500/).first()).toBeVisible();

    await page.getByRole('link', { name: 'Financial Reports' }).click();
    await expect(
      page.getByRole('heading', { name: 'Branch Financial Reports (P&L)' })
    ).toBeVisible();
    await expect(page.getByText('₹1500.00').first()).toBeVisible();
  });

  test('Kitchen Staff Ramesh restricted permissions & responsive mobile check', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page, 'chef@prabhu.local');

    await expect(page.getByRole('link', { name: 'Restaurants' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Staff & Users' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Financial Grants' })).toHaveCount(0);

    await expect(
      page.getByRole('heading', { name: 'Branch Operational Overview' })
    ).toBeVisible();
    await expect(
      page.getByText(/Financial records are strictly restricted/i)
    ).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Kitchen Staff 375px mobile');
  });
});
