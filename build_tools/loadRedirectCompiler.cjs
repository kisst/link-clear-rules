const { createHash } = require('node:crypto');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { runInNewContext } = require('node:vm');

const artifactName = 'decodeRedirectTarget.js';
const vendor = path.join(__dirname, 'vendor');
const artifactPath = path.join(vendor, artifactName);
const digestPath = path.join(vendor, 'decodeRedirectTarget.sha256');

function verifyDigest(artifact, expected, file) {
  const digest = createHash('sha256').update(artifact).digest('hex');
  if (digest !== expected) throw new Error(`Unexpected redirect compiler checksum for ${file}`);
}

function evaluateCompiler(artifact, filename) {
  const compiler = runInNewContext(
    artifact.toString('utf8') + '\n;typeof compileDeclaredRedirect === "function" ? compileDeclaredRedirect : null',
    { URL, atob, btoa, TextEncoder, TextDecoder },
    { filename },
  );
  if (!compiler) throw new Error(`Redirect compiler export missing in ${filename}`);
  return compiler;
}

function readVerifiedArtifact() {
  const artifact = readFileSync(artifactPath);
  verifyDigest(artifact, readFileSync(digestPath, 'utf8').trim(), artifactPath);
  return artifact;
}

function loadRedirectCompiler() {
  return evaluateCompiler(readVerifiedArtifact(), artifactPath);
}

// The add-on's bundle only exports its two entry points. The playground also
// shows each decoding step, so this exposes the operations and target checks
// the bundle already contains, as the global `ClearUrlsRedirect`. The code
// itself is unchanged; only the first and last lines are rewritten.
const BUNDLE_HEAD = 'const { decodeRedirectTarget, compileDeclaredRedirect } = (() => {';
const BUNDLE_TAIL = '    return modules.get("decodeRedirectTarget");\n})();';
const EXPOSED_TAIL = `    const declared = modules.get("redirect/declared");
    return Object.freeze(Object.assign({}, modules.get("decodeRedirectTarget"), {
        getRedirectOperation: declared.getRedirectOperation,
        validateDeclaredTarget: declared.validateDeclaredTarget,
        isValidRedirectInput: modules.get("redirect/url").isValidRedirectInput,
    }));
})();`;

function replaceOnce(text, search, replacement) {
  const at = text.indexOf(search);
  if (at < 0 || text.indexOf(search, at + 1) >= 0) {
    throw new Error(`Redirect compiler layout changed; expected exactly one ${JSON.stringify(search.split('\n')[0])}`);
  }
  return text.slice(0, at) + replacement + text.slice(at + search.length);
}

/** The vendored bundle as a browser script defining `var ClearUrlsRedirect`. */
function redirectBrowserScript() {
  const text = readVerifiedArtifact().toString('utf8');
  return replaceOnce(replaceOnce(text, BUNDLE_HEAD, 'var ClearUrlsRedirect = (() => {'), BUNDLE_TAIL, EXPOSED_TAIL);
}

/** The same module the browser gets, for tests. */
function loadRedirectModule() {
  return runInNewContext(
    redirectBrowserScript() + '\n;ClearUrlsRedirect',
    { URL, atob, btoa, TextEncoder, TextDecoder },
    { filename: artifactPath },
  );
}

function syncRedirectCompiler(addon) {
  const sourcePath = path.join(addon, 'core_js', 'utils', artifactName);
  const metadataPath = path.join(addon, 'build_tools', 'core-utils-source.json');
  const artifact = readFileSync(sourcePath);
  const expected = JSON.parse(readFileSync(metadataPath, 'utf8')).files?.[artifactName];
  verifyDigest(artifact, expected, sourcePath);
  evaluateCompiler(artifact, sourcePath);

  // The Rules build must run the exact bytes shipped by the add-on.
  mkdirSync(vendor, { recursive: true });
  writeFileSync(artifactPath, artifact);
  writeFileSync(digestPath, expected + '\n');
}

if (require.main === module) {
  const [, , command, checkout = path.join(__dirname, '../../ClearUrls'), ...rest] = process.argv;
  if (command !== '--sync' || rest.length) {
    throw new Error('Usage: node build_tools/loadRedirectCompiler.cjs --sync [addon-checkout]');
  }
  syncRedirectCompiler(path.resolve(checkout));
}

module.exports = { loadRedirectCompiler, loadRedirectModule, redirectBrowserScript };
