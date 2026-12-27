// v1.0.0 native-origin auto-detect + Solana bridge + MC approval tests.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const { webcrypto } = require('crypto');
const root = path.join(__dirname, '..');
const MNEMONIC = 'test test test test test test test test test test test junk';
const UI = { id: 'testid', url: 'chrome-extension://testid/popup.html' };
const DAPP = { id: 'testid', url: 'https://dapp.example/page', origin: 'https://dapp.example', tab: { id: 1, windowId: 1, url: 'https://dapp.example/page' } };
function makeStore() { const d = {}; return { d, get: async (k) => { if (k == null) return { ...d }; const ks = typeof k === 'string' ? [k] : k; const o = {}; for (const x of ks) if (x in d) o[x] = JSON.parse(JSON.stringify(d[x])); return o; }, set: async (o) => { for (const k in o) d[k] = JSON.parse(JSON.stringify(o[k])); }, remove: async (k) => { for (const x of [].concat(k)) delete d[x]; } }; }
function boot() {
  const local = makeStore(), session = makeStore();
  let handler = null, winSeq = 100;
  const ctl = { windows: [], autoAnswer: 'approve', seen: [] };
  const chrome = {
    storage: { local, session, onChanged: { addListener() {} } },
    runtime: { id: 'testid', getURL: (p) => 'chrome-extension://testid/' + p, onMessage: { addListener: (fn) => { handler = fn; } } },
    windows: { create: async ({ url }) => { const w = { id: ++winSeq, url }; ctl.windows.push(w); const id = new URL(url).searchParams.get('id'); setTimeout(async () => { const pend = (await local.get('dwif_pending_' + id))['dwif_pending_' + id]; ctl.seen.push(pend); call('approval_response', { id, approved: ctl.autoAnswer === 'approve' }, { id: 'testid', url: 'chrome-extension://testid/approval.html?id=' + id, tab: { windowId: w.id } }); }, 5); return w; }, remove: async () => {}, onRemoved: { addListener() {} } },
    alarms: { get: async () => undefined, create() {}, onAlarm: { addListener() {} } }
  };
  const ctx = vm.createContext({ chrome, console, crypto: webcrypto, TextEncoder, TextDecoder, atob, btoa, URL, setTimeout, clearTimeout, Uint8Array, ArrayBuffer, DataView, BigUint64Array, Date, fetch, AbortController });
  ctx.self = ctx;
  const ethersSrc = fs.readFileSync(path.join(root, 'vendor/ethers.umd.min.js'), 'utf8');
  const mcSrc = fs.readFileSync(path.join(root, 'multichain.js'), 'utf8');
  ctx.importScripts = (f) => vm.runInContext(String(f).includes('multichain') ? mcSrc : String(f).includes('cosmos') ? fs.readFileSync(path.join(root, 'cosmos.js'), 'utf8') : String(f).includes('substrate') ? fs.readFileSync(path.join(root, 'substrate.js'), 'utf8') : String(f).includes('ton.js') ? fs.readFileSync(path.join(root, 'ton.js'), 'utf8') : ethersSrc, ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'background.js'), 'utf8'), ctx);
  function call(type, extra, sender) { return new Promise((resolve) => handler({ type, ...extra }, sender || UI, resolve)); }
  const dapp = (method, params) => call('provider_request', { method, params }, DAPP);
  return { ctx, ctl, call, dapp, local };
}
let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ✓ ' + name); } catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.message)); } }
(async () => {
  console.log('zync Wallet v1.0.2 — auto-detect/Solana/MC self-test');
  const w = boot();
  await w.call('import_wallet', { seed: MNEMONIC, password: 'correct horse' });
  await t('auto-detect default ON in status', async () => assert.strictEqual((await w.call('get_status')).autodetect, true));
  await t('site chain hint (testnet) auto-switches on connect, remembered per origin', async () => {
    const r = await w.dapp('eth_requestAccounts', [{ chainId: '0x14a34' }]); // Base Sepolia 84532
    assert.ok(r.ok, r.error);
    assert.strictEqual((await w.call('get_status')).chainId, 84532);
    assert.strictEqual(w.local.d.dwif_origin_prefs['https://dapp.example'].chainId, 84532);
  });
  await t('manual popup switch wins over site memory on reconnect', async () => {
    await w.call('set_chain', { chainId: 11155111 });
    const before = w.ctl.windows.length;
    const r = await w.dapp('eth_requestAccounts', []);
    assert.ok(r.ok); assert.strictEqual((await w.call('get_status')).chainId, 11155111);
    assert.strictEqual(w.ctl.windows.length, before, 'no approval window for already-connected');
  });
  await t('mainnet hint only suggested inside approval; reject = no switch', async () => {
    w.ctl.autoAnswer = 'reject';
    const r = await w.dapp('eth_requestAccounts', [{ chainId: '0x89' }]); // Polygon 137
    assert.strictEqual(r.ok, false); assert.strictEqual(r.code, 4001);
    assert.strictEqual((await w.call('get_status')).chainId, 11155111);
    assert.ok(w.ctl.seen.at(-1).detail.includes('MAINNET/REAL VALUE'));
    w.ctl.autoAnswer = 'approve';
    const r2 = await w.dapp('eth_requestAccounts', [{ chainId: '0x89' }]);
    assert.ok(r2.ok); assert.strictEqual((await w.call('get_status')).chainId, 137);
    await w.call('set_chain', { chainId: 11155111 });
  });
  await t('unknown chain hint does not switch, tells site to addEthereumChain', async () => {
    const r = await w.dapp('eth_requestAccounts', [{ chainId: '0x99999' }]);
    assert.ok(r.ok); assert.strictEqual((await w.call('get_status')).chainId, 11155111);
  });
  await t('turning auto-detect off forgets site memory', async () => {
    assert.ok((await w.call('set_autodetect', { enabled: false })).ok);
    assert.ok(!w.local.d.dwif_origin_prefs);
    assert.strictEqual((await w.call('get_status')).autodetect, false);
    await w.call('set_autodetect', { enabled: true });
  });
  await t('Solana connect + signMessage via bridge, approval-gated', async () => {
    const c = await w.dapp('solana:connect', [{ cluster: 'devnet' }]);
    assert.ok(c.ok, c.error); assert.strictEqual(c.result.address, 'oeYf6KAJkLYhBuR8CiGc6L4D4Xtfepr85fuDgA9kq96');
    const msg = Buffer.from('hello solana').toString('base64');
    const s = await w.dapp('solana:signMessage', [{ message: msg }]);
    assert.ok(s.ok, s.error); assert.strictEqual(Buffer.from(s.result.signature, 'base64').length, 64);
    w.ctl.autoAnswer = 'reject';
    const s2 = await w.dapp('solana:signMessage', [{ message: msg }]);
    assert.strictEqual(s2.ok, false); assert.strictEqual(s2.code, 4001);
    w.ctl.autoAnswer = 'approve';
  });
  await t('mc_addresses derived, mc_send mainnet approval shows REAL VALUE, reject sends nothing', async () => {
    const a = await w.call('mc_addresses'); assert.ok(a.ok, a.error);
    assert.strictEqual(a.addresses.solana.address, 'oeYf6KAJkLYhBuR8CiGc6L4D4Xtfepr85fuDgA9kq96');
    w.ctl.autoAnswer = 'reject';
    const r = await w.call('mc_send', { chainId: 'solana-mainnet', to: a.addresses.solana.address, amount: '0.001' });
    assert.strictEqual(r.ok, false); assert.strictEqual(r.code, 4001);
    assert.ok(w.ctl.seen.at(-1).detail.includes('MAINNET — REAL VALUE'));
    const bad = await w.call('mc_send', { chainId: 'bitcoin-mainnet', to: 'tb1qquv9lg5g2r4jkr0ahun0ddfg5xntxjelvmc7t8', amount: '0.001' });
    assert.strictEqual(bad.ok, false);
    w.ctl.autoAnswer = 'approve';
    const sig = await w.call('mc_sign_message', { chainId: 'near-testnet', message: 'hi' });
    assert.ok(sig.ok, sig.error);
  });

  const empty = (r) => r.ok && Array.isArray(r.result) && r.result.length === 0; // vm-realm arrays: avoid deepStrictEqual
  await t('non-EVM dApp bridge: connect needs approval, testnet default, mainnet flagged, accounts passive', async () => {
    const before0 = w.ctl.windows.length;
    assert.ok(empty(await w.dapp('mc:sui:accounts', [{}])), 'no grant yet -> no accounts');
    assert.strictEqual(w.ctl.windows.length, before0, 'passive accounts opens no window');
    w.ctl.autoAnswer = 'reject';
    const rj = await w.dapp('mc:sui:connect', [{}]);
    assert.strictEqual(rj.ok, false); assert.strictEqual(rj.code, 4001);
    assert.ok(empty(await w.dapp('mc:sui:accounts', [{}])), 'rejected connect grants nothing');
    w.ctl.autoAnswer = 'approve';
    for (const fam of ['sui', 'aptos', 'tron', 'near', 'bitcoin']) {
      const c = await w.dapp('mc:' + fam + ':connect', [{}]);
      assert.ok(c.ok, fam + ': ' + c.error);
      assert.strictEqual(c.result.mainnet, false, fam + ' defaults to testnet');
      assert.ok(c.result.address && c.result.publicKey);
      assert.strictEqual((await w.dapp('mc:' + fam + ':accounts', [{}])).result[0].address, c.result.address);
    }
    assert.ok(w.ctl.windows.length > before0);
    const mm = await w.dapp('mc:sui:connect', [{ network: 'mainnet' }]);
    assert.ok(mm.ok, mm.error); assert.ok(w.ctl.seen.at(-1).detail.includes('MAINNET, REAL VALUE'));
    assert.strictEqual((await w.dapp('mc:sui:connect', [{ network: 'nope' }])).ok, false);
  });
  await t('non-EVM: network switch (devnet/testnet/mainnet) approval-gated; reject = no change', async () => {
    const c = await w.dapp('mc:solana:connect', [{ network: 'testnet' }]);
    assert.ok(c.ok, c.error);
    assert.strictEqual((await w.dapp('mc:solana:network', [{}])).result.chainId, 'solana-testnet');
    w.ctl.autoAnswer = 'reject';
    const r = await w.dapp('mc:solana:switchNetwork', [{ network: 'mainnet-beta' }]);
    assert.strictEqual(r.ok, false); assert.strictEqual(r.code, 4001);
    assert.strictEqual((await w.dapp('mc:solana:network', [{}])).result.chainId, 'solana-testnet');
    const r2 = await w.dapp('mc:solana:connect', [{ network: 'devnet' }]); // connect must not be a silent network switch
    assert.strictEqual(r2.ok, false); assert.strictEqual(r2.code, 4001);
    w.ctl.autoAnswer = 'approve';
    assert.strictEqual((await w.dapp('mc:solana:switchNetwork', [{ network: 'devnet' }])).result.chainId, 'solana-devnet');
    assert.strictEqual((await w.dapp('mc:tron:switchNetwork', [{ network: 'shasta' }])).result.chainId, 'tron-shasta');
    assert.strictEqual((await w.dapp('mc:tron:switchNetwork', [{ network: 'mainnet' }])).result.mainnet, true);
    assert.ok(w.ctl.seen.at(-1).detail.includes('MAINNET, REAL VALUE'));
    await w.dapp('mc:tron:switchNetwork', [{ network: 'nile' }]);
    assert.strictEqual((await w.dapp('mc:aptos:switchNetwork', [{ network: 'devnet' }])).result.chainId, 'aptos-devnet');
  });
  await t('non-EVM: signMessage approval-gated; Aptos AIP-62 fullMessage; BTC BIP-322 sign works (v1.0.2)', async () => {
    const s = await w.dapp('mc:sui:signMessage', [{ message: 'hello sui' }]); // sui is on mainnet here: still gated + shown
    assert.ok(s.ok, s.error); assert.ok(w.ctl.seen.at(-1).detail.includes('hello sui')); assert.ok(w.ctl.seen.at(-1).isMainnet);
    await w.dapp('mc:sui:switchNetwork', [{ network: 'testnet' }]);
    const a = await w.dapp('mc:aptos:signMessage', [{ message: 'gm', nonce: 'n1', address: true, application: true }]);
    assert.ok(a.ok, a.error);
    assert.ok(a.result.fullMessage.startsWith('APTOS\naddress: 0x') && a.result.fullMessage.includes('application: https://dapp.example') && a.result.fullMessage.endsWith('message: gm\nnonce: n1'));
    w.ctl.autoAnswer = 'reject';
    const rj = await w.dapp('mc:near:signMessage', [{ message: 'x' }]);
    assert.strictEqual(rj.ok, false); assert.strictEqual(rj.code, 4001);
    w.ctl.autoAnswer = 'approve';
    // v1.0.2: Bitcoin message signing is implemented (BIP-322 "simple", smp-prefixed).
    const btc = await w.dapp('mc:bitcoin:signMessage', [{ message: 'hello btc' }]);
    assert.ok(btc.ok, btc.error); assert.ok(typeof btc.result.signature === 'string' && btc.result.signature.startsWith('smp'), 'BIP-322 signature must be smp-prefixed');
    assert.ok(btc.result.signature.length > 100);
    const bin = await w.dapp('mc:near:signMessage', [{ message: btoa(String.fromCharCode(0xff, 0xfe)), encoding: 'base64' }]);
    assert.strictEqual(bin.ok, false);
  });
  // ---- v1.0.2: Sui/Aptos tx signing, NEP-413, balance op (approval-gated, signing only) ----
  await t('v1.0.2 mc:sui:signTransaction approval-gated; signature verifies; reject + bad input refused', async () => {
    const MC = w.ctx.ZyncMC, T = MC._test;
    const txBytes = new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2, 1]);
    const b64tx = Buffer.from(txBytes).toString('base64');
    const r = await w.dapp('mc:sui:signTransaction', [{ transactionBlockBytes: b64tx }]);
    assert.ok(r.ok, r.error);
    assert.strictEqual(r.result.transactionBlockBytes, b64tx, 'bytes returned unchanged');
    assert.ok(w.ctl.seen.at(-1).detail.includes('SHA-256'), 'approval shows the tx bytes hash');
    assert.strictEqual(w.ctl.seen.at(-1).blind, true, 'v1.0.10: Sui signTransaction approval must carry the BLIND SIGN banner flag');
    const sig = Buffer.from(r.result.signature, 'base64');
    assert.strictEqual(sig.length, 97); assert.strictEqual(sig[0], 0);
    const acct = (await w.dapp('mc:sui:accounts', [{}])).result[0];
    const pub = Buffer.from(acct.publicKey, 'base64');
    assert.strictEqual(Buffer.from(sig.slice(65)).toString('hex'), Buffer.from(pub).toString('hex'));
    const key = await webcrypto.subtle.importKey('raw', pub, { name: 'Ed25519' }, false, ['verify']);
    assert.ok(await webcrypto.subtle.verify({ name: 'Ed25519' }, key, sig.slice(1, 65), T.suiTxDigest(txBytes)));
    w.ctl.autoAnswer = 'reject';
    assert.strictEqual((await w.dapp('mc:sui:signTransaction', [{ transactionBlockBytes: b64tx }])).code, 4001);
    w.ctl.autoAnswer = 'approve';
    assert.strictEqual((await w.dapp('mc:sui:signTransaction', [{ transactionBlockBytes: '' }])).code, -32602);
    assert.strictEqual((await w.dapp('mc:sui:signTransaction', [{ transactionBlockBytes: 'not-base64!!!' }])).code, -32602);
    assert.strictEqual((await w.dapp('mc:tron:signTransaction', [{ transaction: b64tx }])).code, -32602); // v1.0.9: TRON tx signing implemented — a non-object transaction is now an invalid-input error, not 4200
  });
  await t('v1.0.2 mc:aptos:signTransaction approval-gated; approval shows sender; signature verifies', async () => {
    const MC = w.ctx.ZyncMC, T = MC._test;
    const acct0 = (await w.dapp('mc:aptos:accounts', [{}])).result[0];
    const rawTx = new Uint8Array(64); rawTx.set(Buffer.from(acct0.address.slice(2), 'hex'), 0); // sender = our account (v1.0.3 check)
    new DataView(rawTx.buffer).setBigUint64(32, 7n, true); // sequence number 7
    const r = await w.dapp('mc:aptos:signTransaction', [{ transaction: Buffer.from(rawTx).toString('base64') }]);
    assert.ok(r.ok, r.error);
    assert.ok(w.ctl.seen.at(-1).detail.includes('Sender (verified = your account): ' + acct0.address), 'approval shows verified sender');
    assert.ok(w.ctl.seen.at(-1).detail.includes('Sequence number: 7'));
    assert.ok(r.result.signature.startsWith('0x') && r.result.authenticator.type === 'ed25519');
    const acct = (await w.dapp('mc:aptos:accounts', [{}])).result[0];
    const pub = Buffer.from(acct.publicKey, 'base64');
    assert.strictEqual(r.result.publicKey, '0x' + Buffer.from(pub).toString('hex'));
    const key = await webcrypto.subtle.importKey('raw', pub, { name: 'Ed25519' }, false, ['verify']);
    const msg = T.concat(T.aptosTxDomainHash(), rawTx);
    assert.ok(await webcrypto.subtle.verify({ name: 'Ed25519' }, key, Buffer.from(r.result.signature.slice(2), 'hex'), msg));
    // 0x-hex input is accepted too
    const r2 = await w.dapp('mc:aptos:signTransaction', [{ rawTransaction: '0x' + Buffer.from(rawTx).toString('hex') }]);
    assert.ok(r2.ok, r2.error); assert.strictEqual(r2.result.signature, r.result.signature, 'same bytes -> same (deterministic ed25519) signature');
    const badTx = new Uint8Array(64); badTx.fill(0x11, 0, 32);
    const rb = await w.dapp('mc:aptos:signTransaction', [{ transaction: Buffer.from(badTx).toString('base64') }]);
    assert.strictEqual(rb.code, 4100, 'sender mismatch refused (v1.0.3)');
  });
  await t('v1.0.2 mc:near:signMessage with recipient is NEP-413; legacy raw path kept without recipient', async () => {
    const T = w.ctx.ZyncMC._test;
    const nonceB64 = Buffer.from(new Uint8Array(32).map((_, i) => i)).toString('base64');
    const r = await w.dapp('mc:near:signMessage', [{ message: 'hello', recipient: 'test.near', nonce: nonceB64, callbackUrl: 'https://dapp.example/cb' }]);
    assert.ok(r.ok, r.error);
    assert.strictEqual(r.result.nep413, true); assert.strictEqual(r.result.nonce, nonceB64); assert.strictEqual(r.result.recipient, 'test.near');
    assert.ok(w.ctl.seen.at(-1).detail.includes('NEP-413') && w.ctl.seen.at(-1).detail.includes('test.near'));
    const acct = (await w.dapp('mc:near:accounts', [{}])).result[0];
    const pub = Buffer.from(acct.publicKey, 'base64');
    const borsh = T.nep413Payload('hello', 'test.near', new Uint8Array(32).map((_, i) => i), 'https://dapp.example/cb');
    const digest = await T.sha256(borsh);
    const key = await webcrypto.subtle.importKey('raw', pub, { name: 'Ed25519' }, false, ['verify']);
    assert.ok(await webcrypto.subtle.verify({ name: 'Ed25519' }, key, Buffer.from(r.result.signature, 'base64'), digest));
    const legacy = await w.dapp('mc:near:signMessage', [{ message: 'hello' }]);
    assert.ok(legacy.ok, legacy.error); assert.strictEqual(legacy.result.nep413, undefined, 'no recipient -> legacy raw path, unchanged');
  });
  await t('v1.0.2 mc:bitcoin:balance is grant-gated (4100 without a grant); no window for reads', async () => {
    const OTHER = { id: 'testid', url: 'https://other.example/', origin: 'https://other.example', tab: { id: 2, windowId: 1, url: 'https://other.example/' } };
    const before = w.ctl.windows.length;
    const x = await w.call('provider_request', { method: 'mc:bitcoin:balance', params: [{}] }, OTHER);
    assert.strictEqual(x.ok, false); assert.strictEqual(x.code, 4100);
    assert.strictEqual(w.ctl.windows.length, before, 'a read opens no window');
    // Positive path with a stubbed mempool API (no live network in tests).
    const realFetch = w.ctx.fetch;
    w.ctx.fetch = async (url) => ({ ok: true, status: 200, text: async () => JSON.stringify({ chain_stats: { funded_txo_sum: 5000, spent_txo_sum: 2000 }, mempool_stats: { funded_txo_sum: 700, spent_txo_sum: 100 } }) });
    try {
      const b = await w.dapp('mc:bitcoin:balance', [{}]);
      assert.ok(b.ok, b.error); assert.strictEqual(b.result.raw, '3600'); assert.strictEqual(b.result.confirmed, '3000'); assert.strictEqual(b.result.unconfirmed, '600');
    } finally { w.ctx.fetch = realFetch; }
  });
  await t('non-EVM: grants per-origin, cleared by revoke; Sui send approval-gated (v1.0.9, no longer unsupported); sendNative gated; unknown family refused', async () => {
    const OTHER = { id: 'testid', url: 'https://other.example/', origin: 'https://other.example', tab: { id: 2, windowId: 1, url: 'https://other.example/' } };
    const x = await w.call('provider_request', { method: 'mc:sui:signMessage', params: [{ message: 'x' }] }, OTHER);
    assert.strictEqual(x.ok, false); assert.strictEqual(x.code, 4100);
    assert.ok(empty(await w.call('provider_request', { method: 'mc:sui:accounts', params: [{}] }, OTHER)));
    w.ctl.autoAnswer = 'reject'; // v1.0.9: Sui send is implemented — assert the approval gate, not 4200 (no live send in tests)
    const sx = await w.dapp('mc:sui:sendNative', [{ to: '0x' + '11'.repeat(32), amount: '1' }]);
    assert.strictEqual(sx.ok, false); assert.strictEqual(sx.code, 4001);
    w.ctl.autoAnswer = 'approve';
    const a = await w.call('mc_addresses', {});
    w.ctl.autoAnswer = 'reject';
    const sr = await w.dapp('mc:solana:sendNative', [{ to: a.addresses.solana.address, amount: '0.001' }]);
    assert.strictEqual(sr.ok, false); assert.strictEqual(sr.code, 4001);
    assert.ok(w.ctl.seen.at(-1).detail.includes('Testnet/devnet transfer'));
    w.ctl.autoAnswer = 'approve';
    await w.call('revoke_permission', { origin: 'https://dapp.example' });
    assert.ok(empty(await w.dapp('mc:aptos:accounts', [{}])), 'revoke clears non-EVM grants');
    assert.strictEqual((await w.dapp('mc:evil:connect', [{}])).ok, false);
    assert.strictEqual((await w.dapp('mc:solana:signMessage', [{ message: 'x' }])).code, 4100);
  });
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
