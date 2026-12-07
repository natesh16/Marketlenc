import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Locator, type Page } from 'playwright';

export const NSE_PULSE_TABS = [
  'Top Gainers',
  'Top Losers',
  'Most Active',
  'Sectors',
  'FII / DII',
] as const;

export type NsePulseTab = (typeof NSE_PULSE_TABS)[number];

export interface ExtractedTabTable {
  tab: NsePulseTab;
  headers: string[];
  rows: Array<Record<string, string>>;
  note?: string;
}

export interface NseMarketPulseExtract {
  url: string;
  extractedAt: string;
  tabs: Record<string, ExtractedTabTable>;
}

export interface ExtractOptions {
  baseUrl?: string;
  loginId?: string;
  password?: string;
  tabs?: readonly NsePulseTab[];
  headless?: boolean;
  timeoutMs?: number;
}

async function signInIfNeeded(page: Page, loginId: string, password: string): Promise<void> {
  await page.waitForLoadState('domcontentloaded');
  // Wait for either the Sign in heading or the NSE Market Pulse region to become visible.
  const loginHeading = page.getByRole('heading', { name: 'Sign in to MarketLens' });
  const pulseRegion = page.getByRole('region', { name: 'NSE Market Pulse' });

  await Promise.race([
    loginHeading.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {}),
    pulseRegion.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {}),
  ]);

  if (await loginHeading.isVisible()) {
    await page.getByRole('textbox', { name: 'Login ID' }).fill(loginId);
    await page.getByRole('textbox', { name: /Password/i }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await pulseRegion.waitFor({ state: 'visible', timeout: 20_000 });
  }
}

async function extractTableFromRegion(region: Locator, tab: NsePulseTab): Promise<ExtractedTabTable> {
  await region.getByRole('button', { name: tab, exact: true }).click();
  // Brief settle for React state update after tab switch.
  await region.page().waitForTimeout(80);

  const table = region.getByRole('table');
  if ((await table.count()) === 0) {
    const note = (await region.getByRole('paragraph').first().textContent().catch(() => '')) ?? '';
    return { tab, headers: [], rows: [], note: note.trim() || 'No table available for this tab' };
  }

  const headers = (await table.getByRole('columnheader').allTextContents()).map((h) => h.trim());
  const bodyRows = table.getByRole('row').filter({ has: region.page().getByRole('cell') });
  const rowCount = await bodyRows.count();

  const rows: Array<Record<string, string>> = [];
  for (let i = 0; i < rowCount; i++) {
    const cells = (await bodyRows.nth(i).getByRole('cell').allTextContents()).map((c) => c.trim());
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      record[header || `col_${idx + 1}`] = cells[idx] ?? '';
    });
    rows.push(record);
  }

  return { tab, headers, rows };
}

export async function extractNseMarketPulse(options: ExtractOptions = {}): Promise<NseMarketPulseExtract> {
  const baseUrl = options.baseUrl ?? process.env.MARKETLENS_URL ?? 'http://localhost:5173';
  const loginId = options.loginId ?? process.env.MARKETLENS_LOGIN_ID ?? 'marketlenc@5553';
  const password = options.password ?? process.env.MARKETLENS_PASSWORD ?? 'MarketLenc@99181';
  const tabs = options.tabs ?? NSE_PULSE_TABS;
  const timeoutMs = options.timeoutMs ?? 25_000;

  const browser = await chromium.launch({ headless: options.headless ?? true });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await signInIfNeeded(page, loginId, password);

    const pulseRegion = page.getByRole('region', { name: 'NSE Market Pulse' });
    await pulseRegion.waitFor({ state: 'visible', timeout: timeoutMs });
    // Wait for loading skeleton to be replaced by a live table (or empty notice).
    await Promise.race([
      pulseRegion.getByRole('table').waitFor({ state: 'visible', timeout: timeoutMs }),
      pulseRegion.getByRole('paragraph').first().waitFor({ state: 'visible', timeout: timeoutMs }),
    ]);

    const extractedTabs: Record<string, ExtractedTabTable> = {};
    for (const tab of tabs) {
      extractedTabs[tab] = await extractTableFromRegion(pulseRegion, tab);
    }

    return {
      url: page.url(),
      extractedAt: new Date().toISOString(),
      tabs: extractedTabs,
    };
  } finally {
    await browser.close();
  }
}

function parseCliArgs(argv: string[]) {
  const args: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--headed') {
      args.headed = true;
    } else if (token.startsWith('--') && i + 1 < argv.length) {
      args[token.slice(2)] = argv[++i];
    }
  }
  return args;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const cli = parseCliArgs(process.argv.slice(2));
  const selectedTab = typeof cli.tab === 'string'
    ? (NSE_PULSE_TABS.filter((t) => t.toLowerCase() === cli.tab.toString().toLowerCase()) as NsePulseTab[])
    : NSE_PULSE_TABS;

  const result = await extractNseMarketPulse({
    baseUrl: typeof cli.url === 'string' ? cli.url : undefined,
    tabs: selectedTab.length > 0 ? selectedTab : NSE_PULSE_TABS,
    headless: !cli.headed,
  });

  const formatted = JSON.stringify(result, null, 2);
  if (typeof cli.out === 'string' && cli.out.trim()) {
    const outPath = path.resolve(cli.out.trim());
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, formatted, 'utf8');
  }
  console.log(formatted);
}
