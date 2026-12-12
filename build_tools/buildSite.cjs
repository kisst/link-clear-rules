/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
/*
 * Builds the GitHub Pages site into <out> (CI: public/, next to the rules):
 *
 * - index.html, the playground, and the files in site/assets/;
 * - assets/redirect.js, the add-on's vendored redirect code, checksum-
 *   verified (see loadRedirectCompiler.cjs);
 * - guide.html, docs/writing-rules.md with its test cases made tryable;
 * - examples.json, the test links of each provider (see siteExamples.cjs).
 *
 * The rules files themselves (data.min.json, hashes, commit.txt) are written
 * by the publish workflow. Usage: node build_tools/buildSite.cjs public
 */
const { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { Marked } = require('marked');
const { redirectBrowserScript } = require('./loadRedirectCompiler.cjs');
const { jsonBlocks } = require('./docExamples.cjs');
const { buildExamples } = require('./siteExamples.cjs');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const GUIDE = path.join(ROOT, 'docs', 'writing-rules.md');
const SITE_URL = 'https://kisst.github.io/link-clear-rules/';
const APP_URL = 'https://f-droid.org/packages/app.linkclear/';
const REPO_URL = 'https://github.com/kisst/link-clear-rules';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function header(current) {
  const page = (href, label, key) => `<a href="${href}"${key === current ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<header class="site-header"><div class="wrap">
  <a class="brand" href="./"><img src="assets/icon.svg" alt="" width="28" height="28">Link Clear rules</a>
  <nav aria-label="Site">
    ${page('./', 'Playground', 'playground')}
    ${page('guide.html', 'Writing rules', 'guide')}
    <span class="elsewhere"><a href="${APP_URL}">App on F-Droid</a><a href="${REPO_URL}">Rules on GitHub</a></span>
  </nav>
</div></header>`;
}

const FOOTER = `<footer class="site-footer"><div class="wrap">
  <p><a href="${APP_URL}">Link Clear on F-Droid</a> · <a href="${REPO_URL}">Rules on GitHub</a></p>
  <p>Rule files: <a href="data.min.json">data.min.json</a> (<a href="rules.min.hash">sha256</a>),
    <a href="data.minify.json">data.minify.json</a> (<a href="rules.minify.hash">sha256</a>),
    <a href="commit.txt">source commit</a>.</p>
  <p>These pages work in your browser. The links and rules you enter are not sent anywhere, unless you follow a
    regex101 link: that opens the pattern and its link on regex101.com.</p>
  <p>Link Clear rules are a fork of the <a href="https://gitlab.com/ClearURLs/rules">ClearURLs rules</a>, licensed LGPL-3.0.</p>
</div></footer>`;

const fillChrome = (html) => html.replace(/\{\{header:(\w+)\}\}/g, (_, page) => header(page)).replace('{{footer}}', () => FOOTER);

/** GitHub's heading anchors: lower case, punctuation dropped, spaces to dashes. */
const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/ /g, '-');

/** JSON with its keys marked, so the field names stand out from the patterns. */
function markKeys(text) {
  let html = '';
  let last = 0;
  for (const m of text.matchAll(/("(?:[^"\\\n]|\\.)*")(\s*:)/g)) {
    html += esc(text.slice(last, m.index)) + `<span class="key">${esc(m[1])}</span>${m[2]}`;
    last = m.index + m[0].length;
  }
  return html + esc(text.slice(last));
}

const dataAttr = (name, value) => ` data-${name}="${esc(JSON.stringify(value))}"`;

function renderGuide(markdown) {
  const blocks = jsonBlocks(markdown);
  const headings = [];
  // (The paragraph that points GitHub readers to the site is left out of the site.)
  let jsonIndex = 0;
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth, text }) {
        const inner = this.parser.parseInline(tokens);
        const id = slug(text.replace(/`/g, ''));
        if (depth === 2 || depth === 3) headings.push({ depth, id, html: inner });
        return `<h${depth} id="${id}">${inner}</h${depth}>\n`;
      },
      code({ text, lang }) {
        const language = (lang || '').split(/\s/)[0];
        let html = `<pre><code>${language === 'json' ? markKeys(text) : esc(text)}</code></pre>\n`;
        if (language !== 'json') return html;
        const block = blocks[jsonIndex++];
        if (!block || block.text.trim() !== text.trim()) throw new Error(`JSON block ${jsonIndex} of the guide was not found by docExamples`);
        const example = block.example;
        if (example?.kind === 'cases') {
          // One tryable field per test case; guide.js fills these in.
          const rules = example.rules ? dataAttr('rules', example.rules) : '';
          for (const c of example.cases) html += `<div class="try"${dataAttr('case', c)}${rules}></div>\n`;
        } else if (example?.kind === 'rules') {
          const links = blocks
            .filter((b) => b.example?.kind === 'cases' && b.example.rules === example.rules)
            .flatMap((b) => b.example.cases.map((c) => c.url));
          const names = Object.keys(example.rules.providers);
          html +=
            `<p class="open-in"><a href="./"${dataAttr('rules', example.rules)}${links.length ? dataAttr('links', links) : ''}>` +
            `Open ${names.length === 1 ? 'this provider' : 'these providers'} in the playground</a></p>\n`;
        }
        return html;
      },
    },
  });
  // Links to this site stay inside the build, so they work locally and on a fork.
  const forSite = markdown
    .replace(/<!-- not on the site -->[\s\S]*?<!-- \/not on the site -->\n?/g, '')
    .replace('<!-- contents -->', '<div class="contents">\n')
    .replace('<!-- /contents -->', '\n</div>');
  const content = marked.parse(forSite).split(`href="${SITE_URL}"`).join('href="./"').split(SITE_URL).join('');
  if (jsonIndex !== blocks.length) throw new Error(`Rendered ${jsonIndex} JSON blocks of the guide, found ${blocks.length}`);
  const toc =
    '<ol>' +
    headings.map((h) => `<li${h.depth === 3 ? ' class="sub"' : ''}><a href="#${h.id}">${h.html.replace(/<\/?a[^>]*>/g, '')}</a></li>`).join('') +
    '</ol>';
  return { content, toc };
}

function build(out) {
  mkdirSync(out, { recursive: true });
  for (const entry of readdirSync(SITE, { withFileTypes: true })) {
    const from = path.join(SITE, entry.name);
    if (entry.isDirectory()) cpSync(from, path.join(out, entry.name), { recursive: true });
    else if (entry.name.endsWith('.template.html')) continue;
    else if (entry.name.endsWith('.html')) writeFileSync(path.join(out, entry.name), fillChrome(readFileSync(from, 'utf8')));
    else cpSync(from, path.join(out, entry.name));
  }
  writeFileSync(path.join(out, 'assets', 'redirect.js'), redirectBrowserScript());
  writeFileSync(path.join(out, 'examples.json'), JSON.stringify(buildExamples()));

  const { content, toc } = renderGuide(readFileSync(GUIDE, 'utf8'));
  const template = readFileSync(path.join(SITE, 'guide.template.html'), 'utf8');
  writeFileSync(
    path.join(out, 'guide.html'),
    fillChrome(template).replace('{{toc}}', () => toc).replace('{{content}}', () => content),
  );
  console.log(`Site built in ${out}`);
}

if (require.main === module) {
  const [, , out, ...extra] = process.argv;
  if (!out || extra.length) throw new Error('Usage: node build_tools/buildSite.cjs <out-dir>');
  build(path.resolve(out));
}

module.exports = { build };
