/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
/*
 * Makes the guide's test cases something you can try: under each one, the
 * link in a field you can change and what the app does with it, worked out in
 * the browser with the published rules (plus the providers block above the
 * case, if it has one). The build marks the places; see buildSite.cjs.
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
    const show = () => {
      const link = input.value.trim();
      result.innerHTML = link ? view.renderResult(engine.clean(compiled, link)) : '';
      view.playgroundLink(rulesText(rules), link).then((href) => (open.href = href));
    };
    input.value = JSON.parse(box.dataset.case).url;
    input.addEventListener('input', show);
    show();
  });

  view.wireCopyButtons(document.querySelector('.prose'));
})();
