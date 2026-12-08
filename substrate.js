// zync Wallet Substrate core v1.0.4 — polkadot.js-compatible, sr25519 proper.
// Pure-JS Ristretto255 + Schnorrkel + Merlin/STROBE128, no new dependencies.
// Derivation: Substrate BIP39 mini-secret = PBKDF2-HMAC-SHA512(entropy,
// "mnemonic"+password, 2048)[0..32]; expansion = SHA512(mini), clamp, scalar/8
// (schnorrkel ExpansionMode::Ed25519). Account index 0 = root; index i>0 =
// hard junction //i (chain code = blake2b-256(SCALE u32 junction)), matching
// Nova / polkadot.js. Signing context "substrate". Verified against
// @polkadot/util-crypto vectors in tests/test-cosmos-substrate.cjs.
// Keys only in memory during an approved operation; never logged/stored.
// Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞
(function (root) {
  'use strict';
  const enc = new TextEncoder();
  const U8 = (a) => a instanceof Uint8Array ? a : new Uint8Array(a);
  const concat = (...arrs) => { const t = arrs.reduce((n, a) => n + a.length, 0); const o = new Uint8Array(t); let i = 0; for (const a of arrs) { o.set(U8(a), i); i += a.length; } return o; };
  const hex = (b) => [...U8(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const unhex = (s) => { s = String(s).replace(/^0x/, ''); if (s.length % 2) s = '0' + s; const o = new Uint8Array(s.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.substr(i * 2, 2), 16); return o; };
  const leToBig = (b) => { let x = 0n; for (let i = b.length - 1; i >= 0; i--) x = (x << 8n) | BigInt(b[i]); return x; };
  const bigToLe = (x, len) => { const o = new Uint8Array(len); for (let i = 0; i < len; i++) { o[i] = Number(x & 0xffn); x >>= 8n; } return o; };
  const blake2b = (data, out) => root.ZyncMC._test.blake2b(U8(data), out || 32);

  // ---- field / curve (twisted Edwards a=-1, extended coordinates) ------------
  const P = (1n << 255n) - 19n;
  const L = (1n << 252n) + 27742317777372353535851937790883648493n;
  const mod = (x) => ((x % P) + P) % P;
  const inv = (x) => { let e = P - 2n, r = 1n, b = mod(x); while (e) { if (e & 1n) r = r * b % P; b = b * b % P; e >>= 1n; } return r; };
  const D = mod(-121665n * inv(121666n));
  const SQRT_M1 = (() => { let e = (P - 1n) / 4n, r = 1n, b = 2n; while (e) { if (e & 1n) r = r * b % P; b = b * b % P; e >>= 1n; } return r; })();
  function xRecover(y) {
    const xx = mod((y * y - 1n) * inv(D * y * y + 1n));
    let x = 1n, e = (P + 3n) / 8n, b = xx;
    while (e) { if (e & 1n) x = x * b % P; b = b * b % P; e >>= 1n; }
    if (mod(x * x - xx) !== 0n) x = x * SQRT_M1 % P;
    if (x & 1n) x = P - x;
    return x;
  }
  const BY = mod(4n * inv(5n)), BX = xRecover(BY);
  const BASE = { X: BX, Y: BY, Z: 1n, T: BX * BY % P };
  const IDENTITY = { X: 0n, Y: 1n, Z: 1n, T: 0n };
  function pointAdd(p1, p2) {
    const A = mod((p1.Y - p1.X) * (p2.Y - p2.X));
    const B = mod((p1.Y + p1.X) * (p2.Y + p2.X));
    const C = mod(2n * D * p1.T * p2.T);
    const Dd = mod(2n * p1.Z * p2.Z);
    const E = mod(B - A), F = mod(Dd - C), G = mod(Dd + C), H = mod(B + A);
    return { X: E * F % P, Y: G * H % P, T: E * H % P, Z: F * G % P };
  }
  function pointDouble(p1) {
    const A = p1.X * p1.X % P, B = p1.Y * p1.Y % P, C = 2n * p1.Z * p1.Z % P;
    const Dd = mod(-A), E = mod((p1.X + p1.Y) * (p1.X + p1.Y) - A - B);
    const G = mod(Dd + B), F = mod(G - C), H = mod(Dd - B);
    return { X: E * F % P, Y: G * H % P, T: E * H % P, Z: F * G % P };
  }
  function scalarMul(point, scalar) {
    let r = IDENTITY, q = point, e = scalar;
    while (e > 0n) { if (e & 1n) r = pointAdd(r, q); q = pointDouble(q); e >>= 1n; }
    return r;
  }
  const negPoint = (p1) => ({ X: mod(-p1.X), Y: p1.Y, Z: p1.Z, T: mod(-p1.T) });
  function invSqrt(u, v) { // sqrt(u/v), ed25519 ratio method; returns [root, wasSquare]
    const v2 = v * v % P, v3 = v2 * v % P, v7 = v3 * v3 % P * v % P;
    let r = mod(u * v3) * (() => { let e = (P - 5n) / 8n, res = 1n, b = mod(u * v7); while (e) { if (e & 1n) res = res * b % P; b = b * b % P; e >>= 1n; } return res; })() % P;
    const check = v * r % P * r % P;
    if (check === mod(u)) return [r, true];
    if (check === mod(-u)) return [r * SQRT_M1 % P, true];
    return [r, false];
  }
  const INVSQRT_A_MINUS_D = invSqrt(1n, mod(-1n - D))[0];
  const isNeg = (x) => (mod(x) & 1n) === 1n;
  function ristrettoEncode(point) {
    let { X, Y, Z, T } = point;
    const u1 = mod((Z + Y) * (Z - Y)), u2 = X * Y % P;
    const invsqrt = invSqrt(1n, u1 * u2 % P * u2 % P)[0];
    const den1 = invsqrt * u1 % P, den2 = invsqrt * u2 % P;
    const zInv = den1 * den2 % P * T % P;
    let den;
    if (isNeg(T * zInv)) { const ix = X * SQRT_M1 % P, iy = Y * SQRT_M1 % P; X = iy; Y = ix; den = den1 * INVSQRT_A_MINUS_D % P; }
    else den = den2;
    if (isNeg(X * zInv)) Y = mod(-Y);
    let s = den * mod(Z - Y) % P;
    if (isNeg(s)) s = mod(-s);
    return bigToLe(s, 32);
  }
  function ristrettoDecode(bytes) {
    bytes = U8(bytes);
    if (bytes.length !== 32) throw new Error('Ristretto point must be 32 bytes.');
    const s = leToBig(bytes);
    if (s >= P || isNeg(s)) throw new Error('Invalid Ristretto encoding.');
    const s2 = s * s % P;
    const u1 = mod(1n - s2), u2 = mod(1n + s2), u2sq = u2 * u2 % P;
    const v = mod(-D * u1 % P * u1 - u2sq);
    const [invsqrt, wasSquare] = invSqrt(1n, v * u2sq % P);
    if (!wasSquare) throw new Error('Invalid Ristretto point.');
    const denX = invsqrt * u2 % P;
    const denY = invsqrt * denX % P * v % P;
    let x = mod(2n * s * denX); if (isNeg(x)) x = mod(-x);
    const y = u1 * denY % P;
    const t = x * y % P;
    if (isNeg(t) || y === 0n) throw new Error('Invalid Ristretto point.');
    return { X: x, Y: y, Z: 1n, T: t };
  }

  // ---- Keccak-f1600 (for STROBE) ----------------------------------------------
  const KECCAK_RC = [1n,0x8082n,0x800000000000808an,0x8000000080008000n,0x808bn,0x80000001n,0x8000000080008081n,0x8000000000008009n,0x8an,0x88n,0x80008009n,0x8000000an,0x8000808bn,0x800000000000008bn,0x8000000000008089n,0x8000000000008003n,0x8000000000008002n,0x8000000000000080n,0x800an,0x800000008000000an,0x8000000080008081n,0x8000000000008080n,0x80000001n,0x8000000080008008n];
  const KECCAK_ROT = [[0,36,3,41,18],[1,44,10,45,2],[62,6,43,15,61],[28,55,25,21,56],[27,20,39,8,14]];
  const M64 = (1n << 64n) - 1n;
  function keccakF1600(state) { // state: Uint8Array(200), in place
    const st = new Array(25);
    for (let i = 0; i < 25; i++) { let v = 0n; for (let j = 7; j >= 0; j--) v = (v << 8n) | BigInt(state[i * 8 + j]); st[i] = v; }
    const rotl = (x, n) => n === 0 ? x : (((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64);
    for (let round = 0; round < 24; round++) {
      const C = [], Dd = [];
      for (let x = 0; x < 5; x++) C[x] = st[x] ^ st[x + 5] ^ st[x + 10] ^ st[x + 15] ^ st[x + 20];
      for (let x = 0; x < 5; x++) Dd[x] = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1);
      for (let i = 0; i < 25; i++) st[i] ^= Dd[i % 5];
      const B = new Array(25);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(st[x + 5 * y], KECCAK_ROT[x][y]);
      for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) st[x + 5 * y] = B[x + 5 * y] ^ ((~B[(x + 1) % 5 + 5 * y] & M64) & B[(x + 2) % 5 + 5 * y]);
      st[0] ^= KECCAK_RC[round];
    }
    for (let i = 0; i < 25; i++) for (let j = 0; j < 8; j++) state[i * 8 + j] = Number((st[i] >> BigInt(8 * j)) & 0xffn);
  }
  // ---- STROBE128 + Merlin transcript -------------------------------------------
  const STROBE_R = 166, FLAG_I = 1, FLAG_A = 2, FLAG_C = 4, FLAG_M = 16, FLAG_K = 32;
  class Strobe {
    constructor(label) {
      this.state = new Uint8Array(200);
      this.state.set([1, STROBE_R + 2, 1, 0, 1, 96], 0);
      this.state.set(enc.encode('STROBEv1.0.2'), 6);
      keccakF1600(this.state);
      this.pos = 0; this.posBegin = 0; this.curFlags = 0;
      this.metaAd(U8(label), false);
    }
    clone() { const s = Object.create(Strobe.prototype); s.state = new Uint8Array(this.state); s.pos = this.pos; s.posBegin = this.posBegin; s.curFlags = this.curFlags; return s; }
    runF() {
      this.state[this.pos] ^= this.posBegin;
      this.state[this.pos + 1] ^= 0x04;
      this.state[STROBE_R + 1] ^= 0x80;
      keccakF1600(this.state);
      this.pos = 0; this.posBegin = 0;
    }
    absorb(data) { for (const b of U8(data)) { this.state[this.pos] ^= b; if (++this.pos === STROBE_R) this.runF(); } }
    overwrite(data) { for (const b of U8(data)) { this.state[this.pos] = b; if (++this.pos === STROBE_R) this.runF(); } }
    squeeze(len) { const out = new Uint8Array(len); for (let i = 0; i < len; i++) { out[i] = this.state[this.pos]; this.state[this.pos] = 0; if (++this.pos === STROBE_R) this.runF(); } return out; }
    beginOp(flags, more) {
      if (more) { if (this.curFlags !== flags) throw new Error('STROBE op continuation flag mismatch.'); return; }
      const oldBegin = this.posBegin;
      this.posBegin = this.pos + 1;
      this.curFlags = flags;
      this.absorb(new Uint8Array([oldBegin, flags]));
      if ((flags & (FLAG_C | FLAG_K)) && this.pos !== 0) this.runF();
    }
    metaAd(data, more) { this.beginOp(FLAG_M | FLAG_A, more); this.absorb(data); }
    ad(data, more) { this.beginOp(FLAG_A, more); this.absorb(data); }
    prf(len, more) { this.beginOp(FLAG_I | FLAG_A | FLAG_C, more); return this.squeeze(len); }
    key(data, more) { this.beginOp(FLAG_A | FLAG_C, more); this.overwrite(data); }
  }
  const u32le = (n) => new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255]);
  class Transcript {
    constructor(label) { this.strobe = new Strobe(enc.encode('Merlin v1.0')); this.appendMessage(enc.encode('dom-sep'), U8(label)); }
    clone() { const t = Object.create(Transcript.prototype); t.strobe = this.strobe.clone(); return t; }
    appendMessage(label, msg) {
      this.strobe.metaAd(U8(label), false);
      this.strobe.metaAd(u32le(msg.length), true);
      this.strobe.ad(U8(msg), false);
    }
    challengeBytes(label, len) {
      this.strobe.metaAd(U8(label), false);
      this.strobe.metaAd(u32le(len), true);
      return this.strobe.prf(len, false);
    }
    challengeScalar(label) { return leToBig(this.challengeBytes(label, 64)) % L; }
    witnessScalar(label, nonceSeed) {
      // Merlin TranscriptRng: clone, rekey with witness, finalize with external RNG.
      const rngStrobe = this.strobe.clone();
      const rekey = (lbl, data) => { rngStrobe.metaAd(U8(lbl), false); rngStrobe.metaAd(u32le(data.length), true); rngStrobe.key(U8(data), false); };
      rekey(label, nonceSeed);
      rekey(enc.encode('rng'), crypto.getRandomValues(new Uint8Array(32)));
      return leToBig(rngStrobe.prf(64, false)) % L;
    }
  }
  function signingTranscript(context, msg) {
    const t = new Transcript(enc.encode('SigningContext'));
    t.appendMessage(new Uint8Array(0), U8(context));
    t.appendMessage(enc.encode('sign-bytes'), U8(msg));
    return t;
  }

  // ---- SS58 ---------------------------------------------------------------------
  const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  function base58Encode(bytes) {
    let zeros = 0; while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
    const digits = [0];
    for (let i = zeros; i < bytes.length; i++) { let carry = bytes[i]; for (let j = 0; j < digits.length; j++) { carry += digits[j] << 8; digits[j] = carry % 58; carry = (carry / 58) | 0; } while (carry) { digits.push(carry % 58); carry = (carry / 58) | 0; } }
    return '1'.repeat(zeros) + digits.reverse().map((d) => B58[d]).join('');
  }
  function base58Decode(str) {
    let zeros = 0; while (zeros < str.length && str[zeros] === '1') zeros++;
    const bytes = [0];
    for (const ch of str) { const v = B58.indexOf(ch); if (v < 0) throw new Error('Invalid base58 character.'); let carry = v; for (let j = 0; j < bytes.length; j++) { carry += bytes[j] * 58; bytes[j] = carry & 0xff; carry >>= 8; } while (carry) { bytes.push(carry & 0xff); carry >>= 8; } }
    return concat(new Uint8Array(zeros), new Uint8Array(zeros === str.length ? [] : bytes.reverse()));
  }
  function ss58Encode(pub, prefix) {
    let prefixBytes;
    if (prefix < 64) prefixBytes = new Uint8Array([prefix]);
    else if (prefix < 16384) prefixBytes = new Uint8Array([((prefix & 0xfc) >> 2) | 0x40, (prefix >> 8) | ((prefix & 0x03) << 6)]);
    else throw new Error('SS58 prefix too large.');
    const payload = concat(prefixBytes, U8(pub));
    const check = blake2b(concat(enc.encode('SS58PRE'), payload), 64).slice(0, 2);
    return base58Encode(concat(payload, check));
  }
  function ss58Decode(addr) {
    const raw = base58Decode(String(addr).trim());
    if (raw.length !== 35 && raw.length !== 36) throw new Error('Invalid SS58 address length.');
    const prefixLen = raw.length - 34;
    let prefix;
    if (prefixLen === 1) { if (raw[0] >= 64) throw new Error('Invalid SS58 prefix.'); prefix = raw[0]; }
    else { prefix = ((raw[0] & 0x3f) << 2) | (raw[1] >> 6) | ((raw[1] & 0x3f) << 8); }
    const payload = raw.slice(0, -2), check = raw.slice(-2);
    const expect = blake2b(concat(enc.encode('SS58PRE'), payload), 64).slice(0, 2);
    if (hex(check) !== hex(expect)) throw new Error('SS58 checksum mismatch.');
    return { prefix, pub: payload.slice(prefixLen) };
  }

  // ---- networks -------------------------------------------------------------------
  const NETWORKS = {
    polkadot: { name: 'Polkadot', symbol: 'DOT', decimals: 10, ss58: 0, mainnet: true, rpc: 'https://rpc.polkadot.io', explorer: 'https://polkadot.subscan.io' },
    kusama: { name: 'Kusama', symbol: 'KSM', decimals: 12, ss58: 2, mainnet: true, rpc: 'https://kusama-rpc.polkadot.io', explorer: 'https://kusama.subscan.io' },
    westend: { name: 'Westend Testnet', symbol: 'WND', decimals: 12, ss58: 42, mainnet: false, rpc: 'https://westend-rpc.polkadot.io', explorer: 'https://westend.subscan.io' },
    paseo: { name: 'Paseo Testnet', symbol: 'PAS', decimals: 10, ss58: 42, mainnet: false, rpc: 'https://paseo-rpc.polkadot.io', explorer: 'https://paseo.subscan.io' },
    'asset-hub-polkadot': { name: 'Asset Hub Polkadot', symbol: 'DOT', decimals: 10, ss58: 0, mainnet: true, rpc: 'https://polkadot-asset-hub-rpc.polkadot.io', explorer: 'https://assethub-polkadot.subscan.io' },
    acala: { name: 'Acala', symbol: 'ACA', decimals: 12, ss58: 10, mainnet: true, rpc: 'https://acala-rpc.aca-api.network', explorer: 'https://acala.subscan.io' },
    astar: { name: 'Astar', symbol: 'ASTR', decimals: 18, ss58: 5, mainnet: true, rpc: 'https://astar-rpc.dwellir.com', explorer: 'https://astar.subscan.io' },
    moonbeam: { name: 'Moonbeam', symbol: 'GLMR', decimals: 18, ss58: 1284, mainnet: true, rpc: 'https://rpc.api.moonbeam.network', explorer: 'https://moonbeam.subscan.io' },
    bifrost: { name: 'Bifrost', symbol: 'BNC', decimals: 12, ss58: 6, mainnet: true, rpc: 'https://hk.p.bifrost-rpc.liebi.com/ws', explorer: 'https://bifrost.subscan.io' },
    phala: { name: 'Phala', symbol: 'PHA', decimals: 12, ss58: 30, mainnet: true, rpc: 'https://api.phala.network/rpc', explorer: 'https://phala.subscan.io' },
    hydradx: { name: 'Hydration', symbol: 'HDX', decimals: 12, ss58: 63, mainnet: true, rpc: 'https://rpc.hydradx.cloud', explorer: 'https://hydration.subscan.io' },
    interlay: { name: 'Interlay', symbol: 'INTR', decimals: 10, ss58: 2032, mainnet: true, rpc: 'https://api.interlay.io/parachain', explorer: 'https://interlay.subscan.io' },
    centrifuge: { name: 'Centrifuge', symbol: 'CFG', decimals: 18, ss58: 36, mainnet: true, rpc: 'https://fullnode.centrifuge.io', explorer: 'https://centrifuge.subscan.io' },
    kilt: { name: 'KILT', symbol: 'KILT', decimals: 15, ss58: 38, mainnet: true, rpc: 'https://kilt-rpc.dwellir.com', explorer: 'https://kilt.subscan.io' },
    darwinia: { name: 'Darwinia', symbol: 'RING', decimals: 9, ss58: 18, mainnet: true, rpc: 'https://rpc.darwinia.network', explorer: 'https://darwinia.subscan.io' },
    manta: { name: 'Manta Pacific', symbol: 'MANTA', decimals: 18, ss58: 77, mainnet: true, rpc: 'https://pacific-rpc.manta.network/http', explorer: 'https://manta.subscan.io' },
    vara: { name: 'Vara', symbol: 'VARA', decimals: 12, ss58: 137, mainnet: true, rpc: 'https://rpc.vara.network', explorer: 'https://vara.subscan.io' },
    alephzero: { name: 'Aleph Zero', symbol: 'AZERO', decimals: 12, ss58: 16, mainnet: true, rpc: 'https://ws.azero.dev', explorer: 'https://alephzero.subscan.io' },
    generic: { name: 'Substrate (generic SS58 42)', symbol: 'UNIT', decimals: 12, ss58: 42, mainnet: false, rpc: 'https://westend-rpc.polkadot.io', explorer: '' }
  };
  // CHAINS view for the generic multichain popup (family substrate, sign-only send)
  const CHAINS = {};
  for (const [id, n] of Object.entries(NETWORKS)) {
    CHAINS['substrate-' + id] = { family: 'substrate', name: n.name, symbol: n.symbol, decimals: n.decimals, mainnet: n.mainnet, rpc: n.rpc, explorer: n.explorer, ss58: n.ss58, network: id, send: false, sign: true };
  }

  // ---- keys -----------------------------------------------------------------------
  async function miniSecret(payload, ethersLib) {
    const mn = ethersLib.Mnemonic.fromPhrase(payload.seed);
    const entropy = unhex(mn.entropy);
    const key = await crypto.subtle.importKey('raw', entropy, 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: enc.encode('mnemonic' + (payload.pass || '')), iterations: 2048, hash: 'SHA-512' }, key, 512);
    return new Uint8Array(bits).slice(0, 32);
  }
  async function expandMini(mini) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-512', U8(mini)));
    const a = new Uint8Array(h.slice(0, 32));
    a[0] &= 248; a[31] &= 127; a[31] |= 64;
    const scalar = leToBig(a) / 8n; // schnorrkel ed25519 expansion divides by cofactor
    return { scalar, nonce: h.slice(32, 64) };
  }
  function keypairFromScalarNonce(scalar, nonce) {
    const point = scalarMul(BASE, scalar % L);
    return { scalar: scalar % L, nonce: U8(nonce), point, pub: ristrettoEncode(point) };
  }
  async function rootKeypair(payload, ethersLib) {
    const mini = await miniSecret(payload, ethersLib);
    const { scalar, nonce } = await expandMini(mini);
    return keypairFromScalarNonce(scalar, nonce);
  }
  // Hard junction //i and soft junction /i (schnorrkel HDKD, chain code from junction)
  function junctionChainCode(junction) {
    // sp_core DeriveJunction: chain code = SCALE-encoded junction (u32 LE for
    // numeric, compact-length-prefixed bytes for strings), zero-padded to 32.
    const cc = new Uint8Array(32);
    if (typeof junction === 'number') cc.set(bigToLe(BigInt(junction), 4));
    else {
      const bytes = enc.encode(String(junction));
      if (bytes.length < 64) { cc[0] = bytes.length << 2; cc.set(bytes.slice(0, 31), 1); }
      else cc.set(blake2b(bytes, 32));
    }
    return cc;
  }
  async function hardDerive(kp, junction) {
    const t = new Transcript(enc.encode('SchnorrRistrettoHDKD'));
    t.appendMessage(enc.encode('sign-bytes'), new Uint8Array(0));
    t.appendMessage(enc.encode('chain-code'), junctionChainCode(junction));
    t.appendMessage(enc.encode('secret-key'), bigToLe(kp.scalar, 32));
    const mini = t.challengeBytes(enc.encode('HDKD-hard'), 32);
    const { scalar, nonce } = await expandMini(mini);
    return keypairFromScalarNonce(scalar, nonce);
  }
  function softDerive(kp, junction) {
    const t = new Transcript(enc.encode('SchnorrRistrettoHDKD'));
    t.appendMessage(enc.encode('sign-bytes'), new Uint8Array(0));
    t.appendMessage(enc.encode('chain-code'), junctionChainCode(junction));
    t.appendMessage(enc.encode('public-key'), kp.pub);
    const scalar = t.challengeScalar(enc.encode('HDKD-scalar'));
    t.challengeBytes(enc.encode('HDKD-chaincode'), 32);
    const nonce = t.witnessScalar(enc.encode('HDKD-nonce'), concat(kp.nonce, bigToLe(kp.scalar, 32)));
    return keypairFromScalarNonce((kp.scalar + scalar) % L, bigToLe(nonce, 32));
  }
  async function derive(payload, index, ethersLib, ss58Prefix) {
    let kp = await rootKeypair(payload, ethersLib);
    let path = 'sr25519 root';
    if (index > 0) { kp = await hardDerive(kp, index); path = 'sr25519 //' + index; }
    const prefix = ss58Prefix === undefined ? 42 : ss58Prefix;
    return { family: 'substrate', address: ss58Encode(kp.pub, prefix), pub: kp.pub, path, _kp: kp };
  }
  function sign(kp, msg, context) {
    const t = signingTranscript(context === undefined ? enc.encode('substrate') : U8(context), U8(msg));
    t.appendMessage(enc.encode('proto-name'), enc.encode('Schnorr-sig'));
    t.appendMessage(enc.encode('sign:pk'), kp.pub);
    const r = t.witnessScalar(enc.encode('signing'), kp.nonce);
    const R = ristrettoEncode(scalarMul(BASE, r));
    t.appendMessage(enc.encode('sign:R'), R);
    const k = t.challengeScalar(enc.encode('sign:c'));
    const s = (r + k * kp.scalar) % L;
    const sig = concat(R, bigToLe(s, 32));
    sig[63] |= 128; // schnorrkel marker bit
    return sig;
  }
  function verify(pub, msg, sig, context) {
    sig = U8(sig);
    if (sig.length !== 64 || !(sig[63] & 128)) return false;
    const R = sig.slice(0, 32);
    const sBytes = new Uint8Array(sig.slice(32)); sBytes[31] &= 127;
    const s = leToBig(sBytes);
    if (s >= L) return false;
    let pubPoint;
    try { pubPoint = ristrettoDecode(pub); ristrettoDecode(R); } catch (e) { return false; }
    const t = signingTranscript(context === undefined ? enc.encode('substrate') : U8(context), U8(msg));
    t.appendMessage(enc.encode('proto-name'), enc.encode('Schnorr-sig'));
    t.appendMessage(enc.encode('sign:pk'), U8(pub));
    t.appendMessage(enc.encode('sign:R'), R);
    const k = t.challengeScalar(enc.encode('sign:c'));
    const check = pointAdd(scalarMul(BASE, s), negPoint(scalarMul(pubPoint, k)));
    return hex(ristrettoEncode(check)) === hex(R);
  }
  // polkadot.js signRaw wrapping + extrinsic payload hashing rule (>256 bytes)
  async function signRaw(kp, data) {
    let msg = U8(data);
    const text = (() => { try { return new TextDecoder('utf-8', { fatal: true }).decode(msg); } catch (e) { return null; } })();
    if (text !== null && !text.startsWith('<Bytes>')) msg = enc.encode('<Bytes>' + text + '</Bytes>');
    return sign(kp, msg);
  }
  function signPayloadBytes(kp, payloadBytes) {
    const msg = payloadBytes.length > 256 ? blake2b(payloadBytes, 32) : U8(payloadBytes);
    return sign(kp, msg);
  }

  // ---- balance via System.Account storage ------------------------------------------
  function xxhash64(data, seed) {
    const PRIME64_1 = 11400714785074694791n, PRIME64_2 = 14029467366897019727n, PRIME64_3 = 1609587929392839161n, PRIME64_4 = 9650029242287828579n, PRIME64_5 = 2870177450012600261n;
    const MASK = (1n << 64n) - 1n;
    const rotl = (x, r) => ((x << BigInt(r)) | (x >> BigInt(64 - r))) & MASK;
    const round = (acc, input) => rotl((acc + input * PRIME64_2) & MASK, 31) * PRIME64_1 & MASK;
    const read64 = (b, i) => leToBig(b.slice(i, i + 8));
    const read32 = (b, i) => leToBig(b.slice(i, i + 4));
    let h, i = 0; const len = data.length;
    if (len >= 32) {
      let v1 = (seed + PRIME64_1 + PRIME64_2) & MASK, v2 = (seed + PRIME64_2) & MASK, v3 = seed & MASK, v4 = (seed - PRIME64_1) & MASK;
      while (i + 32 <= len) { v1 = round(v1, read64(data, i)); v2 = round(v2, read64(data, i + 8)); v3 = round(v3, read64(data, i + 16)); v4 = round(v4, read64(data, i + 24)); i += 32; }
      h = (rotl(v1, 1) + rotl(v2, 7) + rotl(v3, 12) + rotl(v4, 18)) & MASK;
      for (const v of [v1, v2, v3, v4]) { h ^= round(0n, v); h = (h * PRIME64_1 + PRIME64_4) & MASK; }
    } else h = (seed + PRIME64_5) & MASK;
    h = (h + BigInt(len)) & MASK;
    while (i + 8 <= len) { h ^= round(0n, read64(data, i)); h = (rotl(h, 27) * PRIME64_1 + PRIME64_4) & MASK; i += 8; }
    if (i + 4 <= len) { h ^= (read32(data, i) * PRIME64_1) & MASK; h = (rotl(h, 23) * PRIME64_2 + PRIME64_3) & MASK; i += 4; }
    while (i < len) { h ^= BigInt(data[i]) * PRIME64_5 & MASK; h = rotl(h, 11) * PRIME64_1 & MASK; i++; }
    h ^= h >> 33n; h = h * PRIME64_2 & MASK; h ^= h >> 29n; h = h * PRIME64_3 & MASK; h ^= h >> 32n;
    return h;
  }
  const twox128 = (data) => concat(bigToLe(xxhash64(U8(data), 0n), 8), bigToLe(xxhash64(U8(data), 1n), 8));
  function accountStorageKey(pub) {
    return '0x' + hex(concat(twox128(enc.encode('System')), twox128(enc.encode('Account')), blake2b(U8(pub), 16), U8(pub)));
  }
  function formatUnits(v, decimals) {
    v = BigInt(v); const base = 10n ** BigInt(decimals);
    const whole = v / base, frac = (v % base).toString().padStart(decimals, '0').replace(/0+$/, '');
    return whole.toString() + (frac ? '.' + frac : '');
  }
  async function balance(networkId, pub) {
    const n = NETWORKS[networkId]; if (!n) throw new Error('Unknown Substrate network: ' + networkId);
    if (!/^https:\/\//.test(n.rpc)) throw new Error(n.name + ' balance needs an https RPC (configured endpoint is wss).');
    const res = await fetch(n.rpc, {
      method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'omit',
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'state_getStorage', params: [accountStorageKey(pub)] })
    });
    const j = await res.json();
    if (j.error) throw new Error('RPC: ' + String(j.error.message || '').slice(0, 160));
    let raw = 0n, nonce = 0;
    if (j.result) {
      const b = unhex(j.result);
      nonce = Number(leToBig(b.slice(0, 4)));
      raw = leToBig(b.slice(16, 32)); // AccountInfo: nonce,consumers,providers,sufficients (u32 x4), data.free u128
    }
    return { chainId: 'substrate-' + networkId, address: ss58Encode(pub, n.ss58), raw: raw.toString(), balance: formatUnits(raw, n.decimals), symbol: n.symbol, mainnet: n.mainnet, nonce };
  }

  root.ZyncSubstrate = {
    NETWORKS, CHAINS, derive, sign, verify, signRaw, signPayloadBytes, balance,
    ss58Encode, ss58Decode, formatUnits,
    _test: { ristrettoEncode, ristrettoDecode, scalarMul, BASE, miniSecret, expandMini, rootKeypair, hardDerive, softDerive, junctionChainCode, accountStorageKey, twox128, xxhash64, hex, unhex, Transcript, Strobe, L }
  };
})(typeof self !== 'undefined' ? self : globalThis);
