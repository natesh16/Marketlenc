import { chromium } from 'playwright';

const symbols = process.argv.slice(2).length ? process.argv.slice(2) : ['ITC', 'TCS', 'HDFCBANK', 'SBIN', 'TATASTEEL'];

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

const login = await page.request.post('http://localhost:5173/api/v1/auth/login', {
  data: { loginId: 'marketlenc@5553', password: 'MarketLenc@99181' },
});
const { token } = await login.json();
await page.goto('http://localhost:5173');
await page.evaluate((t) => localStorage.setItem('marketlens.auth.token', t), token);

for (const sym of symbols) {
  errors.length = 0;
  const t0 = Date.now();
  try {
    await page.goto(`http://localhost:5173/fundamental/${sym}`);
    await page.waitForSelector('h2:has-text("Shareholding Distribution")', { timeout: 90000 });
    await page.waitForTimeout(1500);
    const section = page.locator('section.card', { has: page.locator('h2:has-text("Shareholding Distribution")') });
    const text = await section.innerText();
    const slices = await section.locator('.recharts-pie-sector').count();
    const labels = await section.locator('.recharts-pie-label-text').allTextContents();
    const unavailable = (await page.locator('body').innerText()).includes('Shareholding breakdown unavailable');
    console.log(`\n===== ${sym} (${Date.now() - t0}ms) =====`);
    console.log(text.replace(/\n+/g, ' | '));
    console.log('slices:', slices, '| labels:', JSON.stringify(labels), '| unavailable:', unavailable);
    if (errors.length) console.log('ERRORS:', JSON.stringify(errors));
  } catch (e) {
    console.log(`\n===== ${sym} FAILED (${Date.now() - t0}ms) =====`);
    console.log(String(e).split('\n')[0]);
    if (errors.length) console.log('ERRORS:', JSON.stringify(errors));
  }
}

await browser.close();
