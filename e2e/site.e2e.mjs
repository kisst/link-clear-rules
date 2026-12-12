/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
// Runs the built site (public/) in real browsers: Chromium, Firefox and
// WebKit, or the ones named in ENGINES. Build the site first:
//
//   npm ci
//   mkdir -p public && cp data.min.json public/ && node build_tools/buildSite.cjs public
//   npx playwright install --with-deps
//   node --test e2e/site.e2e.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const { jsonBlocks } = createRequire(import.meta.url)('../build_tools/docExamples.cjs');
/** The test cases written in the guide: each one must be tryable on the page. */
const GUIDE_CASES = jsonBlocks(readFileSync('docs/writing-rules.md', 'utf8'))
  .filter((b) => b.example?.kind === 'cases')
  .flatMap((b) => b.example.cases);

const ROOT = path.resolve('public');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};
const APP = 'https://f-droid.org/packages/app.linkclear/';
const YOUTUBE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42';

let server;
let base;
before(async () => {
  server = createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = path.join(ROOT, pathname.endsWith('/') ? pathname + 'index.html' : pathname);
    try {
      if (!file.startsWith(ROOT)) throw new Error('outside the site');
      const body = await readFile(file);
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'text/plain' }).end(body);
    } catch (_) {
      response.writeHead(404).end('not found');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}/`;
});
after(() => server.close());

/** Retries until the page has caught up with the last edit. */
async function eventually(check, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await check();
    } catch (e) {
      if (Date.now() > end) throw e;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

const cleaned = (page, within = '#results') => page.locator(`${within} .row.clean .url`).allTextContents();
const value = (page, selector) => page.locator(selector).inputValue();
const noSidewaysScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

const ENGINES = { chromium, firefox, webkit };
for (const name of (process.env.ENGINES || 'chromium,firefox,webkit').split(',')) {
  test(name, async (t) => {
    const browser = await ENGINES[name].launch();
    t.after(() => browser.close());

    /**
     * A fresh visitor on a page of the site. `errors` collects uncaught script
     * errors and failed requests (not the browser's own log lines).
     */
    async function visit(url = '', options = {}) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
      page.on('response', (r) => r.status() >= 400 && errors.push(`HTTP ${r.status()}: ${r.url()}`));
      await page.goto(base + url, { waitUntil: 'networkidle' });
      await page.locator(url.startsWith('guide') ? '.try .result' : '#results .result').first().waitFor();
      return { page, context, errors };
    }

    await t.test('shows what the app does with the example links, and why', async () => {
      const { page, errors } = await visit();
      assert.deepEqual(await cleaned(page), [YOUTUBE, 'https://www.amazon.com/dp/B08N5WRWNW', 'https://example.com/p?id=7']);
      assert.deepEqual(await page.locator('#results .result').first().locator('del.gone').allTextContents(), ['&feature=share&si=AbCdEf']);
      const steps = await page.locator('#results .result').first().locator('.steps li').allTextContents();
      assert.equal(steps.length, 2);
      assert.match(steps[0], /Removed feature=share\s*youtube · rules: feature/);
      assert.match(await page.locator('#results .result').nth(2).locator('.steps').textContent(), /Redirect followed, percent-decoded/);
      assert.equal(new URL(page.url()).hash, '', 'the untouched page has a plain address');
      assert.deepEqual(errors, []);
    });

    await t.test('an empty editor says which rules clean the links, and lists them first', async () => {
      const { page } = await visit();
      assert.match(await page.locator('#rules-status').textContent(), /No rules of your own: the links are cleaned with Link Clear rules only/);
      const first = page.locator('#load optgroup').first();
      assert.equal(await first.getAttribute('label'), 'Link Clear rules that match your links');
      assert.deepEqual(await first.locator('option').allTextContents(), ['youtube', 'amazon', 'instagram', 'globalRules']);
      await page.uncheck('#defaults');
      await eventually(async () => assert.match(await page.locator('#rules-status').textContent(), /No rules are applied/));
    });

    await t.test('each rule in a result opens in regex101 as the app runs it', async () => {
      const { page } = await visit();
      const link = page.locator('#results .result').first().locator('.steps a.regex101').first();
      const target = new URL(await link.getAttribute('href'));
      assert.equal(target.origin, 'https://regex101.com');
      assert.deepEqual(Object.fromEntries(target.searchParams), {
        regex: '(?:&|[/?#&])(?:(?:feature)=([^&]*))',
        testString: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&feature=share&si=AbCdEf&t=42',
        flags: 'g',
        flavor: 'java',
      });
      assert.equal(await link.getAttribute('target'), '_blank');
      assert.match(await link.getAttribute('rel'), /noopener/);

      const redirect = new URL(await page.locator('#results .result').nth(2).locator('.steps a.regex101').first().getAttribute('href'));
      assert.match(redirect.searchParams.get('regex'), /^\^https\?:\\\/\\\/l\[a-z\]\?\\\.instagram/);
      assert.equal(redirect.searchParams.get('flags'), 'i');
      assert.match(redirect.searchParams.get('testString'), /^https:\/\/l\.instagram\.com\//);
    });

    await t.test('a provider of yours that does not match a link is pointed out', async () => {
      const { page } = await visit();
      await page.selectOption('#load', 'new');
      await page.fill('#links', 'https://www.example.org/a?session_tag=1\nhttps://www.example.com/a?session_tag=1');
      await eventually(async () => assert.equal(await page.locator('#results .result').count(), 2));
      const notes = await page.locator('#results .matching').allTextContents();
      assert.doesNotMatch(notes[0], /does not match/);
      assert.match(notes[1], /Your provider example\.org does not match this link: try its urlPattern in regex101\./);
      const target = new URL(await page.locator('#results .matching a.regex101').getAttribute('href'));
      assert.equal(target.searchParams.get('regex'), '^https?:\\/\\/(?:[a-z0-9-]+\\.)*?example\\.org');
      assert.equal(target.searchParams.get('testString'), 'https://www.example.com/a?session_tag=1');
      assert.equal(target.searchParams.get('flags'), 'i');
    });

    await t.test('the address holds the page, so reloading or sharing it gives the same', async () => {
      const { page, context } = await visit();
      await page.fill('#links', 'https://example.com/?utm_source=a&id=1');
      await eventually(async () => assert.deepEqual(await cleaned(page), ['https://example.com/?id=1']));
      await eventually(() => assert.match(page.url(), /#s=z[\w-]+$/));
      const shared = page.url();

      await page.reload({ waitUntil: 'networkidle' });
      assert.equal(await value(page, '#links'), 'https://example.com/?utm_source=a&id=1');
      await eventually(async () => assert.deepEqual(await cleaned(page), ['https://example.com/?id=1']));

      const other = await context.newPage();
      await other.goto(shared, { waitUntil: 'networkidle' });
      await eventually(async () => assert.deepEqual(await cleaned(other), ['https://example.com/?id=1']));
      assert.equal(await value(other, '#links'), 'https://example.com/?utm_source=a&id=1');
    });

    await t.test('loads a published rule with the links that test it', async () => {
      const { page } = await visit();
      await page.selectOption('#load', 'amazon');
      const rules = JSON.parse(await value(page, '#rules'));
      assert.deepEqual(Object.keys(rules.providers), ['amazon']);
      const links = (await value(page, '#links')).split('\n');
      assert.ok(links.length >= 2 && links.every((l) => l.includes('amazon.')), links.join(' '));
      await eventually(async () => assert.equal((await cleaned(page)).length, links.length));
      assert.equal(await page.locator('#rules-status').textContent(), '1 provider applied.');
      assert.equal(await value(page, '#load'), '', 'the list is ready for the next choice');
    });

    await t.test('a named rule can be linked to', async () => {
      const { page } = await visit('#load=' + encodeURIComponent('bing.com/ck/a'));
      await eventually(async () => assert.match(await value(page, '#rules'), /"bing-click"/));
      await eventually(async () => assert.ok((await cleaned(page)).includes('https://en.wikipedia.org/wiki/URL')));
      assert.match(await page.locator('#results .steps').first().textContent(), /Redirect followed, decoded with base64UrlDecode/);
    });

    await t.test('your rules apply on top of Link Clear rules, or alone', async () => {
      const { page } = await visit();
      await page.selectOption('#load', 'new');
      assert.equal(await value(page, '#links'), 'https://www.example.org/a?session_tag=1&utm_source=nl&id=2');
      await eventually(async () => assert.deepEqual(await cleaned(page), ['https://www.example.org/a?id=2']));
      await page.uncheck('#defaults');
      await eventually(async () => assert.deepEqual(await cleaned(page), ['https://www.example.org/a?utm_source=nl&id=2']));
    });

    await t.test('rules with a mistake are explained and not applied', async () => {
      const { page } = await visit();
      await page.fill('#rules', '{\n  "providers": {\n    "x": { "urlPattern": "^https://x\\\\.example" \n  }\n');
      await eventually(async () => assert.match(await page.locator('#rules-status').textContent(), /Not valid JSON.*not applied until this is fixed/s));
      assert.equal((await cleaned(page)).length, 3, 'the links are still cleaned with Link Clear rules');
      if ((await page.locator('#rules-status button').count()) > 0) {
        await page.click('#rules-status button');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'rules');
      }

      await page.fill('#rules', '{ "providers": { "x": { "urlPattern": "^https://x\\\\.example", "rules": ["(oops"] } } }');
      await eventually(async () =>
        assert.match(await page.locator('#rules-status').textContent(), /would not save these rules.*Provider "x" has an invalid pattern: \(oops/s),
      );
    });

    await t.test('loading over rules you wrote asks first', async () => {
      const { page } = await visit();
      await page.fill('#rules', '{ "providers": { "mine": { "urlPattern": "^https://mine\\\\.example" } } }');
      let asked = '';
      page.once('dialog', (dialog) => {
        asked = dialog.message();
        dialog.dismiss();
      });
      await page.selectOption('#load', 'amazon');
      await eventually(() => assert.equal(asked, 'Replace the rules you have written?'));
      assert.match(await value(page, '#rules'), /"mine"/);
    });

    await t.test('a damaged share link falls back to the examples', async () => {
      const { page, errors } = await visit('#s=znot-a-real-link');
      assert.match(await page.locator('#results').textContent(), /share link is damaged/);
      assert.equal((await cleaned(page)).length, 3);
      assert.deepEqual(errors, []);
    });

    await t.test('copies the cleaned link, the share link and test cases', { skip: name !== 'chromium' && 'reading the clipboard back needs Chromium' }, async () => {
      const { page } = await visit('', { permissions: ['clipboard-read', 'clipboard-write'] });
      const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
      await page.locator('#results button.copy').first().click();
      await eventually(async () => assert.equal(await clipboard(), YOUTUBE));
      assert.equal(await page.locator('#results button.copy').first().textContent(), 'Copied');

      await page.click('#copy-cases');
      const cases = await eventually(async () => JSON.parse(await clipboard()));
      assert.deepEqual(cases[0], { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&feature=share&si=AbCdEf&t=42', strip: ['feature', 'si'], keep: ['v', 't'] });
      assert.deepEqual(cases[1], { url: 'https://www.amazon.com/dp/B08N5WRWNW/ref=sr_1_1?keywords=x&qid=123&sr=8-1', clean: 'https://www.amazon.com/dp/B08N5WRWNW' });
      assert.equal(cases[2].redirect, 'https://example.com/p?utm_source=ig&id=7');

      await page.fill('#links', 'https://example.com/?fbclid=1');
      await page.click('#share');
      await eventually(async () => assert.match(await clipboard(), /#s=z[\w-]+$/));
      assert.equal(await clipboard(), page.url());
    });

    await t.test('the guide: every test case can be tried, and opened in the playground', async () => {
      const { page, errors } = await visit('guide.html');
      const tries = page.locator('.try');
      assert.ok(GUIDE_CASES.length >= 10);
      assert.equal(await tries.count(), GUIDE_CASES.length);
      await eventually(async () => assert.equal(await page.locator('.try .result').count(), GUIDE_CASES.length));
      assert.deepEqual(await page.locator('.try input').evaluateAll((inputs) => inputs.map((i) => i.value)), GUIDE_CASES.map((c) => c.url));

      const first = tries.first();
      assert.deepEqual(await first.locator('.row.clean .url').allTextContents(), ['https://youtu.be/dQw4w9WgXcQ?t=42']);
      await first.locator('input').fill('https://youtu.be/abc?is=1&t=7');
      await eventually(async () => assert.deepEqual(await first.locator('.row.clean .url').allTextContents(), ['https://youtu.be/abc?t=7']));

      await eventually(async () => assert.match(await first.locator('.try-head a').getAttribute('href'), /^\.\/#s=z/));
      await first.locator('.try-head a').click();
      await page.waitForURL(/#s=z/);
      await eventually(async () => assert.equal(await value(page, '#links'), 'https://youtu.be/abc?is=1&t=7'));
      assert.deepEqual(Object.keys(JSON.parse(await value(page, '#rules')).providers), ['youtube'], 'the rule comes along');
      assert.deepEqual(errors, []);
    });

    await t.test('the guide: an example opens in the playground with the rule it is about', async () => {
      const { page } = await visit('guide.html#6-a-redirect-wrapper');
      // The redirect-wrapper example: the l.instagram.com link.
      const boxes = page.locator('.try');
      let wrapper = null;
      for (let i = 0; i < (await boxes.count()); i++) {
        if ((await boxes.nth(i).locator('input').inputValue()).startsWith('https://l.instagram.com/')) wrapper = boxes.nth(i);
      }
      assert.ok(wrapper, 'the Instagram wrapper example is on the page');
      await eventually(async () => assert.match(await wrapper.locator('.try-head a').getAttribute('href'), /^\.\/#s=z/));
      await wrapper.locator('.try-head a').click();
      await page.waitForURL(/#s=z/);

      await eventually(async () => assert.equal(await value(page, '#links'), 'https://l.instagram.com/?u=https%3A%2F%2Fexample.com%2Fpage&e=AT0abc'));
      const rules = JSON.parse(await value(page, '#rules'));
      assert.deepEqual(Object.keys(rules.providers), ['instagram'], 'the editor shows the rule that cleans the link');
      assert.ok(rules.providers.instagram.redirections.length > 0);
      // The status and the result appear once the playground has loaded the published rules.
      await eventually(async () => assert.equal(await page.locator('#rules-status').textContent(), '1 provider applied.'));
      await eventually(async () => assert.deepEqual(await cleaned(page), ['https://example.com/page']));
    });

    await t.test('the guide: a providers block opens in the playground with its links', async () => {
      const { page } = await visit('guide.html');
      const open = page.locator('.open-in a').last();
      await eventually(async () => assert.match(await open.getAttribute('href'), /^\.\/#s=z/));
      await open.click();
      await page.waitForURL(/#s=z/);
      await eventually(async () => assert.match(await value(page, '#rules'), /"go\.shop\.example"/));
      await eventually(async () => assert.deepEqual(await cleaned(page), ['https://shop.example/item/42']));
    });

    await t.test('the app link goes to F-Droid, on every page', async () => {
      for (const url of ['', 'guide.html']) {
        const { page } = await visit(url);
        assert.equal(await page.locator('.site-header a', { hasText: 'App on F-Droid' }).getAttribute('href'), APP);
        assert.equal(await page.locator('.site-footer a', { hasText: 'Link Clear on F-Droid' }).getAttribute('href'), APP);
        assert.equal(await page.locator(`a[href*="github.com/kisst/link-clear"]:not([href*="link-clear-rules"])`).count(), 0, 'nothing sends app seekers to GitHub');
      }
    });

    await t.test('nothing scrolls sideways, from a phone to a wide screen', async () => {
      // 260 is narrower than any phone: fonts differ between machines, and a
      // layout that only just fits at 320 here overflows somewhere else.
      for (const width of [260, 320, 360, 414, 768, 1024, 1440]) {
        for (const url of ['', '#load=globalRules', 'guide.html']) {
          const { page, context } = await visit(url, { viewport: { width, height: 800 } });
          assert.ok(await noSidewaysScroll(page), `${url || 'playground'} at ${width}px`);
          await context.close();
        }
      }
    });
  });
}
