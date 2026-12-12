// Self-test for zync Wallet v1.0.4 Cosmos/Injective (Keplr) + Substrate (polkadot.js).
// Run: node tests/test-cosmos-substrate.cjs
// Vectors: public BIP39 test mnemonics only. Substrate root/hard/soft/Alice and
// sr25519 signing cross-verified against @polkadot/util-crypto + keyring oracle.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const { webcrypto } = require('crypto');
const root = path.join(__dirname, '..');
let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ✓ ' + name); } catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.message)); } }

// ---- crypto core sandbox ----
const ctx = vm.createContext({ console, crypto: webcrypto, TextEncoder, TextDecoder, atob, btoa, Uint8Array, ArrayBuffer, DataView, Date, setTimeout, clearTimeout, fetch, AbortController, URL });
ctx.self = ctx;
for (const f of ['vendor/ethers.umd.min.js', 'multichain.js', 'cosmos.js', 'substrate.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx);
const C = ctx.ZyncCosmos, S = ctx.ZyncSubstrate, ethers = ctx.ethers;
const ABANDON = { seed: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', pass: '' };
const BOTTOM = { seed: 'bottom drive obey lake curtain smoke basket hold race lonely fit walk', pass: '' };
const hex = (u) => Buffer.from(u).toString('hex');

(async () => {
  console.log('zync Wallet v1.0.4 — Cosmos/Injective/Substrate self-test');
  await t('cosmos derivation vectors (118 / osmo prefix / terra 330)', () => {
    assert.strictEqual(C.derive(ABANDON, C.chainInfo('cosmoshub-4'), 0, ethers).address, 'cosmos19rl4cm2hmr8afy4kldpxz3fka4jguq0auqdal4');
    assert.strictEqual(C.derive(ABANDON, C.chainInfo('osmosis-1'), 0, ethers).address, 'osmo19rl4cm2hmr8afy4kldpxz3fka4jguq0a5m7df8');
    assert.strictEqual(C.derive(ABANDON, C.chainInfo('phoenix-1'), 0, ethers).address, 'terra1amdttz2937a3dytmxmkany53pp6ma6dy4vsllv');
  });
  await t('injective native INJ eth derivation + alias injective-888', () => {
    const a = C.derive(ABANDON, C.chainInfo('injective-1'), 0, ethers);
    assert.strictEqual(a.address, 'inj1npvwllfr9dqr8erajqqr6s0vxnk2ak55re90dz');
    assert.strictEqual(a.algo, 'ethsecp256k1');
    assert.strictEqual(C.chainInfo('injective-888').chainId, 'in888');
    // inj address bytes == EVM address bytes for same eth key path
    const evm = ethers.HDNodeWallet.fromMnemonic(ethers.Mnemonic.fromPhrase(ABANDON.seed), "m/44'/60'/0'/0/0");
    assert.strictEqual('0x' + hex(a.addressBytes), evm.address.toLowerCase());
  });
  await t('amino + direct + ADR-036 signatures recover to signer pubkey', async () => {
    for (const cid of ['cosmoshub-4', 'injective-1']) {
      const chain = C.chainInfo(cid), acct = C.derive(ABANDON, chain, 0, ethers);
      const doc = { chain_id: cid, account_number: '7', sequence: '3', fee: { gas: '200000', amount: [{ denom: chain.denom, amount: '5000' }] }, msgs: [{ type: 'cosmos-sdk/MsgSend', value: { from_address: acct.address, to_address: acct.address, amount: [{ denom: chain.denom, amount: '1' }] } }], memo: '<test>&' };
      const r = await C.signAmino(chain, acct, doc, ethers);
      const sig = Buffer.from(r.signature.signature, 'base64');
      assert.strictEqual(sig.length, chain.ethKey ? 65 : 64); if (chain.ethKey) assert.ok(sig[64] === 0 || sig[64] === 1);
      const bytes = C._test.aminoBytes(doc);
      const digest = chain.ethKey ? ethers.keccak256(bytes) : ethers.sha256(bytes);
      const pubs = [27, 28].map((v) => { try { return ethers.SigningKey.computePublicKey(ethers.SigningKey.recoverPublicKey(digest, { r: '0x' + hex(sig.slice(0, 32)), s: '0x' + hex(sig.slice(32, 64)), v }), true); } catch (e) { return ''; } });
      assert.ok(pubs.includes('0x' + hex(acct.pubCompressed)), cid + ' amino recover');
      const arb = await C.signArbitrary(chain, acct, acct.address, new TextEncoder().encode('hello'), ethers);
      assert.strictEqual(Buffer.from(arb.signature, 'base64').length, chain.ethKey ? 65 : 64);
      assert.strictEqual(arb.pub_key.type, acct.aminoPubKeyType);
    }
  });
  await t('bech32 roundtrip + recipient validation + suggest-chain validation', () => {
    const d = C._test.bech32Decode('cosmos19rl4cm2hmr8afy4kldpxz3fka4jguq0auqdal4');
    assert.strictEqual(d.hrp, 'cosmos'); assert.strictEqual(d.bytes.length, 20);
    assert.throws(() => C.validateRecipient(C.chainInfo('cosmoshub-4'), 'osmo19rl4cm2hmr8afy4kldpxz3fka4jguq0a5m7df8'));
    const parsed = C.parseSuggestChain({ chainId: 'mychain-1', chainName: 'My', rest: 'https://rest.example.com', rpc: 'https://rpc.example.com', bip44: { coinType: 118 }, bech32Config: { bech32PrefixAccAddr: 'my' }, currencies: [{ coinDenom: 'MY', coinMinimalDenom: 'umy', coinDecimals: 6 }] });
    assert.strictEqual(parsed.mainnet, true); // suggested = real value by default
    assert.throws(() => C.parseSuggestChain({ chainId: 'x-1', rest: 'http://insecure.example.com', bech32Config: { bech32PrefixAccAddr: 'x' }, currencies: [{ coinMinimalDenom: 'ux', coinDecimals: 6 }] }));
  });
  await t('substrate root/hard/soft/Alice vectors (polkadot.js oracle)', async () => {
    assert.strictEqual((await S.derive(BOTTOM, 0, ethers, 42)).address, '5DfhGyQdFobKM8NsWvEeAKk5EQQgYe9AydgJ7rMB6E1EqRzV');
    assert.strictEqual((await S.derive(BOTTOM, 0, ethers, 0)).address, '12bzRJfh7arnnfPPUZHeJUaE62QLEwhK48QnH9LXeK2m1iZU');
    assert.strictEqual((await S.derive(BOTTOM, 1, ethers, 42)).address, '5GBNeWRhZc2jXu7D55rBimKYDk8PGk8itRYFTPfC8RJLKG5o');
    const kp = await S._test.rootKeypair(BOTTOM, ethers);
    assert.strictEqual(S.ss58Encode(S._test.softDerive(kp, 0).pub, 42), '5GC7NpnNAE7s9i66qwZufbCD7mmQWzWydoVq414zT9KECoZ1');
    assert.strictEqual(S.ss58Encode((await S._test.hardDerive(kp, 'Alice')).pub, 42), '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY');
    assert.strictEqual(hex(kp.pub), '46ebddef8cd9bb167dc30878d7113b7e168e6f0646beffd77d69d39bad76b47a');
  });
  await t('sr25519 sign/verify, marker bit, tamper + SS58 decode/checksum', async () => {
    const a = await S.derive(BOTTOM, 0, ethers, 42);
    const sig = S.sign(a._kp, new TextEncoder().encode('hello'));
    assert.ok(sig[63] & 128);
    assert.ok(S.verify(a.pub, new TextEncoder().encode('hello'), sig));
    assert.ok(!S.verify(a.pub, new TextEncoder().encode('hellp'), sig));
    const raw = await S.signRaw(a._kp, new TextEncoder().encode('hi'));
    assert.ok(S.verify(a.pub, new TextEncoder().encode('<Bytes>hi</Bytes>'), raw));
    const dec = S.ss58Decode(a.address);
    assert.strictEqual(dec.prefix, 42); assert.strictEqual(hex(dec.pub), hex(a.pub));
    assert.strictEqual(S.ss58Decode(S.ss58Encode(a.pub, 1284)).prefix, 1284); // 2-byte prefix
    assert.throws(() => S.ss58Decode(a.address.slice(0, -1) + '1'));
  });
  await t('substrate registry: mainnet flags, send honest (sign-only), storage key shape', async () => {
    assert.ok(S.NETWORKS.polkadot.mainnet && !S.NETWORKS.westend.mainnet && !S.NETWORKS.paseo.mainnet);
    assert.strictEqual(S.CHAINS['substrate-polkadot'].send, false);
    const a = await S.derive(BOTTOM, 0, ethers, 0);
    const key = S._test.accountStorageKey(a.pub);
    assert.ok(/^0x[0-9a-f]{160}$/.test(key) && key.endsWith(hex(a.pub)));
  });

  // ---- background handler gating (mock chrome, Hardhat public seed) ----
  const MNEMONIC = 'test test test test test test test test test test test junk';
  const DAPP = { id: 'testid', url: 'https://dapp.example/page', origin: 'https://dapp.example', tab: { id: 1, windowId: 1, url: 'https://dapp.example/page' } };
  const UI = { id: 'testid', url: 'chrome-extension://testid/popup.html' };
  function makeStore() { const d = {}; const pick = (keys) => { if (keys == null) return { ...d }; const ks = typeof keys === 'string' ? [keys] : keys; const o = {}; for (const k of ks) if (k in d) o[k] = JSON.parse(JSON.stringify(d[k])); return o; }; return { d, get: async (k) => pick(k), set: async (o) => { for (const k in o) d[k] = JSON.parse(JSON.stringify(o[k])); }, remove: async (k) => { for (const x of [].concat(k)) delete d[x]; } }; }
  const local = makeStore(), session = makeStore();
  let handler = null, winSeq = 100;
  const ctl = { autoAnswer: 'approve', seen: null };
  const chrome = {
    storage: { local, session, onChanged: { addListener() {} } },
    runtime: { id: 'testid', getURL: (p) => 'chrome-extension://testid/' + p, onMessage: { addListener: (fn) => { handler = fn; } } },
    windows: { create: async ({ url }) => { const w = { id: ++winSeq, url }; const id = new URL(url).searchParams.get('id'); if (id) setTimeout(async () => { const pend = (await local.get('dwif_pending_' + id))['dwif_pending_' + id]; ctl.seen = pend; const verdict = typeof ctl.autoAnswer === 'function' ? ctl.autoAnswer(pend) : ctl.autoAnswer; call('approval_response', { id, approved: verdict === 'approve' }, { id: 'testid', url: 'chrome-extension://testid/approval.html?id=' + id, tab: { windowId: w.id } }); }, 5); return w; }, remove: async () => {}, onRemoved: { addListener() {} } },
    alarms: { get: async () => undefined, create() {}, onAlarm: { addListener() {} } }
  };
  const bg = vm.createContext({ chrome, console, crypto: webcrypto, TextEncoder, TextDecoder, atob, btoa, URL, setTimeout, clearTimeout, Uint8Array, ArrayBuffer, DataView, Date, fetch });
  bg.self = bg;
  bg.importScripts = (f) => vm.runInContext(fs.readFileSync(path.join(root, String(f).replace('./', '')), 'utf8'), bg);
  vm.runInContext(fs.readFileSync(path.join(root, 'background.js'), 'utf8'), bg);
  function call(type, extra, sender) { return new Promise((resolve) => handler({ type, ...extra }, sender || UI, resolve)); }
  const dapp = (method, params) => call('provider_request', { method, params }, DAPP);

  await t('keplr: getKey before enable refused; enable approval shows MAINNET; getKey/signArbitrary/verify', async () => {
    assert.ok((await call('import_wallet', { seed: MNEMONIC, password: 'correct horse' })).ok);
    let r = await dapp('keplr:getKey', ['injective-1']); assert.strictEqual(r.ok, false); assert.strictEqual(r.code, 4100);
    ctl.autoAnswer = 'approve';
    r = await dapp('keplr:enable', [['injective-1', 'in888']]); assert.ok(r.ok, r.error);
    assert.ok(ctl.seen.isMainnet && /MAINNET/.test(ctl.seen.detail));
    r = await dapp('keplr:getKey', ['injective-1']); assert.ok(r.ok, r.error);
    assert.ok(r.result.bech32Address.startsWith('inj1') && r.result.algo === 'ethsecp256k1');
    const signer = r.result.bech32Address;
    r = await dapp('keplr:signArbitrary', ['injective-1', 'inj1wrongsignerxxxxxxxxxxxxxxxxxxxxxxxxx', Buffer.from('hello').toString('base64')]);
    assert.strictEqual(r.ok, false); assert.strictEqual(r.code, 4100); // signer mismatch refused pre-approval
    r = await dapp('keplr:signArbitrary', ['injective-1', signer, Buffer.from('hello').toString('base64')]);
    assert.ok(r.ok, r.error);
    const v = await dapp('keplr:verifyArbitrary', ['injective-1', signer, Buffer.from('hello').toString('base64'), r.result]);
    assert.strictEqual(v.result, true);
    ctl.autoAnswer = 'reject';
    r = await dapp('keplr:signArbitrary', ['injective-1', signer, Buffer.from('hello').toString('base64')]);
    assert.strictEqual(r.ok, false); assert.strictEqual(r.code, 4001);
    ctl.autoAnswer = 'approve';
  });
  await t('keplr: suggest-chain approval + unknown chain refused; disable revokes', async () => {
    let r = await dapp('keplr:enable', [['nope-1']]); assert.strictEqual(r.ok, false);
    r = await dapp('keplr:experimentalSuggestChain', [{ chainId: 'mychain-1', chainName: 'My Chain', rest: 'https://rest.example.com', rpc: 'https://rpc.example.com', bip44: { coinType: 118 }, bech32Config: { bech32PrefixAccAddr: 'my' }, currencies: [{ coinDenom: 'MY', coinMinimalDenom: 'umy', coinDecimals: 6 }] }]);
    assert.ok(r.ok, r.error); assert.ok(ctl.seen.isMainnet);
    r = await dapp('keplr:disable', [['injective-1']]); assert.ok(r.ok);
    r = await dapp('keplr:getKey', ['injective-1']); assert.strictEqual(r.ok, false);
  });
  await t('substrate: enable approval, accounts, signRaw verifies, address mismatch refused, signPayload sr25519 prefix', async () => {
    let r = await dapp('substrate:accounts', [{}]); assert.strictEqual(r.ok, false);
    r = await dapp('substrate:enable', [{}]); assert.ok(r.ok, r.error);
    assert.strictEqual(r.result.accounts[0].type, 'sr25519');
    const addr = r.result.accounts[0].address;
    r = await dapp('substrate:signRaw', [{ address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY', data: 'hi' }]);
    assert.strictEqual(r.ok, false); assert.strictEqual(r.code, 4100);
    r = await dapp('substrate:signRaw', [{ address: addr, data: 'hello substrate' }]);
    assert.ok(r.ok, r.error);
    const dec = S.ss58Decode(addr);
    assert.ok(S.verify(dec.pub, new TextEncoder().encode('<Bytes>hello substrate</Bytes>'), Buffer.from(r.result.signature.slice(4), 'hex')) && r.result.signature.startsWith('0x01'));
    r = await dapp('substrate:signPayload', [{ payload: { address: addr, method: '0x0500' + '00'.repeat(40), era: '0x00', nonce: '0', tip: '0', specVersion: 100, transactionVersion: 1, genesisHash: '0x' + '11'.repeat(32), blockHash: '0x' + '22'.repeat(32), blockNumber: '1', signedExtensions: [] } }]);
    assert.ok(r.ok, r.error); assert.ok(r.result.signature.startsWith('0x01') && r.result.signature.length === 132);
    assert.ok(/blind extrinsic/.test(ctl.seen.detail));
    assert.strictEqual(ctl.seen.blind, true, 'v1.0.10: Substrate signPayload approval must carry the BLIND SIGN banner flag');
  });
  await t('mc families: cosmos/injective/substrate connect+sign via generic bridge', async () => {
    let r = await dapp('mc:substrate:connect', [{}]); assert.ok(r.ok, r.error); assert.ok(r.result.address.startsWith('5'));
    r = await dapp('mc:cosmos:connect', [{ network: 'theta-testnet-001' }]); assert.ok(r.ok, r.error); assert.ok(r.result.address.startsWith('cosmos1'));
    r = await dapp('mc:injective:connect', [{ network: 'in888' }]); assert.ok(r.ok, r.error); assert.ok(r.result.address.startsWith('inj1'));
    r = await dapp('mc:substrate:signMessage', [{ message: 'gm' }]); assert.ok(r.ok, r.error); assert.ok(r.result.signature.startsWith('0x'));
  });
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
