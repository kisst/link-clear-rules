/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
/*
 * How the Link Clear app cleans a link, in JavaScript, with a trace of every
 * step. It follows the app's CleaningEngine.kt, RuleLoader.kt and
 * RuleSources.kt (github.com/kisst/link-clear, core/), and resolves redirects
 * with the ClearURLs add-on's own code (ClearUrlsRedirect, built from
 * build_tools/vendor/decodeRedirectTarget.js), which the app ports.
 *
 * The playground, the guide's live examples and the tests all use this file,
 * so what the documentation shows is what CI checks.
 *
 * Browser: load redirect.js, then this file; it defines `LinkClearEngine`.
 * Node: require('site/assets/engine.js')(loadRedirectModule()).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.LinkClearEngine = factory(root.ClearUrlsRedirect);
})(this, function createEngine(redirect) {
  'use strict';

  /** Max redirect hops followed per link, as in the app. */
  const MAX_REDIRECTS = 5;
  const MAX_PROVIDERS = 5000;
  const PATTERN_LISTS = ['rules', 'rawRules', 'referralMarketing', 'exceptions', 'redirections'];
  const RULE_FIELDS = ['id', 'match', 'preprocessors', 'replacePattern', 'defaultScheme'];
  const MATCH_FIELDS = ['regex', 'caseSensitive'];
  const STEP_FIELDS = ['type', 'inputs'];
  const MAX_PREPROCESSORS = 16;
  const RULE_ID = /^[a-z0-9_-]+$/;
  const PLACEHOLDER = /§(\d+)§/g;

  class RuleError extends Error {
    constructor(message, location) {
      super(message);
      this.location = location || null;
    }
  }

  const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
  const unknownField = (obj, allowed) => Object.keys(obj).find((k) => !allowed.includes(k));
  const quote = (s) => JSON.stringify(String(s));

  // ---------------------------------------------------------------------------
  // Reading rules (RuleLoader.kt)
  // ---------------------------------------------------------------------------

  /** Where a JSON.parse error is, as {line, column}, when the browser says. */
  function jsonErrorLocation(message, text) {
    const lineCol = /line (\d+) column (\d+)/i.exec(message);
    if (lineCol) return { line: Number(lineCol[1]), column: Number(lineCol[2]) };
    const position = /position (\d+)/i.exec(message);
    if (!position) return null;
    const before = text.slice(0, Number(position[1])).split('\n');
    return { line: before.length, column: before[before.length - 1].length + 1 };
  }

  /** What is wrong, without the position each browser words differently. */
  function jsonErrorReason(message) {
    return message
      .replace(/^JSON\.parse: |^JSON Parse error: /, '')
      .replace(/ (?:in JSON )?at position \d+(?: \(line \d+ column \d+\))?/, '')
      .replace(/ at line \d+ column \d+ of the JSON data/, '');
  }

  /** Parses a ruleset file. Throws RuleError with a readable message. */
  function parseRuleText(text) {
    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      const location = jsonErrorLocation(e.message, text);
      const where = location ? ` at line ${location.line}, column ${location.column}` : '';
      throw new RuleError(`Not valid JSON${where}: ${jsonErrorReason(e.message)}`, location);
    }
    return readRuleSet(json);
  }

  function readList(provider, field, where) {
    const value = provider[field];
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
      throw new RuleError(`${where}: "${field}" must be a list of texts`);
    }
    return value.slice();
  }

  function readProvider(name, p) {
    const where = `Provider ${quote(name)}`;
    if (!isRecord(p)) throw new RuleError(`${where} must be an object`);
    if (typeof p.urlPattern !== 'string') throw new RuleError(`${where} needs a "urlPattern" text`);
    if (p.completeProvider !== undefined && typeof p.completeProvider !== 'boolean') {
      throw new RuleError(`${where}: "completeProvider" must be true or false`);
    }
    if (p.redirectRules !== undefined && !Array.isArray(p.redirectRules)) {
      throw new RuleError(`${where}: "redirectRules" must be a list`);
    }
    const provider = { name, urlPattern: p.urlPattern, completeProvider: p.completeProvider === true };
    for (const field of PATTERN_LISTS) provider[field] = readList(p, field, where);
    provider.redirectRules = (p.redirectRules || []).slice();
    // Unusable redirect rules are skipped, not fatal, so a ruleset written for
    // a newer format still loads (Provider.problems in the app).
    provider.problems = provider.redirectRules
      .map(explainRedirectRule)
      .filter((m) => m !== null)
      .map((m) => `redirect rule ${m}`);
    return provider;
  }

  /** Reads a parsed ruleset object into a list of providers, in file order. */
  function readRuleSet(json) {
    if (!isRecord(json) || !isRecord(json.providers)) {
      throw new RuleError('The top level must be an object with a "providers" object');
    }
    return Object.entries(json.providers).map(([name, p]) => readProvider(name, p));
  }

  /**
   * Combines rulesets as the app combines its sources: a later provider with
   * the same name replaces the earlier one in place; new names are appended.
   */
  function mergeRuleSets(sets) {
    const byName = new Map();
    for (const set of sets) for (const p of set) byName.set(p.name, p);
    return [...byName.values()];
  }

  // ---------------------------------------------------------------------------
  // Redirect rules (RedirectRuleReader.kt, same rules as the add-on)
  // ---------------------------------------------------------------------------

  function validInputs(inputs) {
    if (inputs === 'all') return true;
    if (!Array.isArray(inputs)) return false;
    const seen = new Set();
    for (const n of inputs) {
      if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1 || seen.has(n)) return false;
      seen.add(n);
    }
    return true;
  }

  /** Why a `redirectRules` entry can't be used, in the app's words, or null. */
  function explainRedirectRule(rule) {
    if (!isRecord(rule)) return 'must be an object';
    const extra = unknownField(rule, RULE_FIELDS);
    if (extra !== undefined) return `has unknown field ${quote(extra)}`;
    if (typeof rule.id !== 'string' || !RULE_ID.test(rule.id)) return 'needs an "id" of a-z, 0-9, _ and -';
    const id = quote(rule.id);
    const match = rule.match;
    if (!isRecord(match)) return `${id} needs a "match" object`;
    const extraMatch = unknownField(match, MATCH_FIELDS);
    if (extraMatch !== undefined) return `${id}: match has unknown field ${quote(extraMatch)}`;
    if (typeof match.regex !== 'string' || !match.regex) return `${id} needs a match "regex"`;
    if (match.caseSensitive !== undefined && typeof match.caseSensitive !== 'boolean') {
      return `${id}: caseSensitive must be true or false`;
    }
    const steps = rule.preprocessors;
    if (steps !== undefined) {
      if (!Array.isArray(steps)) return `${id}: preprocessors must be a list`;
      if (steps.length > MAX_PREPROCESSORS) return `${id} has more than ${MAX_PREPROCESSORS} preprocessors`;
      for (const step of steps) {
        if (!isRecord(step)) return `${id}: a preprocessor must be an object`;
        const extraStep = unknownField(step, STEP_FIELDS);
        if (extraStep !== undefined) return `${id}: preprocessor has unknown field ${quote(extraStep)}`;
        if (!redirect.getRedirectOperation(step.type)) return `${id}: unknown preprocessor type ${quote(step.type)}`;
        if (!validInputs(step.inputs)) return `${id}: inputs must be "all" or capture numbers from 1`;
      }
    }
    const template = rule.replacePattern;
    if (template !== undefined) {
      if (typeof template !== 'string') return `${id}: replacePattern must be text`;
      if (!redirect.isValidRedirectInput(template)) return `${id}: replacePattern is empty or has control characters`;
      for (const m of template.matchAll(PLACEHOLDER)) {
        if (Number(m[1]) < 1) return `${id}: replacePattern placeholders count from §1§`;
      }
    }
    const scheme = rule.defaultScheme;
    if (scheme !== undefined && scheme !== 'http' && scheme !== 'https') {
      return `${id}: defaultScheme must be "http" or "https"`;
    }
    return null;
  }

  /** Number of capture groups in a pattern. */
  function captureCount(pattern, flags) {
    return new RegExp('|(?:' + pattern + ')', flags || '').exec('').length - 1;
  }

  function referencedCaptures(rule) {
    const refs = [];
    for (const step of rule.preprocessors || []) if (Array.isArray(step.inputs)) refs.push(...step.inputs);
    for (const m of (rule.replacePattern ?? '§1§').matchAll(PLACEHOLDER)) refs.push(Number(m[1]));
    return refs;
  }

  // ---------------------------------------------------------------------------
  // Validation (validateCustomRules in RuleSources.kt)
  // ---------------------------------------------------------------------------

  function compileError(pattern) {
    try {
      new RegExp(pattern);
      return null;
    } catch (e) {
      return e.message;
    }
  }

  function redirectRuleProblems(p) {
    const problems = [];
    const ids = new Set();
    for (const rule of p.redirectRules) {
      if (explainRedirectRule(rule) !== null) continue; // reported via p.problems
      const id = quote(rule.id);
      if (ids.has(rule.id)) {
        problems.push(`redirect rule ${id} is defined twice`);
        continue;
      }
      ids.add(rule.id);
      if (compileError(rule.match.regex) !== null) {
        problems.push(`redirect rule ${id} has an invalid regex: ${rule.match.regex}`);
        continue;
      }
      const captures = captureCount(rule.match.regex);
      const missing = referencedCaptures(rule).find((n) => n > captures);
      if (missing !== undefined) {
        problems.push(`redirect rule ${id} refers to capture ${missing}, but its regex has ${captures}`);
        continue;
      }
      const template = rule.replacePattern ?? '§1§';
      const compiled = redirect.compileDeclaredRedirect(rule);
      if (!/§\d+§/.test(template) && compiled && compiled.resolve(Array(captures).fill(undefined)) === null) {
        problems.push(`redirect rule ${id} doesn't produce a valid http(s) link`);
      }
    }
    return problems;
  }

  /**
   * Everything the app would reject when saving these rules as an extension.
   * The app stops at the first problem; this lists them all.
   * Returns [{provider, message, detail?}].
   */
  function validateRuleSet(providers) {
    if (providers.length === 0) return [{ provider: null, message: 'Ruleset has no providers' }];
    if (providers.length > MAX_PROVIDERS) {
      return [{ provider: null, message: `Ruleset has too many providers (${providers.length})` }];
    }
    const problems = [];
    for (const p of providers) {
      const where = `Provider ${quote(p.name)}`;
      for (const m of p.problems) problems.push({ provider: p.name, message: `${where}: ${m}` });
      const patterns = [p.urlPattern, ...p.rules, ...p.rawRules, ...p.referralMarketing, ...p.exceptions, ...p.redirections];
      for (const pattern of patterns) {
        const error = compileError(pattern);
        if (error !== null) {
          problems.push({ provider: p.name, message: `${where} has an invalid pattern: ${pattern}`, detail: error });
        }
      }
      for (const m of redirectRuleProblems(p)) problems.push({ provider: p.name, message: `${where}: ${m}` });
    }
    return problems;
  }

  // ---------------------------------------------------------------------------
  // Compiling (CleaningEngine.kt)
  // ---------------------------------------------------------------------------

  /**
   * The add-on's order: `redirectRules` first, skipping entries that don't
   * compile and repeated ids; then `redirections`, skipping a pattern a rule
   * already uses (so a rule can replace a legacy entry) and repeats.
   */
  function compileRedirects(p) {
    const ids = new Set();
    const patterns = new Set();
    const redirects = [];
    const notes = [];
    p.redirectRules.forEach((rule, index) => {
      const label = isRecord(rule) && typeof rule.id === 'string' ? rule.id : `redirectRules[${index}]`;
      const compiled = redirect.compileDeclaredRedirect(rule);
      if (!compiled) {
        const why = explainRedirectRule(rule) || 'its regex does not compile';
        notes.push(`redirect rule ${quote(label)} is skipped: ${why}`);
        return;
      }
      if (ids.has(compiled.id)) {
        notes.push(`redirect rule ${quote(label)} is skipped: an earlier rule has the same id`);
        return;
      }
      ids.add(compiled.id);
      patterns.add(compiled.pattern);
      redirects.push({
        kind: 'rule',
        id: compiled.id,
        pattern: compiled.pattern,
        expression: compiled.expression,
        resolve: compiled.resolve,
        rule,
      });
    });
    for (const pattern of p.redirections) {
      if (!pattern) continue;
      if (patterns.has(pattern)) {
        notes.push(`redirection ${quote(pattern)} is replaced by a redirect rule with the same regex`);
        continue;
      }
      patterns.add(pattern);
      let expression;
      try {
        expression = new RegExp(pattern, 'i');
      } catch (e) {
        notes.push(`redirection ${quote(pattern)} is skipped: ${e.message}`);
        continue;
      }
      redirects.push({
        kind: 'legacy',
        pattern,
        expression,
        resolve: (captures) => (captures[0] ? redirect.decodeRedirectTarget(captures[0]) : null),
      });
    }
    return { redirects, notes };
  }

  /**
   * Compiles providers for cleaning. A provider whose urlPattern, exceptions or
   * rawRules don't compile is left out entirely, as in the app.
   */
  function compile(providers) {
    const compiled = [];
    const skipped = [];
    for (const p of providers) {
      try {
        const { redirects, notes } = compileRedirects(p);
        compiled.push({
          provider: p,
          urlPattern: new RegExp(p.urlPattern, 'i'),
          exceptions: p.exceptions.map((e) => ({ pattern: e, regex: new RegExp(e, 'i') })),
          redirects,
          notes,
          rawRules: p.rawRules.map((r) => ({ pattern: r, regex: new RegExp(r, 'gi') })),
        });
      } catch (e) {
        skipped.push({ name: p.name, reason: e.message });
      }
    }
    return { providers: compiled, skipped };
  }

  // ---------------------------------------------------------------------------
  // Cleaning (CleaningEngine.kt)
  // ---------------------------------------------------------------------------

  function matchProviders(compiled, url) {
    const applied = [];
    const excepted = [];
    for (const cp of compiled.providers) {
      const m = cp.urlPattern.exec(url);
      if (!m) continue;
      const exception = cp.exceptions.find((e) => e.regex.test(url));
      if (exception) excepted.push({ name: cp.provider.name, exception: exception.pattern });
      else applied.push(cp);
    }
    return { applied, excepted };
  }

  function groupsWithPositions(expression, url, captures) {
    let indices = null;
    try {
      indices = new RegExp(expression.source, expression.flags + 'd').exec(url)?.indices ?? null;
    } catch (_) {
      // No `d` flag support: positions are left out.
    }
    return {
      match: indices ? { start: indices[0][0], end: indices[0][1] } : null,
      groups: captures.map((value, i) => ({
        number: i + 1,
        value,
        start: indices?.[i + 1]?.[0] ?? null,
        end: indices?.[i + 1]?.[1] ?? null,
      })),
    };
  }

  const isSafeCapture = (v) => typeof v === 'string' && (v === '' || redirect.isValidRedirectInput(v));

  /** Replays a redirect rule step by step for display; the add-on's result is the one used. */
  function replayRule(rule, captures) {
    const values = captures.slice();
    const steps = [];
    if (values.some((v) => v !== undefined && !isSafeCapture(v))) {
      return { steps, reason: 'a capture contains control characters' };
    }
    for (const step of rule.preprocessors || []) {
      const operation = redirect.getRedirectOperation(step.type);
      const indexes = step.inputs === 'all' ? values.map((_, i) => i) : step.inputs.map((n) => n - 1);
      const changes = [];
      for (const i of indexes) {
        if (i >= values.length) {
          steps.push({ type: step.type, changes });
          return { steps, reason: `${step.type}: capture ${i + 1} does not exist` };
        }
        if (values[i] === undefined) {
          changes.push({ capture: i + 1, skipped: true });
          continue;
        }
        const after = operation(values[i]);
        changes.push({ capture: i + 1, before: values[i], after });
        if (after === null || !isSafeCapture(after)) {
          steps.push({ type: step.type, changes });
          return { steps, reason: `${step.type} can't decode §${i + 1}§` };
        }
        values[i] = after;
      }
      steps.push({ type: step.type, changes });
    }
    const template = rule.replacePattern ?? '§1§';
    let missing = null;
    const rendered = template.replace(PLACEHOLDER, (_, n) => {
      const value = values[Number(n) - 1];
      if (value === undefined && missing === null) missing = Number(n);
      return value ?? '';
    });
    if (missing !== null) return { steps, template, reason: `§${missing}§ did not take part in the match` };
    const reason =
      redirect.validateDeclaredTarget(rendered, rule.defaultScheme) === null
        ? `${quote(rendered)} is not an http(s) link with a host` +
          (rule.defaultScheme === undefined && !/^https?:/i.test(rendered) ? ' (no defaultScheme)' : '')
        : null;
    return { steps, template, rendered, reason };
  }

  /** Replays the legacy percent-decoding of group 1 for display. */
  function replayLegacy(capture) {
    if (!capture) return { layers: [], reason: 'group 1 is empty' };
    const layers = [capture];
    let value = capture;
    for (let i = 0; i < 32; i++) {
      let decoded;
      try {
        decoded = decodeURIComponent(value);
      } catch (_) {
        return { layers, reason: 'it has an invalid %-escape' };
      }
      if (decoded === value) break;
      layers.push(decoded);
      value = decoded;
    }
    return { layers, reason: `${quote(value)} is not a usable http(s) link` };
  }

  function redirectOnce(compiled, url) {
    const { applied, excepted } = matchProviders(compiled, url);
    const hop = { url, applied: applied.map((cp) => cp.provider.name), excepted, candidates: 0, attempts: [], target: null };
    for (const cp of applied) {
      for (const r of cp.redirects) {
        hop.candidates++;
        const m = r.expression.exec(url);
        if (!m) continue;
        const captures = m.slice(1);
        const target = r.resolve(captures);
        const attempt = {
          provider: cp.provider.name,
          kind: r.kind,
          id: r.id ?? null,
          pattern: r.pattern,
          ran: { regex: r.pattern, flags: r.expression.flags, on: url },
          defaultScheme: r.rule?.defaultScheme,
          ...groupsWithPositions(r.expression, url, captures),
          ...(r.kind === 'rule' ? replayRule(r.rule, captures) : replayLegacy(captures[0])),
          target,
        };
        if (target !== null) attempt.reason = null;
        hop.attempts.push(attempt);
        if (target !== null) {
          hop.target = target;
          return hop;
        }
      }
    }
    return hop;
  }

  /** Removes regex matches from text, keeping track of original positions. */
  function removeMatches(text, map, matches) {
    let out = '';
    let outMap = [];
    let cursor = 0;
    for (const m of matches) {
      out += text.slice(cursor, m.index);
      outMap = outMap.concat(map.slice(cursor, m.index));
      cursor = m.index + m[0].length;
    }
    out += text.slice(cursor);
    outMap = outMap.concat(map.slice(cursor));
    return { text: out, map: outMap };
  }

  function tidy(url) {
    let u = url.split('?&').join('?').split('&&').join('&');
    u = u.replace(/[?&]+$/, '');
    // If the "?" itself was removed, promote the first stray "&" back to "?".
    const sep = u.indexOf('://');
    if (sep >= 0) {
      const rest = u.slice(sep + 3);
      if (!rest.includes('?') && rest.includes('&')) u = u.slice(0, sep) + '://' + rest.replace('&', '?');
    }
    return u;
  }

  function cleanTraced(compiled, input, trace) {
    let current = input;
    let changed = false;
    const removed = [];

    // A completeProvider is flagged on the link as given, before redirects.
    const blocked = matchProviders(compiled, current).applied.filter((cp) => cp.provider.completeProvider);
    trace.blockedBy = blocked.map((cp) => cp.provider.name);

    // 1. Redirects.
    let hops = 0;
    let hop = redirectOnce(compiled, current);
    trace.hops.push(hop);
    while (hop.target !== null && hop.target !== current && hops < MAX_REDIRECTS) {
      current = hop.target;
      changed = true;
      hops++;
      hop = redirectOnce(compiled, current);
      trace.hops.push(hop);
    }
    if (hop.target !== null && hop.target !== current) trace.redirectLimit = true;

    // The fragment is set aside and put back unchanged.
    const hash = current.indexOf('#');
    trace.fragment = hash >= 0 ? current.slice(hash) : null;
    if (hash >= 0) current = current.slice(0, hash);

    const { applied, excepted } = matchProviders(compiled, current);
    trace.stage = { url: current, applied: applied.map((cp) => cp.provider.name), excepted };
    let text = current;
    let map = Array.from(text, (_, i) => i);

    // 2. Parameters from rules and referralMarketing of every applicable provider.
    const names = new Map();
    for (const cp of applied) {
      for (const list of ['rules', 'referralMarketing']) {
        for (const name of cp.provider[list]) {
          if (!names.has(name)) names.set(name, []);
          names.get(name).push({ provider: cp.provider.name, list });
        }
      }
    }
    for (const [name, sources] of names) {
      // The name is itself a pattern, so it is not escaped. Case-sensitive.
      const regex = `(?:&|[/?#&])(?:(?:${name})=([^&]*))`;
      const re = new RegExp(regex, 'g');
      const matches = [...text.matchAll(re)];
      if (matches.length === 0) continue;
      const entry = { pattern: name, ran: { regex, flags: 'g', on: text }, sources, matches: [] };
      for (const m of matches) {
        const key = m[0].replace(/^[&/?#]+/, '').split('=')[0];
        const value = m[1] ?? '';
        removed.push({ key, value });
        entry.matches.push({ key, value, text: m[0], positions: map.slice(m.index, m.index + m[0].length) });
      }
      ({ text, map } = removeMatches(text, map, matches));
      changed = true;
      trace.params.push(entry);
    }

    // 3. Raw rules.
    for (const cp of applied) {
      for (const raw of cp.rawRules) {
        const matches = [...text.matchAll(raw.regex)].filter((m) => m[0].length > 0);
        if (matches.length === 0) continue;
        trace.raw.push({
          provider: cp.provider.name,
          pattern: raw.pattern,
          ran: { regex: raw.pattern, flags: 'gi', on: text },
          matches: matches.map((m) => ({ text: m[0], positions: map.slice(m.index, m.index + m[0].length) })),
        });
        ({ text, map } = removeMatches(text, map, matches));
        changed = true;
      }
    }

    // 4. Tidy.
    const tidied = tidy(text);
    trace.tidy = { before: text, after: tidied };
    const output = tidied + (trace.fragment ?? '');
    return { input, output, changed, blocked: blocked.length > 0, removed, trace };
  }

  /**
   * Cleans one link. Like the app, any error (such as a parameter pattern
   * that doesn't compile) leaves the link unchanged.
   */
  function clean(compiled, input) {
    const trace = { hops: [], params: [], raw: [], tidy: null, stage: null, fragment: null, blockedBy: [], error: null };
    try {
      return cleanTraced(compiled, input, trace);
    } catch (e) {
      trace.error = e.message;
      return { input, output: input, changed: false, blocked: false, removed: [], trace };
    }
  }

  function queryKeys(url) {
    try {
      return new Set(new URL(url).searchParams.keys());
    } catch (_) {
      return new Set();
    }
  }

  /**
   * Checks a test case in the format of tests/link-clear-cases.json:
   * {url, strip?, keep?, clean?} or {url, redirect}. `redirect` is the first
   * hop's destination (null: none); `clean` is the exact cleaned link.
   * Returns {pass, failures, result}.
   */
  function checkCase(compiled, testCase) {
    const result = clean(compiled, testCase.url);
    const failures = [];
    if ('redirect' in testCase) {
      const first = result.trace.hops[0]?.target ?? null;
      if (first !== testCase.redirect) {
        failures.push(
          testCase.redirect === null
            ? `should not redirect, but goes to ${first}`
            : `should redirect to ${testCase.redirect}, but ${first === null ? 'does not redirect' : 'goes to ' + first}`,
        );
      }
    } else {
      const before = queryKeys(testCase.url);
      const after = queryKeys(result.output);
      for (const k of testCase.strip || []) {
        if (!before.has(k)) failures.push(`${k} is not in the link`);
        else if (after.has(k)) failures.push(`${k} should be removed`);
      }
      for (const k of testCase.keep || []) if (!after.has(k)) failures.push(`${k} should be kept`);
    }
    if ('clean' in testCase && result.output !== testCase.clean) {
      failures.push(`should clean to ${testCase.clean}, but gives ${result.output}`);
    }
    return { pass: failures.length === 0, failures, result };
  }

  /**
   * The providers that had a part in cleaning a link: one whose redirect was
   * tried, whose rule or raw rule removed something, or whose exception
   * applied. globalRules only when nothing more specific did. If nothing
   * acted at all, the providers the link is for.
   */
  function actingProviders(trace) {
    const GLOBAL = 'globalRules';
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
    const applied = trace.hops[0]?.applied || [];
    const sites = applied.filter((n) => n !== GLOBAL);
    return sites.length ? sites : applied;
  }

  return Object.freeze({
    MAX_REDIRECTS,
    RuleError,
    parseRuleText,
    readRuleSet,
    mergeRuleSets,
    validateRuleSet,
    explainRedirectRule,
    captureCount,
    compile,
    clean,
    checkCase,
    actingProviders,
    tidy,
  });
});
