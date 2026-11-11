import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, Browser, Page } from 'playwright';
import { openMessage } from '../src/gmail/gmail-preview.js';

// Drives a real Chromium against a stand-in for Gmail's search results, shaped
// like the row Gmail shows for a message with two images: the subject on the
// first line (plus a hidden copy of it), attachment chips on a second line,
// the second chip under the centre of the row. Clicking a chip opens the image
// viewer (#...?projector=1) and never the message, which is what made every
// attempt of such an email fail with "did not appear in Gmail".
//   RENDER_TESTS=1 npx vitest run tests/gmail-open-message.test.ts
const enabled = process.env.RENDER_TESTS === '1';

const TOKEN = 'epv0123456789abcdef01234567';

function resultsPage(withRow: boolean): string {
  const row = `
    <tr class="zA" role="row">
      <td class="yX" style="width:276px;vertical-align:top"><div>me</div><div style="display:none"><span class="bqe">[${TOKEN}] email</span></div></td>
      <td class="a4W" style="width:592px;vertical-align:top">
        <div class="xS" role="link" style="height:20px" onclick="document.getElementById('message').style.display='block'">
          <span class="bog"><span class="bqe">[<span class="il">${TOKEN}</span>] email</span></span>
        </div>
        <div class="brd" style="margin-top:7px;height:30px">
          <div class="brc" onclick="location.hash += '?projector=1'">image-001.png</div>
          <div class="brc" onclick="location.hash += '?projector=1'">image-002.png</div>
        </div>
      </td>
      <td style="width:100px;vertical-align:top">5:52 AM</td>
    </tr>`;
  return `<!doctype html><html><head><style>
      body { margin: 0; font: 14px Arial, sans-serif; }
      table { border-collapse: collapse; width: 968px; table-layout: fixed; }
      tr.zA { height: 80px; }
      td { padding: 10px 0; }
      .brc { display: inline-block; width: 145px; height: 30px; margin-left: 2px; margin-right: 6px; background: #eee; }
    </style></head><body>
    <table><tbody>${withRow ? row : ''}</tbody></table>
    <div id="message" style="display:none"><div class="adn"><div class="a3s">The email body</div></div></div>
  </body></html>`;
}

describe.skipIf(!enabled)('openMessage', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    await browser?.close();
  });

  // Each document request for mail.google.com is answered by serve(n), n counting from 1
  async function gmailStandIn(serve: (request: number) => string): Promise<{ page: Page; requests: () => number }> {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    let requests = 0;
    await context.route('https://mail.google.com/**', route =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: serve(++requests) }));
    return { page: await context.newPage(), requests: () => requests };
  }

  it('the stand-in reproduces the trap: a click on the middle of the row opens the image viewer', async () => {
    const { page } = await gmailStandIn(() => resultsPage(true));
    await page.goto(`https://mail.google.com/mail/u/0/#search/${TOKEN}`);
    await page.locator(`tr.zA:has-text("${TOKEN}")`).first().click();
    expect(await page.evaluate(() => location.hash)).toContain('projector=1');
    expect(await page.locator('div.a3s').first().isVisible()).toBe(false);
    await page.context().close();
  });

  it('opens the message when the result row carries attachment chips', async () => {
    const { page } = await gmailStandIn(() => resultsPage(true));
    await openMessage(page, TOKEN, 20_000);
    expect(await page.locator('div.a3s').first().isVisible()).toBe(true);
    expect(await page.evaluate(() => location.hash)).toBe(`#search/${TOKEN}`);
    await page.context().close();
  });

  it('searches again (a real reload) when the email had not arrived at the first search', async () => {
    const { page, requests } = await gmailStandIn(n => resultsPage(n > 1));
    await openMessage(page, TOKEN, 40_000);
    expect(requests()).toBe(2);
    expect(await page.locator('div.a3s').first().isVisible()).toBe(true);
    await page.context().close();
  }, 40_000);
});
