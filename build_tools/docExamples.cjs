/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
/*
 * Finds the JSON examples in a Markdown guide, so they can be tested (tests/
 * docs-examples.test.cjs) and made live on the site (buildSite.cjs) by the
 * same rules:
 *
 * - A ```json block of test cases, in the tests/link-clear-cases.json format,
 *   one object or several separated by commas, is a live example.
 * - A ```json block of providers, written as in data.min.json
 *   (`"name": { "urlPattern": ... }`, or a whole `{ "providers": ... }` file),
 *   is applied, like an app extension on top of data.min.json, to the test
 *   cases that follow it under the same heading.
 *
 * Any other block is left as it is.
 */
const CASE_KEYS = ['url', 'strip', 'keep', 'redirect', 'clean'];

function tryParse(text) {
  try {
    return JSON.parse(text);
  } catch (_) {
    return undefined;
  }
}

const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function isCase(v) {
  return (
    isRecord(v) &&
    typeof v.url === 'string' &&
    Object.keys(v).every((k) => CASE_KEYS.includes(k)) &&
    ['strip', 'keep', 'redirect', 'clean'].some((k) => k in v)
  );
}

const isProviderMap = (v) =>
  isRecord(v) && Object.keys(v).length > 0 && Object.values(v).every((p) => isRecord(p) && typeof p.urlPattern === 'string');

/** {kind: 'cases', cases} | {kind: 'rules', rules: {providers}} | null */
function classify(text) {
  const list = tryParse('[' + text + ']');
  if (Array.isArray(list) && list.length > 0 && list.every(isCase)) return { kind: 'cases', cases: list };
  const whole = tryParse(text);
  if (isRecord(whole) && isProviderMap(whole.providers)) return { kind: 'rules', rules: { providers: whole.providers } };
  const fragment = tryParse('{' + text + '}');
  if (isProviderMap(fragment)) return { kind: 'rules', rules: { providers: fragment } };
  return null;
}

/**
 * Every ```json block in order: {text, line, heading, example}, where example
 * is classify()'s result and, for cases, `rules` is the providers block that
 * applies to them (or null for the published rules alone).
 */
function jsonBlocks(markdown) {
  const lines = markdown.split('\n');
  const blocks = [];
  let heading = '';
  let rules = null;
  for (let i = 0; i < lines.length; i++) {
    const h = /^#{1,6}\s+(.*)$/.exec(lines[i]);
    if (h) {
      heading = h[1].trim();
      rules = null;
      continue;
    }
    const fence = /^(\s*)(`{3,})\s*([\w-]*)/.exec(lines[i]);
    if (!fence) continue;
    const start = i;
    const body = [];
    for (i++; i < lines.length && !lines[i].startsWith(fence[1] + fence[2]); i++) {
      body.push(lines[i].slice(fence[1].length));
    }
    if (fence[3] !== 'json') continue;
    const text = body.join('\n');
    const example = classify(text);
    if (example?.kind === 'rules') rules = example.rules;
    if (example?.kind === 'cases') example.rules = rules;
    blocks.push({ text, line: start + 1, heading, example });
  }
  return blocks;
}

module.exports = { classify, jsonBlocks };
