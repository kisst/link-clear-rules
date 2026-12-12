/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
/*
 * Shared by the playground and the guide: how one cleaned link is shown (the
 * link with what was removed struck through, the cleaned link, and which
 * rule did what), share links, and loading the published rules.
 */
(function (root) {
  'use strict';

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const code = (s) => `<code>${esc(s)}</code>`;

  /** Text with marked ranges. spans: [{start, end, cls}]; a later span wins. */
  function mark(text, spans) {
    const owner = new Array(text.length).fill(-1);
    spans.forEach((s, i) => {
      for (let p = Math.max(0, s.start); p < Math.min(text.length, s.end); p++) owner[p] = i;
    });
    let html = '';
    for (let p = 0; p < text.length; ) {
      let q = p;
      while (q < text.length && owner[q] === owner[p]) q++;
      const piece = esc(text.slice(p, q));
      const s = spans[owner[p]];
      html += s ? `<${s.tag} class="${s.cls}">${piece}</${s.tag}>` : piece;
      p = q;
    }
    return html;
  }

  function spansFor(positions, tag, cls) {
    const spans = [];
    for (const p of positions) {
      const last = spans[spans.length - 1];
      if (last && last.end === p) last.end = p + 1;
      else spans.push({ start: p, end: p + 1, tag, cls });
    }
    return spans;
  }

  /** What rules and rawRules removed from the link (after redirects). */
  function removedSpans(trace) {
    const positions = [];
    for (const entry of trace.params) for (const m of entry.matches) positions.push(...m.positions);
    for (const entry of trace.raw) for (const m of entry.matches) positions.push(...m.positions);
    return spansFor(positions.sort((a, b) => a - b), 'del', 'gone');
  }

  /** The part of a redirect link that holds the destination. */
  function destinationSpans(attempt) {
    if (!attempt) return [];
    return attempt.groups
      .filter((g) => g.start !== null && g.end > g.start)
      .map((g) => ({ start: g.start, end: g.end, tag: 'mark', cls: 'dest' }));
  }

  const times = (n) => (n === 1 ? '' : n === 2 ? ' twice' : ` ${n} times`);

  function decodingOf(attempt) {
    if (attempt.kind === 'legacy') {
      const n = (attempt.layers || []).length - 1;
      return n > 0 ? `, percent-decoded${times(n)}` : '';
    }
    const types = (attempt.steps || []).map((s) => s.type);
    return types.length ? `, decoded with ${types.join(', then ')}` : '';
  }

  const LONG_PATTERN = 36; // a longer pattern gets a line of its own

  /**
   * A link that opens a pattern in regex101 as the app runs it: Java flavour,
   * the flags the app uses, and the link the pattern was applied to. Following
   * it sends the pattern and that link to regex101.com.
   */
  function regex101(ran, label) {
    const href =
      `https://regex101.com/?regex=${encodeURIComponent(ran.regex)}&testString=${encodeURIComponent(ran.on)}` +
      `&flags=${ran.flags}&flavor=java`;
    return `<a class="regex101" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="Opens this pattern and link on regex101.com">${label || 'regex101'}</a>`;
  }

  /** Where a rule is written: provider, the field it is in, the pattern or id, and a way to try it. */
  const source = (provider, field, text, ran) => `${esc(provider)} · ${field}: ${code(text)} ${regex101(ran)}`;

  /** One row per thing that happened: {what, source} as HTML. */
  function steps(trace) {
    const rows = [];
    for (const hop of trace.hops) {
      for (const a of hop.attempts) {
        rows.push({
          what: a.target !== null ? `Redirect followed${decodingOf(a)}` : `Redirect not followed: ${esc(a.reason || 'no usable link')}`,
          source: a.kind === 'rule' ? source(a.provider, 'redirectRules', a.id, a.ran) : source(a.provider, 'redirections', a.pattern, a.ran),
          failed: a.target === null,
          long: a.kind !== 'rule' && a.pattern.length > LONG_PATTERN,
        });
      }
    }
    for (const entry of trace.params) {
      const providers = [...new Set(entry.sources.map((s) => s.provider))].join(', ');
      const field = entry.sources.every((s) => s.list === 'referralMarketing') ? 'referralMarketing' : 'rules';
      for (const m of entry.matches) {
        rows.push({
          what: `Removed ${code(m.text.replace(/^[&?#]/, ''))}`,
          source: source(providers, field, entry.pattern, entry.ran),
          long: entry.pattern.length > LONG_PATTERN,
        });
      }
    }
    for (const entry of trace.raw) {
      for (const m of entry.matches) {
        rows.push({
          what: `Removed ${code(m.text)}`,
          source: source(entry.provider, 'rawRules', entry.pattern, entry.ran),
          long: entry.pattern.length > LONG_PATTERN,
        });
      }
    }
    if (trace.redirectLimit) rows.push({ what: 'Stopped after 5 redirects', source: '' });
    return rows;
  }

  function matching(trace) {
    const names = [];
    const skipped = new Map();
    const add = (list) => list.forEach((n) => names.includes(n) || names.push(n));
    for (const hop of trace.hops) {
      add(hop.applied);
      for (const e of hop.excepted) skipped.set(e.name, e.exception);
    }
    if (trace.stage) {
      add(trace.stage.applied);
      for (const e of trace.stage.excepted) skipped.set(e.name, e.exception);
    }
    return { names, skipped };
  }

  const line = (label, html, cls) => `<div class="row ${cls || ''}"><span class="label">${label}</span><span class="url">${html}</span></div>`;

  /**
   * One cleaned link, from engine.clean(): the link with removed text struck
   * through, the cleaned link, and what each rule did. `yours` lists the
   * visitor's own providers ({name, urlPattern}); for one that doesn't match
   * the link, the result says so, since that is the usual reason a new rule
   * seems to do nothing.
   */
  function renderResult(result, yours) {
    const t = result.trace;
    if (t.error) {
      return (
        `<article class="result">${line('Link', esc(result.input))}` +
        `<p class="problem">The app leaves this link unchanged, because a pattern in <code>rules</code> or <code>referralMarketing</code> of a matching provider is not a valid regular expression: ${esc(t.error)}</p></article>`
      );
    }
    const redirects = t.hops.filter((h) => h.target !== null && h.target !== h.url);
    const removed = removedSpans(t);
    const final = t.stage.url + (t.fragment ?? '');
    let html = '<article class="result">';

    redirects.forEach((hop, i) => {
      html += line(i === 0 ? 'Link' : 'Leads to', mark(hop.url, destinationSpans(hop.attempts.find((a) => a.target !== null))));
    });
    if (redirects.length === 0) html += line('Link', mark(final, removed));
    else if (removed.length) html += line('Leads to', mark(final, removed));

    html +=
      result.output === result.input
        ? `<div class="row"><span class="label">Cleaned</span><span class="unchanged">Unchanged</span></div>`
        : `<div class="row clean"><span class="label">Cleaned</span><span class="url">${esc(result.output)}</span>` +
          `<button type="button" class="copy" data-copy="${esc(result.output)}">Copy</button></div>`;

    if (result.blocked) {
      html += `<p class="problem">The app also warns about this link: ${esc(t.blockedBy.join(', '))} is listed as a tracking-only domain (<code>completeProvider</code>).</p>`;
    }

    const rows = steps(t);
    // Tidying after a removal needs no mention; on its own it is the only change.
    if (t.params.length === 0 && t.raw.length === 0 && t.tidy.before !== t.tidy.after) {
      rows.push({ what: `Tidied the separators: ${code(t.tidy.before)} became ${code(t.tidy.after)}`, source: '' });
    }
    if (rows.length) {
      html += '<ul class="steps">';
      for (const r of rows) {
        const cls = [r.failed ? 'failed' : '', r.long ? 'long' : ''].filter(Boolean).join(' ');
        html += `<li${cls ? ` class="${cls}"` : ''}><span class="what">${r.what}</span><span class="source">${r.source}</span></li>`;
      }
      html += '</ul>';
    }

    const { names, skipped } = matching(t);
    let note = names.length ? `Matching providers: ${esc(names.join(', '))}.` : 'No provider matches this link.';
    if (rows.length === 0 && names.length) note += ' None of their rules apply.';
    for (const [name, exception] of skipped) note += ` ${esc(name)} is skipped by its exception ${code(exception)}.`;
    const unmatched = (yours || []).filter((p) => !names.includes(p.name) && !skipped.has(p.name));
    if (unmatched.length > 3) {
      note += ` ${unmatched.length} of your providers do not match this link.`;
    } else {
      for (const p of unmatched) {
        const ran = { regex: p.urlPattern, flags: 'i', on: result.input };
        note += ` Your provider ${esc(p.name)} does not match this link: ${regex101(ran, 'try its urlPattern in regex101')}.`;
      }
    }
    return html + `<p class="matching">${note}</p></article>`;
  }

  /** A test case for tests/link-clear-cases.json that describes this result. */
  function testCaseFor(result) {
    const first = result.trace.hops[0];
    if (first && first.target !== null && first.target !== first.url) return { url: result.input, redirect: first.target };
    let before;
    let after;
    try {
      before = new URL(result.input);
      after = new URL(result.output);
    } catch (_) {
      return { url: result.input, clean: result.output };
    }
    const names = [...new Set(before.searchParams.keys())];
    const strip = names.filter((k) => !after.searchParams.has(k));
    const keep = names.filter((k) => after.searchParams.has(k));
    const samePage = before.origin + before.pathname === after.origin + after.pathname;
    // Parameter names when only parameters changed; otherwise the exact cleaned link.
    if (samePage && strip.length) return { url: result.input, strip, ...(keep.length ? { keep } : {}) };
    if (result.output === result.input && keep.length) return { url: result.input, keep };
    return { url: result.input, clean: result.output };
  }

  // -------------------------------------------------------------------------
  // Share links: the page's state, deflated, in the URL fragment.
  // -------------------------------------------------------------------------

  const b64url = (bytes) => {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const pipe = async (bytes, transform) =>
    new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());

  async function encodeState(state) {
    const bytes = new TextEncoder().encode(JSON.stringify(state));
    if (typeof CompressionStream === 'function') return 'z' + b64url(await pipe(bytes, new CompressionStream('deflate-raw')));
    return 'j' + b64url(bytes);
  }

  async function decodeState(text) {
    const bytes = unb64url(text.slice(1));
    if (text[0] === 'z') return JSON.parse(new TextDecoder().decode(await pipe(bytes, new DecompressionStream('deflate-raw'))));
    if (text[0] === 'j') return JSON.parse(new TextDecoder().decode(bytes));
    throw new Error('not a share link');
  }

  /** A link that opens the playground with these rules (text) and links (text). */
  async function playgroundLink(rules, links) {
    return './#s=' + (await encodeState({ v: 1, links, rules, defaults: true }));
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (_) {
        ok = false;
      }
      area.remove();
      return ok;
    }
  }

  /** Copies and says so on the button for a moment. */
  async function copyWithFeedback(button, text) {
    const label = button.dataset.label || button.textContent;
    button.dataset.label = label;
    button.textContent = (await copyText(text)) ? 'Copied' : 'Could not copy';
    clearTimeout(button._restore);
    button._restore = setTimeout(() => (button.textContent = label), 1400);
  }

  /** Makes every "Copy" button inside a container work. */
  function wireCopyButtons(container) {
    container.addEventListener('click', (e) => {
      const button = e.target.closest('button.copy[data-copy]');
      if (button) copyWithFeedback(button, button.dataset.copy);
    });
  }

  /** The rules published next to this page. */
  async function loadPublished(engine) {
    const response = await fetch('data.min.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error(`data.min.json: HTTP ${response.status}`);
    const json = await response.json();
    return { json, providers: engine.readRuleSet(json) };
  }

  root.LinkClearView = Object.freeze({
    esc,
    renderResult,
    testCaseFor,
    encodeState,
    decodeState,
    playgroundLink,
    copyWithFeedback,
    wireCopyButtons,
    loadPublished,
  });
})(this);
