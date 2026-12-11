/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
// Example URLs for rules added in this fork. Each case lists query parameters
// that must be stripped and ones that must survive, or the redirect target a
// URL must (or, with null, must not) resolve to.
const test = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { runInNewContext } = require('node:vm');

const { providers } = JSON.parse(readFileSync('data.min.json', 'utf8'));
const cases = JSON.parse(readFileSync('tests/link-clear-cases.json', 'utf8'));

// The add-on's own redirect code (vendored, checksum-pinned by
// loadRedirectCompiler.cjs), so cases resolve exactly as in ClearURLs.
const { compileDeclaredRedirect, decodeRedirectTarget } = runInNewContext(
  readFileSync(path.join(__dirname, '../build_tools/vendor/decodeRedirectTarget.js'), 'utf8') +
    '\n;({ compileDeclaredRedirect, decodeRedirectTarget })',
  { URL, atob, btoa, TextEncoder, TextDecoder },
);

function matching(url) {
  return Object.values(providers).filter(
    (p) =>
      new RegExp(p.urlPattern, 'i').test(url) &&
      !(p.exceptions || []).some((e) => new RegExp(e, 'i').test(url)),
  );
}

function strippedParams(url) {
  const rules = matching(url)
    .flatMap((p) => [...(p.rules || []), ...(p.referralMarketing || [])])
    .map((r) => new RegExp(`^(?:${r})$`, 'i'));
  const keys = [...new URL(url).searchParams.keys()];
  return new Set(keys.filter((k) => rules.some((r) => r.test(k))));
}

// Same order as the add-on: redirectRules first (skipping ones that don't
// compile and repeated ids), then redirections not already used by a rule.
function redirects(p) {
  const compiled = [];
  const ids = new Set();
  const patterns = new Set();
  for (const rule of p.redirectRules || []) {
    const redirect = compileDeclaredRedirect(rule);
    if (!redirect || ids.has(redirect.id)) continue;
    ids.add(redirect.id);
    patterns.add(redirect.pattern);
    compiled.push(redirect);
  }
  for (const pattern of p.redirections || []) {
    if (!pattern || patterns.has(pattern)) continue;
    patterns.add(pattern);
    compiled.push({
      expression: new RegExp(pattern, 'i'),
      resolve: ([target]) => (target ? decodeRedirectTarget(target) : null),
    });
  }
  return compiled;
}

function redirectTarget(url) {
  for (const p of matching(url)) {
    for (const { expression, resolve } of redirects(p)) {
      const m = expression.exec(url);
      if (!m) continue;
      const target = resolve(m.slice(1));
      if (target !== null) return target;
    }
  }
  return null;
}

for (const c of cases) {
  test(c.url, () => {
    if ('redirect' in c) {
      assert.strictEqual(redirectTarget(c.url), c.redirect);
      return;
    }
    const stripped = strippedParams(c.url);
    for (const k of c.strip || []) assert.ok(stripped.has(k), `${k} should be stripped`);
    for (const k of c.keep || []) assert.ok(!stripped.has(k), `${k} should be kept`);
  });
}
