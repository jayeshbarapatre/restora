import { expect, test, type Page } from '@playwright/test';

// Uses the restaurant from customer-pwa.spec.ts. Branch menu answers are altered in the
// browser only, so no order is saved and no menu data changes.
const PWA_BASE_URL = process.env.PWA_BASE_URL || 'http://127.0.0.1:5174';

interface MenuItem {
  id: string;
  name: string;
  price: string;
}

async function openCheckout(page: Page, changeBranchMenu: (items: MenuItem[]) => MenuItem[]) {
  await page.route(/\/menu\?branchId=/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.data.items = changeBranchMenu(json.data.items);
    await route.fulfill({ response, json });
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${PWA_BASE_URL}/prabhu-egg-center`);
  await page.getByRole('button', { name: 'Add' }).first().click();
  await page.getByRole('button', { name: /Checkout/ }).click();

  const dialog = page.getByRole('dialog', { name: 'Checkout' });
  await dialog.getByPlaceholder('Aarav Patel').fill('Rohan Desai');
  await dialog.getByPlaceholder('9876543210').fill('9876512345');
  await dialog.getByPlaceholder('House / Flat, Street, Landmark').fill('42 Ashram Road');
  await dialog.getByPlaceholder('City').fill('Ahmedabad');
  await dialog.getByPlaceholder('PIN Code').fill('380009');
  await dialog.getByLabel('Latitude').fill('23.0225');
  await dialog.getByLabel('Longitude').fill('72.5714');
  await dialog.getByRole('button', { name: /Find Nearest Branch/ }).click();
  await expect(dialog.getByText(/Assigned Branch: Dhruv/)).toBeVisible();
  return dialog;
}

// page.route cannot see requests made by a service worker
test.use({ serviceWorkers: 'block' });

test.describe('Checkout uses the receiving branch menu', () => {
  test('shows the branch price before ordering and stops if it changes', async ({ page }) => {
    let price = '135.00';
    let ordersSent = 0;
    await page.route('**/orders', (route) => {
      ordersSent += 1;
      return route.abort();
    });
    const dialog = await openCheckout(page, (items) => items.map((i) => ({ ...i, price })));

    // 135 item + 60 delivery, instead of the standard 150 + 60
    const place = dialog.getByRole('button', { name: /Place Order/ });
    await expect(dialog.getByText('Prices at Dhruv')).toBeVisible();
    await expect(place).toContainText('₹195.00');

    price = '140.00';
    await place.click();
    await expect(dialog.getByText(/Prices for this branch were just updated/)).toBeVisible();
    await expect(place).toContainText('₹200.00');
    expect(ordersSent).toBe(0);
  });

  test('names unavailable items as soon as the branch is known and lets the customer remove them', async ({
    page,
  }) => {
    const dialog = await openCheckout(page, () => []);

    await expect(dialog.getByText('Not available at Dhruv. Remove to continue:')).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Place Order/ })).toBeDisabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    ).toBe(false);

    await dialog.getByRole('button', { name: 'Remove Special Egg Roll' }).click();
    await expect(dialog.getByText(/Not available at/)).toHaveCount(0);
  });

  test('refreshes prices and drops the delivery fee when switching to pickup', async ({ page }) => {
    const dialog = await openCheckout(page, (items) =>
      items.map((i) => ({ ...i, price: '135.00' }))
    );
    const place = dialog.getByRole('button', { name: /Place Order/ });
    await expect(place).toContainText('₹195.00');
    await dialog.getByRole('button', { name: /Pickup/ }).or(dialog.getByRole('tab', { name: /Pickup/ })).click();
    await expect(place).toContainText('₹135.00');
  });

  test('an order placed before branch prices load goes through only at the total shown', async ({
    page,
  }) => {
    let ordersSent = 0;
    await page.route('**/orders', (route) => {
      ordersSent += 1;
      return route.abort();
    });
    let price = '150.00';
    await openCheckout(page, (items) => items.map((i) => ({ ...i, price })));
    await page.reload();

    const placeWhileLoading = async () => {
      await page.unroute(/\/menu\?branchId=/);
      await page.route(/\/menu\?branchId=/, async (route) => {
        const response = await route.fetch();
        const json = await response.json();
        json.data.items = json.data.items.map((i: MenuItem) => ({ ...i, price }));
        await new Promise((resolve) => setTimeout(resolve, 1000));
        await route.fulfill({ response, json });
      });
      await page.getByRole('button', { name: /Checkout/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Checkout' });
      await dialog.getByPlaceholder('Aarav Patel').fill('Rohan Desai');
      await dialog.getByPlaceholder('9876543210').fill('9876512345');
      await dialog.getByPlaceholder('House / Flat, Street, Landmark').fill('42 Ashram Road');
      await dialog.getByPlaceholder('PIN Code').fill('380009');
      await dialog.getByLabel('Latitude').fill('23.0225');
      await dialog.getByLabel('Longitude').fill('72.5714');
      await dialog.getByRole('button', { name: /Find Nearest Branch/ }).click();
      await expect(dialog.getByText(/Assigned Branch: Dhruv/)).toBeVisible();
      await dialog.getByRole('button', { name: /Place Order/ }).click();
      return dialog;
    };

    // Same price as shown: the order is sent
    await placeWhileLoading();
    await expect.poll(() => ordersSent).toBe(1);

    // Different price: nothing is sent and the new total is shown
    await page.reload();
    price = '135.00';
    const dialog = await placeWhileLoading();
    await expect(dialog.getByText(/Prices for this branch were just updated/)).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Place Order/ })).toContainText('₹195.00');
    expect(ordersSent).toBe(1);
  });
});
