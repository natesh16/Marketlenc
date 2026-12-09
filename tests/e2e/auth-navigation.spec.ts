import { test, expect, type Page } from '@playwright/test';

const LOGIN_ID = process.env.MARKETLENS_LOGIN_ID || 'marketlenc@5553';
const PASSWORD = process.env.MARKETLENS_PASSWORD || 'MarketLenc@99181';

async function signIn(page: Page) {
  await page.goto('/login');
  await expect(page.getByTestId('login-form')).toBeVisible();

  const loginInput = page.getByRole('textbox', { name: 'Login ID' });
  await loginInput.fill(LOGIN_ID);

  const passwordInput = page.getByRole('textbox', { name: /Password/i });
  await passwordInput.fill(PASSWORD);

  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('sidebar-nav')).toBeVisible();
}

test.describe('MarketLens Auth & Main Navigation Flow', () => {
  test('redirects unauthenticated visitors to login and validates credentials', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Sign in to MarketLens' })).toBeVisible();
    await expect(page.getByTestId('login-form')).toBeVisible();

    // Empty password validation
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByTestId('login-error')).toBeVisible();

    // Password visibility toggle
    const passwordInput = page.getByRole('textbox', { name: /Password/i });
    await passwordInput.fill('wrong-pass');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(page.getByRole('button', { name: 'Hide password' })).toBeVisible();

    // Invalid credentials show error alert
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toBeVisible();

    // Valid credentials sign in and open the terminal workspace
    await passwordInput.fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('sidebar-user')).toHaveText(LOGIN_ID);
  });

  test('renders home workspace panels and resolves Indian equity search', async ({ page }) => {
    await signIn(page);

    await expect(page.getByRole('region', { name: 'Key Indices Today' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Gold & Silver Today' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'NSE Market Pulse' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: 'Top Gainers · Today' })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole('heading', { level: 3, name: 'Top Losers · Today' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: 'Most Active · Today' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: 'Sector Performance · Today' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: 'Institutional Flow · FII / DII' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Market News' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Paper Trading' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Watchlist' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Strategy Performance' })).toBeVisible();

    const searchBox = page.getByRole('textbox', { name: 'Global stock search' });
    await searchBox.click();
    await searchBox.fill('BEL');
    await expect(page.getByRole('listbox')).toBeVisible();
    await expect(page.getByRole('option', { name: /BEL\s+Bharat Electronics/i })).toBeVisible({ timeout: 10_000 });
  });

  test('navigates across core Market, Algo Trading, and Account routes and signs out', async ({ page }) => {
    test.setTimeout(60_000);
    await signIn(page);
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });

    const routes: Array<{ link: string; urlPattern: RegExp; heading: RegExp }> = [
      { link: 'Market Watch', urlPattern: /\/watchlist$/, heading: /Market Watch/i },
      { link: 'Charts', urlPattern: /\/charts/, heading: /NIFTY 50|\^NSEI|RELIANCE/i },
      { link: 'Fundamentals', urlPattern: /\/fundamental/, heading: /Financials, ratios/i },
      { link: 'Signals', urlPattern: /\/signals$/, heading: /Nifty 100 SMA Crossover Scanner/i },
      { link: 'Algo Dashboard', urlPattern: /\/algo-trading$/, heading: /Algorithmic Trading Desk/i },
      { link: 'Strategy Builder', urlPattern: /\/algo-trading\/strategy-builder$/, heading: /SMA 6\/30|Strategy Builder/i },
      { link: 'Algo History', urlPattern: /\/algo-trading\/history$/, heading: /Algo History & Execution Archive/i },
    ];

    for (const item of routes) {
      await nav.getByRole('link', { name: item.link, exact: true }).click();
      await expect(page).toHaveURL(item.urlPattern);
      await expect(page.getByRole('heading', { level: 1, name: item.heading })).toBeVisible({ timeout: 15_000 });
    }

    // Account modal & sign out flow
    await nav.getByRole('button', { name: 'Profile' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Close dialog' }).click();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Sign in to MarketLens' })).toBeVisible();
  });

  test('renders India Gold Market Intelligence without console/page errors or direct external links', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await signIn(page);
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });
    await nav.getByRole('link', { name: 'Gold Intelligence', exact: true }).click();
    await expect(page).toHaveURL(/\/gold$/);
    await expect(page.getByRole('heading', { level: 1, name: 'India Gold Market Intelligence' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { level: 2, name: 'Indian Gold Market Board' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('IBJA Official Benchmark').first()).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText(/Upstox MCX API \(GOLD FUT/).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Spot Silver · XAG\/USD/)).toBeVisible();
    expect(await page.locator('.gold-news-item').count()).toBeGreaterThan(0);
    await expect(page.getByText('Verified rate source needed')).toHaveCount(0);
    await expect(page.getByText('India data coverage:')).toHaveCount(0);

    // Confirm no external target="_blank" direct links are rendered inside Gold Intelligence main workspace
    const externalLinks = await page.getByRole('main').getByRole('link').count();
    expect(externalLinks).toBe(0);
    expect(pageErrors).toEqual([]);
  });
});
