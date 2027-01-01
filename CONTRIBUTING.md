# Contributing

Thanks for helping keep links clean.

## Adding or changing rules

Read **[Writing rules](docs/writing-rules.md)** first. It explains how to tell
tracking from functional parameters, how to write the patterns, and has worked
examples for every kind of rule.

1. Open a PR against `main` here on GitHub.
2. **Append** new providers at the end of `data.min.json`, and new names at the
   end of an existing list. Don't move or reformat existing lines; that keeps
   upstream syncs conflict-free and lets additions be offered upstream as-is.
3. Add test cases to `tests/link-clear-cases.json`: the example URL, the
   parameters that must be removed and the ones that must stay. Try the rule
   in the [playground](https://kisst.github.io/link-clear-rules/) first; its
   "Copy as test cases" button writes the cases for you.
   **Synthesize the test URL; never paste a real tracked link.** A link from
   your own browser or email leaks two ways: its `gclid`/`gbraid`/`fbclid` is a
   live identifier tied to a real click, and its path can reveal a real place or
   account (a city, a resort, a username). Build the case on `example.com` with
   placeholder values (`gclid=EXAMPLEgclid`), keeping only the query parameters
   the rule acts on. CI (`.github/workflows/secret-scan.yml`) fails the PR if it
   spots a real tracker ID, but it can't catch every real path, so this is on
   you.
4. One commit per site, with its test cases in the same commit. Several sites
   can share a PR.
5. CI must pass (see "Validation" in the README).

## Fixing an upstream rule

If a fix applies to a provider that came from ClearURLs, please also report it
upstream at <https://gitlab.com/ClearURLs/rules> so everyone benefits. We can
carry the fix here in the meantime.

## Syncing upstream

Maintainers: review the weekly "Sync from upstream ClearURLs" PR. Its branch
already holds upstream merged into `main`. If upstream no longer merges
cleanly, the workflow opens an issue instead; merge `upstream/master` locally,
resolve the conflicts and open a PR.

Merge sync PRs with **"Create a merge commit"**, never "Squash and merge".
Squashing drops upstream's commits from our history, so the next sync finds
the same commits again and reopens the PR.

Keep upstream's deleted infrastructure files (`CNAME`,
`.github/workflows/deploy.yml`, funding and lockdown config) deleted.
