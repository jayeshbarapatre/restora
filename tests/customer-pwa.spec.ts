import { expect, test, type Page } from '@playwright/test';

const PWA_BASE_URL = process.env.PWA_BASE_URL || 'http://127.0.0.1:5174';

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth > window.innerWidth;
  });
  expect(overflow, `Horizontal overflow detected on ${label}`).toBe(false);
}

test.describe('Restora Customer Ordering PWA E2E', () => {
  test('QR restaurant route -> menu -> cart -> delivery quote -> UPI checkout -> UTR claim & PWA manifest/SW', async ({
    page,
    request,
  }) => {
    const pageErrors: string[] = [];
    const serverErrors: number[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(res.status());
    });

    // 1. Verify PWA manifest & service worker are served cleanly
    const manifestRes = await request.get(`${PWA_BASE_URL}/manifest.webmanifest`);
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.name).toBe('Restora Direct Ordering');
    expect(manifest.display).toBe('standalone');

    const swRes = await request.get(`${PWA_BASE_URL}/sw.js`);
    expect(swRes.status()).toBe(200);

    // 2. Open dynamic restaurant route on mobile 375x812
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${PWA_BASE_URL}/prabhu-egg-center`);

    await expect(
      page.getByRole('heading', { name: 'Prabhu Egg Center' })
    ).toBeVisible();
    await expect(page.getByText('Special Egg Roll')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Customer PWA Menu 375px');

    // Also check narrow 320px viewport
    await page.setViewportSize({ width: 320, height: 568 });
    await assertNoHorizontalOverflow(page, 'Customer PWA Menu 320px');
    await page.setViewportSize({ width: 375, height: 812 });

    // 3. Add item to cart & open checkout
    await page.getByRole('button', { name: 'Add' }).first().click();
    await expect(page.getByText('1 item in cart')).toBeVisible();
    await page.getByRole('button', { name: /Checkout/ }).click();

    await expect(page.getByRole('dialog', { name: 'Checkout' })).toBeVisible();
    await page.getByPlaceholder('Aarav Patel').fill('Rohan Desai');
    await page.getByPlaceholder('9876543210').fill('9876512345');
    await page
      .getByPlaceholder('House / Flat, Street, Landmark')
      .fill('42 Ashram Road');
    await page.getByPlaceholder('City').fill('Ahmedabad');
    await page.getByPlaceholder('PIN Code').fill('380009');
    await page.getByLabel('Latitude').fill('23.0225');
    await page.getByLabel('Longitude').fill('72.5714');

    // 4. Calculate nearest eligible branch & delivery fee via OSRM
    await page
      .getByRole('button', { name: /Find Nearest Branch & Delivery Fee/ })
      .click();

    await expect(page.getByText(/Assigned Branch: Dhruv/)).toBeVisible();
    await expect(page.getByText('₹60.00')).toBeVisible();

    // 5. Place UPI order
    await page
      .getByRole('button', { name: /Place Order & Proceed to UPI/ })
      .click();

    await expect(page).toHaveURL(/\/prabhu-egg-center\/track\/[a-f0-9]+$/);
    await expect(page.getByText('UPI Payment')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Google Pay' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'PhonePe' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Paytm' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Pay via UPI App/ })).toBeVisible();
    await expect(
      page.getByRole('link', { name: /Share Order via WhatsApp/ })
    ).toBeVisible();
    await expect(page.getByText('PENDING')).toBeVisible();

    // 6. Submit UTR claim -> CUSTOMER_CLAIMED (never auto-VERIFIED)
    await page
      .getByPlaceholder('Enter UPI UTR / Reference ID')
      .fill('UTR998877665544');
    await page.getByRole('button', { name: 'Submit UTR' }).click();

    await expect(page.getByText('CUSTOMER_CLAIMED')).toBeVisible();
    await expect(
      page.getByText(/awaiting manual verification by branch staff/i)
    ).toBeVisible();

    await assertNoHorizontalOverflow(page, 'Order Tracking 375px');
    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});
