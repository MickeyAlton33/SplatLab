// Exercise the bundled file in Chrome with network access disabled.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const file = pathToFileURL(resolve(process.argv[2], 'Share.html'));
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--use-angle=metal'],
});
const page = await browser.newPage({ offline: true, viewport: { width: 960, height: 540 } });
const errors = [];
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) errors.push(r.url());
});
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') console.error(m.text().slice(0, 300));
});
try {
  await page.goto(file.href + '?test');
  await page.click('#watch');
  await page.waitForFunction(() => document.querySelector('video').currentTime > 0);
  await page.keyboard.press('Escape');
  await page.click('#enter');
  await page.waitForFunction(() => document.body.dataset.ready, undefined, { timeout: 90000 });
  assert.equal(await page.getAttribute('body', 'data-ready'), 'yes');
  for (let i = 1; i <= 8; i++) {
    await page.keyboard.press(String(i));
    assert.equal(await page.evaluate(() => window.state.index), i - 1);
  }
  await page.keyboard.down('w');
  await page.waitForTimeout(180);
  await page.keyboard.up('w');
  for (const k of ['b', 'g', 'g', 'b', 'c']) await page.keyboard.press(k);
  await page.waitForFunction(() => window.state.clock > 0);
  await page.click('#home');
  assert(await page.isVisible('#enter'));
  assert.deepEqual(errors, []);
  console.log('Offline movie, eight cameras, controls and tour passed');
} finally {
  await browser.close();
}
