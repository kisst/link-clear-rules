/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
/*
 * Which test links belong to which provider (examples.json on the site), so
 * the playground can load a published rule together with the links that
 * exercise it. The links are the test cases of tests/link-clear-cases.json
 * and of the writing guide.
 *
 * A link belongs to every provider that acted on it: one whose redirect was
 * tried, whose rule or raw rule removed something, or whose exception
 * applied. It belongs to globalRules only when nothing more specific acted.
 */
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { loadRedirectModule } = require('./loadRedirectCompiler.cjs');
const { jsonBlocks } = require('./docExamples.cjs');
const createEngine = require('../site/assets/engine.js');

const ROOT = path.join(__dirname, '..');
const GLOBAL = 'globalRules';

function actingProviders(trace) {
  const names = new Set();
  for (const hop of trace.hops) {
    for (const a of hop.attempts) names.add(a.provider);
    for (const e of hop.excepted) names.add(e.name);
  }
  for (const p of trace.params) for (const s of p.sources) names.add(s.provider);
  for (const r of trace.raw) names.add(r.provider);
  for (const e of trace.stage?.excepted || []) names.add(e.name);
  const specific = [...names].filter((n) => n !== GLOBAL);
  if (specific.length) return specific;
  if (names.size) return [...names];
  // Nothing acted (a link that must stay as it is): the providers it is for.
  const applied = trace.hops[0]?.applied || [];
  const sites = applied.filter((n) => n !== GLOBAL);
  return sites.length ? sites : applied;
}

/** {providerName: [test link, ...]}, providers in alphabetical order. */
function buildExamples(root = ROOT) {
  const engine = createEngine(loadRedirectModule());
  const compiled = engine.compile(engine.parseRuleText(readFileSync(path.join(root, 'data.min.json'), 'utf8')));
  const links = new Map();
  const add = (url) => {
    for (const name of actingProviders(engine.clean(compiled, url).trace)) {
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
