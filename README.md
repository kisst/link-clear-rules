# Link Clear rules

URL-cleaning rules for the [Link Clear](https://github.com/kisst/link-clear)
Android app. This is a fork of the
[ClearURLs rules](https://gitlab.com/ClearURLs/rules), with the full upstream
history, kept in sync with upstream and extended with rules that upstream does
not (yet) have.

The format is unchanged: `data.min.json` follows the
[ClearURLs rules specification](https://docs.clearurls.xyz/latest/specs/rules/),
so anything that reads ClearURLs rules can read these.

## Download

Published to GitHub Pages by CI, only after validation passes:

| File | URL |
|------|-----|
| Rules | <https://kisst.github.io/link-clear-rules/data.min.json> |
| Rules (minified) | <https://kisst.github.io/link-clear-rules/data.minify.json> |
| SHA-256 hashes | `rules.min.hash`, `rules.minify.hash` at the same location |
| Source commit | <https://kisst.github.io/link-clear-rules/commit.txt> |

Link Clear bundles a copy of the minified build and, when the user taps "Update
rules now", downloads `data.minify.json` from the URL above.

The same site has a [playground](https://kisst.github.io/link-clear-rules/)
that shows what the app does with a link and which rule does it, for the
published rules and for rules you paste in, and the
[writing guide](https://kisst.github.io/link-clear-rules/guide.html) with test
cases you can try on the page. Both work in the browser; the links you enter
are not sent anywhere, unless you follow one of the "regex101" links, which
open a rule's pattern and its link on regex101.com.

## How this repo relates to ClearURLs

- **Upstream:** `gitlab.com/ClearURLs/rules`, branch `master`. Our default
  branch is `main`.
- **Syncing:** a weekly workflow (`upstream-sync.yml`) opens a PR from the
  `upstream-sync` branch, which holds upstream merged into `main`, when
  upstream has new commits. It reports whether the result passes validation;
  on a merge conflict it opens an issue instead. A maintainer reviews the PR
  and merges it with a merge commit (not a squash), so upstream history stays
  intact.
- **Our additions:** new providers are appended at the end of `data.min.json`,
  following upstream's contributing rules, so they can also be offered
  upstream. When upstream ships an equivalent provider, we drop ours in the
  sync PR.
- **Files changed from upstream:** this README, `CONTRIBUTING.md`,
  `docs/writing-rules.md`, the GitHub workflows, `.gitignore`, `package.json`
  and its lock file, `site/`, `build_tools/validateLinkClear.cjs`,
  `build_tools/buildSite.cjs`, `build_tools/docExamples.cjs`,
  `build_tools/siteExamples.cjs`, `build_tools/loadRedirectCompiler.cjs` (the
  site loader), the tests `tests/link-clear-cases.*`,
  `tests/engine.test.cjs`, `tests/docs-examples.test.cjs`,
  `tests/site-examples.test.cjs` and `tests/share-links.test.cjs`, and the
  browser tests in `e2e/`.
  Upstream's `CNAME`, GitHub Pages deploy workflow, funding and lockdown
  config were removed because they belong to upstream's own infrastructure.

Additions so far:

| Provider | Why | Upstream |
|----------|-----|----------|
| `temu.com` | Product links carry about a dozen tracking parameters | [ClearURLs/Rules#177](https://github.com/ClearURLs/Rules/issues/177) |
| `twitter`, `x` | `a`, added by "Copy link" | [PR 354](https://github.com/ClearURLs/Rules/pull/354) |
| `instagram` | `igsi`, `exln`, `stkn` share ids | [PR 321](https://github.com/ClearURLs/Rules/pull/321), [PR 350](https://github.com/ClearURLs/Rules/pull/350), [PR 332](https://github.com/ClearURLs/Rules/pull/332) |
| `instagram`, `vk.com` | Redirects only to http(s) targets, only on the real link wrappers | [MR 89](https://gitlab.com/ClearURLs/rules/-/merge_requests/89) |
| `youtube` | `is`, the mobile app's `si` | [PR 191](https://github.com/ClearURLs/Rules/pull/191) |
| `threads` (new) | `xmt` on threads.com and threads.net | [PR 179](https://github.com/ClearURLs/Rules/pull/179) |
| `tiktok.com` | `is_from_webapp`, `sender_device` | [PR 199](https://github.com/ClearURLs/Rules/pull/199) |
| `bilibili.com`, `live.bilibili.com` | `trackid`, `spmid`, `from_spmid`, `launch_id` | [PR 337](https://github.com/ClearURLs/Rules/pull/337), [PR 127](https://github.com/ClearURLs/Rules/pull/127), [MR 72](https://gitlab.com/ClearURLs/rules/-/merge_requests/72) |
| `ebay` | `_skw`, `itmmeta`, `itmprp` | [issue 310](https://gitlab.com/ClearURLs/rules/-/issues/310) |
| `aliexpress` | Share and recommendation ids (`sku_id` kept) | [issue 326](https://gitlab.com/ClearURLs/rules/-/issues/326), [PR 317](https://github.com/ClearURLs/Rules/pull/317) |
| `github.com` | `notification_referrer_id` | [issue 114](https://github.com/ClearURLs/Rules/issues/114) |
| `LinkedIn` | `isSelfProfile` | [issue 348](https://github.com/ClearURLs/Rules/issues/348) |
| `steampowered` | `curator_clanid` | [issue 349](https://github.com/ClearURLs/Rules/issues/349) |
| `airbnb` | Also airbnb.fr | [MR 75](https://gitlab.com/ClearURLs/rules/-/merge_requests/75) |
| `globalRules` | Ad-click and email ids: `ttclid`, `li_fat_id`, `[gw]braid`, HubSpot, Klaviyo, Segment and others | [MR 90](https://gitlab.com/ClearURLs/rules/-/merge_requests/90) |
| `globalRules` | Eloqua `elq*` | [MR 1](https://gitlab.com/ClearURLs/rules/-/merge_requests/1) |
| `globalRules` | beehiiv `_bhlid` | [PR 190](https://github.com/ClearURLs/Rules/pull/190) |
| `globalRules` | `ysclid`, `pk_cid` | [issue 350](https://gitlab.com/ClearURLs/rules/-/issues/350) |
| `globalRules` | Piano `pnespid` | [issue 112](https://github.com/ClearURLs/Rules/issues/112) |
| `globalRules` | Greenhouse `gh_src` | [issue 345](https://gitlab.com/ClearURLs/rules/-/issues/345) |
| `bing.com/ck/a` (new) | Bing's click tracking; the destination is base64 in `u` (`redirectRules`) | [issue 256](https://github.com/ClearURLs/Rules/issues/256) |
| `safelinks.protection.outlook.com` (new) | Outlook Safe Links wrapper (`redirectRules`) | |

## Writing rules

See [docs/writing-rules.md](docs/writing-rules.md) (also on the
[site](https://kisst.github.io/link-clear-rules/guide.html), where the test
cases can be tried) for how to decide what to remove, how to write the
patterns, worked examples and how to test a rule. Try a rule in the
[playground](https://kisst.github.io/link-clear-rules/) before opening a PR.

## Validation

`build_tools/validateLinkClear.cjs` runs on every push and PR, alongside
upstream's own tests. It requires:

- a `providers` object with 50 to 5000 providers (the same band the app
  enforces on downloads);
- the long-standing providers `globalRules`, `google` and `amazon`, plus
  `temu.com`;
- every `urlPattern`, `rules`, `rawRules`, `referralMarketing`, `exceptions`
  and `redirections` entry to compile as a regular expression.

`tests/link-clear-cases.test.cjs` then checks every example URL in
`tests/link-clear-cases.json`: the parameters each rule must remove and keep,
and the redirect targets. `tests/docs-examples.test.cjs` does the same for
every test case in the writing guide. Both clean links with
`site/assets/engine.js`, the app's cleaning algorithm in JavaScript (the
playground's too), with redirects resolved by the ClearURLs add-on's vendored
code.

Run it locally with Node 20 (for example in Docker):

```bash
node build_tools/validateLinkClear.cjs data.min.json
node --test tests/*.test.cjs
```

To build the site into `public/` and test it in Chromium, Firefox and WebKit
(CI does this in its `browsers` job):

```bash
npm ci
mkdir -p public && cp data.min.json public/
node build_tools/buildSite.cjs public
npx playwright install --with-deps
node --test e2e/site.e2e.mjs
```

## License and credits

The rules are © Kevin Röbert and the ClearURLs contributors, plus the
contributors to this fork, and licensed under the
[GNU LGPL-3.0](LICENSE), the same as upstream.
