/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
// Every test case written in the writing guide must pass, so the guide's
// examples (which are live on the site) can't drift from the rules. Cases
// that follow a providers block run with those providers added on top of
// data.min.json, as an extension in the app.
const test = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { loadRedirectModule } = require('../build_tools/loadRedirectCompiler.cjs');
const { jsonBlocks } = require('../build_tools/docExamples.cjs');
const createEngine = require('../site/assets/engine.js');

const GUIDE = 'docs/writing-rules.md';
const engine = createEngine(loadRedirectModule());
const published = engine.parseRuleText(readFileSync('data.min.json', 'utf8'));
const blocks = jsonBlocks(readFileSync(GUIDE, 'utf8'));

test('the guide has live examples', () => {
  assert.ok(blocks.filter((b) => b.example?.kind === 'cases').length >= 8);
});

for (const block of blocks) {
  const example = block.example;
  if (example?.kind === 'rules') {
    test(`${GUIDE}:${block.line} providers are valid`, () => {
      assert.deepStrictEqual(engine.validateRuleSet(engine.readRuleSet(example.rules)), []);
    });
  }
  if (example?.kind !== 'cases') continue;
  const providers = example.rules
    ? engine.mergeRuleSets([published, engine.readRuleSet(example.rules)])
    : published;
  const compiled = engine.compile(providers);
  for (const c of example.cases) {
    test(`${GUIDE}:${block.line} ${c.url}`, () => {
      const { failures, result } = engine.checkCase(compiled, c);
      assert.deepStrictEqual(failures, [], `cleaned to ${result.output}`);
    });
  }
}
