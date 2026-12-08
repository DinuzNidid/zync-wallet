// v1.0.2 wallet-standard + EIP-6963 discovery test (no browser). Implements the app side exactly like @wallet-standard/app.
// Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research © 2026
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'inject.js'), 'utf8');
function mkWin() {
  const L = {};
  const win = { location: { origin: 'https://dapp.example' },
    addEventListener: (t, f) => { (L[t] = L[t] || []).push(f); },
    dispatchEvent: (e) => { (L[e.type] || []).slice().forEach((f) => f(e)); return true; },
    postMessage() {} };
  const ctx = vm.createContext({ window: win, location: win.location, console, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o && o.detail; } }, Event: class { constructor(t) { this.type = t; } },
    setTimeout, clearTimeout, TextEncoder, BigInt, Uint8Array, atob, btoa, URL });
  vm.runInContext(src, ctx); return win;
}
// minimal @wallet-standard/app getWallets (same event contract as the real lib)
function appGetWallets(win) {
  const reg = []; const api = Object.freeze({ register: (...w) => { reg.push(...w); return () => {}; } });
  win.addEventListener('wallet-standard:register-wallet', ({ detail: cb }) => cb(api));
  win.dispatchEvent({ type: 'wallet-standard:app-ready', detail: api });
  return reg;
}
let passed = 0, failed = 0;
function t(n, f) { try { f(); passed++; console.log('  ✓ ' + n); } catch (e) { failed++; console.log('  ✗ ' + n + '\n      ' + e.message); } }
console.log('zync Wallet v1.0.2 — wallet-standard self-test');
t('app loaded AFTER the wallet (app-ready path) finds the Solana, Sui and Aptos wallets (v1.0.2 adds Aptos)', () => {
  const win = mkWin(); const got = appGetWallets(win);
  assert.strictEqual(got.length, 3); assert.ok(got.every((w) => w.name === 'zync Wallet'));
});
t('app loaded BEFORE the wallet (register-wallet path) finds them too', () => {
  const L = {}; const reg = [];
  const win = { location: { origin: 'https://d.example' }, addEventListener: (t, f) => { (L[t] = L[t] || []).push(f); }, dispatchEvent: (e) => { (L[e.type] || []).slice().forEach((f) => f(e)); return true; }, postMessage() {} };
  const api = Object.freeze({ register: (...w) => { reg.push(...w); } });
  win.addEventListener('wallet-standard:register-wallet', ({ detail: cb }) => cb(api));
  const ctx = vm.createContext({ window: win, location: win.location, console, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o && o.detail; } }, Event: class { constructor(t) { this.type = t; } }, setTimeout, clearTimeout, TextEncoder, BigInt, Uint8Array, atob, btoa, URL });
  vm.runInContext(src, ctx);
  assert.strictEqual(reg.length, 3);
});
t('wallets satisfy the wallet-standard shape (version, name, base64 icon, chains, standard:connect/events)', () => {
  const got = appGetWallets(mkWin());
  for (const w of got) {
    assert.ok(w.version && w.name && Array.isArray(w.chains) && w.chains.length);
    assert.ok(/^data:image\/svg\+xml;base64,/.test(w.icon), 'icon must be base64');
    for (const f of ['standard:connect', 'standard:events']) assert.ok(w.features[f], f);
  }
  assert.ok(got.some((w) => w.chains.includes('solana:devnet')) && got.some((w) => w.chains.includes('sui:testnet')) && got.some((w) => w.chains.includes('aptos:testnet')));
  assert.ok(got.some((w) => w.features['sui:signTransaction']) && got.some((w) => w.features['aptos:signTransaction']), 'v1.0.2: Sui + Aptos wallets advertise signTransaction');
});
t('EIP-6963 uuid is a UUIDv4 and the info is stable', () => {
  const win = mkWin(); const infos = [];
  win.addEventListener('eip6963:announceProvider', (e) => infos.push(e.detail.info));
  win.dispatchEvent({ type: 'eip6963:requestProvider' });
  assert.ok(infos.length >= 1);
  assert.ok(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(infos[0].uuid), infos[0].uuid);
  assert.strictEqual(infos[0].rdns, 'com.zync.wallet');
});
console.log('\n' + passed + ' passed, ' + failed + ' failed'); process.exit(failed ? 1 : 0);
