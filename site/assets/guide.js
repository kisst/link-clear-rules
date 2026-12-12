/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
/*
 * Makes the guide's test cases something you can try: under each one, the
 * link in a field you can change and what the app does with it, worked out in
 * the browser with the published rules (plus the providers block above the
 * case, if it has one). The build marks the places; see buildSite.cjs.
 *
 * "Open in the playground" takes the link there together with the rule the
 * example is about: the providers that act on the link.
 */
(async function () {
  'use strict';
  const engine = window.LinkClearEngine;
  const view = window.LinkClearView;
  const rulesText = (rules) => (rules ? JSON.stringify(rules, null, 2) + '\n' : '');

  // "Open this provider in the playground" under a providers block.
  for (const a of document.querySelectorAll('a[data-rules]')) {
    const links = a.dataset.links ? JSON.parse(a.dataset.links) : [];
    a.href = await view.playgroundLink(rulesText(JSON.parse(a.dataset.rules)), links.join('\n'));
  }

  const boxes = [...document.querySelectorAll('.try[data-case]')];
  if (boxes.length === 0) return;

  let published;
  try {
    published = await view.loadPublished(engine);
  } catch (e) {
    for (const box of boxes) box.innerHTML = `<p class="problem">The rules could not be loaded (${view.esc(e.message)}), so this example can't run.</p>`;
    return;
  }

  const compiledBy = new Map();
  function compiledWith(rules) {
    const key = rules ? JSON.stringify(rules) : '';
    if (!compiledBy.has(key)) {
      const sets = [published.providers];
      if (rules) sets.push(engine.readRuleSet(rules));
      compiledBy.set(key, engine.compile(engine.mergeRuleSets(sets)));
    }
    return compiledBy.get(key);
  }

  /**
   * The rules to show in the playground for a result: the providers that had
   * a part in it, as published or as the example's own block defines them.
   */
  function rulesBehind(result, exampleRules) {
    const providers = {};
    for (const name of engine.actingProviders(result.trace)) {
      const provider = exampleRules?.providers[name] ?? published.json.providers[name];
      if (provider) providers[name] = provider;
    }
    for (const [name, provider] of Object.entries(exampleRules?.providers ?? {})) providers[name] ??= provider;
    return Object.keys(providers).length ? { providers } : null;
  }

  boxes.forEach((box, i) => {
    const rules = box.dataset.rules ? JSON.parse(box.dataset.rules) : null;
    const compiled = compiledWith(rules);
    const id = `try-${i + 1}`;
    box.innerHTML =
      `<div class="try-head"><label for="${id}">Try it</label><a href="./">Open in the playground</a></div>` +
      `<input type="text" id="${id}" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off">` +
      '<div class="try-result"></div>';
    const input = box.querySelector('input');
    const result = box.querySelector('.try-result');
    const open = box.querySelector('a');
    let turn = 0;
    const show = () => {
      const link = input.value.trim();
      const cleaned = link ? engine.clean(compiled, link) : null;
      result.innerHTML = cleaned ? view.renderResult(cleaned) : '';
      const mine = ++turn;
      view.playgroundLink(rulesText(cleaned ? rulesBehind(cleaned, rules) : rules), link).then((href) => {
        if (mine === turn) open.href = href; // an older answer must not overwrite a newer one
      });
    };
    input.value = JSON.parse(box.dataset.case).url;
    input.addEventListener('input', show);
    show();
  });

  view.wireCopyButtons(document.querySelector('.prose'));
})();
