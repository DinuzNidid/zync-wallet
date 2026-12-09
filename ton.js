// zync Wallet TON core v1.0.9 — wallet v4r2, no new dependencies.
// Cell/BoC implementation follows the TON spec as implemented by tonweb
// (MIT licence, toncenter/tonweb): cell hash = SHA-256(repr), repr = d1 || d2 ||
// top-upped bits || per-ref 2-byte depth || per-ref 32-byte hash; BoC =
// reachBoc magic + flags + cell index + cell data + CRC32-C.
// The wallet code is the public wallet v4r2 contract code (ton-blockchain,
// as compiled/distributed by tonweb; embedded here as the canonical BoC).
// Key derivation: SLIP-0010 m/44'/607'/0'/0/i (TON coin type 607), ed25519.
// Address: workchain 0, hash of the v4r2 StateInit cell (seqno 0, wallet_id
// 698983191, public key, empty plugins dict). User-friendly format: tag 0x11
// (mainnet bounceable) / 0x91 (testnet bounceable), workchain byte, 32-byte
// hash, CRC-16/XMODEM of the 34-byte prefix, base64url.
// TON Connect signData signs the hash of the root cell of the supplied BoC
// (TON Connect 2); a plain string is signed as SHA-256(text) instead.
// Live network: toncenter JSON-RPC (mainnet + testnet). No other TON hosts.
(function (root) {
  'use strict';
  const enc = new TextEncoder();
  function U8(v) { return v instanceof Uint8Array ? v : new Uint8Array(v || []); }
  function concat(...arrs) { let n = 0; for (const a of arrs) n += U8(a).length; const out = new Uint8Array(n); let o = 0; for (const a of arrs) { out.set(U8(a), o); o += U8(a).length; } return out; }
  function hex(u) { return [...U8(u)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
  function unhex(s) { s = String(s).replace(/^0x/, ''); if (s.length % 2) throw new Error('Odd hex length.'); return new Uint8Array(s.match(/../g).map((h) => parseInt(h, 16))); }
  function b64(u) { let s = ''; const b = U8(u); for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); }
  function b64dec(s) { return Uint8Array.from(atob(String(s)), (c) => c.charCodeAt(0)); }
  function b64url(u) { return b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64url(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return b64dec(s); }
  async function sha256(b) { return new Uint8Array(await crypto.subtle.digest('SHA-256', U8(b))); }
  async function hmacSha512(key, data) {
    const k = await crypto.subtle.importKey('raw', U8(key), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, U8(data)));
  }
  async function slip10Ed25519(seedBytes, path) {
    let I = await hmacSha512(enc.encode('ed25519 seed'), seedBytes);
    let k = I.slice(0, 32), c = I.slice(32);
    for (const part of path) {
      const idx = part + 0x80000000;
      const data = concat(new Uint8Array([0]), k, new Uint8Array([(idx >>> 24) & 255, (idx >>> 16) & 255, (idx >>> 8) & 255, idx & 255]));
      I = await hmacSha512(c, data); k = I.slice(0, 32); c = I.slice(32);
    }
    return k;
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
  // CRC-16/XMODEM (poly 0x1021, init 0) over data + two zero bytes — TON address checksum.
  function crc16(data) {
    const poly = 0x1021;
    let reg = 0;
    const message = new Uint8Array(data.length + 2);
    message.set(data);
    for (const byte of message) {
      let mask = 0x80;
      while (mask > 0) {
        reg <<= 1;
        if (byte & mask) reg += 1;
        mask >>= 1;
        if (reg > 0xffff) { reg &= 0xffff; reg ^= poly; }
      }
    }
    return new Uint8Array([Math.floor(reg / 256), reg % 256]);
  }
  // CRC32-C (Castagnoli, poly 0x82f63b78, bit-by-bit) — BoC checksum, stored little-endian.
  function crc32c(bytes) {
    const POLY = 0x82f63b78;
    let crc = 0;
    crc ^= 0xffffffff;
    for (let n = 0; n < bytes.length; n++) {
      crc ^= bytes[n];
      for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ POLY : crc >>> 1;
    }
    crc ^= 0xffffffff;
    return new Uint8Array([crc & 255, (crc >> 8) & 255, (crc >> 16) & 255, (crc >> 24) & 255]);
  }
  async function tonFetchJson(url, opts, timeoutMs) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeoutMs || 20000);
    try {
      const res = await fetch(url, { ...(opts || {}), signal: ac.signal, credentials: 'omit', cache: 'no-store' });
      const text = await res.text();
      let json = null; try { json = JSON.parse(text); } catch (e) {}
      if (!res.ok) throw new Error('HTTP ' + res.status + (json && json.error ? ': ' + String(json.error.message || json.error).slice(0, 160) : ''));
      return json === null ? text : json;
    } finally { clearTimeout(t); }
  }

  // ---- BitString (mirrors tonweb BitString) ---------------------------------
  function TonBits(capBits) {
    this.array = new Uint8Array(Math.ceil(capBits / 8));
    this.cursor = 0;
    this.length = capBits;
  }
  TonBits.prototype.getFreeBits = function () { return this.length - this.cursor; };
  TonBits.prototype.getUsedBits = function () { return this.cursor; };
  TonBits.prototype.writeBit = function (b) {
    if (b) this.array[(this.cursor / 8) | 0] |= 1 << (7 - (this.cursor % 8));
    this.cursor++;
  };
  TonBits.prototype.writeBitArray = function (ba) { for (let i = 0; i < ba.length; i++) this.writeBit(ba[i]); };
  TonBits.prototype.writeUint = function (value, bitLength) {
    let v = BigInt(value);
    if (bitLength === 0) { if (v !== 0n) throw new Error('bitLength too small'); return; }
    if (v < 0n || v >= (1n << BigInt(bitLength))) throw new Error('writeUint: value does not fit in ' + bitLength + ' bits');
    for (let i = bitLength - 1; i >= 0; i--) this.writeBit((v >> BigInt(i)) & 1n);
  };
  TonBits.prototype.writeInt = function (value, bitLength) {
    let v = BigInt(value);
    if (v < 0n) v = (1n << BigInt(bitLength)) + v;
    this.writeUint(v, bitLength);
  };
  TonBits.prototype.writeBytes = function (bytes) { for (const b of U8(bytes)) this.writeUint(b, 8); };
  TonBits.prototype.writeString = function (s) { this.writeBytes(enc.encode(String(s))); };
  TonBits.prototype.writeGrams = function (amount) { // VarUInteger 16
    const a = BigInt(amount);
    if (a === 0n) { this.writeUint(0, 4); return; }
    if (a < 0n) throw new Error('Grams must be >= 0.');
    const len = Math.ceil(a.toString(16).length / 2);
    this.writeUint(len, 4);
    this.writeUint(a, len * 8);
  };
  // MsgAddress: null = addr_none$00; std = addr_std$10 + anycast 0 + workchain int8 + 256-bit hash.
  TonBits.prototype.writeAddress = function (addr) {
    if (!addr) { this.writeUint(0, 2); return; }
    this.writeUint(2, 2);
    this.writeUint(0, 1);
    this.writeInt(addr.wc, 8);
    this.writeBytes(addr.hash);
  };
  TonBits.prototype.getTopUppedArray = function () {
    const bytes = Math.ceil(this.cursor / 8);
    const out = new Uint8Array(bytes);
    out.set(this.array.subarray(0, bytes));
    if (this.cursor % 8 !== 0) out[(this.cursor / 8) | 0] |= 1 << (7 - (this.cursor % 8));
    return out;
  };

  // ---- Cell (mirrors tonweb Cell) -------------------------------------------
  function TonCell() { this.bits = new TonBits(1023); this.refs = []; this.isExotic = false; }
  TonCell.prototype.writeCell = function (other) {
    for (let i = 0; i < other.bits.cursor; i++) this.bits.writeBit((other.bits.array[(i / 8) | 0] >> (7 - (i % 8))) & 1);
    this.refs = this.refs.concat(other.refs);
  };
  TonCell.prototype.getMaxLevel = function () { let m = 0; for (const r of this.refs) m = Math.max(m, r.getMaxLevel()); return m; };
  TonCell.prototype.getMaxDepth = function () {
    let m = 0;
    for (const r of this.refs) m = Math.max(m, r.getMaxDepth());
    return this.refs.length ? m + 1 : 0;
  };
  TonCell.prototype.getDataWithDescriptors = function () {
    const d1 = this.refs.length + (this.isExotic ? 8 : 0) + this.getMaxLevel() * 32;
    const d2 = Math.ceil(this.bits.cursor / 8) + Math.floor(this.bits.cursor / 8);
    return concat(new Uint8Array([d1, d2]), this.bits.getTopUppedArray());
  };
  TonCell.prototype.getRepr = async function () {
    const parts = [this.getDataWithDescriptors()];
    for (const r of this.refs) { const d = r.getMaxDepth(); parts.push(new Uint8Array([Math.floor(d / 256), d % 256])); }
    for (const r of this.refs) parts.push(await r.hash());
    return concat(...parts);
  };
  TonCell.prototype.hash = async function () { return sha256(await this.getRepr()); };
  TonCell.prototype.serializeForBoc = async function (cellsIndex, refSize) {
    const parts = [this.getDataWithDescriptors()];
    for (const r of this.refs) {
      const idx = cellsIndex[hex(await r.hash())];
      let h = idx.toString(16);
      if (h.length % 2) h = '0' + h;
      const ref = unhex(h);
      if (ref.length > refSize) throw new Error('BoC ref index does not fit refSize.');
      const padded = new Uint8Array(refSize); padded.set(ref, refSize - ref.length);
      parts.push(padded);
    }
    return concat(...parts);
  };
  TonCell.prototype.toBoc = async function (hasIdx, hashCrc32) {
    // Mirrors tonweb Cell.toBoc(has_idx, hash_crc32). toBoc(false) = no index, CRC on.
    if (hasIdx === undefined) hasIdx = true;
    if (hashCrc32 === undefined) hashCrc32 = true;
    const order = [], index = {};
    const walk = async (cell) => {
      const h = hex(await cell.hash());
      if (h in index) return;
      index[h] = order.length;
      order.push(cell);
      for (const r of cell.refs) await walk(r);
    };
    await walk(this);
    const cellsNum = order.length;
    const s = cellsNum.toString(2).length;
    const sBytes = Math.min(Math.ceil(s / 8), 1);
    const sizes = [];
    let fullSize = 0;
    for (const cell of order) { sizes.push(fullSize); fullSize += (await cell.serializeForBoc(index, sBytes)).length; }
    const offsetBytes = Math.max(Math.ceil(fullSize.toString(2).length / 8), 1);
    const ser = new TonBits((1023 + 32 * 4 + 32 * 3) * order.length);
    ser.writeBytes(unhex('B5EE9C72'));
    ser.writeBitArray([hasIdx, hashCrc32, false]);
    ser.writeUint(0, 2); // flags
    ser.writeUint(sBytes, 3);
    ser.writeUint(offsetBytes, 8);
    ser.writeUint(cellsNum, sBytes * 8);
    ser.writeUint(1, sBytes * 8); // one root
    ser.writeUint(0, sBytes * 8); // complete BoCs only
    ser.writeUint(fullSize, offsetBytes * 8);
    ser.writeUint(0, sBytes * 8); // root index 0
    if (hasIdx) for (let i = 0; i < order.length; i++) ser.writeUint(sizes[i], offsetBytes * 8);
    for (const cell of order) ser.writeBytes(await cell.serializeForBoc(index, sBytes));
    let out = ser.getTopUppedArray();
    if (hashCrc32) out = concat(out, crc32c(out));
    return out;
  };
  // BoC parsing (mirrors tonweb deserializeBoc; reachBoc only — what toncenter returns).
  function bocReadUInt(bytes, off, size) {
    let v = 0;
    for (let i = 0; i < size; i++) v = v * 256 + bytes[off + i];
    return v;
  }
  TonCell.fromBoc = function (bytes) {
    const input = U8(bytes);
    if (input.length < 5) throw new Error('BoC too short.');
    const magic = hex(input.slice(0, 4));
    if (magic !== 'b5ee9c72') throw new Error('Unsupported BoC magic: ' + magic + ' (only reachBoc is supported).');
    const flagsByte = input[4];
    const hasIdx = !!(flagsByte & 128), hashCrc32 = !!(flagsByte & 64);
    const sizeBytes = flagsByte % 8;
    let off = 5;
    const offsetBytes = input[off++];
    const cellsNum = bocReadUInt(input, off, sizeBytes); off += sizeBytes;
    const rootsNum = bocReadUInt(input, off, sizeBytes); off += sizeBytes;
    const absentNum = bocReadUInt(input, off, sizeBytes); off += sizeBytes;
    const totCellsSize = bocReadUInt(input, off, offsetBytes); off += offsetBytes;
    const rootList = [];
    for (let i = 0; i < rootsNum; i++) { rootList.push(bocReadUInt(input, off, sizeBytes)); off += sizeBytes; }
    if (hasIdx) off += offsetBytes * cellsNum;
    const cellsData = input.slice(off, off + totCellsSize); off += totCellsSize;
    if (hashCrc32) {
      const want = crc32c(input.slice(0, input.length - 4));
      const got = input.slice(input.length - 4);
      if (hex(want) !== hex(got)) throw new Error('BoC CRC32-C mismatch.');
    }
    if (off !== input.length && !(hashCrc32 && off + 4 === input.length)) throw new Error('Trailing bytes after BoC.');
    void absentNum;
    // Deserialize each cell's bits + ref indexes.
    const cells = [];
    let dataOff = 0;
    for (let ci = 0; ci < cellsNum; ci++) {
      const d1 = cellsData[dataOff], d2 = cellsData[dataOff + 1]; dataOff += 2;
      const refNum = d1 % 8;
      const dataBytesize = Math.ceil(d2 / 2);
      const fullfilledBytes = !(d2 % 2);
      const cell = new TonCell();
      cell.isExotic = !!(d1 & 8);
      const raw = cellsData.slice(dataOff, dataOff + dataBytesize); dataOff += dataBytesize;
      if (fullfilledBytes) {
        cell.bits.array.set(raw);
        cell.bits.cursor = raw.length * 8;
        cell.bits.length = raw.length * 8;
      } else {
        cell.bits.array.set(raw);
        cell.bits.length = raw.length * 8;
        cell.bits.cursor = raw.length * 8;
        let found = false;
        for (let c = 0; c < 7; c++) {
          cell.bits.cursor -= 1;
          if ((cell.bits.array[(cell.bits.cursor / 8) | 0] >> (7 - (cell.bits.cursor % 8))) & 1) {
            cell.bits.array[(cell.bits.cursor / 8) | 0] &= ~(1 << (7 - (cell.bits.cursor % 8)));
            found = true;
            break;
          }
        }
        if (!found) throw new Error('Incorrect TopUppedArray in BoC cell.');
      }
      cell._refIdx = [];
      for (let r = 0; r < refNum; r++) { cell._refIdx.push(bocReadUInt(cellsData, dataOff, sizeBytes)); dataOff += sizeBytes; }
      cells.push(cell);
    }
    for (let ci = cellsNum - 1; ci >= 0; ci--) {
      const c = cells[ci];
      c.refs = c._refIdx.map((ri) => {
        if (ri < ci) throw new Error('BoC topological order is broken.');
        return cells[ri];
      });
      delete c._refIdx;
    }
    return rootList.map((ri) => cells[ri]);
  };

  // ---- TON addresses ----------------------------------------------------------
  // User-friendly: 1-byte tag + 1-byte workchain + 32-byte hash + 2-byte CRC16,
  // base64url. Tag: 0x11 mainnet bounceable, 0x51 mainnet non-bounceable,
  // 0x80 bit set = testnet only.
  function tonAddressFromHash(wc, hash, opts) {
    const bounceable = !opts || opts.bounceable !== false;
    const testOnly = !!(opts && opts.testOnly);
    const tag = (bounceable ? 0x11 : 0x51) | (testOnly ? 0x80 : 0);
    const addr = new Uint8Array(34);
    addr[0] = tag; addr[1] = wc & 0xff; addr.set(U8(hash), 2);
    const full = new Uint8Array(36);
    full.set(addr); full.set(crc16(addr), 34);
    return b64url(full);
  }
  function parseTonAddress(s) {
    s = String(s || '').trim();
    if (s.includes(':')) {
      const parts = s.split(':');
      if (parts.length !== 2) throw new Error('Invalid TON address: ' + s.slice(0, 40));
      const wc = parseInt(parts[0], 10);
      if (wc !== 0 && wc !== -1) throw new Error('Invalid TON workchain: ' + parts[0]);
      const hash = unhex(parts[1]);
      if (hash.length !== 32) throw new Error('Invalid TON address hash.');
      return { wc, hash, bounceable: true, testOnly: false };
    }
    const data = unb64url(s);
    if (data.length !== 36) throw new Error('Invalid TON address (must be 48-char base64url or wc:hex).');
    const crc = crc16(data.slice(0, 34));
    if (crc[0] !== data[34] || crc[1] !== data[35]) throw new Error('Invalid TON address checksum.');
    let tag = data[0];
    const testOnly = !!(tag & 0x80);
    if (testOnly) tag ^= 0x80;
    if (tag !== 0x11 && tag !== 0x51) throw new Error('Unknown TON address tag.');
    let wc = data[1];
    if (wc === 0xff) wc = -1;
    if (wc !== 0 && wc !== -1) throw new Error('Invalid TON workchain.');
    return { wc, hash: data.slice(2, 34), bounceable: tag === 0x11, testOnly };
  }

  // ---- Wallet v4r2 ------------------------------------------------------------
  // Public wallet v4r2 contract code (ton-blockchain, as distributed by tonweb).
  // NOTE: tonweb stores this BoC as a HEX string (its oneFromBoc hex-decodes
  // string input), not base64 — decoded here with unhex, not b64dec.
  const TON_WALLET_V4R2_CODE_BOC = 'B5EE9C72410214010002D4000114FF00F4A413F4BCF2C80B010201200203020148040504F8F28308D71820D31FD31FD31F02F823BBF264ED44D0D31FD31FD3FFF404D15143BAF2A15151BAF2A205F901541064F910F2A3F80024A4C8CB1F5240CB1F5230CBFF5210F400C9ED54F80F01D30721C0009F6C519320D74A96D307D402FB00E830E021C001E30021C002E30001C0039130E30D03A4C8CB1F12CB1FCBFF1011121302E6D001D0D3032171B0925F04E022D749C120925F04E002D31F218210706C7567BD22821064737472BDB0925F05E003FA403020FA4401C8CA07CBFFC9D0ED44D0810140D721F404305C810108F40A6FA131B3925F07E005D33FC8258210706C7567BA923830E30D03821064737472BA925F06E30D06070201200809007801FA00F40430F8276F2230500AA121BEF2E0508210706C7567831EB17080185004CB0526CF1658FA0219F400CB6917CB1F5260CB3F20C98040FB0006008A5004810108F45930ED44D0810140D720C801CF16F400C9ED540172B08E23821064737472831EB17080185005CB055003CF1623FA0213CB6ACB1FCB3FC98040FB00925F03E20201200A0B0059BD242B6F6A2684080A06B90FA0218470D4080847A4937D29910CE6903E9FF9837812801B7810148987159F31840201580C0D0011B8C97ED44D0D70B1F8003DB29DFB513420405035C87D010C00B23281F2FFF274006040423D029BE84C600201200E0F0019ADCE76A26840206B90EB85FFC00019AF1DF6A26840106B90EB858FC0006ED207FA00D4D422F90005C8CA0715CBFFC9D077748018C8CB05CB0222CF165005FA0214CB6B12CCCCC973FB00C84014810108F451F2A7020070810108D718FA00D33FC8542047810108F451F2A782106E6F746570748018C8CB05CB025006CF165004FA0214CB6A12CB1FCB3FC973FB0002006C810108D718FA00D33F305224810108F459F2A782106473747270748018C8CB05CB025005CF165003FA0213CB6ACB1F12CB3FC973FB00000AF400C9ED54696225E5';
  const TON_WALLET_ID = 698983191; // wallet v4r2 wallet_id base (per workchain: + wc)
  async function tonCodeCell() {
    const roots = TonCell.fromBoc(unhex(TON_WALLET_V4R2_CODE_BOC));
    if (roots.length !== 1) throw new Error('Wallet v4r2 code BoC must have exactly one root cell.');
    return roots[0];
  }
  async function tonStateInit(publicKey, wc) {
    const code = await tonCodeCell();
    const data = new TonCell();
    data.bits.writeUint(0, 32); // seqno
    data.bits.writeUint(TON_WALLET_ID + (wc || 0), 32); // wallet_id
    data.bits.writeBytes(publicKey);
    data.bits.writeBit(0); // plugins dict empty
    const stateInit = new TonCell();
    stateInit.bits.writeBitArray([false, false, true, true, false]); // no split_depth, no special, code, data, no library
    stateInit.refs.push(code, data);
    return stateInit;
  }
  async function tonAddressFromPubkey(publicKey, wc) {
    wc = wc || 0;
    const si = await tonStateInit(publicKey, wc);
    const hash = await si.hash();
    return {
      wc, hash,
      raw: wc + ':' + hex(hash),
      mainnet: tonAddressFromHash(wc, hash, { bounceable: true }),
      testnet: tonAddressFromHash(wc, hash, { bounceable: true, testOnly: true }),
      mainnetNonBounceable: tonAddressFromHash(wc, hash, { bounceable: false }),
      testnetNonBounceable: tonAddressFromHash(wc, hash, { bounceable: false, testOnly: true })
    };
  }

  // ---- Message construction (mirrors tonweb Contract / WalletContract) -------
  function tonInternalMessageHeader(dest, amount) {
    const m = new TonCell();
    m.bits.writeBit(false); // int_msg_info$0
    m.bits.writeBit(true); // ihr_disabled
    m.bits.writeBit(dest.bounceable); // bounce
    m.bits.writeBit(false); // bounced
    m.bits.writeAddress(null); // src: none
    m.bits.writeAddress(dest); // dest
    m.bits.writeGrams(amount);
    m.bits.writeBit(false); // extra currencies: none
    m.bits.writeGrams(0); // ihr_fee
    m.bits.writeGrams(0); // fwd_fee
    m.bits.writeUint(0, 64); // created_lt
    m.bits.writeUint(0, 32); // created_at
    return m;
  }
  function tonExternalMessageHeader(dest) {
    const m = new TonCell();
    m.bits.writeUint(2, 2); // ext_in_msg_info$10
    m.bits.writeAddress(null); // src: none
    m.bits.writeAddress(dest); // dest
    m.bits.writeGrams(0); // import_fee
    return m;
  }
  function tonCommonMsgInfo(header, stateInit, body) {
    const c = new TonCell();
    c.writeCell(header);
    if (stateInit) {
      c.bits.writeBit(true);
      c.bits.writeBit(true); // stateInit as ref (tonweb always refs it)
      c.refs.push(stateInit);
    } else {
      c.bits.writeBit(false);
    }
    if (body) {
      if (c.bits.getFreeBits() >= body.bits.getUsedBits() && c.refs.length + body.refs.length <= 4) {
        c.bits.writeBit(false);
        c.writeCell(body);
      } else {
        c.bits.writeBit(true);
        c.refs.push(body);
      }
    } else {
      c.bits.writeBit(false);
    }
    return c;
  }
  function tonPayloadCell(payload) {
    // payload: null | Cell | Uint8Array | string (comment: op 0 + UTF-8 text).
    const cell = new TonCell();
    if (!payload) return cell;
    if (payload instanceof TonCell) return payload;
    if (payload instanceof Uint8Array) { cell.bits.writeBytes(payload); return cell; }
    if (typeof payload === 'string' && payload.length > 0) {
      cell.bits.writeUint(0, 32); // text comment op
      cell.bits.writeString(payload);
    }
    return cell;
  }
  // Build a signed wallet v4r2 transfer external message.
  // o: { publicKey, sign: async(hash)->sig64, seqno, expireAt, wc,
  //      messages: [{ to, amount (nanotons), payload?, stateInitCell?, sendMode? }] }
  async function tonBuildTransfer(o) {
    const wc = o.wc || 0;
    const self = await tonAddressFromPubkey(o.publicKey, wc);
    const selfAddr = { wc: self.wc, hash: self.hash, bounceable: true, testOnly: false };
    const signing = new TonCell();
    signing.bits.writeUint(TON_WALLET_ID + wc, 32);
    if (o.seqno === 0) { for (let i = 0; i < 32; i++) signing.bits.writeBit(1); }
    else signing.bits.writeUint(o.expireAt, 32);
    signing.bits.writeUint(o.seqno, 32);
    signing.bits.writeUint(0, 8); // op: transfer
    for (const msg of o.messages) {
      signing.bits.writeUint(msg.sendMode === undefined ? 3 : msg.sendMode, 8);
      const dest = parseTonAddress(msg.to);
      const outMsg = tonCommonMsgInfo(tonInternalMessageHeader(dest, BigInt(msg.amount)), msg.stateInitCell || null, tonPayloadCell(msg.payload));
      signing.refs.push(outMsg);
    }
    const signature = await o.sign(await signing.hash());
    const body = new TonCell();
    body.bits.writeBytes(signature);
    body.writeCell(signing);
    let stateInit = null;
    if (o.seqno === 0) stateInit = await tonStateInit(o.publicKey, wc);
    const message = tonCommonMsgInfo(tonExternalMessageHeader(selfAddr), stateInit, body);
    return { address: self, message, body, signature, signingMessage: signing, stateInit };
  }
  // TON Connect 2 signData: sign the hash of the root cell of the supplied BoC;
  // a plain string is signed as SHA-256(text). Returns { signature, hash, address }.
  async function tonSignData(o) {
    const raw = String(o.data || '');
    let hash;
    try {
      const cells = TonCell.fromBoc(b64dec(raw));
      if (!cells.length) throw new Error('empty BoC');
      hash = await cells[0].hash();
    } catch (e) {
      if (/BoC|base64|Invalid character/i.test(String(e && e.message))) hash = await sha256(enc.encode(raw));
      else throw e;
    }
    const signature = await o.sign(hash);
    return { signature, hash, address: o.address };
  }

  // ---- toncenter JSON-RPC ------------------------------------------------------
  const TON_RPC = { mainnet: 'https://toncenter.com/api/v2/jsonRPC', testnet: 'https://testnet.toncenter.com/api/v2/jsonRPC' };
  async function tonRpc(network, method, params) {
    const url = TON_RPC[network] || TON_RPC.testnet;
    const j = await tonFetchJson(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params || {} }) });
    if (j && j.error) throw new Error(method + ': ' + String(j.error.message || JSON.stringify(j.error)).slice(0, 200));
    return j.result;
  }
  async function tonBalance(network, address) {
    const info = await tonRpc(network, 'getAddressInformation', { address });
    return { address, balance: info.balance, state: info.state, network };
  }
  async function tonSeqno(network, address) {
    const res = await tonRpc(network, 'runGetMethod', { address, method: 'seqno', stack: [] });
    const stack = (res && res.stack) || [];
    if (!stack.length) throw new Error('seqno call returned no stack.');
    const v = stack[0][1];
    return parseInt(String(v).replace(/^0x/, ''), 16);
  }
  async function tonSendBoc(network, bocBase64) {
    const res = await tonRpc(network, 'sendBoc', { boc: bocBase64 });
    return res; // external message hash (hex string)
  }

  // ---- Derivation ---------------------------------------------------------------
  // SLIP-0010 m/44'/607'/0'/0/i (TON coin type 607). Testnet address is the
  // default display form; mainnet form is the same contract on mainnet.
  async function tonDerive(payload, index, ethersLib) {
    const mn = ethersLib.Mnemonic.fromPhrase(payload.seed, payload.pass || '');
    const seedBytes = unhex(mn.computeSeed());
    const edSeed = await slip10Ed25519(seedBytes, [44, 607, index, 0, 0]);
    const key = await ed25519Key(edSeed);
    const addr = await tonAddressFromPubkey(key.pub, 0);
    return {
      family: 'ton', address: addr.testnet, mainnetAddress: addr.mainnet, raw: addr.raw,
      path: "m/44'/607'/" + index + "'/0/0", pub: key.pub, sign: key.sign
    };
  }

  root.ZyncTon = {
    TonCell, TonBits, TON_WALLET_ID, TON_RPC,
    tonCodeCell, tonStateInit, tonAddressFromPubkey, tonAddressFromHash, parseTonAddress,
    tonBuildTransfer, tonSignData, tonRpc, tonBalance, tonSeqno, tonSendBoc, tonDerive,
    _test: { crc16, crc32c, sha256, hex, unhex, concat, b64, b64dec, b64url, unb64url, slip10Ed25519, ed25519Key, tonPayloadCell, tonInternalMessageHeader, tonExternalMessageHeader, tonCommonMsgInfo }
  };
})(typeof self !== 'undefined' ? self : globalThis);
