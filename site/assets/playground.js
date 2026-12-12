/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
/*
 * The playground: links and (optionally) rules in, and for each link what the
 * app does with it and which rule does it. What is on the page is also in the
 * address bar (#s=...), so copying the address shares it.
 */
(function () {
  'use strict';
  const engine = window.LinkClearEngine;
  const view = window.LinkClearView;
  const $ = (id) => document.getElementById(id);
  const el = {
    links: $('links'),
    rules: $('rules'),
    status: $('rules-status'),
    defaults: $('defaults'),
    defaultsLabel: $('defaults-label'),
    load: $('load'),
    results: $('results'),
    share: $('share'),
    copyCases: $('copy-cases'),
  };

  const SAMPLE_LINKS = [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&feature=share&si=AbCdEf&t=42',
    'https://www.amazon.com/dp/B08N5WRWNW/ref=sr_1_1?keywords=x&qid=123&sr=8-1',
    'https://l.instagram.com/?u=https%3A%2F%2Fexample.com%2Fp%3Futm_source%3Dig%26id%3D7&e=AT0abc',
  ].join('\n');
  const TEMPLATE = 'new';
  const TEMPLATE_RULES = `{
  "providers": {
    "example.org": {
      "urlPattern": "^https?:\\\\/\\\\/(?:[a-z0-9-]+\\\\.)*?example\\\\.org",
      "rules": ["session_tag"]
    }
  }
}
`;
  const TEMPLATE_LINKS = ['https://www.example.org/a?session_tag=1&utm_source=nl&id=2'];
  const MAX_LINKS = 200;
  const MAX_SHARE = 30000; // characters; longer addresses get cut by chat apps and some browsers

  let published = null; // {json, providers}: the rules published next to this page
  let publishedError = null;
  let tests = {}; // provider name -> the test links that exercise it (examples.json)
  let results = [];
  let rulesEdited = false; // the visitor changed the rules since the page last filled them in
  let linksEdited = false;
  let shareable = true;
  let syncing = 0;
  let loadListFor = null; // the matching providers the "Load a rule" list was last built for

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const debounce = (fn, ms) => {
    let timer;
    return () => {
      clearTimeout(timer);
      timer = setTimeout(fn, ms);
    };
  };

  // ---------------------------------------------------------------------------
  // Rules
  // ---------------------------------------------------------------------------

  /** The visitor's rules if the app would accept them, and what to say about them. */
  function ownRules() {
    if (!el.rules.value.trim()) {
      // An empty editor must not look like "no rules": say what cleans the links.
      const status = el.defaults.checked
        ? 'No rules of your own: the links are cleaned with Link Clear rules only. To see or change one of them, load it above.'
        : 'No rules are applied. Write some here, or apply Link Clear rules.';
      return { providers: null, status };
    }
    let providers;
    try {
      providers = engine.parseRuleText(el.rules.value);
    } catch (e) {
      const at = e.location;
      return {
        providers: null,
        status:
          `<span class="bad">${view.esc(e.message)}.</span>` +
          (at ? ` <button type="button" class="quiet" data-line="${at.line}" data-column="${at.column}">Show where</button>` : '') +
          '<br>Your rules are not applied until this is fixed.',
      };
    }
    const problems = engine.validateRuleSet(providers);
    if (problems.length) {
      return {
        providers: null,
        status:
          'The app would not save these rules, so they are not applied:' +
          `<ul>${problems.map((p) => `<li class="bad">${view.esc(p.message)}</li>`).join('')}</ul>`,
      };
    }
    return { providers, status: `${plural(providers.length, 'provider')} applied.` };
  }

  function showInRules(line, column) {
    const lines = el.rules.value.split('\n');
    let start = 0;
    for (let i = 0; i < line - 1 && i < lines.length; i++) start += lines[i].length + 1;
    start += Math.max(0, column - 1);
    el.rules.focus();
    el.rules.setSelectionRange(start, Math.min(el.rules.value.length, start + 1));
  }

  /** A box as tall as its lines (long lines scroll sideways), within limits. */
  function fit(textarea, least, most) {
    textarea.rows = Math.max(least, Math.min(most, textarea.value.split('\n').length + 1));
  }

  // ---------------------------------------------------------------------------
  // Result
  // ---------------------------------------------------------------------------

  function update() {
    fit(el.links, 3, 12);
    fit(el.rules, 3, 30);
    const own = ownRules();
    el.status.innerHTML = own.status;
    if (!published && !publishedError) return; // still loading
    const sets = [];
    if (el.defaults.checked && published) sets.push(published.providers);
    if (own.providers) sets.push(own.providers);
    const compiled = engine.compile(engine.mergeRuleSets(sets));
    const links = el.links.value
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    results = links.slice(0, MAX_LINKS).map((link) => engine.clean(compiled, link));
    const yours = (own.providers || []).map((p) => ({ name: p.name, urlPattern: p.urlPattern }));
    let html = results.map((result) => view.renderResult(result, yours)).join('');
    if (links.length === 0) html = '<p class="hint">Paste a link to see what Link Clear does with it.</p>';
    if (links.length > MAX_LINKS) html += `<p class="hint">Only the first ${MAX_LINKS} links are shown.</p>`;
    el.results.innerHTML = html;
    el.copyCases.hidden = results.length === 0;
    if (published) fillLoadList();
  }

  // ---------------------------------------------------------------------------
  // The address bar holds what is on the page
  // ---------------------------------------------------------------------------

  const untouched = () => el.links.value === SAMPLE_LINKS && !el.rules.value.trim() && el.defaults.checked;
  const plainAddress = () => location.pathname + location.search;

  async function syncAddress() {
    const turn = ++syncing;
    if (untouched()) {
      shareable = true;
      if (location.hash) history.replaceState(null, '', plainAddress());
      return;
    }
    const encoded = await view.encodeState({ v: 1, links: el.links.value, rules: el.rules.value, defaults: el.defaults.checked });
    if (turn !== syncing) return; // a newer edit is on its way
    shareable = encoded.length <= MAX_SHARE;
    history.replaceState(null, '', shareable ? '#s=' + encoded : plainAddress());
  }

  function fill(state) {
    el.links.value = typeof state.links === 'string' ? state.links : '';
    el.rules.value = typeof state.rules === 'string' ? state.rules : '';
    el.defaults.checked = state.defaults !== false;
    rulesEdited = false;
    linksEdited = false;
  }

  /** Reads the address: 'state' if it held a shared playground, a provider name to load, or null. */
  async function readAddress() {
    const shared = /^#s=(.+)$/.exec(location.hash);
    if (shared) {
      try {
        fill(await view.decodeState(shared[1]));
        return { kind: 'state' };
      } catch (_) {
        return { kind: 'damaged' };
      }
    }
    const named = /^#load=(.+)$/.exec(location.hash);
    return named ? { kind: 'load', name: decodeURIComponent(named[1]) } : { kind: 'none' };
  }

  // ---------------------------------------------------------------------------
  // Loading a published rule, with its test links
  // ---------------------------------------------------------------------------

  /** The published providers that match the links on the page, site providers first. */
  function matchingProviders() {
    const names = [];
    for (const result of results) {
      const t = result.trace;
      for (const name of [...t.hops.flatMap((hop) => hop.applied), ...(t.stage ? t.stage.applied : [])]) {
        if (name in published.json.providers && !names.includes(name)) names.push(name);
      }
    }
    return [...names.filter((n) => n !== 'globalRules'), ...names.filter((n) => n === 'globalRules')].slice(0, 12);
  }

  /** The "Load a rule" list: the rules behind the current results first, then all of them. */
  function fillLoadList() {
    const matching = matchingProviders();
    if (loadListFor === matching.join('\n')) return;
    loadListFor = matching.join('\n');
    const byName = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });
    const names = published.providers.map((p) => p.name).sort(byName);
    const option = (name) => `<option value="${view.esc(name)}">${view.esc(name)}</option>`;
    const tested = names.filter((n) => tests[n]);
    const others = names.filter((n) => !tests[n]);
    el.load.innerHTML =
      '<option value="">Load a rule…</option>' +
      `<option value="${TEMPLATE}">A new provider (template)</option>` +
      (matching.length ? `<optgroup label="Link Clear rules that match your links">${matching.map(option).join('')}</optgroup>` : '') +
      (tested.length ? `<optgroup label="Link Clear rules with test links">${tested.map(option).join('')}</optgroup>` : '') +
      `<optgroup label="${tested.length ? 'Other Link Clear rules' : 'Link Clear rules'}">${others.map(option).join('')}</optgroup>`;
  }

  function load(name) {
    const isTemplate = name === TEMPLATE;
    if (!isTemplate && !(published && name in published.json.providers)) return;
    if (rulesEdited && el.rules.value.trim() && !confirm('Replace the rules you have written?')) return;
    el.rules.value = isTemplate ? TEMPLATE_RULES : JSON.stringify({ providers: { [name]: published.json.providers[name] } }, null, 2) + '\n';
    rulesEdited = false;
    const links = isTemplate ? TEMPLATE_LINKS : tests[name] || [];
    if (links.length && !linksEdited) {
      el.links.value = links.join('\n');
    } else if (links.length) {
      // Keep the visitor's links and add the ones they don't have yet.
      const have = new Set(el.links.value.split('\n').map((l) => l.trim()));
      const missing = links.filter((l) => !have.has(l));
      if (missing.length) el.links.value = el.links.value.replace(/\s*$/, '\n') + missing.join('\n');
    }
    update();
    syncAddress();
  }

  // ---------------------------------------------------------------------------
  // Wiring
  // ---------------------------------------------------------------------------

  const edited = debounce(() => {
    update();
    syncAddress();
  }, 150);
  el.links.addEventListener('input', () => {
    linksEdited = true;
    edited();
  });
  el.rules.addEventListener('input', () => {
    rulesEdited = true;
    edited();
  });
  el.defaults.addEventListener('change', () => {
    update();
    syncAddress();
  });
  el.load.addEventListener('change', () => {
    const name = el.load.value;
    el.load.value = '';
    if (name) load(name);
  });
  el.status.addEventListener('click', (e) => {
    const button = e.target.closest('button[data-line]');
    if (button) showInRules(Number(button.dataset.line), Number(button.dataset.column));
  });
  el.share.addEventListener('click', async () => {
    await syncAddress();
    if (shareable) {
      view.copyWithFeedback(el.share, location.href);
    } else {
      el.share.textContent = 'Too long to share as a link';
      setTimeout(() => (el.share.textContent = 'Copy share link'), 2500);
    }
  });
  el.copyCases.addEventListener('click', () => {
    view.copyWithFeedback(el.copyCases, JSON.stringify(results.map(view.testCaseFor), null, 2));
  });
  view.wireCopyButtons(el.results);
  window.addEventListener('hashchange', async () => {
    const address = await readAddress();
    if (address.kind === 'load') load(address.name);
    else if (address.kind === 'state') update();
  });

  async function start() {
    const address = await readAddress();
    if (address.kind !== 'state') el.links.value = SAMPLE_LINKS;
    try {
      published = await view.loadPublished(engine);
      el.defaultsLabel.textContent = `Apply Link Clear rules (${plural(published.providers.length, 'provider')})`;
    } catch (e) {
      publishedError = e;
      el.defaults.checked = false;
      el.defaults.disabled = true;
      el.defaultsLabel.textContent = `Link Clear rules could not be loaded (${e.message}), so only your rules apply.`;
    }
    try {
      const response = await fetch('examples.json', { cache: 'no-cache' });
      if (response.ok) tests = await response.json();
    } catch (_) {
      // Without the list, rules still load; they just bring no test links.
    }
    update();
    if (address.kind === 'load') load(address.name);
    if (address.kind === 'damaged') {
      el.results.insertAdjacentHTML('afterbegin', '<p class="problem" style="padding-left:0">That share link is damaged, so the page shows its usual examples.</p>');
    }
  }

  start();
})();
