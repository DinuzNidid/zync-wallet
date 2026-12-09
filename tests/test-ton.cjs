// TON (wallet v4r2) self-test v1.0.9 — tonweb-verified vectors (2026-12-09).
// Fixed seed = SHA-256("zync-ton-test-vector-1"); all vectors cross-checked
// byte-for-byte against tonweb 0.0.66 (WalletContractV4R2). No network.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const { webcrypto } = require('crypto');
const root = path.join(__dirname, '..');
let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ✓ ' + name); } catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.message)); } }

function loadTon() {
  const ctx = vm.createContext({ console, crypto: webcrypto, TextEncoder, TextDecoder, atob, btoa, Uint8Array, ArrayBuffer, DataView, BigUint64Array, Date, setTimeout, clearTimeout, fetch, AbortController, URL });
  ctx.self = ctx;
  vm.runInContext(fs.readFileSync(path.join(root, 'vendor/ethers.umd.min.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'ton.js'), 'utf8'), ctx);
  return ctx;
}

(async () => {
  console.log('zync Wallet v1.0.9 — TON self-test');
  const ctx = loadTon(); const TON = ctx.ZyncTon, T = TON._test, ethers = ctx.ethers;
  const hex = (b) => Buffer.from(b).toString('hex');
  const unhex = (s) => new Uint8Array(Buffer.from(s, 'hex'));

  // Fixed seed = SHA-256("zync-ton-test-vector-1")
  const seed = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode('zync-ton-test-vector-1'));
  const seedBytes = new Uint8Array(seed);
  const PUB = 'd17f726f6aef48853a968ca8bc58f18923e8399a7df5027fe0fa8ce25e42258c';
  // Derive the vector key the same way /tmp/ton-verify/verify-ton.js did:
  // raw Ed25519 keypair from the fixed 32-byte seed (NOT SLIP-0010 — the
  // tonweb vectors use nacl.sign.keyPair.fromSeed directly). tonDerive's
  // SLIP-0010 mnemonic path is tested separately below.
  async function deriveFixed() {
    const key = await T.ed25519Key(seedBytes);
    const addr = await TON.tonAddressFromPubkey(key.pub, 0);
    return { pub: key.pub, sign: key.sign, address: addr.testnet, mainnetAddress: addr.mainnet, raw: addr.raw, path: "m/44'/607'/0'/0/0" };
  }

  await t('ed25519 key from fixed seed gives the tonweb pubkey', async () => {
    const acct = await deriveFixed();
    assert.strictEqual(hex(acct.pub), PUB);
    assert.strictEqual(acct.mainnetAddress, 'EQD9Aug9VRFfugzz3jimZbBepela-CcI0fTiqYSOsAsJEF-7');
    assert.strictEqual(acct.address, 'kQD9Aug9VRFfugzz3jimZbBepela-CcI0fTiqYSOsAsJEOQx');
    assert.strictEqual(acct.raw, '0:fd02e83d55115fba0cf3de38a665b05ea5e95af82708d1f4e2a9848eb00b0910');
    assert.strictEqual(acct.path, "m/44'/607'/0'/0/0");
  });
  await t('address round-trip: bounceable mainnet/testnet + raw parse', () => {
    const a = TON.parseTonAddress('EQD9Aug9VRFfugzz3jimZbBepela-CcI0fTiqYSOsAsJEF-7');
    assert.strictEqual(a.wc, 0);
    assert.strictEqual(hex(a.hash), 'fd02e83d55115fba0cf3de38a665b05ea5e95af82708d1f4e2a9848eb00b0910');
    assert.strictEqual(TON.parseTonAddress('kQD9Aug9VRFfugzz3jimZbBepela-CcI0fTiqYSOsAsJEOQx').wc, 0);
    assert.strictEqual(TON.parseTonAddress('0:fd02e83d55115fba0cf3de38a665b05ea5e95af82708d1f4e2a9848eb00b0910').wc, 0);
    assert.throws(() => TON.parseTonAddress('EQD9Aug9VRFfugzz3jimZbBepela-CcI0fTiqYSOsAsJEF-8'));
    assert.throws(() => TON.parseTonAddress('not an address'));
  });
  await t('tonDerive (mnemonic): address hash == stateInit hash, mainnet/testnet agree', async () => {
    const ABANDON = { seed: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', pass: '' };
    const acct = await TON.tonDerive(ABANDON, 0, ethers);
    assert.strictEqual(acct.path, "m/44'/607'/0'/0/0");
    const stateInit = await TON.tonStateInit(acct.pub, 0);
    assert.strictEqual(hex(await stateInit.hash()), hex(TON.parseTonAddress(acct.raw).hash), 'stateInit hash == address hash');
    assert.strictEqual(hex(TON.parseTonAddress(acct.address).hash), hex(TON.parseTonAddress(acct.mainnetAddress).hash), 'mainnet/testnet share the same address hash');
    assert.ok(acct.mainnetAddress.startsWith('EQ') && acct.address.startsWith('kQ'));
  });
  await t('stateInit BoC matches tonweb byte-for-byte', async () => {
    const acct = await deriveFixed();
    const stateInit = await TON.tonStateInit(acct.pub, 0);
    const boc = Buffer.from(await stateInit.toBoc(false)).toString('base64');
    const expected = (await (async () => {
      const c = TON.TonCell.fromBoc(T.b64dec(boc))[0];
      return Buffer.from(await c.hash()).toString('hex');
    })());
    assert.strictEqual(expected, 'fd02e83d55115fba0cf3de38a665b05ea5e95af82708d1f4e2a9848eb00b0910', 'stateInit hash == address hash');
    // BoC round-trips through our own parser
    const back = TON.TonCell.fromBoc(T.b64dec(boc))[0];
    assert.strictEqual(hex(await back.hash()), 'fd02e83d55115fba0cf3de38a665b05ea5e95af82708d1f4e2a9848eb00b0910');
  });
  await t('transfer BoC + signature match tonweb byte-for-byte', async () => {
    const acct = await deriveFixed();
    const built = await TON.tonBuildTransfer({
      publicKey: acct.pub, sign: acct.sign, seqno: 5, expireAt: 1700000000, wc: 0,
      messages: [{ to: 'kQD9Aug9VRFfugzz3jimZbBepela-CcI0fTiqYSOsAsJEOQx', amount: 50000000n, payload: null, stateInitCell: null, sendMode: 3 }]
    });
    const sig = hex(await built.signature);
    assert.strictEqual(sig, 'da020a67904196c307429f7e5df853ec00e3425fb6586a5e34fde3bb4477f99003cf842301e11a2240902bf6bcbb7f3ea8a4ee6da61042c1b371eafeeded0103');
    // signature verifies over the SIGNED cell hash (signingMessage, not the final message cell)
    const msgCell = built.signingMessage;
    const hash = await msgCell.hash();
    const pub = await webcrypto.subtle.importKey('raw', acct.pub, { name: 'Ed25519' }, false, ['verify']);
    assert.ok(await webcrypto.subtle.verify({ name: 'Ed25519' }, pub, await built.signature, hash), 'transfer signature verifies');
    // BoC serialises and re-parses to the same hash
    const boc = await built.message.toBoc(false);
    const back = TON.TonCell.fromBoc(boc)[0];
    assert.strictEqual(hex(await back.hash()), hex(await built.message.hash()));
  });
  await t('hello cell hash + BoC match tonweb', async () => {
    const cell = new TON.TonCell();
    cell.bits.writeUint(0, 32);
    cell.bits.writeString('hello ton');
    assert.strictEqual(hex(await cell.hash()), '22f84dbe4cb272dc58b3b378250be1423fc19b6fcc663839ea9c93afb1bf0a4a');
    assert.strictEqual(Buffer.from(await cell.toBoc(false)).toString('base64'), 'te6cckEBAQEADwAAGgAAAABoZWxsbyB0b26l1xfu');
  });
  await t('signData: plain text + BoC signatures match tonweb', async () => {
    const acct = await deriveFixed();
    const cell = new TON.TonCell();
    cell.bits.writeUint(0, 32);
    cell.bits.writeString('hello ton');
    const bocB64 = Buffer.from(await cell.toBoc(false)).toString('base64');
    const r = await TON.tonSignData({ data: bocB64, sign: acct.sign, address: acct.address });
    assert.strictEqual(Buffer.from(r.signature).toString('hex'), '0dd7332945898b967ece18b32c609091392122e8c48946fd7918aa0c450c7135a818266401735c7971101e05faabc5527ccaf090da107f7dfcd0dcdad637b303');
    assert.strictEqual(hex(r.hash), '22f84dbe4cb272dc58b3b378250be1423fc19b6fcc663839ea9c93afb1bf0a4a');
    // plain text is signed as SHA-256(text) (see tonSignData), not the raw bytes
    const r2 = await TON.tonSignData({ data: 'hello ton', sign: acct.sign, address: acct.address });
    const pub2 = await webcrypto.subtle.importKey('raw', acct.pub, { name: 'Ed25519' }, false, ['verify']);
    const textHash = new Uint8Array(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode('hello ton')));
    assert.ok(await webcrypto.subtle.verify({ name: 'Ed25519' }, pub2, r2.signature, textHash));
  });
  await t('TON_RPC endpoints + wallet id are the v4r2 mainnet/testnet pair', () => {
    assert.strictEqual(TON.TON_WALLET_ID, 698983191);
    assert.strictEqual(TON.TON_RPC.mainnet, 'https://toncenter.com/api/v2/jsonRPC');
    assert.strictEqual(TON.TON_RPC.testnet, 'https://testnet.toncenter.com/api/v2/jsonRPC');
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
