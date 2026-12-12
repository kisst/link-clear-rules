# Writing rules

This guide shows how to add or change rules in `data.min.json`, with worked
examples taken from rules that are in the file today. It covers what the
[ClearURLs rules specification](https://docs.clearurls.xyz/latest/specs/rules/)
leaves out: how to decide whether a parameter is safe to remove, how to write
the patterns, how the Link Clear app applies them, and how to test a rule
before you open a PR.

The same format is used for extensions in the Link Clear app, so this guide
also applies if you keep your own rules there.

<!-- not on the site -->
On the [rules site](https://kisst.github.io/link-clear-rules/guide.html) you
can try every test case in this guide on the page, and the
[playground](https://kisst.github.io/link-clear-rules/) shows what the app
does with your own links and rules.
<!-- /not on the site -->

<!-- contents -->

- [How rules are applied](#how-rules-are-applied)
- [Tracking or functional](#tracking-or-functional)
- [Anatomy of a provider](#anatomy-of-a-provider)
- [Writing patterns](#writing-patterns)
- [Examples](#examples)
- [Pitfalls](#pitfalls)
- [Testing](#testing)
- [Submitting](#submitting)

<!-- /contents -->

## How rules are applied

The file is one JSON object, `providers`, whose keys are provider names. When
the app cleans a URL:

1. **Pick providers.** Every provider whose `urlPattern` matches the URL, and
   none of whose `exceptions` match, applies. `globalRules` matches every URL,
   so it always applies together with any site provider.
2. **Follow redirects.** If one of those providers has a `redirectRules`
   entry or a `redirections` pattern that matches and yields a valid
   destination, the URL is replaced by that destination and step 1 starts
   again on the new URL. At most 5 hops. A destination is only ever an
   http(s) URL with a host; anything else is ignored and the next rule is
   tried.
3. **Strip parameters.** Every name pattern in `rules` and
   `referralMarketing` of the applicable providers is removed, as
   `name=value`, from the URL. The `#fragment` is set aside first and put back
   unchanged.
4. **Apply `rawRules`.** Each is a pattern deleted from the URL (fragment
   still set aside).
5. **Tidy up** leftover `?&`, `&&` and trailing `?` or `&`.

For example, with the rules in this repo:

```text
https://l.instagram.com/?u=https%3A%2F%2Fexample.com%2Fp%3Futm_source%3Dig%26id%3D7&e=AT0
  2. instagram redirection  -> https://example.com/p?utm_source=ig&id=7
  3. globalRules utm(...)   -> https://example.com/p?id=7
```

## Tracking or functional

A rule that removes a parameter the page needs breaks the link for everyone,
and the user often can't tell why. Before adding a parameter, check all of
these:

1. **Open the URL with and without it**, logged out and in a private window.
   The page must show the same content: same product, same variant, same
   timestamp, same search results, same language.
2. **Look at the value.** Opaque per-share ids, hashes, session ids and
   campaign names are tracking. Ids of things on the page (product, variant,
   category, page number, sort order) are not.
3. **Check it isn't a signature or token.** Expiring signed values (`ex`,
   `is`, `hm` on Discord's CDN, Google News' `gaa_*`) look like tracking but
   are what grants access. Remove them and the link stops working.
4. **Keep it to one site unless the name is unique.** A name belongs in
   `globalRules` only if no site would reasonably use it for anything else.

Real decisions from this repo's history:

| Parameter | Decision | Why |
|-----------|----------|-----|
| X/Twitter `a`, Instagram `igsi`, YouTube `is` | Removed | Per-share ids; the page is identical without them |
| eBay `_skw` | Removed | The search terms you used, carried onto the item page |
| eBay `_sacat`, `epid` | Kept | Select the category and the product |
| AliExpress `sku_id` | Kept | Selects the product variant |
| YouTube `t` | Kept | The timestamp the link points to |
| Discord CDN `ex`, `is`, `hm` | Kept | Signed, expiring access parameters |
| `ttclid`, `gbraid`, `_bhlid` | Removed everywhere | Names used by exactly one ad or newsletter platform |
| `ref`, `rf`, `source` everywhere | Rejected | Common words that many sites use for real data (git branches, payment references) |

## Anatomy of a provider

This is the Threads provider in full:

```json
"threads": {
    "urlPattern": "^https?:\\/\\/(?:[a-z0-9-]+\\.)*?threads\\.(?:com|net)",
    "completeProvider": false,
    "rules": [
        "xmt"
    ],
    "referralMarketing": [],
    "rawRules": [],
    "exceptions": [],
    "redirections": [],
    "forceRedirection": false
}
```

| Field | What it holds | In the Link Clear app |
|-------|---------------|-----------------------|
| `urlPattern` | Pattern for the URLs this provider applies to. **Required.** | Searched anywhere in the URL, case-insensitive. Anchor it with `^`. |
| `rules` | Patterns for **parameter names** to remove | Matched case-sensitively, against the whole name |
| `referralMarketing` | Parameter names for affiliate or referral codes | Always removed, exactly like `rules` (the browser add-on lets users keep them) |
| `rawRules` | Patterns deleted from the URL as-is | Case-insensitive. Never sees the `#fragment`. |
| `exceptions` | Patterns for URLs where this provider must not apply | Searched anywhere, case-insensitive |
| `redirections` | Patterns whose first capture group is the real destination | Group 1 is percent-decoded until it stops changing; up to 5 hops |
| `redirectRules` | Declared redirects: a pattern, decoding steps and a template | Tried before `redirections`; see [example 7](#7-an-encoded-destination) |
| `completeProvider` | `true` for domains that only exist to track (ad servers) | The link is flagged with a warning, not blocked; it is still cleaned |
| `forceRedirection` | Browser add-on only | Ignored |

In this repo, write every field, as upstream does, so providers look alike. In
an app extension only `urlPattern` is required; leave out what you don't use.

## Writing patterns

Patterns are regular expressions stored inside JSON strings.

**Escape twice.** JSON turns `\\` into `\`, so a regex `\.` is written
`\\.` in the file, and `\/` is written `\\/`:

| You mean (regex) | You write (JSON) |
|------------------|------------------|
| `threads\.com` | `"threads\\.com"` |
| `^https?:\/\/` | `"^https?:\\/\\/"` |
| `[^&]*` | `"[^&]*"` |

**Use the standard host prefix.** Every site provider starts with:

```text
^https?:\\/\\/(?:[a-z0-9-]+\\.)*?example\\.com
```

That matches `http` and `https`, the bare domain and any subdomain
(`www.`, `m.`, `shop.eu.`). It does not match `notexample.com`, because the
subdomain part must end in a dot.

**More than one domain or country:**

```text
threads\\.(?:com|net)               two fixed domains
ebay(?:\\.[a-z]{2,}){1,}             ebay.com, ebay.de, ebay.co.uk, ...
```

**Name patterns match the whole parameter name.** The app removes
`(?:&|[/?#&])(?:<your pattern>)=([^&]*)`. So `s` removes `s=20` but not
`ss=1`, and you never need `^` or `$` in a name. Wrap alternatives in a group
if you build them yourself: `elq(?:TrackId|CampaignId|aid)`.

**Write names in the exact case the site uses.** `utm_source` does not
remove `UTM_SOURCE`, and `Fbclid` survives the `fbclid` rule. Copy the name
from a real URL.

**Stay with basic regex syntax.** CI checks patterns as JavaScript regexes;
the app compiles them as Java regexes. Character classes, groups `(?:...)`,
alternation, `?`, `*`, `+`, `{n,m}` and `^` work in both. Avoid named groups
(Java rejects `_` in group names), possessive quantifiers `a++` and atomic
groups (JavaScript rejects them). If one of the app's default patterns fails
to compile in Java, the app silently skips that whole provider.

### Trying a pattern on its own

[regex101](https://regex101.com/) shows what a pattern matches in a link,
explains each part of it and can step through a match, which makes it the
place to write a pattern or find out why one doesn't match. To try a rule's
pattern there:

- choose the **Java** flavour, which is what the app compiles patterns with;
- paste the pattern as a regex, not as it is written in JSON: `\\.` in the
  file is `\.` there;
- switch on the `i` flag (ignore case) for everything except the names in
  `rules` and `referralMarketing`;
- for a name, test the whole expression the app builds from it,
  `(?:&|[/?#&])(?:(?:NAME)=([^&]*))`, with your pattern in place of `NAME`
  and the `g` flag;
- use the link as the test string.

The [playground](https://kisst.github.io/link-clear-rules/) does these steps
for you: the "regex101" link beside each rule in a result opens that pattern
on regex101 with its flags and the link it was applied to. If a provider of
yours doesn't match a link at all, the result offers the same for its
`urlPattern`. Following such a link sends the pattern and the link to
regex101.com.

[Regexper](https://regexper.com/) draws a pattern as a diagram, which helps
when reading one you didn't write.

## Examples

Each example shows the change to `data.min.json` and the test case that goes
with it in `tests/link-clear-cases.json` (see [Testing](#testing)).

### 1. One more parameter on an existing site

YouTube's mobile app shares links with `is=...`, where the website uses `si=...`
(already removed). Add the name to the existing `rules` list:

```json
"youtube": {
    "urlPattern": "^https?:\\/\\/(?:[a-z0-9-]+\\.)*?(youtube\\.com|youtu\\.be)",
    "rules": [
        "feature",
        "gclid",
        "kw" ,
        "si",
        "pp",
        "is"
    ],
```

Append at the end of the list. Don't reformat the lines around it, even when
they look odd (`"kw" ,` is upstream's), so upstream syncs stay conflict-free.

```json
{
  "url": "https://youtu.be/dQw4w9WgXcQ?is=AbCdEfGh123&t=42",
  "strip": ["is"],
  "keep": ["t"]
}
```

Result in the app: `https://youtu.be/dQw4w9WgXcQ?t=42`.

### 2. A new site

Threads had no provider. Add a complete one, as in
[Anatomy of a provider](#anatomy-of-a-provider), **at the end of the file**,
after the last provider. Choose a key that won't collide with an upstream one:
the site's name or domain.

```json
{
  "url": "https://www.threads.com/@someone/post/C1a2b3c4d5e?xmt=AQGzAbCdEf&slof=1",
  "strip": ["xmt"],
  "keep": ["slof"]
},
{
  "url": "https://www.threads.net/@someone/post/C1a2b3c4d5e?xmt=AQGzAbCdEf",
  "strip": ["xmt"]
}
```

Test every domain the `urlPattern` is meant to cover.

### 3. A family of parameters

Temu prefixes about a dozen tracking parameters with `_oak_`
(`_oak_mp_inf`, `_oak_rec_ext_1`, `_oak_gallery_order`, ...). One pattern
covers all of them:

```json
"rules": [
    "_oak_[a-z0-9_]+",
    "top_gallery_url",
    "refer_page_sn"
]
```

```json
{
  "url": "https://www.temu.com/goods.html?goods_id=601099512345678&_oak_page_source=417&_oak_rec_ext_1=MjU0&refer_page_sn=10032",
  "strip": ["_oak_page_source", "_oak_rec_ext_1", "refer_page_sn"],
  "keep": ["goods_id"]
}
```

Make a family pattern as narrow as the evidence: `_oak_[a-z0-9_]+` needs the
prefix, while something like `[a-zA-Z]{4}` (once proposed for Instagram) would
remove every four-letter parameter, including real ones.

### 4. A parameter on every site

`ttclid` is TikTok's ad click id. It is added to links to any shop, and no site
uses the name for anything else, so it goes into `globalRules`:

```json
"(?:%3F)?ttclid"
```

```json
{
  "url": "https://shop.example/product?id=7&ttclid=E.C.P.abc",
  "strip": ["ttclid"],
  "keep": ["id"]
}
```

Global rules carry a `(?:%3F)?` prefix by convention. It lets the rule also
match when the `?` before the parameter was percent-encoded:
`https://example.com/page/%3Futm_source=x` becomes `https://example.com/page`.
It does **not** reach into a URL nested inside a parameter
(`?to=https%3A%2F%2Fshop%2Fp%3Futm_source%3Dnl`); the encoded `=` doesn't
match. Only a redirection that unwraps the inner URL cleans it.

Before adding a global rule, search for the name on GitHub code search and in
a few large sites' URLs. If it is a plain word (`ref`, `source`, `from`,
`share`), it belongs to a site provider instead.

### 5. An exception

LinkedIn's job search page loads results with a background request whose
`trk` parameter is required. Removing it breaks the search, so the LinkedIn
provider must not apply there:

```json
"exceptions": [
    "^https?:\\/\\/(?:[a-z0-9-]+\\.)*?linkedin\\.com\\/flagship-web\\/jobs\\/search-results\\/"
]
```

```json
{
  "url": "https://www.linkedin.com/flagship-web/jobs/search-results/?trk=abc&keywords=kotlin",
  "keep": ["trk", "keywords"]
},
{
  "url": "https://www.linkedin.com/jobs/view/1?trk=abc",
  "strip": ["trk"]
}
```

An exception only switches off the provider it belongs to. `globalRules`
still applies to an excepted URL.

### 6. A redirect wrapper

Instagram sends outbound links through `l.instagram.com/?u=<destination>`.
The redirection captures the destination in group 1:

```json
"redirections": [
    "^https?:\\/\\/l[a-z]?\\.instagram\\.com\\/\\?(?:u=|[^#]*?&u=)(https?(?::|%3[Aa])(?:\\/|%2[Ff]){2}[^&#]+)"
]
```

The pattern is deliberately strict:

- it applies only to the wrapper host, not to any Instagram URL with a `u=`;
- `(?:u=|[^#]*?&u=)` finds `u=` as the first or a later parameter;
- `https?(?::|%3[Aa])(?:\/|%2[Ff]){2}` accepts only `http://` or `https://`
  destinations, encoded or not, so a crafted link can't be "cleaned" into
  `javascript:` or another scheme;
- `[^&#]+` stops at the wrapper's own next parameter.

Redirect cases use `redirect` instead of `strip`, and `null` for URLs that must
not be followed:

```json
{
  "url": "https://l.instagram.com/?u=https%3A%2F%2Fexample.com%2Fpage&e=AT0abc",
  "redirect": "https://example.com/page"
},
{
  "url": "https://www.instagram.com/accounts/login/?next=%2F&u=javascript%3Aalert(1)",
  "redirect": null
}
```

### 7. An encoded destination

A `redirections` pattern only works when the destination is in the link as a
(percent-encoded) URL: group 1 is percent-decoded until it stops changing,
then used if it is an http(s) URL or a host path such as
`example.com/page`, which gets `http://`.

When the destination is encoded some other way, use `redirectRules`, the
ClearURLs add-on's declared redirects. Bing's click tracking puts it in `u`
as `a1` followed by the URL in base64url:

```text
https://www.bing.com/ck/a?!&&p=6e5c...&ptn=3&ver=2&u=a1aHR0cHM6Ly9lbi53aWtpcGVkaWEub3JnL3dpa2kvVVJM&ntb=1
```

```json
"redirectRules": [
    {
        "id": "bing-click",
        "match": {
            "regex": "^https?:\\/\\/(?:www\\.)?bing\\.com\\/ck\\/a\\?(?:[^#]*?&)?u=a1([A-Za-z0-9_-]+)"
        },
        "preprocessors": [
            { "type": "base64UrlDecode", "inputs": [1] }
        ]
    }
]
```

```json
{
  "url": "https://www.bing.com/ck/a?!&&p=6e5c1f2b&ptn=3&ver=2&u=a1aHR0cHM6Ly9lbi53aWtpcGVkaWEub3JnL3dpa2kvVVJM&ntb=1",
  "redirect": "https://en.wikipedia.org/wiki/URL"
}
```

The fields of a rule:

| Field | Meaning |
|-------|---------|
| `id` | Unique within the provider; lowercase letters, digits, `_` and `-` |
| `match.regex` | Searched in the URL; its capture groups are numbered from 1 |
| `match.caseSensitive` | Default `true`. Set `false` to ignore case, as `redirections` always do |
| `preprocessors` | Steps run in order, each `{ "type": ..., "inputs": [1] }`; `inputs` lists capture numbers, or is `"all"` |
| `type` | `urlDecode`, `formDecode` (`+` is a space), `base64Decode`, `base64UrlDecode`, `urlEncode` or `base64Encode` |
| `replacePattern` | The destination, with `§1§`, `§2§`... for the processed captures. Default `§1§` |
| `defaultScheme` | `"http"` or `"https"` to add to a destination without one, like `example.com/page`. Without it such a destination is rejected |

Each step decodes exactly one layer, so a destination that is
percent-encoded twice needs two `urlDecode` steps. If a step fails (invalid
base64, malformed `%` escape) or the result isn't an http(s) URL, the rule is
skipped and the next one is tried; nothing is ever replaced by a broken link.
A rule whose `match.regex` is the same string as a `redirections` entry
replaces that entry.

`replacePattern` can rebuild a destination from parts. A wrapper at
`go.shop.example` with `?host=shop.example&item=42` could use:

```json
"go.shop.example": {
    "urlPattern": "^https?:\\/\\/go\\.shop\\.example\\/",
    "redirectRules": [
        {
            "id": "shop-parts",
            "match": { "regex": "[?&]host=([a-z0-9.-]+)&item=(\\d+)" },
            "replacePattern": "https://§1§/item/§2§"
        }
    ]
}
```

```json
{
  "url": "https://go.shop.example/?host=shop.example&item=42&utm_source=ad",
  "redirect": "https://shop.example/item/42"
}
```

`redirectRules` is checked in CI with the add-on's own compiler
(`build_tools/checkRedirectRules.cjs`), and the test cases use the add-on's
decoder, so a case passes only if the browser add-on would follow the
redirect the same way.

### 8. Raw rules

Use `rawRules` only for tracking that isn't a `name=value` parameter. Big Fish
Games marks links with a bare `?pc`, which has no `=`, so no name pattern can
match it:

```json
"rawRules": [
    "\\?pc$"
]
```

```json
{
  "url": "https://www.bigfishgames.com/us/en/games/5941/gardenscapes/?pc",
  "clean": "https://www.bigfishgames.com/us/en/games/5941/gardenscapes/"
}
```

Raw rules run after the parameters are removed, so check that one still has
something to match. Amazon has the raw rule `\\/ref=[^/?]*` for `/ref=...` in
the path, but its `ref_?` name pattern removes that segment first (see
[Pitfalls](#pitfalls)); the raw rule never applies in the app.

Raw rules can't touch the `#fragment` in the app, so a fragment rule (such as
upstream's `#lead.*` for pantip.com) has no effect there.

### 9. A tracking-only domain

`completeProvider: true` marks a domain that exists only to track or serve
ads, such as `googlesyndication`. The browser add-on blocks these requests;
the app shows a warning on the link and still cleans it. Only use it for
domains a person would never want to visit.

## Pitfalls

- **Too broad.** A rule that removes a common word breaks unrelated sites.
  The global `ref_?` rule inherited from upstream already turns
  `https://example.com/?a=1&ref=refs%2Fheads%2Fmain` into
  `https://example.com/?a=1`, losing the git branch. Don't add more like it.
- **Path segments count.** The separator before a name can be `/`, so a rule
  also removes a path segment like `/ref=sr_1_1`, and the value runs to the
  next `&`: on `.../dp/B08N5WRWNW/ref=sr_1_1?keywords=x` that includes
  `?keywords=x`.
- **Unescaped dots.** `example.com` also matches `exampleXcom`; write
  `example\\.com`.
- **Missing anchor.** A `urlPattern` without `^https?:` can match a site's
  name inside another site's URL (`?redirect=https://example.com`).
- **Case.** Names are case-sensitive in the app (see
  [Writing patterns](#writing-patterns)), and in CI. Copy names from real
  URLs.
- **Reformatting.** Don't re-indent or reorder `data.min.json`; append
  instead. A reformatted file conflicts with every upstream sync.

## Testing

Every change adds at least one case to `tests/link-clear-cases.json`:

```json
{
  "url": "https://example.com/item?id=7&utm_source=newsletter",
  "strip": ["utm_source"],
  "keep": ["id"]
}
```

- `strip`: parameter names that must be removed.
- `keep`: parameter names that must stay. Always list the ones that matter
  (ids, variants, timestamps).
- `redirect`: instead of `strip`/`keep`, the decoded destination the URL must
  redirect to, or `null` if it must not redirect.
- `clean`: the exact cleaned link, for what `strip`/`keep` can't express,
  such as a raw rule changing the path.

Use real URLs from the report, with personal ids replaced by made-up values.

The quickest way to get a rule right is the
[playground](https://kisst.github.io/link-clear-rules/). Paste your provider
and some links, and it shows what the app does with each link and which rule
does it. "Load a rule" starts from a published provider and brings the links
that test it. The address of the page holds your rules and links, so you can
send it to someone and work on a rule together. "Copy as test cases" writes
the cases for the links you tried.

Run the same checks as CI. Node isn't needed on your machine; Docker is
enough:

```sh
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/app -w /app node:20-alpine \
  sh -c 'node build_tools/validateLinkClear.cjs data.min.json && node --test tests/*.test.cjs'
```

The validator checks that the file parses, has a plausible number of
providers, still has the long-standing providers, and that every pattern
compiles. The tests run every case in `tests/link-clear-cases.json` and every
test case in this guide, plus upstream's own tests. They clean links with
`site/assets/engine.js`, the app's algorithm in JavaScript, which the
playground uses too.

To try a rule in the app before it is published, paste just your provider
into Link Clear as a local extension (Settings → Rules → Add local rules) and
share a test link to the app.

## Submitting

1. Branch from `main` and make one commit per site, with the case(s) for that
   site in the same commit.
2. In the commit message, say what each parameter is and how you know, and
   credit the original reporter or author if the rule came from elsewhere.
3. Open a PR. CI must pass.
4. If the rule is useful for everyone, also offer it to upstream at
   <https://gitlab.com/ClearURLs/rules>. Because new providers sit at the end of
   the file in upstream's format, the same change applies there as-is.
