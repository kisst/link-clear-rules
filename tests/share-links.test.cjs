/* Link Clear rules — SPDX-License-Identifier: LGPL-3.0-or-later */
// Playground share links must round-trip: the links and rules one person
// shares are exactly what the other opens.
const test = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const zlib = require('node:zlib');

const context = { TextEncoder, TextDecoder, Blob, Response, CompressionStream, DecompressionStream, btoa, atob };
runInNewContext(readFileSync('site/assets/view.js', 'utf8'), context);
const ui = context.LinkClearView;

const state = {
  v: 1,
  links: 'https://x.example/?sid=1&id=2\nhttps://x.example/ünïcode?sid=§1§\n',
  rules: '{\n  "providers": {\n    "x.example": { "urlPattern": "^https?:\\\\/\\\\/x\\\\.example", "rules": ["sid"] }\n  }\n}\n',
  defaults: false,
};

test('a share link opens exactly what was shared', async () => {
  const encoded = await ui.encodeState(state);
  assert.match(encoded, /^z[A-Za-z0-9_-]+$/, 'URL-safe, deflated');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(await ui.decodeState(encoded))), state);
});

test('the format is plain deflate and base64url, readable without the site', async () => {
  const encoded = await ui.encodeState(state);
  const bytes = Buffer.from(encoded.slice(1), 'base64url');
  assert.deepStrictEqual(JSON.parse(zlib.inflateRawSync(bytes).toString('utf8')), state);
});

test('links from before compression was available still open', async () => {
  const plain = 'j' + Buffer.from(JSON.stringify(state)).toString('base64url');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(await ui.decodeState(plain))), state);
});
