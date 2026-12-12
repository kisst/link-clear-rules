/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
// site/assets/engine.js must clean links exactly as the app does. These are
// the cases of the app's CleaningEngineTest (kisst/link-clear,
// core/src/test/.../CleaningEngineTest.kt), plus the playground's own needs:
// merging sources, validation messages and the trace.
const test = require('node:test');
const assert = require('node:assert');
const { loadRedirectModule } = require('../build_tools/loadRedirectCompiler.cjs');
const createEngine = require('../site/assets/engine.js');

const engine = createEngine(loadRedirectModule());
const rules = (providers) => engine.readRuleSet({ providers });
const engineFor = (providers) => engine.compile(rules(providers));
const clean = (compiled, url) => engine.clean(compiled, url).output;

const appTestRules = engineFor({
  Global: { urlPattern: '.*', rules: ['utm_source', 'utm_campaign', 'utm_medium', 'fbclid', 'gclid', 'igshid'] },
  Referral: { urlPattern: '^https?://shop\\.com', referralMarketing: ['ref'] },
  Raw: { urlPattern: '^https?://raw\\.com', rawRules: ['/track/[^/?]*'] },
  Redir: { urlPattern: '^https?://out\\.com/go', redirections: ['^https?://out\\.com/go\\?u=([^&]+)'] },
  Except: { urlPattern: '^https?://safe\\.com', rules: ['keep'], exceptions: ['^https?://safe\\.com/admin'] },
  Block: { urlPattern: '^https?://tracker\\.com', completeProvider: true, exceptions: ['^https?://tracker\\.com/ok'] },
});

test('the app engine test table', () => {
  const cases = [
    ['https://a.com/p?utm_source=nl&id=7', 'https://a.com/p?id=7'],
    ['https://a.com/p?fbclid=abc', 'https://a.com/p'],
    ['https://a.com/p?utm_source=x&utm_campaign=y&keep=1', 'https://a.com/p?keep=1'],
    ['https://a.com/p?id=7', 'https://a.com/p?id=7'],
    ['https://shop.com/p?ref=xyz&id=1', 'https://shop.com/p?id=1'],
    ['https://raw.com/track/abc/item', 'https://raw.com/item'],
    ['https://out.com/go?u=https%3A%2F%2Fb.com%2Fx%3Futm_source%3Dz', 'https://b.com/x'],
    ['https://safe.com/admin?keep=1', 'https://safe.com/admin?keep=1'],
    ['not a url ((', 'not a url (('],
    ['https://a.com/p?utm_source=nl#frag?weird&more', 'https://a.com/p#frag?weird&more'],
    ['https://a.com/p?fbclid=x#section', 'https://a.com/p#section'],
    ['https://a.com/p?utm_source=a&utm_source=b&id=1', 'https://a.com/p?id=1'],
  ];
  for (const [dirty, cleaned] of cases) assert.strictEqual(clean(appTestRules, dirty), cleaned, dirty);
});

test('removed parameters are recorded, each occurrence', () => {
  const r = engine.clean(appTestRules, 'https://a.com/p?utm_source=a&utm_source=b&id=1');
  assert.deepStrictEqual(r.removed, [{ key: 'utm_source', value: 'a' }, { key: 'utm_source', value: 'b' }]);
  assert.strictEqual(r.changed, true);
});

test('completeProvider flags the link, unless excepted', () => {
  assert.strictEqual(engine.clean(appTestRules, 'https://tracker.com/path?utm_source=x').blocked, true);
  assert.strictEqual(engine.clean(appTestRules, 'https://tracker.com/ok?utm_source=x').blocked, false);
  assert.strictEqual(engine.clean(appTestRules, 'https://a.com/p?utm_source=x').blocked, false);
});

test('a name matches the whole parameter name only', () => {
  assert.strictEqual(clean(engineFor({ P: { urlPattern: '.*', rules: ['id'] } }), 'https://a.com/p?id=1&identifier=2&userid=3'),
    'https://a.com/p?identifier=2&userid=3');
  assert.strictEqual(clean(engineFor({ P: { urlPattern: '.*', rules: ['ref'] } }), 'https://a.com/p?ref=a&referrer=b&preref=c'),
    'https://a.com/p?referrer=b&preref=c');
});

test('names are case-sensitive', () => {
  assert.strictEqual(clean(engineFor({ P: { urlPattern: '.*', rules: ['fbclid'] } }), 'https://a.com/?Fbclid=1&fbclid=2'),
    'https://a.com/?Fbclid=1');
});

test('a provider whose pattern does not compile is skipped', () => {
  const compiled = engineFor({
    Good: { urlPattern: '^https?://good\\.com', rules: ['utm_source'] },
    Bad: { urlPattern: '[unclosed', rules: ['utm_source'] },
  });
  assert.deepStrictEqual(compiled.skipped.map((s) => s.name), ['Bad']);
  assert.strictEqual(clean(compiled, 'https://good.com/p?utm_source=nl&id=7'), 'https://good.com/p?id=7');
});

test('a name pattern that does not compile leaves the link unchanged, as in the app', () => {
  const r = engine.clean(engineFor({ P: { urlPattern: '.*', rules: ['ok', '(bad'] } }), 'https://a.com/?ok=1');
  assert.strictEqual(r.output, 'https://a.com/?ok=1');
  assert.ok(r.trace.error);
});

test('a later source replaces a provider in place, as the app merges sources', () => {
  const merged = engine.mergeRuleSets([
    rules({ a: { urlPattern: 'x', rules: ['one'] }, b: { urlPattern: 'y' } }),
    rules({ a: { urlPattern: 'x', rules: ['two'] }, c: { urlPattern: 'z' } }),
  ]);
  assert.deepStrictEqual(merged.map((p) => [p.name, p.rules]), [['a', ['two']], ['b', []], ['c', []]]);
});

test('redirects stop after 5 hops', () => {
  const loop = engineFor({ L: { urlPattern: '^https://l\\.example/', redirections: ['^https://l\\.example/\\?u=(.+)$'] } });
  let url = 'https://l.example/done';
  for (let i = 0; i < 7; i++) url = 'https://l.example/?u=' + encodeURIComponent(url);
  const r = engine.clean(loop, url);
  assert.strictEqual(r.trace.hops.length, 6);
  assert.strictEqual(r.trace.redirectLimit, true);
});

test('validation reports what the app refuses, in its words', () => {
  const problems = engine.validateRuleSet(
    rules({
      p: {
        urlPattern: '^https://p\\.example/',
        rules: ['(x'],
        redirectRules: [
          { id: 'a', match: { regex: '[?&]u=([^&]+)' }, preprocessors: [{ type: 'rot13', inputs: [1] }] },
          { id: 'b', match: { regex: '[?&]u=([^&]+)' }, replacePattern: '§2§' },
          { id: 'c', match: { regex: 'x' }, replacePattern: 'not a link' },
          { id: 'c', match: { regex: 'y' }, replacePattern: 'https://ok.example/' },
        ],
      },
    }),
  ).map((p) => p.message);
  assert.deepStrictEqual(problems, [
    'Provider "p": redirect rule "a": unknown preprocessor type "rot13"',
    'Provider "p" has an invalid pattern: (x',
    'Provider "p": redirect rule "b" refers to capture 2, but its regex has 1',
    'Provider "p": redirect rule "c" doesn\'t produce a valid http(s) link',
    'Provider "p": redirect rule "c" is defined twice',
  ]);
});

test('the trace records what each pattern ran on, as the app runs it', () => {
  const t = engine.clean(appTestRules, 'https://raw.com/track/abc/item?utm_source=x#top').trace;
  assert.deepStrictEqual(t.params[0].ran, {
    regex: '(?:&|[/?#&])(?:(?:utm_source)=([^&]*))',
    flags: 'g',
    on: 'https://raw.com/track/abc/item?utm_source=x',
  });
  assert.deepStrictEqual(t.raw[0].ran, { regex: '/track/[^/?]*', flags: 'gi', on: 'https://raw.com/track/abc/item' });
  const hop = engine.clean(appTestRules, 'https://out.com/go?u=https%3A%2F%2Fb.com%2F').trace.hops[0];
  assert.deepStrictEqual(hop.attempts[0].ran, { regex: '^https?://out\\.com/go\\?u=([^&]+)', flags: 'i', on: 'https://out.com/go?u=https%3A%2F%2Fb.com%2F' });
});

test('the providers behind a result: specific ones before globalRules', () => {
  const acting = (url) => engine.actingProviders(engine.clean(appTestRules, url).trace);
  assert.deepStrictEqual(acting('https://shop.com/p?ref=xyz&utm_source=a'), ['Global', 'Referral']);
  assert.deepStrictEqual(acting('https://out.com/go?u=https%3A%2F%2Fb.com%2Fx'), ['Redir']);
  assert.deepStrictEqual(acting('https://safe.com/admin?keep=1'), ['Except'], 'an exception counts as acting');
  // Nothing acted: the providers the link is for ("Global" is an ordinary name here).
  assert.deepStrictEqual(acting('https://raw.com/item'), ['Global', 'Raw']);

  const withGlobal = engineFor({
    globalRules: { urlPattern: '.*', rules: ['utm_source'] },
    site: { urlPattern: '^https://site\\.example', rules: ['sid'] },
  });
  const behind = (url) => engine.actingProviders(engine.clean(withGlobal, url).trace);
  assert.deepStrictEqual(behind('https://site.example/?sid=1&utm_source=a'), ['site']);
  assert.deepStrictEqual(behind('https://other.example/?utm_source=a'), ['globalRules']);
  assert.deepStrictEqual(behind('https://other.example/?id=1'), ['globalRules']);
});

test('the trace explains a declared redirect step by step', () => {
  const compiled = engineFor({
    w: {
      urlPattern: '^https://w\\.example/',
      redirectRules: [{ id: 'w', match: { regex: '[?&]t=([^&]+)' }, preprocessors: [{ type: 'base64UrlDecode', inputs: [1] }] }],
    },
  });
  const t = engine.clean(compiled, 'https://w.example/?t=aHR0cHM6Ly9leGFtcGxlLmNvbS8').trace;
  const attempt = t.hops[0].attempts[0];
  assert.strictEqual(attempt.target, 'https://example.com/');
  assert.deepStrictEqual(attempt.steps[0].changes[0], { capture: 1, before: 'aHR0cHM6Ly9leGFtcGxlLmNvbS8', after: 'https://example.com/' });
  assert.deepStrictEqual([attempt.groups[0].start, attempt.groups[0].end], [21, 48]);
});
