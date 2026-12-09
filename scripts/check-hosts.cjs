// check-hosts.cjs — build-time host allow-list check for the zync wallet extension.
//
// Fails (exit 1) if any URL host in the first-party extension source is NOT on
// the allow-list in scripts/allowed-hosts.json. Any new RPC / explorer / API
// host must be added to the allow-list (and to manifest.json host_permissions
// if the extension fetches it) in the same change, so a new network call can
// never slip in silently.
//
// Scope: all first-party .js/.html/.css/.json under the extension folder,
// EXCLUDING vendor/ (third-party ethers bundle — verified separately against
// official npm 6.13.4) and tests/ (fixtures use example/reserved hosts).
// Reserved TLDs (.example/.test/.invalid), localhost and private/loopback IPs
// are ignored by design (placeholders and the local runner/dApp).
//
// Run:  node scripts/check-hosts.cjs
//   or: bash scripts/run-tests.sh   (runs the full test suite + this check)
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const allowed = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, 'allowed-hosts.json'), 'utf8')));
const SKIP_DIRS = new Set(['vendor', 'tests', 'node_modules', '.git']);
const SCAN_EXTS = new Set(['.js', '.html', '.css', '.json']);
const URL_RE = /(?:https?|wss?):\/\/([A-Za-z0-9.\-]+)/g;

function ignoredHost(h) {
  const host = h.toLowerCase();
  if (host === 'localhost') return true;
  if (/\.example(\.com|\.org)?$/.test(host) || host.endsWith('.test') || host.endsWith('.invalid') || host.endsWith('.localhost')) return true;
  if (/^(10|127)\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^192\.168\./.test(host) || host.startsWith('0.') || host.startsWith('169.254.')) return true;
  return false;
}

const found = new Map(); // host -> [files]
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(p);
    } else if (SCAN_EXTS.has(path.extname(entry.name))) {
      const txt = fs.readFileSync(p, 'utf8');
      for (const m of txt.matchAll(URL_RE)) {
        const host = m[1].toLowerCase();
        if (ignoredHost(host)) continue;
        if (!found.has(host)) found.set(host, []);
        found.get(host).push(path.relative(root, p));
      }
    }
  }
}
walk(root);

const unknown = [...found.keys()].filter(h => !allowed.has(h)).sort();
if (unknown.length) {
  console.error(`check-hosts: FAIL — ${unknown.length} host(s) not on the allow-list (scripts/allowed-hosts.json):`);
  for (const h of unknown) console.error(`  ${h}  (in ${[...new Set(found.get(h))].join(', ')})`);
  console.error('If a host is legitimate, add it to allowed-hosts.json (and to manifest.json host_permissions if the extension fetches it).');
  process.exit(1);
}
console.log(`check-hosts: PASS — ${found.size} hosts in source, all on the allow-list.`);
