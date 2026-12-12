/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
// Example URLs for rules added in this fork. Each case lists query parameters
// that must be stripped and ones that must survive, or the redirect target a
// URL must (or, with null, must not) resolve to.
//
// Cases run through site/assets/engine.js, the app's cleaning algorithm that
// the playground also uses, with redirects resolved by the add-on's own code.
const test = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { loadRedirectModule } = require('../build_tools/loadRedirectCompiler.cjs');
const createEngine = require('../site/assets/engine.js');

const engine = createEngine(loadRedirectModule());
const compiled = engine.compile(engine.parseRuleText(readFileSync('data.min.json', 'utf8')));
const cases = JSON.parse(readFileSync('tests/link-clear-cases.json', 'utf8'));

test('every provider of data.min.json compiles', () => {
  assert.deepStrictEqual(compiled.skipped, []);
});

for (const c of cases) {
  test(c.url, () => {
    const { failures, result } = engine.checkCase(compiled, c);
    assert.deepStrictEqual(failures, [], `cleaned to ${result.output}`);
  });
}
