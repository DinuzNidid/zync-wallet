// zync Wallet Cosmos + Injective core v1.0.9 — Keplr-compatible, no new dependencies.
// Cosmos: BIP-44 m/44'/118'/0'/0/i secp256k1, bech32(ripemd160(sha256(pubkey))),
// amino = secp256k1 over sha256(canonical amino JSON), direct = secp256k1 over
// sha256(protobuf SignDoc). Injective native INJ: eth derivation m/44'/60'/0'/0/i,
// bech32(inj, keccak256(uncompressed pubkey)[12:]), ethsecp256k1 signing over
// keccak256(sign bytes) for both amino and direct. Keys only in memory during an
// approved operation; nothing here logs or stores secrets.
// Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞
(function (root) {
  'use strict';
  const enc = new TextEncoder();
  const U8 = (a) => a instanceof Uint8Array ? a : new Uint8Array(a);
  const concat = (...arrs) => { const t = arrs.reduce((n, a) => n + a.length, 0); const o = new Uint8Array(t); let i = 0; for (const a of arrs) { o.set(U8(a), i); i += a.length; } return o; };
  const hex = (b) => [...U8(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const unhex = (s) => { s = String(s).replace(/^0x/, ''); if (s.length % 2) s = '0' + s; const o = new Uint8Array(s.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.substr(i * 2, 2), 16); return o; };
  const b64 = (b) => btoa(String.fromCharCode(...U8(b)));
  const unb64 = (s) => Uint8Array.from(atob(String(s)), (c) => c.charCodeAt(0));
  async function sha256(b) { return new Uint8Array(await crypto.subtle.digest('SHA-256', U8(b))); }

  // ---- bech32 (BIP-173 generic, no witness version — Cosmos style) ----------
  const BECH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  function polymod(values) { const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]; let chk = 1; for (const v of values) { const b = chk >> 25; chk = ((chk & 0x1ffffff) << 5) ^ v; for (let i = 0; i < 5; i++) if ((b >> i) & 1) chk ^= GEN[i]; } return chk; }
  function convertBits(data, from, to, pad) { let acc = 0, bits = 0; const out = [], maxv = (1 << to) - 1; for (const v of data) { acc = (acc << from) | v; bits += from; while (bits >= to) { bits -= to; out.push((acc >> bits) & maxv); } } if (pad) { if (bits) out.push((acc << (to - bits)) & maxv); } else if (bits >= from || ((acc << (to - bits)) & maxv)) throw new Error('Invalid bech32 padding.'); return out; }
  function bech32Encode(hrp, bytes) {
    const data = convertBits(bytes, 8, 5, true);
    const hrpExp = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
    const pm = polymod(hrpExp.concat(data, [0, 0, 0, 0, 0, 0])) ^ 1;
    const checksum = [0, 1, 2, 3, 4, 5].map((i) => (pm >> 5 * (5 - i)) & 31);
    return hrp + '1' + data.concat(checksum).map((d) => BECH[d]).join('');
  }
  function bech32Decode(addr) {
    addr = String(addr).trim();
    if (addr !== addr.toLowerCase() && addr !== addr.toUpperCase()) throw new Error('Mixed-case bech32 address.');
    addr = addr.toLowerCase();
    const pos = addr.lastIndexOf('1'); if (pos < 1 || pos + 7 > addr.length) throw new Error('Invalid bech32 address.');
    const hrp = addr.slice(0, pos), data = [...addr.slice(pos + 1)].map((c) => BECH.indexOf(c));
    if (data.some((d) => d < 0)) throw new Error('Invalid bech32 character.');
    const hrpExp = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
    if (polymod(hrpExp.concat(data)) !== 1) throw new Error('Bech32 checksum mismatch.');
    return { hrp, bytes: new Uint8Array(convertBits(data.slice(0, -6), 5, 8, false)) };
  }

  // ---- chain registry ---------------------------------------------------------
  // rest: public LCD endpoints (CORS-enabled public providers). fee: default native
  // send fee in base denom for 200k gas; dApp sign requests carry their own fees.
  const CHAINS = {
    'injective-1': { family: 'injective', name: 'Injective', symbol: 'INJ', denom: 'inj', decimals: 18, mainnet: true, bech32: 'inj', coinType: 60, ethKey: true, rest: 'https://sentry.lcd.injective.network', rpc: 'https://sentry.tm.injective.network', explorer: 'https://explorer.injective.network', fee: '1000000000000000', send: true, sign: true },
    'in888': { family: 'injective', name: 'Injective Testnet', symbol: 'INJ', denom: 'inj', decimals: 18, mainnet: false, bech32: 'inj', coinType: 60, ethKey: true, rest: 'https://sentry.lcd.testnet.injective.network', rpc: 'https://sentry.tm.testnet.injective.network', explorer: 'https://testnet.explorer.injective.network', fee: '1000000000000000', send: true, sign: true },
    'cosmoshub-4': { family: 'cosmos', name: 'Cosmos Hub', symbol: 'ATOM', denom: 'uatom', decimals: 6, mainnet: true, bech32: 'cosmos', coinType: 118, rest: 'https://rest.cosmos.directory/cosmoshub', rpc: 'https://rpc.cosmos.directory/cosmoshub', explorer: 'https://www.mintscan.io/cosmos', fee: '5000', send: true, sign: true },
    'theta-testnet-001': { family: 'cosmos', name: 'Cosmos Hub Testnet', symbol: 'ATOM', denom: 'uatom', decimals: 6, mainnet: false, bech32: 'cosmos', coinType: 118, rest: 'https://rest.sentry-01.theta-testnet.polypore.xyz', rpc: 'https://rpc.sentry-01.theta-testnet.polypore.xyz', explorer: 'https://explorer.theta-testnet.polypore.xyz', fee: '5000', send: true, sign: true },
    'osmosis-1': { family: 'cosmos', name: 'Osmosis', symbol: 'OSMO', denom: 'uosmo', decimals: 6, mainnet: true, bech32: 'osmo', coinType: 118, rest: 'https://rest.cosmos.directory/osmosis', rpc: 'https://rpc.cosmos.directory/osmosis', explorer: 'https://www.mintscan.io/osmosis', fee: '5000', send: true, sign: true },
    'osmo-test-5': { family: 'cosmos', name: 'Osmosis Testnet', symbol: 'OSMO', denom: 'uosmo', decimals: 6, mainnet: false, bech32: 'osmo', coinType: 118, rest: 'https://lcd.osmotest5.osmosis.zone', rpc: 'https://rpc.osmotest5.osmosis.zone', explorer: 'https://testnet.mintscan.io/osmosis-testnet', fee: '5000', send: true, sign: true },
    'celestia': { family: 'cosmos', name: 'Celestia', symbol: 'TIA', denom: 'utia', decimals: 6, mainnet: true, bech32: 'celestia', coinType: 118, rest: 'https://rest.cosmos.directory/celestia', rpc: 'https://rpc.cosmos.directory/celestia', explorer: 'https://www.mintscan.io/celestia', fee: '5000', send: true, sign: true },
    'mocha-4': { family: 'cosmos', name: 'Celestia Mocha Testnet', symbol: 'TIA', denom: 'utia', decimals: 6, mainnet: false, bech32: 'celestia', coinType: 118, rest: 'https://api.celestia-mocha.com', rpc: 'https://rpc.celestia-mocha.com', explorer: 'https://mocha.celenium.io', fee: '5000', send: true, sign: true },
    'neutron-1': { family: 'cosmos', name: 'Neutron', symbol: 'NTRN', denom: 'untrn', decimals: 6, mainnet: true, bech32: 'neutron', coinType: 118, rest: 'https://rest.cosmos.directory/neutron', rpc: 'https://rpc.cosmos.directory/neutron', explorer: 'https://www.mintscan.io/neutron', fee: '5000', send: true, sign: true },
    'pion-1': { family: 'cosmos', name: 'Neutron Testnet', symbol: 'NTRN', denom: 'untrn', decimals: 6, mainnet: false, bech32: 'neutron', coinType: 118, rest: 'https://rest-palvus.pion-1.ntrn.tech', rpc: 'https://rpc-palvus.pion-1.ntrn.tech', explorer: 'https://testnet.mintscan.io/neutron-testnet', fee: '5000', send: true, sign: true },
    'noble-1': { family: 'cosmos', name: 'Noble', symbol: 'USDC', denom: 'uusdc', decimals: 6, mainnet: true, bech32: 'noble', coinType: 118, rest: 'https://rest.cosmos.directory/noble', rpc: 'https://rpc.cosmos.directory/noble', explorer: 'https://www.mintscan.io/noble', fee: '5000', send: true, sign: true },
    'stride-1': { family: 'cosmos', name: 'Stride', symbol: 'STRD', denom: 'ustrd', decimals: 6, mainnet: true, bech32: 'stride', coinType: 118, rest: 'https://rest.cosmos.directory/stride', rpc: 'https://rpc.cosmos.directory/stride', explorer: 'https://www.mintscan.io/stride', fee: '5000', send: true, sign: true },
    'kaiyo-1': { family: 'cosmos', name: 'Kujira', symbol: 'KUJI', denom: 'ukuji', decimals: 6, mainnet: true, bech32: 'kujira', coinType: 118, rest: 'https://rest.cosmos.directory/kujira', rpc: 'https://rpc.cosmos.directory/kujira', explorer: 'https://www.mintscan.io/kujira', fee: '5000', send: true, sign: true },
    'phoenix-1': { family: 'cosmos', name: 'Terra', symbol: 'LUNA', denom: 'uluna', decimals: 6, mainnet: true, bech32: 'terra', coinType: 330, rest: 'https://rest.cosmos.directory/terra2', rpc: 'https://rpc.cosmos.directory/terra2', explorer: 'https://www.mintscan.io/terra', fee: '5000', send: true, sign: true },
    'pisco-1': { family: 'cosmos', name: 'Terra Testnet', symbol: 'LUNA', denom: 'uluna', decimals: 6, mainnet: false, bech32: 'terra', coinType: 330, rest: 'https://pisco-lcd.terra.dev', rpc: 'https://pisco-rpc.terra.dev', explorer: 'https://testnet.mintscan.io/terra-testnet', fee: '5000', send: true, sign: true }
  };
  const DEFAULT_CHAIN = { cosmos: 'theta-testnet-001', injective: 'in888' };
  const ALIASES = { 'injective-888': 'in888', 'injective-1-evm': 'injective-1' };
  function chainInfo(chainId, custom) {
    if (ALIASES[chainId]) chainId = ALIASES[chainId];
    if (CHAINS[chainId]) return { chainId, ...CHAINS[chainId] };
    if (custom && custom[chainId]) return { chainId, ...custom[chainId], custom: true };
    return null;
  }
  // Keplr ChainInfo shape for a registry/custom chain (getChainInfosWithoutEndpoints etc.)
  function keplrChainInfo(c) {
    return {
      chainId: c.chainId, chainName: c.name, rpc: c.rpc || '', rest: c.rest || '',
      bip44: { coinType: c.coinType },
      bech32Config: { bech32PrefixAccAddr: c.bech32, bech32PrefixAccPub: c.bech32 + 'pub', bech32PrefixValAddr: c.bech32 + 'valoper', bech32PrefixValPub: c.bech32 + 'valoperpub', bech32PrefixConsAddr: c.bech32 + 'valcons', bech32PrefixConsPub: c.bech32 + 'valconspub' },
      currencies: [{ coinDenom: c.symbol, coinMinimalDenom: c.denom, coinDecimals: c.decimals }],
      feeCurrencies: [{ coinDenom: c.symbol, coinMinimalDenom: c.denom, coinDecimals: c.decimals }],
      stakeCurrency: { coinDenom: c.symbol, coinMinimalDenom: c.denom, coinDecimals: c.decimals },
      features: c.ethKey ? ['eth-address-gen', 'eth-key-sign'] : []
    };
  }
  // Validate/normalise a Keplr experimentalSuggestChain payload into our registry shape.
  // Suggested chains are ALWAYS treated as real value (mainnet) unless the chainId is a
  // known testnet pattern — the wallet cannot verify a suggested chain is a testnet.
  function parseSuggestChain(info) {
    if (!info || typeof info !== 'object') throw new Error('ChainInfo required.');
    const chainId = String(info.chainId || '');
    if (!/^[a-zA-Z0-9._-]{1,64}$/.test(chainId)) throw new Error('Invalid chainId.');
    const rest = String(info.rest || ''), rpc = String(info.rpc || '');
    for (const [label, url] of [['rest', rest], ['rpc', rpc]]) {
      if (url && !/^https:\/\/[^\s]+$/.test(url)) throw new Error('Suggested chain ' + label + ' must be an https URL.');
    }
    if (!rest) throw new Error('Suggested chain needs a REST (LCD) endpoint.');
    const cur = (info.currencies && info.currencies[0]) || (info.feeCurrencies && info.feeCurrencies[0]) || {};
    const denom = String(cur.coinMinimalDenom || '');
    if (!/^[a-zA-Z][a-zA-Z0-9/:._-]{1,127}$/.test(denom)) throw new Error('Invalid coinMinimalDenom.');
    const decimals = Number(cur.coinDecimals === undefined ? 6 : cur.coinDecimals);
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) throw new Error('Invalid coinDecimals.');
    const prefix = String((info.bech32Config && info.bech32Config.bech32PrefixAccAddr) || '');
    if (!/^[a-z]{1,20}$/.test(prefix)) throw new Error('Invalid bech32 prefix.');
    const coinType = Number(info.bip44 && info.bip44.coinType !== undefined ? info.bip44.coinType : 118);
    if (!Number.isInteger(coinType) || coinType < 0 || coinType > 0x7fffffff) throw new Error('Invalid bip44 coinType.');
    const features = Array.isArray(info.features) ? info.features.map(String) : [];
    const ethKey = features.includes('eth-address-gen') || features.includes('eth-key-sign') || coinType === 60;
    const testnetish = /(testnet|devnet|mocha|pisco|pion|theta|osmo-test|in888)/i.test(chainId);
    return {
      family: ethKey && prefix === 'inj' ? 'injective' : 'cosmos',
      name: String(info.chainName || chainId).slice(0, 64), symbol: String(cur.coinDenom || denom).slice(0, 16),
      denom, decimals, mainnet: !testnetish, bech32: prefix, coinType, ethKey,
      rest: rest.replace(/\/$/, ''), rpc: rpc.replace(/\/$/, ''), explorer: '', fee: '5000', send: true, sign: true
    };
  }

  // ---- derivation -------------------------------------------------------------
  function derive(payload, chain, index, ethersLib) {
    const mn = ethersLib.Mnemonic.fromPhrase(payload.seed, payload.pass || '');
    const path = "m/44'/" + chain.coinType + "'/0'/0/" + index;
    const node = ethersLib.HDNodeWallet.fromMnemonic(mn, path);
    const pubCompressed = unhex(node.publicKey);
    let addrBytes;
    if (chain.ethKey) {
      const uncomp = unhex(ethersLib.SigningKey.computePublicKey(node.privateKey, false));
      addrBytes = unhex(ethersLib.keccak256(uncomp.slice(1))).slice(-20);
    } else {
      addrBytes = unhex(ethersLib.ripemd160(ethersLib.sha256(pubCompressed)));
    }
    return {
      family: chain.family, chainId: chain.chainId, address: bech32Encode(chain.bech32, addrBytes),
      addressBytes: addrBytes, path, privateKey: node.privateKey, pubCompressed,
      algo: chain.ethKey ? 'ethsecp256k1' : 'secp256k1',
      pubKeyType: chain.ethKey ? '/injective.crypto.v1beta1.ethsecp256k1.PubKey' : '/cosmos.crypto.secp256k1.PubKey',
      aminoPubKeyType: chain.ethKey ? 'injective/PubKeyEthSecp256k1' : 'tendermint/PubKeySecp256k1'
    };
  }
  function signDigest(acct, digest, ethersLib) {
    const sig = new ethersLib.SigningKey(acct.privateKey).sign('0x' + hex(digest));
    // Cosmos secp256k1: 64-byte r||s. Injective ethsecp256k1: 65-byte r||s||v (v = recovery id 0/1).
    return acct.algo === 'ethsecp256k1'
      ? concat(unhex(sig.r), unhex(sig.s), new Uint8Array([sig.v - 27]))
      : concat(unhex(sig.r), unhex(sig.s));
  }
  async function digestFor(chain, bytes, ethersLib) {
    return chain.ethKey ? unhex(ethersLib.keccak256(U8(bytes))) : sha256(bytes);
  }

  // ---- amino (canonical JSON: sorted keys, Go HTML escaping) ------------------
  function sortJson(v) {
    if (Array.isArray(v)) return v.map(sortJson);
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v).sort()) o[k] = sortJson(v[k]); return o; }
    return v;
  }
  function aminoBytes(signDoc) {
    const json = JSON.stringify(sortJson(signDoc))
      .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
      .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    return enc.encode(json);
  }
  function stdSignature(acct, sigBytes) {
    return { pub_key: { type: acct.aminoPubKeyType || acct.pubKeyType, value: b64(acct.pubCompressed) }, signature: b64(sigBytes) };
  }
  async function signAmino(chain, acct, signDoc, ethersLib) {
    const bytes = aminoBytes(signDoc);
    const sig = signDigest(acct, await digestFor(chain, bytes, ethersLib), ethersLib);
    return { signed: signDoc, signature: stdSignature(acct, sig) };
  }
  // ADR-036 arbitrary message (Keplr signArbitrary)
  async function signArbitrary(chain, acct, signer, dataBytes, ethersLib) {
    const doc = {
      chain_id: '', account_number: '0', sequence: '0',
      fee: { gas: '0', amount: [] }, msgs: [{ type: 'sign/MsgSignData', value: { signer, data: b64(dataBytes) } }], memo: ''
    };
    const sig = signDigest(acct, await digestFor(chain, aminoBytes(doc), ethersLib), ethersLib);
    return stdSignature(acct, sig);
  }

  // ---- protobuf (minimal encoder) ----------------------------------------------
  function varint(v) { let x = BigInt(v); const out = []; do { let b = Number(x & 0x7fn); x >>= 7n; if (x) b |= 0x80; out.push(b); } while (x); return new Uint8Array(out); }
  const tag = (field, wire) => varint((field << 3) | wire);
  const pbBytes = (field, bytes) => bytes && bytes.length ? concat(tag(field, 2), varint(bytes.length), U8(bytes)) : new Uint8Array(0);
  const pbString = (field, s) => s ? pbBytes(field, enc.encode(String(s))) : new Uint8Array(0);
  const pbVarint = (field, v) => BigInt(v) !== 0n ? concat(tag(field, 0), varint(v)) : new Uint8Array(0);
  function signDocBytes(bodyBytes, authInfoBytes, chainId, accountNumber) {
    return concat(pbBytes(1, bodyBytes), pbBytes(2, authInfoBytes), pbString(3, chainId), pbVarint(4, accountNumber || 0));
  }
  async function signDirect(chain, acct, doc, ethersLib) {
    const bytes = signDocBytes(doc.bodyBytes, doc.authInfoBytes, doc.chainId, doc.accountNumber);
    const sig = signDigest(acct, await digestFor(chain, bytes, ethersLib), ethersLib);
    return { signed: doc, signature: stdSignature(acct, sig) };
  }
  const anyBytes = (typeUrl, value) => concat(pbString(1, typeUrl), pbBytes(2, value));
  const coinBytes = (denom, amount) => concat(pbString(1, denom), pbString(2, String(amount)));
  function msgSendBytes(from, to, denom, amount) {
    return anyBytes('/cosmos.bank.v1beta1.MsgSend', concat(pbString(1, from), pbString(2, to), pbBytes(3, coinBytes(denom, amount))));
  }
  function txBodyBytes(msgs, memo) { return concat(...msgs.map((m) => pbBytes(1, m)), pbString(2, memo || '')); }
  function authInfoBytes(acct, sequence, feeDenom, feeAmount, gasLimit) {
    const pubAny = anyBytes(acct.pubKeyType, pbBytes(1, acct.pubCompressed));
    const modeInfo = pbBytes(1, pbVarint(1, 1)); // ModeInfo.single.mode = SIGN_MODE_DIRECT (1)
    const signerInfo = concat(pbBytes(1, pubAny), pbBytes(2, modeInfo), pbVarint(3, sequence || 0));
    const fee = concat(feeAmount && BigInt(feeAmount) > 0n ? pbBytes(1, coinBytes(feeDenom, feeAmount)) : new Uint8Array(0), pbVarint(2, gasLimit || 200000));
    return concat(pbBytes(1, signerInfo), pbBytes(2, fee));
  }
  function txRawBytes(bodyBytes, authBytes, signatures) {
    return concat(pbBytes(1, bodyBytes), pbBytes(2, authBytes), ...signatures.map((s) => pbBytes(3, s)));
  }

  // ---- REST (LCD) ----------------------------------------------------------------
  async function fetchJson(url, opts, timeoutMs) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeoutMs || 20000);
    try {
      const res = await fetch(url, { ...(opts || {}), signal: ac.signal, credentials: 'omit', cache: 'no-store' });
      const text = await res.text();
      let json = null; try { json = JSON.parse(text); } catch (e) {}
      if (!res.ok) throw new Error('HTTP ' + res.status + (json && json.message ? ': ' + String(json.message).slice(0, 200) : ''));
      return json === null ? text : json;
    } finally { clearTimeout(t); }
  }
  function formatUnits(v, decimals) {
    v = BigInt(v); const base = 10n ** BigInt(decimals);
    const whole = v / base, frac = (v % base).toString().padStart(decimals, '0').replace(/0+$/, '');
    return whole.toString() + (frac ? '.' + frac : '');
  }
  async function balance(chain, address) {
    const j = await fetchJson(chain.rest + '/cosmos/bank/v1beta1/balances/' + encodeURIComponent(address) + '/by_denom?denom=' + encodeURIComponent(chain.denom));
    const raw = BigInt((j.balance && j.balance.amount) || 0);
    return { chainId: chain.chainId, address, raw: raw.toString(), balance: formatUnits(raw, chain.decimals), symbol: chain.symbol, mainnet: chain.mainnet };
  }
  async function accountInfo(chain, address) {
    const j = await fetchJson(chain.rest + '/cosmos/auth/v1beta1/accounts/' + encodeURIComponent(address));
    const a = j.account || {};
    const base = a.base_account || a; // Injective EthAccount nests base_account
    return { accountNumber: BigInt(base.account_number || 0), sequence: BigInt(base.sequence || 0) };
  }
  async function broadcast(chain, txRaw, mode) {
    const j = await fetchJson(chain.rest + '/cosmos/tx/v1beta1/txs', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tx_bytes: b64(txRaw), mode: mode || 'BROADCAST_MODE_SYNC' })
    });
    const r = j.tx_response || {};
    if (r.code) throw new Error('Broadcast failed (code ' + r.code + '): ' + String(r.raw_log || '').slice(0, 240));
    return { hash: r.txhash, code: r.code || 0, rawLog: r.raw_log || '', explorerTx: chain.explorer ? chain.explorer + '/tx/' + r.txhash : '' };
  }
  // Native MsgSend: build, sign (direct), broadcast. Caller MUST have approval first.
  async function sendNative(chain, acct, to, amountBase, ethersLib) {
    const { accountNumber, sequence } = await accountInfo(chain, acct.address);
    const body = txBodyBytes([msgSendBytes(acct.address, to, chain.denom, amountBase)], '');
    const auth = authInfoBytes(acct, sequence, chain.denom, chain.fee, 200000);
    const doc = signDocBytes(body, auth, chain.chainId, accountNumber);
    const sig = signDigest(acct, await digestFor(chain, doc, ethersLib), ethersLib);
    return { ...(await broadcast(chain, txRawBytes(body, auth, [sig]))), from: acct.address };
  }
  function validateRecipient(chain, to) {
    const d = bech32Decode(to);
    if (d.hrp !== chain.bech32) throw new Error('Recipient must be a ' + chain.bech32 + '1… address for ' + chain.name + '.');
    if (d.bytes.length !== 20 && d.bytes.length !== 32) throw new Error('Invalid ' + chain.name + ' address length.');
    return String(to).trim().toLowerCase();
  }

  root.ZyncCosmos = {
    CHAINS, ALIASES, DEFAULT_CHAIN, chainInfo, keplrChainInfo, parseSuggestChain, derive,
    signAmino, signDirect, signArbitrary, balance, accountInfo, broadcast, sendNative,
    validateRecipient, formatUnits,
    _test: { bech32Encode, bech32Decode, aminoBytes, sortJson, signDocBytes, msgSendBytes, txBodyBytes, authInfoBytes, txRawBytes, hex, unhex, b64, unb64 }
  };
})(typeof self !== 'undefined' ? self : globalThis);
