/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
/*
 * Which test links belong to which provider (examples.json on the site), so
 * the playground can load a published rule together with the links that
 * exercise it. The links are the test cases of tests/link-clear-cases.json
 * and of the writing guide.
 *
 * A link belongs to every provider that acted on it (engine.actingProviders):
 * globalRules only when nothing more specific did.
 */
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { loadRedirectModule } = require('./loadRedirectCompiler.cjs');
const { jsonBlocks } = require('./docExamples.cjs');
const createEngine = require('../site/assets/engine.js');

const ROOT = path.join(__dirname, '..');

/** {providerName: [test link, ...]}, providers in alphabetical order. */
function buildExamples(root = ROOT) {
  const engine = createEngine(loadRedirectModule());
  const compiled = engine.compile(engine.parseRuleText(readFileSync(path.join(root, 'data.min.json'), 'utf8')));
  const links = new Map();
  const add = (url) => {
    for (const name of engine.actingProviders(engine.clean(compiled, url).trace)) {
      if (!links.has(name)) links.set(name, []);
      if (!links.get(name).includes(url)) links.get(name).push(url);
    }
  };

  for (const c of JSON.parse(readFileSync(path.join(root, 'tests', 'link-clear-cases.json'), 'utf8'))) add(c.url);
  // Guide cases that come with their own providers block test those, not a published rule.
  for (const block of jsonBlocks(readFileSync(path.join(root, 'docs', 'writing-rules.md'), 'utf8'))) {
    if (block.example?.kind === 'cases' && !block.example.rules) for (const c of block.example.cases) add(c.url);
  }

  const names = [...links.keys()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  return Object.fromEntries(names.map((name) => [name, links.get(name)]));
}

module.exports = { buildExamples };
