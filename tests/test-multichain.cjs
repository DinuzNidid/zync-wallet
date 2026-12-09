// Multichain + auto-detect tests v1.0.0 — test keys only (public vectors).
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const { webcrypto } = require('crypto');
const root = path.join(__dirname, '..');
let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ✓ ' + name); } catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.message)); } }

function loadMC() {
  const ctx = vm.createContext({ console, crypto: webcrypto, TextEncoder, TextDecoder, atob, btoa, Uint8Array, ArrayBuffer, DataView, BigUint64Array, Date, setTimeout, clearTimeout, fetch, AbortController, URL });
  ctx.self = ctx;
  vm.runInContext(fs.readFileSync(path.join(root, 'vendor/ethers.umd.min.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'multichain.js'), 'utf8'), ctx);
  return ctx;
}

(async () => {
  console.log('zync Wallet v1.0.2 — multichain self-test');
  const ctx = loadMC(); const MC = ctx.ZyncMC, T = MC._test, ethers = ctx.ethers;
  const ABANDON = { seed: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', pass: '' };

  await t('hash vectors: blake2b-256 + sha3-256 of "abc"/empty', () => {
    assert.strictEqual(T.hex(T.blake2b(new TextEncoder().encode('abc'), 32)), 'bddd813c634239723171ef3fee98579b94964e3bb1cb3e427262c8c068d52319');
    assert.strictEqual(T.hex(T.sha3_256(new TextEncoder().encode('abc'))), '3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532');
    assert.strictEqual(T.hex(T.sha3_256(new Uint8Array(0))), 'a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a');
  });
  await t('base58/bech32 roundtrip + checksum rejection', async () => {
    assert.strictEqual(T.base58Encode(new TextEncoder().encode('hello world')), 'StV1DL6CwTryKyV');
    assert.strictEqual(new TextDecoder().decode(T.base58Decode('StV1DL6CwTryKyV')), 'hello world');
    const d = T.bech32Decode('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu');
    assert.strictEqual(d.hrp, 'bc'); assert.strictEqual(d.program.length, 20);
    assert.throws(() => T.bech32Decode('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyx'));
    await assert.rejects(() => T.base58CheckDecode('TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdX'));
  });
  await t('BIP-84 BTC vector (abandon…about) mainnet + testnet', async () => {
    const all = await MC.deriveAll(ABANDON, 0, ethers);
    assert.strictEqual(all.bitcoin.address, 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu'); // BIP-84 spec vector
    assert.strictEqual(all['bitcoin-testnet'].address, 'tb1q6rz28mcfaxtmd6v789l9rrlrusdprr9pqcpvkl');
  });
  await t('ed25519 family addresses (SLIP-0010, abandon…about, index 0)', async () => {
    const all = await MC.deriveAll(ABANDON, 0, ethers);
    assert.strictEqual(all.solana.address, 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk');
    assert.strictEqual(all.sui.address, '0x5e93a736d04fbb25737aa40bee40171ef79f65fae833749e3c089fe7cc2161f1');
    assert.strictEqual(all.aptos.address, '0xeb663b681209e7087d681c5d3eed12aaa8e1915e7c87794542c3f96e94b3d3bf');
    assert.strictEqual(all.near.address, '5510e2b44cae6eb807e3e0e45d579dda058c274abcba15e5cb84636f5d1ee412');
    assert.strictEqual(all.tron.address, 'TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH');
    assert.ok(!JSON.stringify(all).match(/privateKey|sign/), 'deriveAll must not leak keys');
  });
  await t('account index changes every family; passphrase changes wallet', async () => {
    const a = await MC.deriveAll(ABANDON, 0, ethers), b = await MC.deriveAll(ABANDON, 1, ethers);
    for (const k of Object.keys(a)) assert.notStrictEqual(a[k].address, b[k].address, k);
    const c = await MC.deriveAll({ seed: ABANDON.seed, pass: 'x' }, 0, ethers);
    assert.notStrictEqual(a.solana.address, c.solana.address);
  });
  await t('signatures verify (solana/sui/tron) with independent check', async () => {
    const sol = await MC.signMessage('solana-devnet', ABANDON, 0, 'hello', ethers);
    const acct = await MC.deriveFamily(ABANDON, 'solana', 0, ethers, false);
    const pub = await webcrypto.subtle.importKey('raw', acct.pub, { name: 'Ed25519' }, false, ['verify']);
    assert.ok(await webcrypto.subtle.verify({ name: 'Ed25519' }, pub, T.base58Decode(sol.signature), new TextEncoder().encode('hello')));
    const tron = await MC.signMessage('tron-nile', ABANDON, 0, 'hello', ethers);
    const digest = ethers.keccak256(new Uint8Array([...new TextEncoder().encode('\x19TRON Signed Message:\n5'), ...new TextEncoder().encode('hello')]));
    const recovered = ethers.recoverAddress(digest, '0x' + tron.signature.slice(0, 130));
    const node = ethers.HDNodeWallet.fromMnemonic(ethers.Mnemonic.fromPhrase(ABANDON.seed), "m/44'/195'/0'/0/0");
    assert.strictEqual(recovered, node.address);
  });
  await t('amount parse/format + recipient validation gates', async () => {
    assert.strictEqual(MC.parseUnits('1.5', 9), 1500000000n);
    assert.strictEqual(MC.formatUnits(1500000000n, 9), '1.5');
    assert.throws(() => MC.parseUnits('0', 9)); assert.throws(() => MC.parseUnits('-1', 9)); assert.throws(() => MC.parseUnits('1.0000000001', 9));
    await MC.validateRecipient('solana-devnet', 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk');
    await assert.rejects(() => MC.validateRecipient('bitcoin-mainnet', 'tb1q6rz28mcfaxtmd6v789l9rrlrusdprr9pqcpvkl'));
    await assert.rejects(() => MC.validateRecipient('tron-mainnet', 'TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdX'));
    await assert.rejects(() => MC.validateRecipient('sui-testnet', 'not-a-sui-address'), /Invalid Sui/);
    assert.throws(() => MC.parseUnits('0', 8), /greater than zero/);
  });
  await t('chain registry: testnet default set + mainnet flagged, sui/aptos send on (v1.0.9)', () => {
    assert.strictEqual(MC.CHAINS['solana-devnet'].mainnet, false);
    assert.strictEqual(MC.CHAINS['solana-mainnet'].mainnet, true);
    assert.strictEqual(MC.CHAINS['sui-mainnet'].send, true);
    assert.strictEqual(Object.keys(MC.CHAINS).length, 16);
  });
  // ---- v1.0.2: Sui / Aptos transaction signing, BIP-322, NEP-413 ----
  await t('v1.0.2 Sui tx signing: intent [0,0,0] digest, flag 0x00 || sig || pubkey, bytes unchanged', async () => {
    const txBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const r = await MC.signSuiTransaction('sui-testnet', ABANDON, 0, txBytes, ethers);
    assert.strictEqual(r.transactionBlockBytes, Buffer.from(txBytes).toString('base64'), 'raw bytes must be returned unchanged');
    assert.strictEqual(r.digest, T.hex(T.suiTxDigest(txBytes)));
    const sigBytes = Buffer.from(r.signature, 'base64');
    assert.strictEqual(sigBytes.length, 97, 'flag(1) + ed25519 sig(64) + pubkey(32)');
    assert.strictEqual(sigBytes[0], 0);
    const acct = await MC.deriveFamily(ABANDON, 'sui', 0, ethers, false);
    assert.strictEqual(T.hex(sigBytes.slice(65)), T.hex(acct.pub), 'pubkey suffix must be the signer pubkey');
    const pub = await webcrypto.subtle.importKey('raw', acct.pub, { name: 'Ed25519' }, false, ['verify']);
    assert.ok(await webcrypto.subtle.verify({ name: 'Ed25519' }, pub, sigBytes.slice(1, 65), T.suiTxDigest(txBytes)), 'ed25519 verifies over the intent digest');
    await assert.rejects(() => MC.signSuiTransaction('aptos-testnet', ABANDON, 0, txBytes, ethers));
    await assert.rejects(() => MC.signSuiTransaction('sui-testnet', ABANDON, 0, new Uint8Array(0), ethers));
  });
  await t('v1.0.2 Aptos tx signing: domain hash + signer-aptos KAT (not raw BCS alone)', async () => {
    // signer-aptos KAT: SHA3-256("APTOS::RawTransaction") domain prefix is REQUIRED —
    // signing the raw BCS bytes alone gives a different (wrong) signature.
    assert.strictEqual(T.hex(T.aptosTxDomainHash()), 'b5e97db07fa0bd0e5598aa3643a9bc6f6693bddc1a9fec9e674a461eaa00b193');
    const kat = await T.aptosSignRawTx(T.unhex('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60'), T.unhex('deadbeef00010203'));
    assert.strictEqual(kat.signature, 'b63e642190fb953456a210605d6a72aae8719e974306e9c25d17a4c4d44b412d106b3c261a1a961c0f3121be47b8d02509a1dfac9d45b3a284687ad42c4ac201');
    const rawTx = T.unhex('deadbeef00010203');
    const r = await MC.signAptosTransaction('aptos-testnet', ABANDON, 0, rawTx, ethers);
    assert.ok(r.signature.startsWith('0x') && r.signature.length === 130);
    assert.strictEqual(r.authenticator.type, 'ed25519');
    assert.strictEqual(r.authenticator.signature, r.signature); assert.strictEqual(r.authenticator.publicKey, r.publicKey);
    const acct = await MC.deriveFamily(ABANDON, 'aptos', 0, ethers, false);
    assert.strictEqual(r.publicKey, '0x' + T.hex(acct.pub));
    const pub = await webcrypto.subtle.importKey('raw', acct.pub, { name: 'Ed25519' }, false, ['verify']);
    const msg = T.concat(T.aptosTxDomainHash(), rawTx);
    assert.ok(await webcrypto.subtle.verify({ name: 'Ed25519' }, pub, T.unhex(r.signature.slice(2)), msg), 'ed25519 verifies over domain || BCS bytes');
  });
  function parseBip322Sig(sigB64) { // returns { r, s, pub } for an smp-prefixed simple signature
    assert.ok(sigB64.startsWith('smp'), 'BIP-322 v2.1.0 simple signatures carry the smp prefix');
    const raw = Buffer.from(sigB64.slice(3), 'base64');
    assert.strictEqual(raw[0], 2, 'witness stack has 2 items');
    let off = 1;
    const l1 = raw[off++]; const der = raw.slice(off, off + l1); off += l1;
    const l2 = raw[off++]; const pub = raw.slice(off, off + l2);
    assert.strictEqual(l2, 33);
    let p = 2;
    assert.strictEqual(der[p++], 0x02); const rLen = der[p++]; const r = der.slice(p, p + rLen); p += rLen;
    assert.strictEqual(der[p++], 0x02); const sLen = der[p++]; const s = der.slice(p, p + sLen); p += sLen;
    assert.strictEqual(der[p], 0x01, 'SIGHASH_ALL');
    const strip = (b) => { let h = Buffer.from(b).toString('hex'); while (h.startsWith('00')) h = h.slice(2); return '0x' + h.padStart(64, '0'); };
    return { r: strip(r), s: strip(s), pub: Buffer.from(pub).toString('hex') };
  }
  async function bip322Verifies(addr, message, sigB64) {
    const { sighash } = await T.bip322Sighash(addr, message);
    const { r, s, pub } = parseBip322Sig(sigB64);
    for (const v of [27, 28]) {
      const sig = ethers.Signature.from({ r, s, v });
      const rec = ethers.SigningKey.recoverPublicKey('0x' + T.hex(sighash), sig);
      if (ethers.SigningKey.computePublicKey(rec, true).slice(2) === pub) return true;
    }
    return false;
  }
  await t('v1.0.2 BIP-322: published vectors (message hash, toSpend txid, smp signature verifies)', async () => {
    assert.strictEqual(T.hex(await T.bip322HashMessage(new TextEncoder().encode(''))), 'c90c269c4f8fcbe6880f72a721ddfbf1914268a794cbb21cfafee13770ae19f1');
    assert.strictEqual(T.hex(await T.bip322HashMessage(new TextEncoder().encode('Hello World'))), 'f0eb03b1a75ac6d9847f55c624a99169b5dccba2a31f5b23bea77ba270de0a7a');
    const addr = 'bc1q9vza2e8x573nczrlzms0wvx3gsqjx7vavgkx0l';
    const { toSpendTxid } = await T.bip322Sighash(addr, 'Hello World');
    assert.strictEqual(toSpendTxid, 'b79d196740ad5217771c1098fc4a4b51e0535c32236c71f1ea4d61a2d603352b');
    // Published simple signature from BIP-322 basic-test-vectors.json (WIF L3VFeEuj…).
    const published = 'smpAkcwRAIgZRfIY3p7/DoVTty6YZbWS71bc5Vct9p9Fia83eRmw2QCICK/ENGfwLtptFluMGs2KsqoNSk89pO7F29zJLUx9a/sASECx/EgAxlkQpQ9hYjgGu6EBCPMVPwVIVJqO4XCsMvViHI=';
    assert.ok(await bip322Verifies(addr, 'Hello World', published), 'published vector signature must recover the witness pubkey');
    assert.ok(!(await bip322Verifies(addr, 'Hello Worle', published)), 'wrong message must not verify');
  });
  await t('v1.0.2 BIP-322: own signing (WIF vector key) verifies; length guards', async () => {
    const addr = 'bc1q9vza2e8x573nczrlzms0wvx3gsqjx7vavgkx0l';
    const wif = await T.base58CheckDecode('L3VFeEujGtevx9w18HD1fhRbCH67Az2dpCymeRE1SoPK6XQtaN2k');
    assert.strictEqual(wif[0], 0x80); assert.strictEqual(wif[wif.length - 1], 0x01, 'compressed WIF');
    const mine = await T.bip322SignMessage(T.hex(wif.slice(1, 33)), addr, 'Hello World', ethers);
    assert.strictEqual(mine.toSpendTxid, 'b79d196740ad5217771c1098fc4a4b51e0535c32236c71f1ea4d61a2d603352b');
    assert.ok(await bip322Verifies(addr, 'Hello World', mine.signature), 'own signature must verify the same way');
    const seedSig = await MC.signMessage('bitcoin-testnet', ABANDON, 0, 'hello btc', ethers);
    assert.ok(seedSig.signature.startsWith('smp'));
    assert.ok(await bip322Verifies(seedSig.address, 'hello btc', seedSig.signature), 'seed-derived BTC signature verifies');
    await assert.rejects(() => MC.signMessage('bitcoin-testnet', ABANDON, 0, '', ethers));
    await assert.rejects(() => MC.signMessage('bitcoin-testnet', ABANDON, 0, 'x'.repeat(4001), ethers));
    await assert.rejects(() => T.bip322SignMessage(T.hex(wif.slice(1, 33)), T.bech32Encode('bc', 0, new Uint8Array(32).fill(7)), 'Hello World', ethers), /P2WPKH/, 'a v0 address with a 32-byte program is not P2WPKH');
  });
  await t('v1.0.2 NEP-413: hand-computed Borsh layout, signature verifies over SHA-256(payload)', async () => {
    const nonce = new Uint8Array(32); for (let i = 0; i < 32; i++) nonce[i] = i;
    const borsh = T.nep413Payload('hello', 'test.near', nonce);
    assert.strictEqual(T.hex(borsh), '9d0100800500000068656c6c6f000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f09000000746573742e6e65617200'); // tag 2147484061 = 0x8000019D, LE 9d010080
    const withCb = T.nep413Payload('hi', 'a.near', nonce, 'https://x.example/cb');
    const tail = T.hex(withCb).slice(-(2 + 8 + 40));
    assert.strictEqual(tail, '011400000068747470733a2f2f782e6578616d706c652f6362', 'callbackUrl is Option<String>: 0x01 + u32 len + bytes');
    const r = await MC.signNep413('near-testnet', ABANDON, 0, { message: 'hello', recipient: 'test.near', nonce: Buffer.from(nonce).toString('base64') }, ethers);
    assert.strictEqual(r.nonce, Buffer.from(nonce).toString('base64'), 'supplied nonce is returned');
    assert.strictEqual(r.message, 'hello'); assert.strictEqual(r.recipient, 'test.near');
    const acct = await MC.deriveFamily(ABANDON, 'near', 0, ethers, false);
    assert.strictEqual(r.publicKey, Buffer.from(acct.pub).toString('base64'));
    const pub = await webcrypto.subtle.importKey('raw', acct.pub, { name: 'Ed25519' }, false, ['verify']);
    const digest = await T.sha256(T.nep413Payload('hello', 'test.near', nonce));
    assert.ok(await webcrypto.subtle.verify({ name: 'Ed25519' }, pub, Buffer.from(r.signature, 'base64'), digest));
    const gen = await MC.signNep413('near-testnet', ABANDON, 0, { message: 'hello', recipient: 'test.near' }, ethers);
    assert.strictEqual(Buffer.from(gen.nonce, 'base64').length, 32, 'nonce is generated (32 random bytes) when not supplied');
    assert.notStrictEqual(gen.nonce, r.nonce);
    await assert.rejects(() => MC.signNep413('near-testnet', ABANDON, 0, { message: 'hello' }, ethers), /recipient/);
  });
  await t('v1.0.2 bitcoin balance splits confirmed/unconfirmed (mempool API shape)', async () => {
    const realFetch = ctx.fetch;
    ctx.fetch = async (url) => {
      assert.ok(String(url).includes('/address/'), url);
      return { ok: true, status: 200, text: async () => JSON.stringify({ chain_stats: { funded_txo_sum: 5000, spent_txo_sum: 2000 }, mempool_stats: { funded_txo_sum: 700, spent_txo_sum: 100 } }) };
    };
    try {
      const b = await MC.balance('bitcoin-testnet', 'tb1qquv9lg5g2r4jkr0ahun0ddfg5xntxjelvmc7t8');
      assert.strictEqual(b.raw, '3600'); assert.strictEqual(b.confirmed, '3000'); assert.strictEqual(b.unconfirmed, '600');
    } finally { ctx.fetch = realFetch; }
  });
  await t('v1.0.2 chain registry: bitcoin sign on, sui/aptos txSign on, send flags honest (v1.0.9: send on)', () => {
    assert.strictEqual(MC.CHAINS['bitcoin-testnet'].sign, true); assert.strictEqual(MC.CHAINS['bitcoin-mainnet'].sign, true);
    assert.strictEqual(MC.CHAINS['sui-testnet'].txSign, true); assert.strictEqual(MC.CHAINS['sui-testnet'].send, true, 'sui send implemented in v1.0.9');
    assert.strictEqual(MC.CHAINS['aptos-testnet'].txSign, true); assert.strictEqual(MC.CHAINS['aptos-testnet'].send, true);
    assert.strictEqual(Object.keys(MC.CHAINS).length, 16);
  });
  // ---- v1.0.9: Sui/Aptos send, Bitcoin PSBT, TRON tx/contract (mocked fetch) ----
  function mockJsonFetch(handler) {
    const realFetch = ctx.fetch;
    ctx.fetch = async (url, opts) => {
      const out = await handler(String(url), opts || {});
      return { ok: true, status: 200, text: async () => (typeof out === 'string' ? out : JSON.stringify(out)) };
    };
    return () => { ctx.fetch = realFetch; };
  }
  await t('v1.0.9 Sui PTB build: sender/recipient/amount bytes present, signature verifies', async () => {
    const sender = (await MC.deriveFamily(ABANDON, 'sui', 0, ethers, false)).address;
    const recipient = '0x' + '22'.repeat(32);
    const ptb = T.buildSuiTransferPtb({ sender, recipient, amount: '500000000', gasCoin: { objectId: '0x' + '33'.repeat(32), version: '1', digest: '1'.repeat(32) }, gasPrice: 1000, gasBudget: 10000000 });
    const buf = Buffer.from(ptb);
    assert.ok(buf.includes(Buffer.from(sender.slice(2), 'hex')), 'sender bytes present');
    assert.ok(buf.includes(Buffer.from('22'.repeat(32), 'hex')), 'recipient bytes present');
    const amt = Buffer.alloc(8); amt.writeBigUInt64LE(500000000n);
    assert.ok(buf.includes(amt), 'amount u64le present');
    const sig = await MC.signSuiTransaction('sui-testnet', ABANDON, 0, ptb, ethers);
    const sigBytes = Buffer.from(sig.signature, 'base64');
    const acct = await MC.deriveFamily(ABANDON, 'sui', 0, ethers, false);
    const pub = await webcrypto.subtle.importKey('raw', acct.pub, { name: 'Ed25519' }, false, ['verify']);
    assert.ok(await webcrypto.subtle.verify({ name: 'Ed25519' }, pub, sigBytes.slice(1, 65), T.suiTxDigest(ptb)), 'ed25519 verifies over the PTB intent digest');
  });
  await t('v1.0.9 Sui send (mocked RPC): dry-run trims budget, execute returns digest', async () => {
    const restore = mockJsonFetch(async (url, opts) => {
      const body = JSON.parse(opts.body || '{}');
      if (body.method === 'suix_getCoins') return { jsonrpc: '2.0', id: 1, result: { data: [{ coinObjectId: '0x' + '33'.repeat(32), version: '1', digest: '1'.repeat(32), balance: '1000000000' }] } };
      if (body.method === 'suix_getReferenceGasPrice') return { jsonrpc: '2.0', id: 1, result: '1000' };
      if (body.method === 'sui_dryRunTransactionBlock') return { jsonrpc: '2.0', id: 1, result: { effects: { gasUsed: { computationCost: '1000000', storageCost: '1000000', storageRebate: '0' } } } };
      if (body.method === 'sui_executeTransactionBlock') return { jsonrpc: '2.0', id: 1, result: { digest: 'D'.repeat(43) + '=', effects: { status: { status: 'success' } } } };
      throw new Error('unexpected Sui RPC method ' + body.method);
    });
    try {
      const r = await MC.send('sui-testnet', ABANDON, 0, '0x' + '22'.repeat(32), '0.5', ethers);
      assert.strictEqual(r.digest, 'D'.repeat(43) + '=');
      assert.ok(r.explorerTx.includes('/txblock/'));
    } finally { restore(); }
  });
  await t('v1.0.9 Aptos RawTx build: layout + signature verifies over domain hash', async () => {
    const sender = (await MC.deriveFamily(ABANDON, 'aptos', 0, ethers, false)).address;
    const recipient = '0x' + '22'.repeat(32);
    const rawTx = T.buildAptosTransferRawTx({ sender, sequenceNumber: 7, recipient, amount: '10000000', maxGasAmount: 2000, gasUnitPrice: 100, expiration: 1700000000, chainId: 2 });
    const buf = Buffer.from(rawTx);
    assert.strictEqual(buf.slice(0, 32).toString('hex'), sender.slice(2), 'sender first');
    const seq = Buffer.alloc(8); seq.writeBigUInt64LE(7n); assert.ok(buf.slice(32, 40).equals(seq), 'sequence_number u64');
    assert.strictEqual(buf[40], 2, 'EntryFunction variant');
    assert.ok(buf.includes(Buffer.from('aptos_account')), 'module name present');
    assert.ok(buf.includes(Buffer.from('transfer')), 'function name present');
    assert.ok(buf.includes(Buffer.from('22'.repeat(32), 'hex')), 'recipient bytes present');
    const amt = Buffer.alloc(8); amt.writeBigUInt64LE(10000000n); assert.ok(buf.includes(amt), 'amount u64le present');
    const r = await MC.signAptosTransaction('aptos-testnet', ABANDON, 0, rawTx, ethers);
    const acct = await MC.deriveFamily(ABANDON, 'aptos', 0, ethers, false);
    const pub = await webcrypto.subtle.importKey('raw', acct.pub, { name: 'Ed25519' }, false, ['verify']);
    assert.ok(await webcrypto.subtle.verify({ name: 'Ed25519' }, pub, T.unhex(r.signature.slice(2)), T.concat(T.aptosTxDomainHash(), rawTx)), 'ed25519 verifies over domain || RawTx');
  });
  await t('v1.0.9 Aptos send (mocked API): submit + poll returns hash', async () => {
    const hash = '0x' + 'ab'.repeat(32);
    const restore = mockJsonFetch(async (url, opts) => {
      if (url.includes('/accounts/')) return { sequence_number: '7' };
      if (url.endsWith('/v1/') || url.endsWith('/v1')) return { chain_id: 2 };
      if (url.includes('/by_hash/')) return { type: 'user_transaction', success: true, hash };
      if (url.endsWith('/transactions')) return { hash };
      throw new Error('unexpected Aptos URL ' + url);
    });
    try {
      const r = await MC.send('aptos-testnet', ABANDON, 0, '0x' + '22'.repeat(32), '0.1', ethers);
      assert.strictEqual(r.hash, hash);
      assert.ok(r.explorerTx.includes('/txn/'));
    } finally { restore(); }
  });
  function derParse(der) {
    assert.strictEqual(der[0], 0x30);
    let o = 2; assert.strictEqual(der[o], 0x02); o++;
    const lr = der[o]; o++;
    let r = der.slice(o, o + lr); o += lr;
    if (r.length === 33 && r[0] === 0) r = r.slice(1); // DER pads with 0x00 when the high bit is set
    assert.strictEqual(der[o], 0x02); o++;
    const ls = der[o]; o++;
    let s = der.slice(o, o + ls);
    if (s.length === 33 && s[0] === 0) s = s.slice(1);
    return { r: '0x' + T.hex(r), s: '0x' + T.hex(s) };
  }
  await t('v1.0.9 Bitcoin PSBT (mocked mempool): create + sign + finalize, witness sig verifies; mainnet bc1q vs testnet tb1q; refuse foreign PSBT', async () => {
    const utxo = { txid: '11'.repeat(32), vout: 0, value: 100000, status: { confirmed: true } };
    const restore = mockJsonFetch(async (url) => {
      if (url.includes('/utxo')) return [utxo];
      if (url.includes('/fees/recommended')) return { halfHourFee: 2 };
      throw new Error('unexpected mempool URL ' + url);
    });
    try {
      const acct = await MC.deriveFamily(ABANDON, 'bitcoin', 0, ethers, false);
      const dest = (await MC.deriveFamily({ seed: 'legal winner thank year wave sausage worth useful legal winner thank yellow', pass: '' }, 'bitcoin', 0, ethers, false)).address;
      const created = await MC.createPsbt('bitcoin-testnet', ABANDON, 0, dest, '0.0005', ethers);
      assert.strictEqual(created.address, acct.address);
      assert.strictEqual(created.inputs, 1);
      assert.ok(BigInt(created.feeSats) > 0n);
      const signed = await MC.signPsbt('bitcoin-testnet', ABANDON, 0, created.psbt, ethers);
      assert.strictEqual(signed.signedInputs.length, 1);
      assert.strictEqual(signed.signedInputs[0], 0);
      const parsed = T.parsePsbt(signed.psbt);
      const sigEntry = parsed.inputs[0].find(([k]) => k.length === 34 && k[0] === 0x02);
      assert.ok(sigEntry, 'partial_sig present');
      const derSig = sigEntry[1].slice(0, -1); // strip SIGHASH_ALL byte
      const { r, s } = derParse(derSig);
      const scriptCode = T.concat(new Uint8Array([0x19, 0x76, 0xa9, 0x14]), acct.hash160, new Uint8Array([0x88, 0xac]));
      const sighash = await T.psbtSighash(parsed.tx, 0, scriptCode, 100000n, 1);
      let recovered = null;
      for (const v of [27, 28]) {
        try {
          const cand = ethers.SigningKey.recoverPublicKey('0x' + T.hex(sighash), { r, s, v });
          if (ethers.SigningKey.computePublicKey(cand, true).toLowerCase() === ('0x' + T.hex(acct.pubCompressed || acct.pub)).toLowerCase()) { recovered = cand; break; }
        } catch (e) {} // wrong recovery id can throw or return a wrong key — try the other
      }
      assert.ok(recovered, 'recovery succeeded');
      const compressed = ethers.SigningKey.computePublicKey(recovered, true);
      assert.strictEqual(compressed.toLowerCase(), ('0x' + T.hex(acct.pubCompressed || acct.pub)).toLowerCase(), 'witness sig recovers to our pubkey');
      const fin = await MC.finalizePsbt(signed.psbt);
      assert.match(fin.txid, /^[0-9a-f]{64}$/);
      assert.ok(fin.tx.startsWith('020000000001'), 'segwit marker present');
      // mainnet vs testnet: same seed, different addresses, both P2WPKH
      const mainAcct = await MC.deriveFamily(ABANDON, 'bitcoin', 0, ethers, true);
      assert.ok(mainAcct.address.startsWith('bc1q') && acct.address.startsWith('tb1q'));
      const mainCreated = await MC.createPsbt('bitcoin-mainnet', ABANDON, 0, mainAcct.address, '0.0005', ethers);
      assert.strictEqual(mainCreated.address, mainAcct.address);
      // foreign PSBT (built for another seed) must be refused, not silently signed
      const OTHER = { seed: 'legal winner thank year wave sausage worth useful legal winner thank yellow', pass: '' };
      const foreign = await MC.createPsbt('bitcoin-testnet', OTHER, 0, acct.address, '0.0005', ethers);
      await assert.rejects(() => MC.signPsbt('bitcoin-testnet', ABANDON, 0, foreign.psbt, ethers), /No PSBT inputs belong/);
    } finally { restore(); }
  });
  await t('v1.0.9 TRON tx signing: fabricated tx verifies by recovery; contract read decodes + request shape; write path mocked', async () => {
    const acct = await MC.deriveFamily(ABANDON, 'tron', 0, ethers, false);
    const ownerHex = T.hex(await T.base58CheckDecode(acct.address));
    const txid = ethers.keccak256(ethers.toUtf8Bytes('zync-tron-test-tx')).slice(2);
    const tx = { txID: txid, raw_data: { contract: [{ parameter: { value: { owner_address: ownerHex } } }] } };
    const signed = await MC.signTronTransaction('tron-nile', ABANDON, 0, tx, ethers);
    assert.strictEqual(signed.txid, txid);
    const node = ethers.HDNodeWallet.fromMnemonic(ethers.Mnemonic.fromPhrase(ABANDON.seed), "m/44'/195'/0'/0/0");
    assert.strictEqual(ethers.recoverAddress('0x' + txid, '0x' + signed.signature), node.address, 'TRON tx sig recovers to the account');
    const abi = [{ type: 'function', name: 'balanceOf', inputs: [{ name: 'account', type: 'address' }], outputs: [{ name: '', type: 'uint256' }], stateMutability: 'view' }];
    const payload20 = T.hex((await T.base58CheckDecode(acct.address)).slice(1));
    let captured = null;
    const restore = mockJsonFetch(async (url, opts) => {
      const body = JSON.parse(opts.body || '{}');
      if (url.includes('triggerconstantcontract')) {
        captured = body;
        return { result: { result: true }, constant_result: ['00'.repeat(31) + '2a'], energy_used: 1234 };
      }
      if (url.includes('triggersmartcontract')) return { result: { result: true }, transaction: { txID: txid, raw_data: { contract: [{ parameter: { value: { owner_address: ownerHex } } }] } } };
      if (url.includes('broadcasttransaction')) return { result: true, txid };
      throw new Error('unexpected TronGrid URL ' + url);
    });
    try {
      const read = await MC.triggerTronContract('tron-nile', ABANDON, 0, { contractAddress: acct.address, abi, functionName: 'balanceOf', args: [acct.address] }, ethers, true);
      assert.strictEqual(read.result, '0x' + '00'.repeat(31) + '2a');
      assert.strictEqual(read.decoded.length, 1);
      assert.strictEqual(read.decoded[0], '42');
      assert.strictEqual(read.energyUsed, 1234);
      assert.strictEqual(captured.function_selector, 'balanceOf(address)');
      assert.strictEqual(captured.parameter, '000000000000000000000000' + payload20, 'ABI-encoded address arg');
      const write = await MC.triggerTronContract('tron-nile', ABANDON, 0, { contractAddress: acct.address, abi, functionName: 'balanceOf', args: [acct.address] }, ethers, false);
      assert.strictEqual(write.txid, txid);
      assert.strictEqual(write.function, 'balanceOf');
    } finally { restore(); }
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
