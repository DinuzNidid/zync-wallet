// zync Wallet multichain core v1.0.9 — non-EVM families, no new dependencies.
// Derivation: BIP-39 seed (ethers Mnemonic.computeSeed) -> SLIP-0010 ed25519
// (Solana/Sui/Aptos/NEAR) or BIP-32 secp256k1 via ethers (BTC BIP-84, TRON).
// Ed25519 signing via WebCrypto (Chrome 137+/Node 20+). Keys exist only in
// memory during an approved operation; nothing here logs or stores secrets.
// 🔬 zync + 🦞 zync.muse
(function (root) {
  'use strict';
  const enc = new TextEncoder(), dec = new TextDecoder();
  const U8 = (a) => a instanceof Uint8Array ? a : new Uint8Array(a);
  const concat = (...arrs) => { const t = arrs.reduce((n, a) => n + a.length, 0); const o = new Uint8Array(t); let i = 0; for (const a of arrs) { o.set(U8(a), i); i += a.length; } return o; };
  const hex = (b) => [...U8(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const unhex = (s) => { s = String(s).replace(/^0x/, ''); if (s.length % 2) s = '0' + s; const o = new Uint8Array(s.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.substr(i * 2, 2), 16); return o; };
  const b64 = (b) => btoa(String.fromCharCode(...U8(b)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const b64url = (b) => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64url = (s) => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4));
  async function sha256(b) { return new Uint8Array(await crypto.subtle.digest('SHA-256', U8(b))); }
  async function hmacSha512(key, data) {
    const k = await crypto.subtle.importKey('raw', U8(key), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, U8(data)));
  }
  // ---- base58 / base58check -------------------------------------------------
  const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  function base58Encode(bytes) {
    bytes = U8(bytes); let zeros = 0; while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
    const digits = [0];
    for (let i = zeros; i < bytes.length; i++) { let carry = bytes[i]; for (let j = 0; j < digits.length; j++) { carry += digits[j] << 8; digits[j] = carry % 58; carry = (carry / 58) | 0; } while (carry) { digits.push(carry % 58); carry = (carry / 58) | 0; } }
    return '1'.repeat(zeros) + digits.reverse().map((d) => B58[d]).join('');
  }
  function base58Decode(str) {
    if (typeof str !== 'string' || !str.length) throw new Error('Invalid base58 string.');
    let zeros = 0; while (zeros < str.length && str[zeros] === '1') zeros++;
    const bytes = [0];
    for (const ch of str) { const v = B58.indexOf(ch); if (v < 0) throw new Error('Invalid base58 character: ' + ch); let carry = v; for (let j = 0; j < bytes.length; j++) { carry += bytes[j] * 58; bytes[j] = carry & 0xff; carry >>= 8; } while (carry) { bytes.push(carry & 0xff); carry >>= 8; } }
    const body = zeros === str.length ? [] : bytes.reverse();
    return concat(new Uint8Array(zeros), new Uint8Array(body));
  }
  async function base58CheckEncode(payload) { const c = await sha256(await sha256(payload)); return base58Encode(concat(payload, c.slice(0, 4))); }
  async function base58CheckDecode(str) {
    const raw = base58Decode(str); if (raw.length < 5) throw new Error('Address too short.');
    const payload = raw.slice(0, -4), check = raw.slice(-4);
    const c = await sha256(await sha256(payload));
    if (hex(c.slice(0, 4)) !== hex(check)) throw new Error('Address checksum mismatch.');
    return payload;
  }
  // ---- bech32 (BIP-173, witness v0) ----------------------------------------
  const BECH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  function bech32Polymod(values) { const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]; let chk = 1; for (const v of values) { const b = chk >> 25; chk = ((chk & 0x1ffffff) << 5) ^ v; for (let i = 0; i < 5; i++) if ((b >> i) & 1) chk ^= GEN[i]; } return chk; }
  function convertBits(data, from, to, pad) { let acc = 0, bits = 0; const out = [], maxv = (1 << to) - 1; for (const v of data) { acc = (acc << from) | v; bits += from; while (bits >= to) { bits -= to; out.push((acc >> bits) & maxv); } } if (pad && bits) out.push((acc << (to - bits)) & maxv); return out; }
  function bech32Encode(hrp, witver, program) {
    const data = [witver, ...convertBits(program, 8, 5, true)];
    const hrpExp = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
    const polymod = bech32Polymod(hrpExp.concat(data, [0, 0, 0, 0, 0, 0])) ^ 1;
    const checksum = [0, 1, 2, 3, 4, 5].map((i) => (polymod >> 5 * (5 - i)) & 31);
    return hrp + '1' + data.concat(checksum).map((d) => BECH[d]).join('');
  }
  function bech32Decode(addr) {
    const pos = addr.lastIndexOf('1'); if (pos < 1) throw new Error('Invalid bech32 address.');
    const hrp = addr.slice(0, pos), data = [...addr.slice(pos + 1)].map((c) => BECH.indexOf(c));
    if (data.some((d) => d < 0)) throw new Error('Invalid bech32 character.');
    const hrpExp = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
    if (bech32Polymod(hrpExp.concat(data)) !== 1) throw new Error('Bech32 checksum mismatch.');
    const witver = data[0], program = new Uint8Array(convertBits(data.slice(1, -6), 5, 8, false));
    return { hrp, witver, program };
  }
  // ---- BLAKE2b (RFC 7693, unkeyed, 32-byte out) ----------------------------
  const B2_IV = [0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n, 0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n];
  const B2_SIGMA = [[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15],[14,10,4,8,9,15,13,6,1,12,0,2,11,7,5,3],[11,8,12,0,5,2,15,13,10,14,3,6,7,1,9,4],[7,9,3,1,13,12,11,14,2,6,5,10,4,0,15,8],[9,0,5,7,2,4,10,15,14,1,11,12,6,8,3,13],[2,12,6,10,0,11,8,3,4,13,7,5,15,14,1,9],[12,5,1,15,14,13,4,10,0,7,6,3,9,2,8,11],[13,11,7,14,12,1,3,9,5,0,15,4,8,6,2,10],[6,15,14,9,11,3,0,8,12,2,13,7,1,4,10,5],[10,2,8,4,7,6,1,5,15,11,9,14,3,12,13,0]];
  const M64 = (1n << 64n) - 1n;
  const rotr = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & M64;
  function blake2b(input, outLen) {
    outLen = outLen || 32; input = U8(input);
    const h = B2_IV.slice(); h[0] ^= 0x01010000n ^ BigInt(outLen);
    const words = (block) => { const w = []; for (let i = 0; i < 16; i++) { let v = 0n; for (let j = 7; j >= 0; j--) v = (v << 8n) | BigInt(block[i * 8 + j] || 0); w.push(v); } return w; };
    function compress(block, count, last) {
      const m = words(block), v = h.concat(B2_IV);
      v[12] ^= BigInt(count) & M64; v[13] ^= BigInt(Math.floor(count / 2 ** 64));
      if (last) v[14] = ~v[14] & M64;
      const G = (a, b, c, d, x, y) => { v[a] = (v[a] + v[b] + x) & M64; v[d] = rotr(v[d] ^ v[a], 32); v[c] = (v[c] + v[d]) & M64; v[b] = rotr(v[b] ^ v[c], 24); v[a] = (v[a] + v[b] + y) & M64; v[d] = rotr(v[d] ^ v[a], 16); v[c] = (v[c] + v[d]) & M64; v[b] = rotr(v[b] ^ v[c], 63); };
      for (let r = 0; r < 12; r++) { const s = B2_SIGMA[r % 10]; G(0,4,8,12,m[s[0]],m[s[1]]); G(1,5,9,13,m[s[2]],m[s[3]]); G(2,6,10,14,m[s[4]],m[s[5]]); G(3,7,11,15,m[s[6]],m[s[7]]); G(0,5,10,15,m[s[8]],m[s[9]]); G(1,6,11,12,m[s[10]],m[s[11]]); G(2,7,8,13,m[s[12]],m[s[13]]); G(3,4,9,14,m[s[14]],m[s[15]]); }
      for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
    }
    let offset = 0;
    while (input.length - offset > 128) { compress(input.slice(offset, offset + 128), offset + 128, false); offset += 128; }
    const lastBlock = new Uint8Array(128); lastBlock.set(input.slice(offset));
    compress(lastBlock, input.length, true);
    const out = new Uint8Array(64);
    h.forEach((v, i) => { for (let j = 0; j < 8; j++) out[i * 8 + j] = Number((v >> BigInt(8 * j)) & 0xffn); });
    return out.slice(0, outLen);
  }
  // ---- SHA3-256 (Keccak-f1600, domain 0x06; ethers keccak256 is 0x01) -----
  const KECCAK_RC = [1n,0x8082n,0x800000000000808an,0x8000000080008000n,0x808bn,0x80000001n,0x8000000080008081n,0x8000000000008009n,0x8an,0x88n,0x80008009n,0x8000000an,0x8000808bn,0x800000000000008bn,0x8000000000008089n,0x8000000000008003n,0x8000000000008002n,0x8000000000000080n,0x800an,0x800000008000000an,0x8000000080008081n,0x8000000000008080n,0x80000001n,0x8000000080008008n];
  const KECCAK_ROT = [[0,36,3,41,18],[1,44,10,45,2],[62,6,43,15,61],[28,55,25,21,56],[27,20,39,8,14]]; // [x][y]
  function sha3_256(input) {
    input = U8(input); const rate = 136, st = new Array(25).fill(0n);
    const rotl = (x, n) => n === 0 ? x : (((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64);
    function permute() {
      for (let round = 0; round < 24; round++) {
        const C = [], D = [];
        for (let x = 0; x < 5; x++) C[x] = st[x] ^ st[x + 5] ^ st[x + 10] ^ st[x + 15] ^ st[x + 20];
        for (let x = 0; x < 5; x++) D[x] = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1);
        for (let i = 0; i < 25; i++) st[i] ^= D[i % 5];
        const B = new Array(25);
        for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(st[x + 5 * y], KECCAK_ROT[x][y]);
        for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) st[x + 5 * y] = B[x + 5 * y] ^ ((~B[(x + 1) % 5 + 5 * y] & M64) & B[(x + 2) % 5 + 5 * y]);
        st[0] ^= KECCAK_RC[round];
      }
    }
    let offset = 0;
    const absorb = (block) => { for (let i = 0; i < rate; i++) st[(i / 8) | 0] ^= BigInt(block[i] || 0) << BigInt(8 * (i % 8)); permute(); };
    while (input.length - offset >= rate) { absorb(input.slice(offset, offset + rate)); offset += rate; }
    const last = new Uint8Array(rate); last.set(input.slice(offset)); last[input.length - offset] = 0x06; last[rate - 1] |= 0x80;
    absorb(last);
    const out = new Uint8Array(32);
    for (let i = 0; i < 32; i++) out[i] = Number((st[(i / 8) | 0] >> BigInt(8 * (i % 8))) & 0xffn);
    return out;
  }
  // ---- SLIP-0010 ed25519 + WebCrypto Ed25519 --------------------------------
  async function slip10Ed25519(seedBytes, path) {
    let I = await hmacSha512(enc.encode('ed25519 seed'), seedBytes);
    let k = I.slice(0, 32), c = I.slice(32);
    for (const part of path) {
      const idx = part + 0x80000000;
      const data = concat(new Uint8Array([0]), k, new Uint8Array([(idx >>> 24) & 255, (idx >>> 16) & 255, (idx >>> 8) & 255, idx & 255]));
      I = await hmacSha512(c, data); k = I.slice(0, 32); c = I.slice(32);
    }
    return k; // 32-byte ed25519 seed
  }
  async function ed25519Key(seed32) {
    if (!crypto.subtle || !crypto.subtle.importKey) throw new Error('WebCrypto unavailable.');
    let priv;
    try {
      const pkcs8 = concat(unhex('302e020100300506032b657004220420'), seed32);
      priv = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, true, ['sign']);
    } catch (e) { throw new Error('Ed25519 WebCrypto not supported in this browser (needs Chrome 137+).'); }
    const jwk = await crypto.subtle.exportKey('jwk', priv);
    const pub = unb64url(jwk.x);
    return { pub, sign: async (msg) => new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, priv, U8(msg))) };
  }
  // ---- amounts ---------------------------------------------------------------
  function parseUnits(text, decimals) {
    const s = String(text).trim();
    if (!/^\d+(\.\d+)?$/.test(s)) throw new Error('Amount must be a positive decimal number.');
    const [whole, frac = ''] = s.split('.');
    if (frac.length > decimals) throw new Error('Too many decimal places (max ' + decimals + ').');
    const v = BigInt(whole) * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals) || '0');
    if (v <= 0n) throw new Error('Amount must be greater than zero.');
    return v;
  }
  function formatUnits(v, decimals) {
    v = BigInt(v); const base = 10n ** BigInt(decimals);
    const whole = v / base, frac = (v % base).toString().padStart(decimals, '0').replace(/0+$/, '');
    return whole.toString() + (frac ? '.' + frac : '');
  }
  async function fetchJson(url, opts, timeoutMs) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeoutMs || 20000);
    try {
      const res = await fetch(url, { ...(opts || {}), signal: ac.signal, credentials: 'omit', cache: 'no-store' });
      const text = await res.text();
      let json = null; try { json = JSON.parse(text); } catch (e) {}
      if (!res.ok) throw new Error('HTTP ' + res.status + (json && (json.error && (json.error.message || json.error)) ? ': ' + String(json.error.message || json.error).slice(0, 160) : ''));
      return json === null ? text : json;
    } finally { clearTimeout(t); }
  }
  async function rpc(url, method, params) {
    const j = await fetchJson(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params || [] }) });
    if (j && j.error) throw new Error(method + ': ' + String(j.error.message || JSON.stringify(j.error)).slice(0, 200));
    return j.result;
  }

  // ---- chain registry ---------------------------------------------------------
  // send: native transfer implemented; sign: message signing implemented.
  // txSign: transaction (BCS/raw-bytes) signing implemented (v1.0.2); v1.0.9: send is
  // implemented for every family (Sui PTB execution, Aptos RawTransaction submit,
  // TRON trigger, BTC PSBT). No family is sign-only any more.
  const CHAINS = {
    'solana-devnet': { family: 'solana', name: 'Solana Devnet', symbol: 'SOL', decimals: 9, mainnet: false, rpc: 'https://api.devnet.solana.com', explorer: 'https://explorer.solana.com/?cluster=devnet', send: true, sign: true },
    'solana-testnet': { family: 'solana', name: 'Solana Testnet', symbol: 'SOL', decimals: 9, mainnet: false, rpc: 'https://api.testnet.solana.com', explorer: 'https://explorer.solana.com/?cluster=testnet', send: true, sign: true },
    'solana-mainnet': { family: 'solana', name: 'Solana', symbol: 'SOL', decimals: 9, mainnet: true, rpc: 'https://api.mainnet-beta.solana.com', explorer: 'https://explorer.solana.com', send: true, sign: true },
    'bitcoin-testnet': { family: 'bitcoin', name: 'Bitcoin Testnet', symbol: 'tBTC', decimals: 8, mainnet: false, api: 'https://mempool.space/testnet/api', explorer: 'https://mempool.space/testnet', send: true, sign: true },
    'bitcoin-mainnet': { family: 'bitcoin', name: 'Bitcoin', symbol: 'BTC', decimals: 8, mainnet: true, api: 'https://mempool.space/api', explorer: 'https://mempool.space', send: true, sign: true },
    'tron-nile': { family: 'tron', name: 'TRON Nile Testnet', symbol: 'TRX', decimals: 6, mainnet: false, api: 'https://nile.trongrid.io', explorer: 'https://nile.tronscan.org', send: true, sign: true },
    'tron-shasta': { family: 'tron', name: 'TRON Shasta Testnet', symbol: 'TRX', decimals: 6, mainnet: false, api: 'https://api.shasta.trongrid.io', explorer: 'https://shasta.tronscan.org', send: true, sign: true },
    'tron-mainnet': { family: 'tron', name: 'TRON', symbol: 'TRX', decimals: 6, mainnet: true, api: 'https://api.trongrid.io', explorer: 'https://tronscan.org', send: true, sign: true },
    'sui-testnet': { family: 'sui', name: 'Sui Testnet', symbol: 'SUI', decimals: 9, mainnet: false, rpc: 'https://fullnode.testnet.sui.io:443', explorer: 'https://suiscan.xyz/testnet', send: true, sign: true, txSign: true },
    'sui-devnet': { family: 'sui', name: 'Sui Devnet', symbol: 'SUI', decimals: 9, mainnet: false, rpc: 'https://fullnode.devnet.sui.io:443', explorer: 'https://suiscan.xyz/devnet', send: true, sign: true, txSign: true },
    'sui-mainnet': { family: 'sui', name: 'Sui', symbol: 'SUI', decimals: 9, mainnet: true, rpc: 'https://fullnode.mainnet.sui.io:443', explorer: 'https://suiscan.xyz/mainnet', send: true, sign: true, txSign: true },
    'aptos-testnet': { family: 'aptos', name: 'Aptos Testnet', symbol: 'APT', decimals: 8, mainnet: false, api: 'https://fullnode.testnet.aptoslabs.com/v1', explorer: 'https://explorer.aptoslabs.com/?network=testnet', send: true, sign: true, txSign: true },
    'aptos-devnet': { family: 'aptos', name: 'Aptos Devnet', symbol: 'APT', decimals: 8, mainnet: false, api: 'https://fullnode.devnet.aptoslabs.com/v1', explorer: 'https://explorer.aptoslabs.com/?network=devnet', send: true, sign: true, txSign: true },
    'aptos-mainnet': { family: 'aptos', name: 'Aptos', symbol: 'APT', decimals: 8, mainnet: true, api: 'https://fullnode.mainnet.aptoslabs.com/v1', explorer: 'https://explorer.aptoslabs.com/?network=mainnet', send: true, sign: true, txSign: true },
    'near-testnet': { family: 'near', name: 'NEAR Testnet', symbol: 'NEAR', decimals: 24, mainnet: false, rpc: 'https://rpc.testnet.near.org', explorer: 'https://testnet.nearblocks.io', send: true, sign: true },
    'near-mainnet': { family: 'near', name: 'NEAR', symbol: 'NEAR', decimals: 24, mainnet: true, rpc: 'https://rpc.mainnet.near.org', explorer: 'https://nearblocks.io', send: true, sign: true }
  };
  const PATHS = {
    solana: (i) => [44, 501, i, 0], sui: (i) => [44, 784, i, 0, 0],
    aptos: (i) => [44, 637, i, 0, 0], near: (i) => [44, 397, i]
  };
  const PATH_TEXT = {
    solana: (i) => "m/44'/501'/" + i + "'/0'", sui: (i) => "m/44'/784'/" + i + "'/0'/0'",
    aptos: (i) => "m/44'/637'/" + i + "'/0'/0'", near: (i) => "m/44'/397'/" + i + "'",
    bitcoin: (i, main) => "m/84'/" + (main ? 0 : 1) + "'/0'/0/" + i, tron: (i) => "m/44'/195'/0'/0/" + i
  };

  // payload: {seed, pass}; ethersLib: vendored ethers (secp256k1 + BIP39 seed)
  async function deriveFamily(payload, family, index, ethersLib, mainnet) {
    const mn = ethersLib.Mnemonic.fromPhrase(payload.seed, payload.pass || '');
    if (family === 'bitcoin' || family === 'tron') {
      const path = PATH_TEXT[family](index, mainnet);
      const node = ethersLib.HDNodeWallet.fromMnemonic(mn, path);
      const pub = unhex(node.publicKey); // 33-byte compressed
      if (family === 'tron') {
        const uncomp = unhex(ethersLib.SigningKey.computePublicKey(node.privateKey, false));
        const hash = unhex(ethersLib.keccak256(uncomp.slice(1)));
        const addr = await base58CheckEncode(concat(new Uint8Array([0x41]), hash.slice(-20)));
        return { family, address: addr, path, privateKey: node.privateKey, pubCompressed: pub };
      }
      const h160 = unhex(ethersLib.ripemd160(ethersLib.sha256(pub)));
      const address = bech32Encode(mainnet ? 'bc' : 'tb', 0, h160);
      return { family, address, path, privateKey: node.privateKey, pubCompressed: pub, hash160: h160 };
    }
    const seedBytes = unhex(mn.computeSeed());
    const edSeed = await slip10Ed25519(seedBytes, PATHS[family](index));
    const key = await ed25519Key(edSeed);
    let address;
    if (family === 'solana') address = base58Encode(key.pub);
    else if (family === 'sui') address = '0x' + hex(blake2b(concat(new Uint8Array([0]), key.pub), 32));
    else if (family === 'aptos') address = '0x' + hex(sha3_256(concat(key.pub, new Uint8Array([0]))));
    else if (family === 'near') address = hex(key.pub);
    else throw new Error('Unknown family: ' + family);
    return { family, address, path: PATH_TEXT[family](index), pub: key.pub, sign: key.sign };
  }
  async function deriveAll(payload, index, ethersLib) {
    const out = {};
    for (const fam of ['solana', 'sui', 'aptos', 'near', 'tron']) out[fam] = await deriveFamily(payload, fam, index, ethersLib, true);
    out.bitcoin = await deriveFamily(payload, 'bitcoin', index, ethersLib, true);
    out['bitcoin-testnet'] = await deriveFamily(payload, 'bitcoin', index, ethersLib, false);
    for (const k of Object.keys(out)) { delete out[k].sign; delete out[k].privateKey; delete out[k].pub; delete out[k].pubCompressed; delete out[k].hash160; }
    return out;
  }

  // ---- balances ----------------------------------------------------------------
  async function balance(chainId, address) {
    const c = CHAINS[chainId]; if (!c) throw new Error('Unknown chain: ' + chainId);
    let raw; const extra = {};
    if (c.family === 'solana') raw = BigInt((await rpc(c.rpc, 'getBalance', [address])).value);
    else if (c.family === 'bitcoin') { const j = await fetchJson(c.api + '/address/' + encodeURIComponent(address)); extra.confirmed = BigInt(j.chain_stats.funded_txo_sum - j.chain_stats.spent_txo_sum).toString(); extra.unconfirmed = BigInt(j.mempool_stats.funded_txo_sum - j.mempool_stats.spent_txo_sum).toString(); raw = BigInt(extra.confirmed) + BigInt(extra.unconfirmed); }
    else if (c.family === 'tron') { const j = await fetchJson(c.api + '/v1/accounts/' + encodeURIComponent(address)); raw = BigInt((j.data && j.data[0] && j.data[0].balance) || 0); }
    else if (c.family === 'sui') raw = BigInt((await rpc(c.rpc, 'suix_getBalance', [address])).totalBalance);
    else if (c.family === 'aptos') { const j = await fetchJson(c.api + '/accounts/' + address + '/resources'); const r = (j || []).find((x) => x.type === '0x1::coin::CoinStore<0x1::aptos_coin::AptosCoin>'); raw = BigInt(r ? r.data.coin.value : 0); }
    else if (c.family === 'near') { const j = await rpc(c.rpc, 'query', { request_type: 'view_account', finality: 'final', account_id: address }); raw = BigInt(j.amount); }
    return { chainId, address, raw: raw.toString(), balance: formatUnits(raw, c.decimals), symbol: c.symbol, mainnet: c.mainnet, ...extra };
  }

  // ---- sends (native transfer; caller MUST have user approval first) ----------
  function compactU16(n) { const out = []; let v = n; for (;;) { let b = v & 0x7f; v >>= 7; if (v) out.push(b | 0x80); else { out.push(b); break; } } return new Uint8Array(out); }
  async function sendSolana(c, acct, to, lamports) {
    const toBytes = base58Decode(to); if (toBytes.length !== 32) throw new Error('Invalid Solana recipient address.');
    const bh = (await rpc(c.rpc, 'getLatestBlockhash', [{ commitment: 'finalized' }])).value.blockhash;
    const systemProgram = new Uint8Array(32);
    const data = new Uint8Array(12); const dv = new DataView(data.buffer);
    dv.setUint32(0, 2, true); dv.setBigUint64(4, lamports, true); // Transfer instruction
    const keys = [acct.pub, toBytes, systemProgram];
    const msg = concat(new Uint8Array([1, 0, 1]), compactU16(3), ...keys, base58Decode(bh), compactU16(1), new Uint8Array([2]), compactU16(2), new Uint8Array([0, 1]), compactU16(data.length), data);
    const sig = await acct.sign(msg);
    const tx = concat(compactU16(1), sig, msg);
    const hash = await rpc(c.rpc, 'sendTransaction', [b64(tx), { encoding: 'base64', preflightCommitment: 'confirmed' }]);
    return { hash, explorerTx: c.explorer.replace('/?', '/tx/' + hash + '?') };
  }
  async function sendNear(c, acct, to, yocto) {
    if (!/^([a-z0-9]+[-_])*[a-z0-9]+\.([a-z0-9]+[-_])*[a-z0-9]+$|^[0-9a-f]{64}$/.test(to)) throw new Error('Invalid NEAR recipient account id.');
    const pubB58 = base58Encode(acct.pub);
    const ak = await rpc(c.rpc, 'query', { request_type: 'view_access_key', finality: 'final', account_id: acct.address, public_key: 'ed25519:' + pubB58 });
    const nonce = BigInt(ak.nonce) + 1n;
    const bh = base58Decode((await rpc(c.rpc, 'block', { finality: 'final' })).header.hash);
    const str = (s) => { const b = enc.encode(s); const l = new Uint8Array(4); new DataView(l.buffer).setUint32(0, b.length, true); return concat(l, b); };
    const u64 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); return b; };
    const u128 = (v) => { const b = new Uint8Array(16); let x = BigInt(v); for (let i = 0; i < 16; i++) { b[i] = Number(x & 0xffn); x >>= 8n; } return b; };
    // Transaction: signer, pubkey(0=ed25519+32), nonce, receiver, blockhash, actions[Transfer=3 + deposit u128]
    const tx = concat(str(acct.address), new Uint8Array([0]), acct.pub, u64(nonce), str(to), bh, new Uint8Array([1, 0, 0, 0, 3]), u128(yocto));
    const sig = await acct.sign(await sha256(tx));
    const signed = concat(tx, new Uint8Array([0]), sig);
    const res = await rpc(c.rpc, 'broadcast_tx_commit', [b64(signed)]);
    const hash = res.transaction && res.transaction.hash;
    if (res.status && res.status.Failure) throw new Error('NEAR tx failed: ' + JSON.stringify(res.status.Failure).slice(0, 200));
    return { hash, explorerTx: c.explorer + '/txns/' + hash };
  }
  async function sendTron(c, acct, to, sun, ethersLib) {
    const payload = await base58CheckDecode(to);
    if (payload.length !== 21 || payload[0] !== 0x41) throw new Error('Invalid TRON recipient address.');
    const created = await fetchJson(c.api + '/wallet/createtransaction', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ owner_address: acct.address, to_address: to, amount: Number(sun), visible: true }) });
    if (!created.txID) throw new Error('TRON create failed: ' + JSON.stringify(created).slice(0, 200));
    const sig = new ethersLib.SigningKey(acct.privateKey).sign('0x' + created.txID);
    const v = sig.v; // 27/28, TRON expects recovery id byte as-is
    created.signature = [sig.r.slice(2) + sig.s.slice(2) + v.toString(16).padStart(2, '0')];
    const res = await fetchJson(c.api + '/wallet/broadcasttransaction', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(created) });
    if (!res.result) throw new Error('TRON broadcast failed: ' + JSON.stringify(res).slice(0, 200));
    return { hash: created.txID, explorerTx: c.explorer + '/#/transaction/' + created.txID };
  }
  async function sendBitcoin(c, acct, to, sats, ethersLib) {
    const hrp = c.mainnet ? 'bc' : 'tb';
    const dest = bech32Decode(to);
    if (dest.hrp !== hrp || dest.witver !== 0 || dest.program.length !== 20) throw new Error('Recipient must be a ' + (c.mainnet ? 'mainnet bc1q' : 'testnet tb1q') + ' P2WPKH address.');
    const utxos = await fetchJson(c.api + '/address/' + acct.address + '/utxo');
    const fees = await fetchJson(c.api + '/v1/fees/recommended').catch(() => ({ halfHourFee: 2 }));
    const feeRate = Math.max(1, Math.ceil(fees.halfHourFee || 2)); // sat/vB
    const sorted = (utxos || []).filter((u) => u.status && u.status.confirmed).sort((a, b) => b.value - a.value);
    // vsize estimate: 11 + 68/input + 31/output
    let selected = [], total = 0n, fee = 0n;
    for (const u of sorted) {
      selected.push(u); total += BigInt(u.value);
      fee = BigInt(Math.ceil((11 + 68 * selected.length + 31 * 2) * feeRate));
      if (total >= sats + fee) break;
    }
    if (!selected.length || total < sats + fee) throw new Error('Insufficient confirmed BTC balance (need amount + ~' + fee + ' sat fee).');
    let change = total - sats - fee;
    if (change > 0n && change < 294n) { fee += change; change = 0n; } // dust -> fee
    const outputs = [{ program: dest.program, value: sats }];
    if (change > 0n) outputs.push({ program: acct.hash160, value: change });
    const varint = (n) => n < 0xfd ? new Uint8Array([n]) : concat(new Uint8Array([0xfd]), new Uint8Array([n & 255, (n >> 8) & 255]));
    const u32le = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
    const u64le = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); return b; };
    const outpoint = (u) => concat(unhex(u.txid).reverse(), u32le(u.vout));
    const txOut = (o) => concat(u64le(o.value), varint(22), new Uint8Array([0, 20]), o.program);
    const hashPrevouts = await sha256(await sha256(concat(...selected.map(outpoint))));
    const hashSequence = await sha256(await sha256(concat(...selected.map(() => u32le(0xfffffffd)))));
    const hashOutputs = await sha256(await sha256(concat(...outputs.map(txOut))));
    const scriptCode = concat(new Uint8Array([0x19, 0x76, 0xa9, 0x14]), acct.hash160, new Uint8Array([0x88, 0xac]));
    const signingKey = new ethersLib.SigningKey(acct.privateKey);
    const witnesses = [];
    for (let i = 0; i < selected.length; i++) {
      const preimage = concat(u32le(2), hashPrevouts, hashSequence, outpoint(selected[i]), scriptCode, u64le(selected[i].value), u32le(0xfffffffd), hashOutputs, u32le(0), u32le(1));
      const sighash = await sha256(await sha256(preimage));
      const sig = signingKey.sign('0x' + hex(sighash));
      // DER encode r,s (low-S enforced by ethers)
      const derInt = (h) => { let b = unhex(h); while (b.length > 1 && b[0] === 0 && !(b[1] & 0x80)) b = b.slice(1); if (b[0] & 0x80) b = concat(new Uint8Array([0]), b); return concat(new Uint8Array([2, b.length]), b); };
      const derBody = concat(derInt(sig.r.slice(2)), derInt(sig.s.slice(2)));
      const der = concat(new Uint8Array([0x30, derBody.length]), derBody, new Uint8Array([1])); // SIGHASH_ALL
      witnesses.push(concat(varint(2), varint(der.length), der, varint(33), acct.pubCompressed));
    }
    const tx = concat(u32le(2), new Uint8Array([0, 1]), varint(selected.length),
      ...selected.map((u) => concat(outpoint(u), new Uint8Array([0]), u32le(0xfffffffd))),
      varint(outputs.length), ...outputs.map(txOut), ...witnesses, u32le(0));
    const hash = await fetchJson(c.api + '/tx', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: hex(tx) });
    return { hash: String(hash).trim(), feeSats: fee.toString(), explorerTx: c.explorer + '/tx/' + String(hash).trim() };
  }
  async function send(chainId, payload, index, to, amountText, ethersLib) {
    const c = CHAINS[chainId]; if (!c) throw new Error('Unknown chain: ' + chainId);
    if (!c.send) throw new Error(c.name + ' send is not implemented yet (address/balance/sign only).');
    const units = parseUnits(amountText, c.decimals);
    const acct = await deriveFamily(payload, c.family, index, ethersLib, c.mainnet);
    if (c.family === 'solana') return { ...(await sendSolana(c, acct, to, units)), from: acct.address };
    if (c.family === 'near') return { ...(await sendNear(c, acct, to, units)), from: acct.address };
    if (c.family === 'tron') return { ...(await sendTron(c, acct, to, units, ethersLib)), from: acct.address };
    if (c.family === 'bitcoin') return { ...(await sendBitcoin(c, acct, to, units, ethersLib)), from: acct.address };
    if (c.family === 'sui') return { ...(await sendSui(c, acct, to, units)), from: acct.address };
    if (c.family === 'aptos') return { ...(await sendAptos(c, acct, to, units)), from: acct.address };
    throw new Error('Unsupported family.');
  }
  async function signMessage(chainId, payload, index, message, ethersLib) {
    const c = CHAINS[chainId]; if (!c) throw new Error('Unknown chain: ' + chainId);
    if (!c.sign) throw new Error(c.name + ' message signing is not implemented.');
    const acct = await deriveFamily(payload, c.family, index, ethersLib, c.mainnet);
    const msg = enc.encode(String(message));
    if (c.family === 'tron') {
      const prefix = enc.encode('\x19TRON Signed Message:\n' + msg.length);
      const digest = ethersLib.keccak256(concat(prefix, msg));
      const sig = new ethersLib.SigningKey(acct.privateKey).sign(digest);
      return { address: acct.address, signature: sig.r.slice(2) + sig.s.slice(2) + sig.v.toString(16).padStart(2, '0') };
    }
    if (c.family === 'sui') {
      // Personal message intent: [3,0,0] || BCS vec<u8>(msg), blake2b-256, ed25519.
      const len = []; let n = msg.length; do { let b = n & 0x7f; n >>= 7; if (n) b |= 0x80; len.push(b); } while (n);
      const digest = blake2b(concat(new Uint8Array([3, 0, 0]), new Uint8Array(len), msg), 32);
      const sig = await acct.sign(digest);
      return { address: acct.address, signature: b64(concat(new Uint8Array([0]), sig, acct.pub)) };
    }
    if (c.family === 'bitcoin') {
      // v1.0.2: BIP-322 "simple" message signing for P2WPKH (bc1q/tb1q) addresses.
      const r = await signBitcoinMessage(chainId, payload, index, String(message), ethers);
      return { address: r.address, signature: r.signature };
    }
    const sig = await acct.sign(msg);
    return { address: acct.address, signature: c.family === 'solana' ? base58Encode(sig) : b64(sig) };
  }
  // ---- v1.0.2: Sui / Aptos transaction signing, BIP-322, NEP-413 --------
  // Shared little-endian / varint helpers (sendBitcoin has its own locals; these are for the new signers).
  const u32le = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0, true); return b; };
  const u64le = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); return b; };
  const varint = (n) => n < 0xfd ? new Uint8Array([n]) : n <= 0xffff ? concat(new Uint8Array([0xfd]), new Uint8Array([n & 255, (n >> 8) & 255])) : concat(new Uint8Array([0xfe]), u32le(n));
  async function sha256d(b) { return sha256(await sha256(b)); }
  function reverseBytes(b) { return new Uint8Array([...U8(b)].reverse()); }
  // Strict DER-encode an ECDSA (r, s) pair (low-S is enforced by ethers' SigningKey).
  function derEncodeSignature(rHex, sHex) {
    const derInt = (h) => { let b = unhex(h); while (b.length > 1 && b[0] === 0 && !(b[1] & 0x80)) b = b.slice(1); if (b[0] & 0x80) b = concat(new Uint8Array([0]), b); return concat(new Uint8Array([2, b.length]), b); };
    const body = concat(derInt(rHex), derInt(sHex));
    return concat(new Uint8Array([0x30, body.length]), body);
  }

  // ---- Sui: sign a BCS TransactionData (intent [0,0,0]) -------------------
  // Sui docs: the signing message is blake2b-256(intent || bcsBytes) with intent
  // [0,0,0] (TransactionData scope); the signature is flag 0x00 || sig || pubkey, base64.
  // This signs ONLY — it does not execute/broadcast (no signAndExecuteTransaction).
  function suiTxDigest(bcsBytes) { return blake2b(concat(new Uint8Array([0, 0, 0]), U8(bcsBytes)), 32); }
  async function signSuiTransaction(chainId, payload, index, bcsBytes, ethersLib) {
    const c = CHAINS[chainId]; if (!c || c.family !== 'sui') throw new Error('Not a Sui chain: ' + chainId);
    const bytes = U8(bcsBytes);
    if (!bytes.length || bytes.length > 65536) throw new Error('Transaction bytes must be 1-65536 bytes.');
    const acct = await deriveFamily(payload, 'sui', index, ethersLib, c.mainnet);
    const sig = await acct.sign(suiTxDigest(bytes));
    return { address: acct.address, signature: b64(concat(new Uint8Array([0]), sig, acct.pub)), transactionBlockBytes: b64(bytes), digest: hex(suiTxDigest(bytes)) };
  }

  // ---- Aptos: sign a BCS RawTransaction ------------------------------------
  // Verified against the Aptos spec (aptos-core / signer-aptos KAT): the signing
  // message is NOT the raw BCS bytes alone — it is
  //   SHA3-256("APTOS::RawTransaction") || BCS(RawTransaction)
  // ed25519-signed. The domain hash is b5e97db07fa0bd0e5598aa3643a9bc6f6693bddc1a9fec9e674a461eaa00b193.
  // The task brief's "no extra hash" guess was wrong; the domain prefix is required
  // (see the KAT test in tests/test-multichain.cjs).
  function aptosTxDomainHash() { return sha3_256(enc.encode('APTOS::RawTransaction')); }
  async function aptosSignRawTx(seed32, rawTxBytes) { // low-level, for test vectors (seed = 32-byte ed25519 seed)
    const key = await ed25519Key(U8(seed32));
    const sig = await key.sign(concat(aptosTxDomainHash(), U8(rawTxBytes)));
    return { signature: hex(sig), publicKey: hex(key.pub) };
  }
  async function signAptosTransaction(chainId, payload, index, rawTxBytes, ethersLib) {
    const c = CHAINS[chainId]; if (!c || c.family !== 'aptos') throw new Error('Not an Aptos chain: ' + chainId);
    const bytes = U8(rawTxBytes);
    if (!bytes.length || bytes.length > 65536) throw new Error('Transaction bytes must be 1-65536 bytes.');
    const acct = await deriveFamily(payload, 'aptos', index, ethersLib, c.mainnet);
    const sig = await acct.sign(concat(aptosTxDomainHash(), bytes));
    const sigHex = '0x' + hex(sig), pubHex = '0x' + hex(acct.pub);
    return { address: acct.address, signature: sigHex, publicKey: pubHex, authenticator: { type: 'ed25519', publicKey: pubHex, signature: sigHex } };
  }

  // ---- v1.0.9: Sui / Aptos SEND (real execution, not signing-only) --------
  // Sui: build a Programmable Transaction Block (PTB) in BCS and execute it.
  // The transfer is SplitCoins(GasCoin, [amount]) + TransferObjects([Result(0)], recipient)
  // — no separate coin object needed; the gas coin is the payment object.
  // TransactionData V1 BCS layout (sui-types field order):
  //   variant 0 (V1) | kind 0 (ProgrammableTransaction) | inputs | commands |
  //   sender (32) | gasData { payment: Vec<ObjectRef>, owner (32), price u64, budget u64 } |
  //   expiration 0 (None). ObjectRef = { objectId (32), version u64, digest (32, base58) }.
  // CallArg: 0 = Pure(Vec<u8>), 1 = Object(...). Command: 1 = TransferObjects,
  // 2 = SplitCoins. Argument: 0 = GasCoin, 1 = Input(u16), 2 = Result(u16).
  function uleb128(n) {
    n = BigInt(n); const out = [];
    for (;;) { let b = Number(n & 0x7fn); n >>= 7n; if (n) out.push(b | 0x80); else { out.push(b); break; } }
    return new Uint8Array(out);
  }
  function bcsVec(items) { return concat(uleb128(items.length), ...items); }
  function bcsString(s) { const b = enc.encode(String(s)); return concat(uleb128(b.length), b); }
  function bcsAddress(hex32) {
    const h = String(hex32).replace(/^0x/, '');
    if (!/^[0-9a-fA-F]{64}$/.test(h)) throw new Error('Invalid 32-byte address: ' + String(hex32).slice(0, 40));
    return unhex(h);
  }
  function buildSuiTransferPtb(o) {
    const sender = bcsAddress(o.sender), recipient = bcsAddress(o.recipient);
    const gasCoin = { objectId: bcsAddress(o.gasCoin.objectId), version: BigInt(o.gasCoin.version), digest: base58Decode(o.gasCoin.digest) };
    if (gasCoin.digest.length !== 32) throw new Error('Sui coin digest must decode to 32 bytes.');
    const objectRef = concat(gasCoin.objectId, u64le(gasCoin.version), gasCoin.digest);
    const pureAmount = concat(new Uint8Array([0]), bcsVec([u64le(BigInt(o.amount))])); // CallArg::Pure(BCS u64)
    const pureRecipient = concat(new Uint8Array([0]), bcsVec([recipient])); // CallArg::Pure(BCS Address)
    const inputs = bcsVec([pureAmount, pureRecipient]);
    const splitCoins = concat(new Uint8Array([2]), new Uint8Array([0]), bcsVec([concat(new Uint8Array([1]), u16le(0))])); // SplitCoins(GasCoin, [Input(0)])
    const transfer = concat(new Uint8Array([1]), bcsVec([concat(new Uint8Array([2]), u16le(0))]), concat(new Uint8Array([1]), u16le(1))); // TransferObjects([Result(0)], Input(1))
    const commands = bcsVec([splitCoins, transfer]);
    const gasData = concat(bcsVec([objectRef]), sender, u64le(BigInt(o.gasPrice)), u64le(BigInt(o.gasBudget)));
    return concat(new Uint8Array([0, 0]), inputs, commands, sender, gasData, new Uint8Array([0]));
  }
  function u16le(n) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, Number(n), true); return b; }
  async function sendSui(c, acct, to, amount) {
    const coins = await rpc(c.rpc, 'suix_getCoins', [acct.address, '0x2::sui::SUI']);
    const list = (coins && coins.data) || [];
    if (!list.length) throw new Error('No SUI coins on ' + c.name + ' — fund the wallet first (testnet faucet).');
    const gasPrice = BigInt((await rpc(c.rpc, 'suix_getReferenceGasPrice', [])).toString());
    const sorted = [...list].sort((a, b) => BigInt(b.balance) - BigInt(a.balance));
    let budget = 10000000n; // 0.01 SUI provisional budget; dry-run trims it below.
    const build = (coin, bgt) => buildSuiTransferPtb({ sender: acct.address, recipient: to, amount, gasCoin: { objectId: coin.coinObjectId, version: coin.version, digest: coin.digest }, gasPrice, gasBudget: bgt });
    let coin = sorted[0];
    try {
      const dry = await rpc(c.rpc, 'sui_dryRunTransactionBlock', [{ transactionBlockBytes: b64(build(coin, budget)) }]);
      const gu = dry && dry.effects && dry.effects.gasUsed;
      if (gu) {
        const need = BigInt(gu.computationCost || 0) + BigInt(gu.storageCost || 0) - BigInt(gu.storageRebate || 0);
        const trimmed = need > 0n ? (need * 12n) / 10n : budget;
        budget = trimmed < 1000000n ? 1000000n : trimmed;
      }
    } catch (e) { /* dry-run unavailable — keep the provisional budget */ }
    coin = sorted.find((x) => BigInt(x.balance) >= amount + budget);
    if (!coin) throw new Error('Insufficient SUI balance (need amount + ~' + budget.toString() + ' MIST gas; largest coin is ' + sorted[0].balance + ' MIST).');
    const txBytes = build(coin, budget);
    const sig = await acct.sign(suiTxDigest(txBytes));
    const signature = b64(concat(new Uint8Array([0]), sig, acct.pub));
    const res = await rpc(c.rpc, 'sui_executeTransactionBlock', [{ transactionBlockBytes: b64(txBytes), signature: [signature], options: { showEffects: true }, requestType: 'WaitForLocalExecution' }]);
    const status = res && res.effects && res.effects.status;
    if (!status || status.status !== 'success') throw new Error('Sui transaction failed: ' + JSON.stringify(status || res).slice(0, 300));
    const digest = res.digest;
    return { hash: digest, digest, explorerTx: c.explorer + '/txblock/' + digest };
  }

  // Aptos: build a BCS RawTransaction for 0x1::aptos_account::transfer and submit it.
  // RawTransaction BCS: sender (32) | sequence_number u64 | payload (EntryFunction = 2) |
  //   max_gas_amount u64 | gas_unit_price u64 | expiration_timestamp_secs u64 | chain_id u8.
  // EntryFunction: module { address (32), name String } | function String |
  //   ty_args Vec<TypeTag> (empty) | args Vec<Vec<u8>> [BCS address, BCS u64].
  function buildAptosTransferRawTx(o) {
    const moduleId = concat(unhex('0000000000000000000000000000000000000000000000000000000000000001'), bcsString('aptos_account'));
    const payload = concat(new Uint8Array([2]), moduleId, bcsString('transfer'), uleb128(0), bcsVec([bcsAddress(o.recipient), u64le(BigInt(o.amount))]));
    return concat(bcsAddress(o.sender), u64le(BigInt(o.sequenceNumber)), payload, u64le(BigInt(o.maxGasAmount)), u64le(BigInt(o.gasUnitPrice)), u64le(BigInt(o.expiration)), new Uint8Array([o.chainId]));
  }
  async function sendAptos(c, acct, to, amount) {
    const info = await fetchJson(c.api + '/accounts/' + acct.address);
    if (!info || info.sequence_number === undefined) throw new Error('Aptos account not found on ' + c.name + ' — fund the wallet first (testnet faucet).');
    const seq = BigInt(info.sequence_number);
    const ledger = await fetchJson(c.api + '/');
    const chainId = Number(ledger && ledger.chain_id !== undefined ? ledger.chain_id : (c.mainnet ? 1 : 2));
    const expiration = Math.floor(Date.now() / 1000) + 600;
    const rawTx = buildAptosTransferRawTx({ sender: acct.address, sequenceNumber: seq, recipient: to, amount, maxGasAmount: 2000, gasUnitPrice: 100, expiration, chainId });
    const sig = await acct.sign(concat(aptosTxDomainHash(), rawTx));
    const body = {
      sender: acct.address, sequence_number: seq.toString(), max_gas_amount: '2000', gas_unit_price: '100',
      expiration_timestamp_secs: String(expiration),
      payload: { type: 'entry_function_payload', function: '0x1::aptos_account::transfer', type_arguments: [], arguments: [to, amount.toString()] },
      signature: { type: 'ed25519_signature', public_key: '0x' + hex(acct.pub), signature: '0x' + hex(sig) }
    };
    const submitted = await fetchJson(c.api + '/transactions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!submitted || !submitted.hash) throw new Error('Aptos submit failed: ' + JSON.stringify(submitted).slice(0, 300));
    const hash = submitted.hash;
    const deadline = Date.now() + 30000;
    for (;;) {
      const tx = await fetchJson(c.api + '/transactions/by_hash/' + hash).catch(() => null);
      if (tx && tx.type === 'user_transaction') {
        if (!tx.success) throw new Error('Aptos transaction failed on-chain: ' + JSON.stringify(tx.vm_status || tx).slice(0, 300));
        return { hash, explorerTx: c.explorer + '/txn/' + hash };
      }
      if (Date.now() > deadline) return { hash, pending: true, explorerTx: c.explorer + '/txn/' + hash };
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  // ---- v1.0.9: TRON transaction signing + smart-contract calls (TronGrid) --
  // signTronTransaction signs ANY TronGrid transaction object (txID-based,
  // same scheme as sendTron) after verifying the tx owner is our address when
  // the raw data carries one. triggerTronContract ABI-encodes the call with
  // ethers, asks TronGrid to build the trigger transaction, signs and
  // broadcasts it (write) or decodes the constant result (read).
  async function signTronTransaction(chainId, payload, index, txObject, ethersLib) {
    const c = CHAINS[chainId]; if (!c || c.family !== 'tron') throw new Error('Not a TRON chain: ' + chainId);
    const tx = typeof txObject === 'string' ? JSON.parse(txObject) : txObject;
    if (!tx || typeof tx !== 'object' || !tx.txID || !/^[0-9a-fA-F]{64}$/.test(tx.txID)) throw new Error('TRON transaction object needs a 64-hex txID.');
    const acct = await deriveFamily(payload, 'tron', index, ethersLib, c.mainnet);
    const raw = tx.raw_data || {};
    if (raw.contract && Array.isArray(raw.contract) && raw.contract[0] && raw.contract[0].parameter && raw.contract[0].parameter.value) {
      const owner = raw.contract[0].parameter.value.owner_address;
      if (owner) {
        const ownerB58 = await base58CheckEncode(unhex(String(owner)));
        if (ownerB58 !== acct.address) throw new Error('TRON transaction owner (' + ownerB58 + ') does not match your account (' + acct.address + '). Refusing to sign.');
      }
    }
    const sig = new ethersLib.SigningKey(acct.privateKey).sign('0x' + tx.txID);
    const signature = sig.r.slice(2) + sig.s.slice(2) + sig.v.toString(16).padStart(2, '0');
    const signedTx = { ...tx, signature: [...(Array.isArray(tx.signature) ? tx.signature : []), signature] };
    return { address: acct.address, txid: tx.txID, signature, signedTransaction: signedTx };
  }
  async function broadcastTronTransaction(chainId, signedTx) {
    const c = CHAINS[chainId]; if (!c || c.family !== 'tron') throw new Error('Not a TRON chain: ' + chainId);
    const res = await fetchJson(c.api + '/wallet/broadcasttransaction', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(signedTx) });
    if (!res.result) throw new Error('TRON broadcast failed: ' + JSON.stringify(res).slice(0, 200));
    const txid = signedTx.txID || res.txid;
    return { hash: txid, txid, explorerTx: c.explorer + '/#/transaction/' + txid };
  }
  async function triggerTronContract(chainId, payload, index, opts, ethersLib, readOnly) {
    const c = CHAINS[chainId]; if (!c || c.family !== 'tron') throw new Error('Not a TRON chain: ' + chainId);
    const contractAddress = String(opts.contractAddress || '');
    const cp = await base58CheckDecode(contractAddress);
    if (cp.length !== 21 || cp[0] !== 0x41) throw new Error('Invalid TRON contract address.');
    if (!Array.isArray(opts.abi)) throw new Error('TRON contract call needs an ABI array.');
    const fn = opts.abi.find((x) => x && x.type === 'function' && x.name === opts.functionName);
    if (!fn) throw new Error('Function ' + String(opts.functionName).slice(0, 64) + ' not found in the supplied ABI.');
    const iface = new ethersLib.Interface(opts.abi);
    // TRON dApps pass addresses base58 ('T…'); ethers ABI-encoding needs the
    // 20-byte hex form, so convert any base58 TRON address arg first.
    const encodedArgs = [];
    for (const a of (Array.isArray(opts.args) ? opts.args : [])) {
      if (typeof a === 'string' && /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a)) {
        const dec = await base58CheckDecode(a);
        encodedArgs.push(dec.length === 21 && dec[0] === 0x41 ? '0x' + hex(dec.slice(1)) : a);
      } else encodedArgs.push(a);
    }
    const data = iface.encodeFunctionData(opts.functionName, encodedArgs);
    const selector = fn.name + '(' + (fn.inputs || []).map((i) => i.type).join(',') + ')';
    const parameter = data.slice(10); // ABI-encoded args, no 0x
    const acct = await deriveFamily(payload, 'tron', index, ethersLib, c.mainnet);
    if (readOnly) {
      const res = await fetchJson(c.api + '/wallet/triggerconstantcontract', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ owner_address: acct.address, contract_address: contractAddress, function_selector: selector, parameter, visible: true }) });
      if (!res.result || !res.result.result) throw new Error('TRON constant call failed: ' + JSON.stringify(res).slice(0, 300));
      const out = (res.constant_result || [])[0] || '';
      let decoded = null;
      try { decoded = [...iface.decodeFunctionResult(opts.functionName, '0x' + out)].map((v) => (typeof v === 'bigint' ? v.toString() : v)); } catch (e) { decoded = null; }
      return { address: acct.address, result: out ? '0x' + out : '0x', decoded, energyUsed: res.energy_used };
    }
    const feeLimit = opts.feeLimit !== undefined ? Number(opts.feeLimit) : 100000000; // 100 TRX default
    const callValue = opts.callValue !== undefined ? Number(opts.callValue) : 0;
    const res = await fetchJson(c.api + '/wallet/triggersmartcontract', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ owner_address: acct.address, contract_address: contractAddress, function_selector: selector, parameter, fee_limit: feeLimit, call_value: callValue, visible: true }) });
    if (!res.result || !res.transaction) throw new Error('TRON trigger failed: ' + JSON.stringify(res).slice(0, 300));
    const signed = await signTronTransaction(chainId, payload, index, res.transaction, ethersLib);
    const bc = await broadcastTronTransaction(chainId, signed.signedTransaction);
    return { ...bc, address: acct.address, function: opts.functionName, contractAddress };
  }

  // ---- v1.0.9: Sui execute + Aptos submit (dApp-built transactions) --------
  // executeSuiTransaction signs a dApp-supplied BCS TransactionData and executes
  // it (sui:signAndSendTransaction). submitAptosTransaction signs a dApp-supplied
  // BCS RawTransaction and submits it as BCS (aptos:signAndSubmitTransaction):
  // POST /transactions with Content-Type: application/x-bcs and a BCS
  // SignedTransaction (RawTransaction + Ed25519 authenticator variant 0).
  // Both verify the sender is our account first.
  async function executeSuiTransaction(chainId, payload, index, txBytes, ethersLib) {
    const c = CHAINS[chainId]; if (!c || c.family !== 'sui') throw new Error('Not a Sui chain: ' + chainId);
    const bytes = U8(txBytes);
    if (!bytes.length || bytes.length > 65536) throw new Error('Transaction bytes must be 1-65536 bytes.');
    const acct = await deriveFamily(payload, 'sui', index, ethersLib, c.mainnet);
    const sig = await acct.sign(suiTxDigest(bytes));
    const signature = b64(concat(new Uint8Array([0]), sig, acct.pub));
    const res = await rpc(c.rpc, 'sui_executeTransactionBlock', [{ transactionBlockBytes: b64(bytes), signature: [signature], options: { showEffects: true }, requestType: 'WaitForLocalExecution' }]);
    const status = res && res.effects && res.effects.status;
    if (!status || status.status !== 'success') throw new Error('Sui transaction failed: ' + JSON.stringify(status || res).slice(0, 300));
    return { hash: res.digest, digest: res.digest, signature, explorerTx: c.explorer + '/txblock/' + res.digest };
  }
  async function aptosWaitForTx(c, hash) {
    const deadline = Date.now() + 30000;
    for (;;) {
      const tx = await fetchJson(c.api + '/transactions/by_hash/' + hash).catch(() => null);
      if (tx && tx.type === 'user_transaction') {
        if (!tx.success) throw new Error('Aptos transaction failed on-chain: ' + JSON.stringify(tx.vm_status || tx).slice(0, 300));
        return { hash, explorerTx: c.explorer + '/txn/' + hash };
      }
      if (Date.now() > deadline) return { hash, pending: true, explorerTx: c.explorer + '/txn/' + hash };
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  async function submitAptosTransaction(chainId, payload, index, rawTxBytes, ethersLib) {
    const c = CHAINS[chainId]; if (!c || c.family !== 'aptos') throw new Error('Not an Aptos chain: ' + chainId);
    const bytes = U8(rawTxBytes);
    if (bytes.length < 41) throw new Error('Aptos transaction bytes too short.');
    const acct = await deriveFamily(payload, 'aptos', index, ethersLib, c.mainnet);
    const sender = '0x' + hex(bytes.slice(0, 32));
    if (sender.toLowerCase() !== acct.address.toLowerCase()) throw new Error('Aptos transaction sender (' + sender + ') does not match your account (' + acct.address + '). Refusing to sign.');
    const sig = await acct.sign(concat(aptosTxDomainHash(), bytes));
    const signedTx = concat(bytes, new Uint8Array([0]), acct.pub, sig); // SignedTransaction BCS: rawTx + authenticator variant 0 (Ed25519)
    const submitted = await fetchJson(c.api + '/transactions', { method: 'POST', headers: { 'content-type': 'application/x-bcs' }, body: signedTx });
    if (!submitted || !submitted.hash) throw new Error('Aptos BCS submit failed: ' + JSON.stringify(submitted).slice(0, 300));
    const res = await aptosWaitForTx(c, submitted.hash);
    return { ...res, signature: '0x' + hex(sig), publicKey: '0x' + hex(acct.pub) };
  }

  // ---- BIP-322 "simple" Bitcoin message signing (P2WPKH only) --------------
  // to_spend = version 0, one input (prevout 000...000:FFFFFFFF, scriptSig OP_0 PUSH32[message_hash]),
  // one 0-value output to the message_challenge scriptPubKey; to_sign spends to_spend:0
  // with a single 0-value OP_RETURN output. The witness [DERsig+SIGHASH_ALL, pubkey] is
  // base64-encoded and prefixed "smp". Only bc1q/tb1q P2WPKH addresses (what we derive).
  async function bip322HashMessage(msgBytes) {
    const tagHash = await sha256(enc.encode('BIP0322-signed-message'));
    return sha256(concat(tagHash, tagHash, U8(msgBytes)));
  }
  function bip322ToSpendTx(msgHash, hash160) {
    const scriptSig = concat(new Uint8Array([0x00, 0x20]), U8(msgHash));
    const scriptPubKey = concat(new Uint8Array([0x00, 0x14]), U8(hash160));
    return concat(u32le(0), varint(1), new Uint8Array(32), u32le(0xffffffff), varint(scriptSig.length), scriptSig, u32le(0), varint(1), u64le(0n), varint(scriptPubKey.length), scriptPubKey, u32le(0));
  }
  async function bip322Sighash(address, message) {
    const msg = enc.encode(String(message));
    if (msg.length < 1 || msg.length > 4000) throw new Error('Message must be 1-4000 characters.');
    const decoded = bech32Decode(address);
    if (decoded.witver !== 0 || decoded.program.length !== 20) throw new Error('Only P2WPKH (bc1q/tb1q) addresses can sign BIP-322 messages.');
    const hash160 = decoded.program;
    const msgHash = await bip322HashMessage(msg);
    const toSpend = bip322ToSpendTx(msgHash, hash160);
    const toSpendTxid = await sha256d(toSpend); // internal byte order; display form is reversed
    const hashPrevouts = await sha256d(concat(toSpendTxid, u32le(0)));
    const hashSequence = await sha256d(u32le(0));
    const hashOutputs = await sha256d(concat(u64le(0n), varint(1), new Uint8Array([0x6a])));
    const scriptCode = concat(new Uint8Array([0x19, 0x76, 0xa9, 0x14]), hash160, new Uint8Array([0x88, 0xac]));
    // BIP-143 sighash preimage. nVersion is the to_sign version (0 here — NOT 2 as in
    // real transactions), amount is 0, nSequence/nLockTime are 0, SIGHASH_ALL (1).
    const preimage = concat(u32le(0), hashPrevouts, hashSequence, toSpendTxid, u32le(0), scriptCode, u64le(0n), u32le(0), hashOutputs, u32le(0), u32le(1));
    return { sighash: await sha256d(preimage), toSpendTxid: hex(reverseBytes(toSpendTxid)), msgHash: hex(msgHash), hash160: hex(hash160) };
  }
  async function bip322SignMessage(privKeyHex, address, message, ethersLib) {
    const { sighash, toSpendTxid } = await bip322Sighash(address, message);
    const priv = '0x' + String(privKeyHex).replace(/^0x/, '');
    const signingKey = new ethersLib.SigningKey(priv);
    // NB: ethers v6 SigningKey.publicKey is the 65-byte UNCOMPRESSED key; the witness
    // needs the 33-byte compressed key, so compute it explicitly.
    const pubCompressed = unhex(ethersLib.SigningKey.computePublicKey(priv, true));
    const h160 = unhex(ethersLib.ripemd160(ethersLib.sha256(pubCompressed)));
    const decoded = bech32Decode(address);
    if (hex(h160) !== hex(decoded.program)) throw new Error('Private key does not match the signing address.');
    const sig = signingKey.sign('0x' + hex(sighash));
    const derSig = concat(derEncodeSignature(sig.r.slice(2), sig.s.slice(2)), new Uint8Array([1])); // SIGHASH_ALL
    const witness = concat(varint(2), varint(derSig.length), derSig, varint(33), pubCompressed);
    return { signature: 'smp' + b64(witness), address, message: String(message), toSpendTxid };
  }
  async function signBitcoinMessage(chainId, payload, index, message, ethersLib) {
    const c = CHAINS[chainId]; if (!c || c.family !== 'bitcoin') throw new Error('Not a Bitcoin chain: ' + chainId);
    const acct = await deriveFamily(payload, 'bitcoin', index, ethersLib, c.mainnet);
    const privHex = String(acct.privateKey).replace(/^0x/, '');
    return bip322SignMessage(privHex, acct.address, message, ethersLib);
  }

  // ---- v1.0.9: Bitcoin PSBT (BIP-174) — construction, signing, finalisation ----
  // P2WPKH only (what this wallet derives). Scope is explicit:
  // - createPsbt: build an unsigned PSBT from our confirmed UTXOs (same coin
  //   selection + fee estimate as sendBitcoin). No broadcast.
  // - signPsbt: add our partial_sig to every input that pays our P2WPKH
  //   scriptPubKey (SIGHASH_ALL only; other sighash types are refused).
  //   Inputs that are not ours are left untouched; a PSBT with no ours inputs
  //   is refused. The PSBT is re-serialised preserving every unknown key.
  // - finalizePsbt: assemble final_script_witness from partial_sigs and
  //   return the fully-signed transaction hex + txid (no broadcast).
  // - pushPsbt: sign + finalise + broadcast via the mempool API.
  // Taproot (P2TR) and non-P2WPKH inputs are NOT supported — refused, not faked.
  function psbtVarintRead(buf, off) {
    const b0 = buf[off];
    if (b0 < 0xfd) return [b0, off + 1];
    if (b0 === 0xfd) return [buf[off + 1] | (buf[off + 2] << 8), off + 3];
    if (b0 === 0xfe) return [new DataView(buf.buffer, buf.byteOffset + off + 1, 4).getUint32(0, true), off + 5];
    return [Number(new DataView(buf.buffer, buf.byteOffset + off + 1, 8).getBigUint64(0, true)), off + 9];
  }
  function psbtVarintWrite(n) {
    n = Number(n);
    if (n < 0xfd) return new Uint8Array([n]);
    if (n <= 0xffff) return concat(new Uint8Array([0xfd]), new Uint8Array([n & 255, (n >> 8) & 255]));
    if (n <= 0xffffffff) { const b = new Uint8Array(5); b[0] = 0xfe; new DataView(b.buffer).setUint32(1, n, true); return b; }
    const b = new Uint8Array(9); b[0] = 0xff; new DataView(b.buffer).setBigUint64(1, BigInt(n), true); return b;
  }
  // Parse a PSBT into { tx, global: [[k,v]..], inputs: [[{k,v}]..], outputs: [[{k,v}]..] }.
  // Keys/values are kept as raw Uint8Arrays so unknown fields survive a round-trip.
  function parsePsbt(psbtB64) {
    let bytes;
    try { bytes = unb64(String(psbtB64)); } catch (e) { throw new Error('PSBT must be base64.'); }
    if (bytes.length < 5 || bytes[0] !== 0x70 || bytes[1] !== 0x73 || bytes[2] !== 0x62 || bytes[3] !== 0x74 || bytes[4] !== 0xff) throw new Error('Not a PSBT (missing psbt\\xff magic).');
    let off = 5;
    const readMap = () => {
      const entries = [];
      for (;;) {
        if (off >= bytes.length) throw new Error('Truncated PSBT map.');
        const [klen, o1] = psbtVarintRead(bytes, off); off = o1;
        if (klen === 0) break;
        if (off + klen > bytes.length) throw new Error('Truncated PSBT key.');
        const key = bytes.slice(off, off + klen); off += klen;
        const [vlen, o2] = psbtVarintRead(bytes, off); off = o2;
        if (off + vlen > bytes.length) throw new Error('Truncated PSBT value.');
        const value = bytes.slice(off, off + vlen); off += vlen;
        entries.push([key, value]);
      }
      return entries;
    };
    const global = readMap();
    const txEntry = global.find(([k]) => k.length === 1 && k[0] === 0x00);
    if (!txEntry) throw new Error('PSBT has no unsigned transaction (global key 0x00).');
    const tx = parsePsbtTx(txEntry[1]);
    const inputs = [], outputs = [];
    for (let i = 0; i < tx.inputs.length; i++) inputs.push(readMap());
    for (let i = 0; i < tx.outputs.length; i++) outputs.push(readMap());
    if (off !== bytes.length) throw new Error('Trailing bytes after PSBT.');
    return { tx, global, inputs, outputs };
  }
  function parsePsbtTx(b) {
    let off = 0;
    const version = new DataView(b.buffer, b.byteOffset, 4).getUint32(0, true); off += 4;
    const [nin, o1] = psbtVarintRead(b, off); off = o1;
    const inputs = [];
    for (let i = 0; i < nin; i++) {
      const txid = b.slice(off, off + 32); off += 32;
      const vout = new DataView(b.buffer, b.byteOffset + off, 4).getUint32(0, true); off += 4;
      const [slen, o2] = psbtVarintRead(b, off); off = o2;
      const scriptSig = b.slice(off, off + slen); off += slen;
      const sequence = new DataView(b.buffer, b.byteOffset + off, 4).getUint32(0, true); off += 4;
      inputs.push({ txid, vout, scriptSig, sequence });
    }
    const [nout, o3] = psbtVarintRead(b, off); off = o3;
    const outputs = [];
    for (let i = 0; i < nout; i++) {
      const value = new DataView(b.buffer, b.byteOffset + off, 8).getBigUint64(0, true); off += 8;
      const [slen, o4] = psbtVarintRead(b, off); off = o4;
      const scriptPubKey = b.slice(off, off + slen); off += slen;
      outputs.push({ value, scriptPubKey });
    }
    const locktime = new DataView(b.buffer, b.byteOffset + off, 4).getUint32(0, true); off += 4;
    if (off !== b.length) throw new Error('Unsigned transaction has trailing bytes.');
    return { version, inputs, outputs, locktime };
  }
  function serializePsbtTx(tx) {
    const parts = [u32le(tx.version), psbtVarintWrite(tx.inputs.length)];
    for (const inp of tx.inputs) parts.push(inp.txid, u32le(inp.vout), psbtVarintWrite(inp.scriptSig.length), inp.scriptSig, u32le(inp.sequence));
    parts.push(psbtVarintWrite(tx.outputs.length));
    for (const out of tx.outputs) parts.push(u64le(out.value), psbtVarintWrite(out.scriptPubKey.length), out.scriptPubKey);
    parts.push(u32le(tx.locktime));
    return concat(...parts);
  }
  function serializePsbt(p) {
    const writeMap = (entries) => {
      const parts = [];
      for (const [k, v] of entries) parts.push(psbtVarintWrite(k.length), k, psbtVarintWrite(v.length), v);
      parts.push(new Uint8Array([0]));
      return concat(...parts);
    };
    return concat(new Uint8Array([0x70, 0x73, 0x62, 0x74, 0xff]), writeMap(p.global), ...p.inputs.map(writeMap), ...p.outputs.map(writeMap));
  }
  function psbtMapGet(entries, type, keySuffix) {
    return entries.filter(([k]) => k[0] === type && (keySuffix === undefined || hex(k.slice(1)) === hex(keySuffix)));
  }
  function psbtWitnessUtxo(entries) {
    const e = psbtMapGet(entries, 0x01)[0];
    if (!e) return null;
    const v = e[1];
    const value = new DataView(v.buffer, v.byteOffset, 8).getBigUint64(0, true);
    const [slen, o] = psbtVarintRead(v, 8);
    return { value, scriptPubKey: v.slice(o, o + slen) };
  }
  function psbtNonWitnessUtxo(entries, vout) {
    const e = psbtMapGet(entries, 0x00)[0];
    if (!e) return null;
    const prevTx = parsePsbtTx(e[1]);
    if (vout >= prevTx.outputs.length) throw new Error('PSBT non_witness_utxo has no output ' + vout + '.');
    return prevTx.outputs[vout];
  }
  function psbtSighash(tx, inputIndex, scriptCode, amount, sighashType) {
    // BIP-143 P2WPKH sighash (same construction as sendBitcoin).
    const outpoint = (inp) => concat(inp.txid, u32le(inp.vout));
    const txOut = (o) => concat(u64le(o.value), psbtVarintWrite(o.scriptPubKey.length), o.scriptPubKey);
    return (async () => {
      const hashPrevouts = await sha256d(concat(...tx.inputs.map(outpoint)));
      const hashSequence = await sha256d(concat(...tx.inputs.map((i) => u32le(i.sequence))));
      const hashOutputs = await sha256d(concat(...tx.outputs.map(txOut)));
      const inp = tx.inputs[inputIndex];
      const preimage = concat(u32le(tx.version), hashPrevouts, hashSequence, outpoint(inp), scriptCode, u64le(amount), u32le(inp.sequence), hashOutputs, u32le(tx.locktime), u32le(sighashType));
      return sha256d(preimage);
    })();
  }
  async function createPsbt(chainId, payload, index, to, amountText, ethersLib) {
    const c = CHAINS[chainId]; if (!c || c.family !== 'bitcoin') throw new Error('Not a Bitcoin chain: ' + chainId);
    const hrp = c.mainnet ? 'bc' : 'tb';
    const dest = bech32Decode(to);
    if (dest.hrp !== hrp || dest.witver !== 0 || dest.program.length !== 20) throw new Error('Recipient must be a ' + (c.mainnet ? 'mainnet bc1q' : 'testnet tb1q') + ' P2WPKH address.');
    const sats = parseUnits(amountText, 8);
    const acct = await deriveFamily(payload, 'bitcoin', index, ethersLib, c.mainnet);
    const utxos = await fetchJson(c.api + '/address/' + acct.address + '/utxo');
    const fees = await fetchJson(c.api + '/v1/fees/recommended').catch(() => ({ halfHourFee: 2 }));
    const feeRate = Math.max(1, Math.ceil(fees.halfHourFee || 2));
    const sorted = (utxos || []).filter((u) => u.status && u.status.confirmed).sort((a, b) => b.value - a.value);
    let selected = [], total = 0n, fee = 0n;
    for (const u of sorted) {
      selected.push(u); total += BigInt(u.value);
      fee = BigInt(Math.ceil((11 + 68 * selected.length + 31 * 2) * feeRate));
      if (total >= sats + fee) break;
    }
    if (!selected.length || total < sats + fee) throw new Error('Insufficient confirmed BTC balance (need amount + ~' + fee + ' sat fee).');
    let change = total - sats - fee;
    if (change > 0n && change < 294n) { fee += change; change = 0n; }
    const outputs = [{ value: sats, scriptPubKey: concat(new Uint8Array([0, 20]), dest.program) }];
    if (change > 0n) outputs.push({ value: change, scriptPubKey: concat(new Uint8Array([0, 20]), acct.hash160) });
    const tx = {
      version: 2,
      inputs: selected.map((u) => ({ txid: reverseBytes(unhex(u.txid)), vout: u.vout, scriptSig: new Uint8Array(0), sequence: 0xfffffffd })),
      outputs, locktime: 0
    };
    const p2wpkh = (h160) => concat(new Uint8Array([0, 20]), h160);
    const inputs = selected.map((u) => {
      const witUtxo = concat(u64le(BigInt(u.value)), psbtVarintWrite(22), p2wpkh(acct.hash160));
      return [[new Uint8Array([0x01]), witUtxo]];
    });
    const p = { tx, global: [[new Uint8Array([0x00]), serializePsbtTx(tx)]], inputs, outputs: outputs.map(() => []) };
    return { psbt: b64(serializePsbt(p)), address: acct.address, feeSats: fee.toString(), inputs: selected.length, chainId };
  }
  async function signPsbt(chainId, payload, index, psbtB64, ethersLib) {
    const c = CHAINS[chainId]; if (!c || c.family !== 'bitcoin') throw new Error('Not a Bitcoin chain: ' + chainId);
    const acct = await deriveFamily(payload, 'bitcoin', index, ethersLib, c.mainnet);
    const p = parsePsbt(psbtB64);
    const ourScript = concat(new Uint8Array([0, 20]), acct.hash160);
    const scriptCode = concat(new Uint8Array([0x19, 0x76, 0xa9, 0x14]), acct.hash160, new Uint8Array([0x88, 0xac]));
    const signingKey = new ethersLib.SigningKey(acct.privateKey);
    const signedInputs = [];
    for (let i = 0; i < p.tx.inputs.length; i++) {
      const entries = p.inputs[i];
      const wit = psbtWitnessUtxo(entries) || psbtNonWitnessUtxo(entries, p.tx.inputs[i].vout);
      if (!wit) throw new Error('PSBT input ' + i + ' has no witness_utxo or non_witness_utxo — cannot sign.');
      if (hex(wit.scriptPubKey) !== hex(ourScript)) continue; // not ours: leave untouched
      if (wit.scriptPubKey.length !== 22 || wit.scriptPubKey[0] !== 0 || wit.scriptPubKey[1] !== 20) throw new Error('PSBT input ' + i + ' is not P2WPKH — unsupported.');
      const shEntry = psbtMapGet(entries, 0x03)[0];
      const sighashType = shEntry ? new DataView(shEntry[1].buffer, shEntry[1].byteOffset, 4).getUint32(0, true) : 1;
      if (sighashType !== 1) throw new Error('PSBT input ' + i + ' uses sighash type ' + sighashType + ' — only SIGHASH_ALL (1) is supported.');
      if (psbtMapGet(entries, 0x02, acct.pubCompressed).length) continue; // already signed by us
      const sighash = await psbtSighash(p.tx, i, scriptCode, wit.value, sighashType);
      const sig = signingKey.sign('0x' + hex(sighash));
      const derSig = concat(derEncodeSignature(sig.r.slice(2), sig.s.slice(2)), new Uint8Array([1])); // SIGHASH_ALL
      entries.push([concat(new Uint8Array([0x02]), acct.pubCompressed), derSig]);
      signedInputs.push(i);
    }
    if (!signedInputs.length) throw new Error('No PSBT inputs belong to this wallet (no P2WPKH input pays ' + acct.address + '). Nothing signed.');
    return { psbt: b64(serializePsbt(p)), address: acct.address, signedInputs, chainId };
  }
  async function finalizePsbt(psbtB64) {
    const p = parsePsbt(psbtB64);
    const witnesses = [];
    for (let i = 0; i < p.tx.inputs.length; i++) {
      const sigs = psbtMapGet(p.inputs[i], 0x02);
      const finalWit = psbtMapGet(p.inputs[i], 0x08)[0];
      if (finalWit) { witnesses.push(finalWit[1]); continue; }
      if (!sigs.length) throw new Error('PSBT input ' + i + ' has no partial signature — sign it first.');
      if (sigs.length > 1) throw new Error('PSBT input ' + i + ' has multiple partial signatures — multisig finalisation is not supported.');
      const [sigKey, sigVal] = sigs[0];
      const pubkey = sigKey.slice(1);
      witnesses.push(concat(psbtVarintWrite(2), psbtVarintWrite(sigVal.length), sigVal, psbtVarintWrite(pubkey.length), pubkey));
    }
    const txOut = (o) => concat(u64le(o.value), psbtVarintWrite(o.scriptPubKey.length), o.scriptPubKey);
    const txIns = p.tx.inputs.map((inp) => concat(inp.txid, u32le(inp.vout), new Uint8Array([0]), u32le(inp.sequence)));
    const txOuts = p.tx.outputs.map(txOut);
    // txid is the hash of the STRIPPED (non-witness) serialisation.
    const stripped = concat(u32le(p.tx.version), psbtVarintWrite(p.tx.inputs.length), ...txIns, psbtVarintWrite(p.tx.outputs.length), ...txOuts, u32le(p.tx.locktime));
    const txid = hex(reverseBytes(await sha256d(stripped)));
    const tx = concat(u32le(p.tx.version), new Uint8Array([0, 1]), psbtVarintWrite(p.tx.inputs.length), ...txIns, psbtVarintWrite(p.tx.outputs.length), ...txOuts, ...witnesses, u32le(p.tx.locktime));
    return { tx: hex(tx), txid };
  }
  async function pushPsbt(chainId, payload, index, psbtB64, ethersLib) {
    const c = CHAINS[chainId]; if (!c || c.family !== 'bitcoin') throw new Error('Not a Bitcoin chain: ' + chainId);
    const signed = await signPsbt(chainId, payload, index, psbtB64, ethersLib);
    const fin = await finalizePsbt(signed.psbt);
    const hash = await fetchJson(c.api + '/tx', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: fin.tx });
    return { hash: String(hash).trim(), txid: fin.txid, address: signed.address, explorerTx: c.explorer + '/tx/' + String(hash).trim() };
  }

  // ---- NEAR NEP-413 ----------------------------------------------------------
  // Payload = Borsh({ tag: u32 2147484061, message: String, nonce: [u8;32],
  // recipient: String, callbackUrl: Option<String> }); sign SHA-256(payload) with ed25519.
  // The old raw-ed25519 NEAR signMessage stays available (background routes to NEP-413
  // only when the dApp supplies a recipient); this is the standards-compliant path.
  function nep413Payload(message, recipient, nonce, callbackUrl) {
    const str = (s) => { const b = enc.encode(String(s)); const l = new Uint8Array(4); new DataView(l.buffer).setUint32(0, b.length, true); return concat(l, b); };
    const tag = new Uint8Array(4); new DataView(tag.buffer).setUint32(0, 2147484061, true);
    const cb = callbackUrl === undefined || callbackUrl === null ? new Uint8Array([0]) : concat(new Uint8Array([1]), str(callbackUrl));
    return concat(tag, str(message), U8(nonce), str(recipient), cb);
  }
  async function signNep413(chainId, payload, index, opts, ethersLib) {
    const c = CHAINS[chainId]; if (!c || c.family !== 'near') throw new Error('Not a NEAR chain: ' + chainId);
    const message = String(opts.message === undefined ? '' : opts.message);
    const recipient = String(opts.recipient === undefined ? '' : opts.recipient);
    if (!message || message.length > 4000) throw new Error('Message must be 1-4000 characters.');
    if (!recipient) throw new Error('NEP-413 requires a recipient.');
    let nonce;
    if (opts.nonce !== undefined && opts.nonce !== null) {
      nonce = typeof opts.nonce === 'string' ? unb64(String(opts.nonce)) : U8(opts.nonce);
    } else {
      nonce = crypto.getRandomValues(new Uint8Array(32));
    }
    if (nonce.length !== 32) throw new Error('NEP-413 nonce must be 32 bytes.');
    const acct = await deriveFamily(payload, 'near', index, ethersLib, c.mainnet);
    const borsh = nep413Payload(message, recipient, nonce, opts.callbackUrl);
    const sig = await acct.sign(await sha256(borsh));
    return { address: acct.address, signature: b64(sig), publicKey: b64(acct.pub), nonce: b64(nonce), message, recipient, callbackUrl: opts.callbackUrl === undefined ? null : opts.callbackUrl };
  }

  // Recipient validation for approval display (no network).
  async function validateRecipient(chainId, to) {
    const c = CHAINS[chainId]; if (!c) throw new Error('Unknown chain: ' + chainId);
    to = String(to || '').trim();
    if (c.family === 'solana') { if (base58Decode(to).length !== 32) throw new Error('Invalid Solana address.'); }
    else if (c.family === 'bitcoin') { const d = bech32Decode(to); if (d.hrp !== (c.mainnet ? 'bc' : 'tb') || d.witver !== 0 || d.program.length !== 20) throw new Error('Recipient must be a ' + (c.mainnet ? 'bc1q' : 'tb1q') + ' P2WPKH address.'); }
    else if (c.family === 'tron') { const p = await base58CheckDecode(to); if (p.length !== 21 || p[0] !== 0x41) throw new Error('Invalid TRON address.'); }
    else if (c.family === 'near') { if (!/^([a-z0-9]+[-_])*[a-z0-9]+\.([a-z0-9]+[-_])*[a-z0-9]+$|^[0-9a-f]{64}$/.test(to)) throw new Error('Invalid NEAR account id.'); }
    else if (c.family === 'sui' || c.family === 'aptos') { if (!/^0x[0-9a-fA-F]{64}$/.test(to)) throw new Error('Invalid ' + c.name + ' address.'); }
    return to;
  }

  root.ZyncMC = { CHAINS, PATH_TEXT, deriveFamily, deriveAll, balance, send, signMessage, signSuiTransaction, signAptosTransaction, signNep413, signBitcoinMessage, validateRecipient, parseUnits, formatUnits, createPsbt, signPsbt, finalizePsbt, pushPsbt, signTronTransaction, broadcastTronTransaction, triggerTronContract, executeSuiTransaction, submitAptosTransaction, _test: { base58Encode, base58Decode, base58CheckEncode, base58CheckDecode, bech32Encode, bech32Decode, blake2b, sha3_256, slip10Ed25519, ed25519Key, hex, unhex, concat, suiTxDigest, aptosTxDomainHash, aptosSignRawTx, bip322HashMessage, bip322ToSpendTx, bip322Sighash, bip322SignMessage, nep413Payload, derEncodeSignature, sha256, parsePsbt, serializePsbt, psbtSighash, buildSuiTransferPtb, buildAptosTransferRawTx, uleb128, b64, unb64 } };
})(typeof self !== 'undefined' ? self : globalThis);
