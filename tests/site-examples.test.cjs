/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
// The playground loads a published rule together with its test links
// (examples.json). Every test case must be offered with some provider, and
// only providers that exist may be named.
const test = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { buildExamples } = require('../build_tools/siteExamples.cjs');

const providers = JSON.parse(readFileSync('data.min.json', 'utf8')).providers;
const examples = buildExamples();

test('every test case comes with at least one provider', () => {
  const offered = new Set(Object.values(examples).flat());
  for (const c of JSON.parse(readFileSync('tests/link-clear-cases.json', 'utf8'))) assert.ok(offered.has(c.url), c.url);
});

test('only published providers are named, each with links', () => {
  for (const [name, links] of Object.entries(examples)) {
    assert.ok(name in providers, `${name} is published`);
    assert.ok(links.length > 0 && links.every((l) => typeof l === 'string'), name);
  }
});

test('a link is filed under the provider that acts on it', () => {
  assert.ok(examples['bing.com/ck/a'].some((l) => l.includes('bing.com/ck/a')));
  assert.ok(examples.amazon.every((l) => /amazon\./.test(l)));
  // globalRules only gets links nothing more specific acts on.
  assert.ok(examples.globalRules.every((l) => !/youtube|amazon|instagram/.test(l)));
});
