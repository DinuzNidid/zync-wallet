// Background service worker — zync Wallet v1.0.10.
// Testnet-first: the default network is Sepolia (11155111). Mainnet is an
// explicit opt-in, and every mainnet switch / sign / send shows a prominent
// "MAINNET — REAL VALUE" warning in the approval window and requires an
// explicit Approve. Signing and sending are NEVER auto-approved.
// Security model:
//  - The seed phrase is NEVER in this file, NEVER logged, NEVER sent anywhere.
//  - It is stored only as AES-GCM ciphertext in chrome.storage.local, keyed by
//    PBKDF2(password, random salt, 600000 iterations, SHA-256). Older v0.3.0
//    blobs (210000 iterations) are still readable and are upgraded on unlock.
//  - While unlocked, only the derived AES key is kept in chrome.storage.session
//    (memory only, never written to disk, cleared when the browser closes), so
//    the wallet survives MV3 service-worker restarts without keeping the
//    plaintext seed anywhere but this worker's memory. Lock / Forget / idle
//    auto-lock (15 min without a dApp request) clears it.
//  - Sites only see your address after you approve a connection; the approval is
//    remembered per site origin and can be revoked in the popup. Every sign /
//    send / typed-data request still opens its own approval window.
// Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026
importScripts('./vendor/ethers.umd.min.js');
importScripts('./multichain.js');
importScripts('./cosmos.js');
importScripts('./substrate.js');
importScripts('./ton.js'); // v1.0.9: TON wallet v4r2 (cell/BoC, no new dependencies)

const VERSION = '1.0.10';
// v1.0.10 (venomeum review): hardcoded EXPECTED_EVM reference address removed —
// a wallet must not carry a third-party 'expected' address; it only trained
// users to ignore mismatch warnings. Import/signing never depended on it.
const KDF_ITER_NEW = 600000;
const KDF_ITER_LEGACY = 210000;
const IDLE_MS = 15 * 60 * 1000;
const MAX_PENDING = 5;
const APPROVAL_TTL_MS = 5 * 60 * 1000;
const RPC_TIMEOUT_MS = 20000;
const COMPAT_MODES = ['takeover', 'coexist', 'eip6963'];
const COMPAT_DEFAULT = 'coexist'; // v1.0.9 identity default flipped: zync-native (coexist) is now the default — the wallet presents as itself only, no isMetaMask/okxwallet flags unless the user picks zync compat (takeover) in Settings or per site. Takeover/coexist/eip6963 switcher unchanged.
const NATIVE_SITES_KEY = 'dwif_native_sites'; // origins forced zync-native (coexist) regardless of global mode
const COMPAT_SITES_KEY = 'dwif_compat_sites'; // origins where zync compat (takeover) is applied (key name kept: stored user data)
const MAX_COMPAT_SITES = 50;
const CUSTOM_KEY = 'dwif_custom_networks';
const MAX_CUSTOM = 10;
const PROBE_TIMEOUT_MS = 10000;

const TESTNETS = {
  11155111: { name: 'Sepolia', rpc: 'https://ethereum-sepolia-rpc.publicnode.com', symbol: 'ETH', explorer: 'https://sepolia.etherscan.io' },
  84532: { name: 'Base Sepolia', rpc: 'https://sepolia.base.org', symbol: 'ETH', explorer: 'https://sepolia.basescan.org' },
  421614: { name: 'Arbitrum Sepolia', rpc: 'https://sepolia-rollup.arbitrum.io/rpc', symbol: 'ETH', explorer: 'https://sepolia.arbiscan.io' },
  11155420: { name: 'Optimism Sepolia', rpc: 'https://sepolia.optimism.io', symbol: 'ETH', explorer: 'https://sepolia-optimism.etherscan.io' },
  80002: { name: 'Polygon Amoy', rpc: 'https://rpc-amoy.polygon.technology', symbol: 'POL', explorer: 'https://amoy.polygonscan.com' },
  97: { name: 'BNB Testnet', rpc: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545', symbol: 'BNB', explorer: 'https://testnet.bscscan.com' },
  5042002: { name: 'Arc Testnet', rpc: 'https://rpc.testnet.arc.io', symbol: 'USDC', explorer: 'https://explorer.testnet.arc.io' },
  46630: { name: 'Robinhood Testnet', rpc: 'https://rpc.testnet.chain.robinhood.com', symbol: 'ETH', explorer: 'https://explorer.testnet.chain.robinhood.com' },
  560048: { name: 'Hoodi', rpc: 'https://ethereum-hoodi-rpc.publicnode.com', symbol: 'ETH', explorer: 'https://hoodi.etherscan.io' },
  59141: { name: 'Linea Sepolia', rpc: 'https://rpc.sepolia.linea.build', symbol: 'ETH', explorer: 'https://sepolia.lineascan.build' },
  534351: { name: 'Scroll Sepolia', rpc: 'https://sepolia-rpc.scroll.io', symbol: 'ETH', explorer: 'https://sepolia.scrollscan.com' },
  300: { name: 'zkSync Sepolia', rpc: 'https://sepolia.era.zksync.dev', symbol: 'ETH', explorer: 'https://sepolia.explorer.zksync.io' },
  5003: { name: 'Mantle Sepolia', rpc: 'https://rpc.sepolia.mantle.xyz', symbol: 'MNT', explorer: 'https://sepolia.mantlescan.xyz' },
  43113: { name: 'Avalanche Fuji', rpc: 'https://api.avax-test.network/ext/bc/C/rpc', symbol: 'AVAX', explorer: 'https://testnet.snowtrace.io' },
  10143: { name: 'Monad Testnet', rpc: 'https://testnet-rpc.monad.xyz', symbol: 'MON', explorer: 'https://testnet.monadexplorer.com' },
  10200: { name: 'Gnosis Chiado', rpc: 'https://rpc.chiadochain.net', symbol: 'xDAI', explorer: 'https://gnosis-chiado.blockscout.com' },
  1439: { name: 'Injective EVM Testnet', rpc: 'https://k8s.testnet.json-rpc.injective.network', symbol: 'INJ', explorer: 'https://testnet.blockscout.injective.network' },
  // v1.0.8-fixed (additive): GIWA Sepolia, LitVM LiteForge, Morph Hoodi, MegaETH Testnet v2.
  // Chain IDs + RPCs verified live via eth_chainId on 2026-12-09 (GIWA 91342, LitVM 4441, Morph Hoodi 2910,
  // MegaETH 6343 — note: MegaETH docs still list v1 chain 6342, but both public RPCs report 6343, i.e. testnet v2).
  91342: { name: 'GIWA Sepolia', rpc: 'https://sepolia-rpc.giwa.io', symbol: 'ETH', explorer: 'https://sepolia-explorer.giwa.io' },
  4441: { name: 'LitVM LiteForge', rpc: 'https://rpc.testnet.liteforge.zeeve.net/', symbol: 'zkLTC', explorer: 'https://explorer.testnet.liteforge.zeeve.net' },
  2910: { name: 'Morph Hoodi', rpc: 'https://rpc-hoodi-bgw.morph.network', symbol: 'ETH', explorer: 'https://explorer-hoodi.morph.network' },
  6343: { name: 'MegaETH Testnet', rpc: 'https://carrot.megaeth.com/rpc', symbol: 'ETH', explorer: 'https://megaeth-testnet-v2.blockscout.com' }
};
const MAINNETS = {
  1: { name: 'Ethereum', rpc: 'https://ethereum-rpc.publicnode.com', symbol: 'ETH', explorer: 'https://etherscan.io', isMainnet: true },
  8453: { name: 'Base', rpc: 'https://mainnet.base.org', symbol: 'ETH', explorer: 'https://basescan.org', isMainnet: true },
  42161: { name: 'Arbitrum One', rpc: 'https://arb1.arbitrum.io/rpc', symbol: 'ETH', explorer: 'https://arbiscan.io', isMainnet: true },
  10: { name: 'Optimism', rpc: 'https://mainnet.optimism.io', symbol: 'ETH', explorer: 'https://optimistic.etherscan.io', isMainnet: true },
  137: { name: 'Polygon', rpc: 'https://polygon-bor-rpc.publicnode.com', symbol: 'POL', explorer: 'https://polygonscan.com', isMainnet: true },
  56: { name: 'BNB Smart Chain', rpc: 'https://bsc-dataseed.bnbchain.org', symbol: 'BNB', explorer: 'https://bscscan.com', isMainnet: true },
  5042: { name: 'Arc', rpc: 'https://rpc.mainnet.arc.io', symbol: 'USDC', explorer: 'https://explorer.arc.io', isMainnet: true },
  4663: { name: 'Robinhood Chain', rpc: 'https://rpc.mainnet.chain.robinhood.com', symbol: 'ETH', explorer: 'https://robinhoodchain.blockscout.com', isMainnet: true },
  59144: { name: 'Linea', rpc: 'https://rpc.linea.build', symbol: 'ETH', explorer: 'https://lineascan.build', isMainnet: true },
  534352: { name: 'Scroll', rpc: 'https://rpc.scroll.io', symbol: 'ETH', explorer: 'https://scrollscan.com', isMainnet: true },
  324: { name: 'zkSync Era', rpc: 'https://mainnet.era.zksync.io', symbol: 'ETH', explorer: 'https://explorer.zksync.io', isMainnet: true },
  5000: { name: 'Mantle', rpc: 'https://rpc.mantle.xyz', symbol: 'MNT', explorer: 'https://mantlescan.xyz', isMainnet: true },
  43114: { name: 'Avalanche', rpc: 'https://api.avax.network/ext/bc/C/rpc', symbol: 'AVAX', explorer: 'https://snowtrace.io', isMainnet: true },
  100: { name: 'Gnosis', rpc: 'https://rpc.gnosischain.com', symbol: 'xDAI', explorer: 'https://gnosisscan.io', isMainnet: true },
  42220: { name: 'Celo', rpc: 'https://forno.celo.org', symbol: 'CELO', explorer: 'https://celoscan.io', isMainnet: true },
  1776: { name: 'Injective EVM', rpc: 'https://sentry.evm-rpc.injective.network', symbol: 'INJ', explorer: 'https://blockscout.injective.network', isMainnet: true }
};
// v0.3.5: custom networks (added by the user through a dApp request + approval). They live in chrome.storage.local
// and are mirrored into CUSTOM at the start of every message. A custom network can never shadow a built-in chain
// and is ALWAYS treated as real value: the wallet cannot know whether it is a testnet.
let CUSTOM = {};
async function loadCustom() { const o = await chrome.storage.local.get(CUSTOM_KEY); CUSTOM = (o && o[CUSTOM_KEY]) || {}; }
function netFor(chainId) { return TESTNETS[chainId] || MAINNETS[chainId] || CUSTOM[chainId] || null; }
function isCustom(chainId) { return !TESTNETS[chainId] && !MAINNETS[chainId] && !!CUSTOM[chainId]; }
function isMainnet(chainId) { return !!MAINNETS[chainId] || isCustom(chainId); } // "real value" class: mainnet or custom

// EIP-1193 / JSON-RPC error codes, so dApps (wagmi, RainbowKit, ethers…) can react correctly.
class RpcError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const E = {
  rejected: (m) => new RpcError(4001, m || 'User rejected the request.'),
  unauthorized: (m) => new RpcError(4100, m || 'Not authorized. Connect this site first (eth_requestAccounts).'),
  unsupported: (m) => new RpcError(4200, m),
  unrecognizedChain: (m) => new RpcError(4902, m),
  invalid: (m) => new RpcError(-32602, m),
  busy: (m) => new RpcError(-32002, m),
  internal: (m) => new RpcError(-32603, m)
};

// ---- state -----------------------------------------------------------------
let unlockedWallet = null; // ethers HDNodeWallet, memory only
let unlockedAddress = null;
const pendingApprovals = new Map(); // id -> { settle, windowId, timer }

const LOCAL = chrome.storage.local;
const SESSION = chrome.storage.session || null; // MV3 session storage (RAM only)
async function sessGet(keys) { return SESSION ? SESSION.get(keys) : {}; }
async function sessSet(obj) { if (SESSION) await SESSION.set(obj); }
async function sessRemove(keys) { if (SESSION) await SESSION.remove(keys); }
async function bumpTick() { await LOCAL.set({ dwif_state_tick: Date.now() }); } // lets content scripts emit accountsChanged

// ---- crypto ----------------------------------------------------------------
function b64encode(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function b64decode(str) {
  const s = atob(str);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}
async function deriveAesKey(password, salt, iterations) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}
async function encryptSeed(seed, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt, KDF_ITER_NEW);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(seed));
  const keyB64 = b64encode(await crypto.subtle.exportKey('raw', key));
  return { blob: { v: 2, iter: KDF_ITER_NEW, salt: b64encode(salt), iv: b64encode(iv), data: b64encode(data) }, keyB64 };
}
async function decryptWithKey(blob, key) {
  const data = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(b64decode(blob.iv)) }, key, b64decode(blob.data));
  return new TextDecoder().decode(data);
}
async function decryptSeed(blob, password) {
  const key = await deriveAesKey(password, new Uint8Array(b64decode(blob.salt)), blob.iter || KDF_ITER_LEGACY);
  const seed = await decryptWithKey(blob, key);
  return { seed, keyB64: b64encode(await crypto.subtle.exportKey('raw', key)) };
}
async function decryptSeedWithKeyB64(blob, keyB64) {
  const key = await crypto.subtle.importKey('raw', b64decode(keyB64), { name: 'AES-GCM' }, false, ['decrypt']);
  return decryptWithKey(blob, key);
}
// v0.3.4: what is encrypted is either the bare seed phrase (no passphrase; identical to v0.3.0-v0.3.3 blobs)
// or a small JSON object {m: phrase, p: passphrase}. A seed phrase never starts with '{', so the format is unambiguous.
const ACCOUNT_BASE = "m/44'/60'/0'/0";   // standard Ethereum path; account i = ACCOUNT_BASE/i
const MAX_ACCOUNT_INDEX = 2147483647;
function packPayload(seed, pass) { return pass ? JSON.stringify({ m: seed, p: pass }) : seed; }
function unpackPayload(text) {
  if (text.charAt(0) === '{') { const o = JSON.parse(text); return { seed: o.m, pass: o.p || '' }; }
  return { seed: text, pass: '' };
}
function deriveAccount(payload, index) {
  const mn = ethers.Mnemonic.fromPhrase(payload.seed, payload.pass || '');
  return ethers.HDNodeWallet.fromMnemonic(mn, ACCOUNT_BASE).deriveChild(index);
}
async function loadPayload() { // decrypts with the in-session key; throws 4100 if locked
  await requireWallet();
  const s = await sessGet('dwif_session_key');
  const { dwif_encrypted_seed } = await LOCAL.get('dwif_encrypted_seed');
  if (!s.dwif_session_key || !dwif_encrypted_seed) throw E.unauthorized('Wallet is locked.');
  return unpackPayload(await decryptSeedWithKeyB64(dwif_encrypted_seed, s.dwif_session_key));
}
function normalizeSeed(seed) {
  return String(seed || '').trim().toLowerCase().split(/\s+/).filter(Boolean).join(' ');
}

// ---- unlock / lock ---------------------------------------------------------
async function touch() { await sessSet({ dwif_last_active: Date.now() }); }
async function setUnlocked(wallet, keyB64) {
  unlockedWallet = wallet;
  unlockedAddress = wallet.address;
  await sessSet({ dwif_session_key: keyB64, dwif_last_active: Date.now() });
  await bumpTick();
}
async function clearUnlocked() {
  unlockedWallet = null; unlockedAddress = null;
  for (const e of pendingApprovals.values()) e.settle(false); // v0.3.5: a locked wallet answers nothing that was pending
  await sessRemove(['dwif_session_key', 'dwif_last_active']);
  await bumpTick();
}
async function idleCheck() {
  const s = await sessGet(['dwif_session_key', 'dwif_last_active']);
  if ((s.dwif_session_key || unlockedWallet) && Date.now() - (s.dwif_last_active || 0) > IDLE_MS) await clearUnlocked();
}
// Returns the unlocked wallet (re-hydrating it after a service-worker restart) or null.
async function getWallet() {
  await idleCheck();
  if (unlockedWallet) return unlockedWallet;
  const s = await sessGet('dwif_session_key');
  if (!s.dwif_session_key) return null;
  const { dwif_encrypted_seed, dwif_account_index } = await LOCAL.get(['dwif_encrypted_seed', 'dwif_account_index']);
  if (!dwif_encrypted_seed) return null;
  try {
    const text = await decryptSeedWithKeyB64(dwif_encrypted_seed, s.dwif_session_key);
    unlockedWallet = deriveAccount(unpackPayload(text), dwif_account_index || 0);
    unlockedAddress = unlockedWallet.address;
    return unlockedWallet;
  } catch (e) {
    await clearUnlocked();
    return null;
  }
}
async function requireWallet() {
  const w = await getWallet();
  if (!w) throw E.unauthorized('Wallet is locked or not imported. Open the extension popup and unlock it first.');
  return w;
}
async function checkThrottle() {
  const { dwif_unlock_fail } = await LOCAL.get('dwif_unlock_fail');
  if (dwif_unlock_fail && dwif_unlock_fail.until > Date.now()) {
    throw new RpcError(-32005, 'Too many wrong passwords. Try again in ' + Math.ceil((dwif_unlock_fail.until - Date.now()) / 1000) + ' s.');
  }
}
async function recordUnlockFail() {
  const { dwif_unlock_fail } = await LOCAL.get('dwif_unlock_fail');
  const count = ((dwif_unlock_fail && dwif_unlock_fail.count) || 0) + 1;
  // v0.3.6: progressive delay from the very first failure (2 s, 4 s, 8 s, 16 s, 32 s, … capped at 300 s).
  // The old code imposed no delay at all for the first 4 failures.
  const until = Date.now() + Math.min(300000, 2000 * Math.pow(2, count - 1));
  await LOCAL.set({ dwif_unlock_fail: { count, until } });
}

// ---- site permissions ------------------------------------------------------
async function getPerms() { const { dwif_permissions = {} } = await LOCAL.get('dwif_permissions'); return dwif_permissions; }
// v0.3.4: a site's connection is remembered per account. Switching account hides the new address from every
// site until it is connected again for that account; switching back restores the earlier grants.
// Legacy entries (v0.3.0-v0.3.3, no "accounts" list) belong to whichever account was active when the list is migrated.
async function hasPerm(origin) {
  if (!origin || origin === 'unknown') return false;
  const p = (await getPerms())[origin]; if (!p) return false;
  const { dwif_address } = await LOCAL.get('dwif_address'); if (!dwif_address) return false;
  const list = Array.isArray(p.accounts) ? p.accounts : [dwif_address];
  return list.some((a) => sameAddress(a, dwif_address));
}
async function grantPerm(origin, address) {
  const p = await getPerms(); const old = p[origin] || {};
  const accounts = Array.isArray(old.accounts) ? old.accounts.slice() : [];
  if (address && !accounts.some((a) => sameAddress(a, address))) accounts.push(address);
  p[origin] = { granted: old.granted || new Date().toISOString(), accounts };
  await LOCAL.set({ dwif_permissions: p });
}
async function revokePerm(origin) {
  const p = await getPerms(); delete p[origin];
  await LOCAL.set({ dwif_permissions: p });
  const m = await LOCAL.get('dwif_mc_origin'); const st = m.dwif_mc_origin || {};
  if (st[origin]) { delete st[origin]; await LOCAL.set({ dwif_mc_origin: st }); }
}
async function requirePerm(origin) {
  if (!(await hasPerm(origin))) throw E.unauthorized();
}

// ---- RPC -------------------------------------------------------------------
const providerCache = new Map();
function providerFor(chainId) {
  const net = netFor(chainId);
  if (!net) throw E.unrecognizedChain('Unsupported chain: ' + chainId);
  const key = chainId + '|' + net.rpc; // a replaced custom RPC must never reuse the old provider
  if (!providerCache.has(key)) {
    const req = new ethers.FetchRequest(net.rpc);
    req.timeout = RPC_TIMEOUT_MS;
    providerCache.set(key, new ethers.JsonRpcProvider(req, chainId, { staticNetwork: ethers.Network.from(chainId) }));
  }
  return providerCache.get(key);
}
// Read-only JSON-RPC methods forwarded unchanged to the selected chain's public RPC.
// Raw passthrough keeps results in exact EIP-1193 form (hex quantities).
// eth_sendRawTransaction is NOT here (v0.3.2): it broadcasts, so it needs a connected site.
const RPC_PASSTHROUGH = new Set([
  'eth_blockNumber', 'eth_getBalance', 'eth_call', 'eth_getTransactionCount', 'eth_gasPrice', 'eth_estimateGas',
  'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getTransactionByHash', 'eth_getTransactionReceipt',
  'eth_getCode', 'eth_getLogs', 'eth_getStorageAt', 'eth_feeHistory', 'eth_maxPriorityFeePerGas',
  'web3_clientVersion'
]);

async function logBridge(origin, method, result) {
  const { dwif_bridge_log = [] } = await LOCAL.get('dwif_bridge_log');
  const entry = { time: new Date().toISOString(), origin: origin || 'popup', method, result };
  const next = [entry, ...dwif_bridge_log].slice(0, 20);
  await LOCAL.set({ dwif_bridge_log: next });
  return next;
}
async function getCompat() {
  const { dwif_compat_mode } = await LOCAL.get('dwif_compat_mode');
  return COMPAT_MODES.includes(dwif_compat_mode) ? dwif_compat_mode : COMPAT_DEFAULT;
}
function normCompatOrigin(v) {
  let u; try { u = new URL(String(v).trim()); } catch (e) { throw E.invalid('Enter a full site address, e.g. https://app.example.com'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw E.invalid('Only http(s) sites can be added.');
  return u.origin;
}
async function getCompatSites() {
  const r = await LOCAL.get(COMPAT_SITES_KEY);
  const l = r && r[COMPAT_SITES_KEY];
  return Array.isArray(l) ? l.filter((x) => typeof x === 'string').slice(0, MAX_COMPAT_SITES) : [];
}
async function getNativeSites() {
  const r = await LOCAL.get(NATIVE_SITES_KEY);
  const l = r && r[NATIVE_SITES_KEY];
  return Array.isArray(l) ? l.filter((x) => typeof x === 'string').slice(0, MAX_COMPAT_SITES) : [];
}
async function currentChainId() {
  const { dwif_chain_id } = await LOCAL.get('dwif_chain_id');
  return netFor(dwif_chain_id) ? dwif_chain_id : 11155111; // default: Sepolia testnet
}

// ---- approval windows ------------------------------------------------------
async function requestApproval(request) {
  if (pendingApprovals.size >= MAX_PENDING) throw E.busy('Too many pending wallet approvals. Answer or close the open wallet windows first.');
  // v0.3.5: the request was prepared for one wallet object; if the account changed or the wallet locked while it
  // was being prepared (RPC lookups can take seconds), it must not open an approval for a stale account.
  if (request.address && !request.mc && !sameAddress(request.address, unlockedAddress)) throw E.busy('The active account changed or the wallet was locked while this request was prepared. Try again.');
  if (request.kind === 'connect' || request.kind === 'add_chain' || request.kind === 'switch_chain') {
    for (const e of pendingApprovals.values()) {
      if (e.kind === request.kind && e.origin === request.origin) throw E.busy('A ' + request.kind.replace('_', ' ') + ' request from this site is already pending.');
    }
  }
  const id = 'appr_' + crypto.randomUUID();
  const net = netFor(request.chainId);
  const detail = { isMainnet: isMainnet(request.chainId), isCustom: isCustom(request.chainId), chainName: net ? net.name : ('Chain ' + request.chainId), ...request, id }; // request may override (add_chain describes a chain that is not saved yet)
  let settle;
  const decision = new Promise((resolve) => { settle = resolve; });
  const entry = { settle, kind: request.kind, origin: request.origin, windowId: null, timer: setTimeout(() => settle(false), APPROVAL_TTL_MS) };
  pendingApprovals.set(id, entry);
  try {
    await LOCAL.set({ ['dwif_pending_' + id]: detail });
    const win = await chrome.windows.create({
      url: chrome.runtime.getURL('approval.html?id=' + encodeURIComponent(id)),
      type: 'popup', width: 420, height: 680, focused: true
    });
    entry.windowId = win && win.id != null ? win.id : null;
    if (entry.windowId == null) entry.settle(false); // v0.3.6: no window to answer from — reject at once, never leave a null-window approval pending
    return await decision;
  } catch (e) {
    return false;
  } finally {
    clearTimeout(entry.timer);
    pendingApprovals.delete(id);
    try { await LOCAL.remove('dwif_pending_' + id); } catch (e) {}
    if (entry.windowId != null) { try { await chrome.windows.remove(entry.windowId); } catch (e) {} }
  }
}
// Closing the approval window with the X counts as Reject (otherwise the dApp would hang).
if (chrome.windows && chrome.windows.onRemoved) {
  chrome.windows.onRemoved.addListener((windowId) => {
    for (const entry of pendingApprovals.values()) if (entry.windowId === windowId) entry.settle(false);
    if (unlockPrompt.windowId === windowId) unlockPrompt.closed = true;
  });
}

// ---- v1.0.1: unlock-on-demand (zync-style) ------------------------------------
// A dApp connect / sign / send while the wallet is LOCKED used to fail with a bare 4100 and no UI. Now the wallet's
// own popup opens in a small window so the user can unlock, and the request continues once unlocked.
// Safety: only wallet UI is shown (the password is typed in our own page, never in the dApp); one window at a time;
// if the user closes it without unlocking, the same origin cannot reopen it for UNLOCK_COOLDOWN_MS; the wait is bounded.
const UNLOCK_WAIT_MS = 120000;
const UNLOCK_COOLDOWN_MS = 30000;
const unlockPrompt = { promise: null, windowId: null, closed: false, cooldown: new Map() };
const UNLOCK_CONNECT_METHODS = new Set(['eth_requestAccounts', 'wallet_requestPermissions', 'solana:connect', 'ton:connect', 'keplr:enable', 'keplr:experimentalSuggestChain', 'substrate:enable']);
const UNLOCK_ACTION_METHODS = new Set(['personal_sign', 'eth_sign', 'eth_signTypedData', 'eth_signTypedData_v3', 'eth_signTypedData_v4',
  'eth_sendTransaction', 'eth_signTransaction', 'eth_sendRawTransaction', 'wallet_switchEthereumChain', 'wallet_addEthereumChain',
  'solana:signMessage', 'solana:signTransaction', 'solana:signAndSendTransaction', 'ton:signData', 'ton:sendTransaction', 'keplr:signAmino', 'keplr:signDirect', 'keplr:signArbitrary', 'keplr:sendTx', 'substrate:signRaw', 'substrate:signPayload']);
function needsUnlockPrompt(origin, method) {
  if (UNLOCK_CONNECT_METHODS.has(method)) return 'connect';
  if (/^mc:[a-z]+:connect$/.test(method)) return 'connect';
  if (UNLOCK_ACTION_METHODS.has(method) || /^mc:[a-z]+:(signMessage|signTransaction|sendNative|switchNetwork|signPsbt|pushPsbt|contractCall|contractCallRead|broadcastTransaction|executeTransaction|submitTransaction)$/.test(method)) return 'action';
  return null;
}
async function ensureUnlockedForRequest(origin, method) {
  const kind = needsUnlockPrompt(origin, method);
  if (!kind || !origin || origin === 'unknown') return;
  if (await getWallet()) return;
  const { dwif_encrypted_seed } = await LOCAL.get('dwif_encrypted_seed');
  if (!dwif_encrypted_seed) return; // nothing to unlock: the normal "not imported" error follows
  // Actions (sign / send / switch) only prompt for sites that are already connected; an unknown site gets no UI.
  if (kind === 'action') { // v1.0.3: unlock popup only for already-connected origins (EVM perm, Solana grant, or mc family grant)
    let connected = await hasPerm(origin);
    if (!connected && method.startsWith('solana:')) connected = !!(((await mcState())[origin] || {}).solana);
    if (!connected && method.startsWith('mc:')) connected = !!(((await mcState())[origin] || {})[method.split(':')[1]]);
    if (!connected && method.startsWith('keplr:')) connected = !!(((await LOCAL.get('dwif_keplr_origin')).dwif_keplr_origin || {})[origin]);
    if (!connected && method.startsWith('substrate:')) connected = !!(((await LOCAL.get('dwif_substrate_origin')).dwif_substrate_origin || {})[origin]);
    if (!connected) return;
  }
  const until = unlockPrompt.cooldown.get(origin) || 0;
  if (until > Date.now()) throw E.unauthorized('Wallet is locked. Unlock it from the extension popup, then retry.');
  if (!unlockPrompt.promise) {
    unlockPrompt.closed = false;
    unlockPrompt.promise = (async () => {
      try {
        const win = await chrome.windows.create({ url: chrome.runtime.getURL('popup.html?unlock=1'), type: 'popup', width: 400, height: 640, focused: true });
        unlockPrompt.windowId = win && win.id != null ? win.id : null;
        if (unlockPrompt.windowId == null) return false;
        const t0 = Date.now();
        while (Date.now() - t0 < UNLOCK_WAIT_MS) {
          if (await getWallet()) return true;
          if (unlockPrompt.closed) return false;
          await new Promise((r) => setTimeout(r, 400));
        }
        return false;
      } catch (e) { return false; }
      finally {
        const wid = unlockPrompt.windowId; unlockPrompt.windowId = null; unlockPrompt.promise = null;
        if (wid != null) { try { await chrome.windows.remove(wid); } catch (e) {} }
      }
    })();
  }
  const ok = await unlockPrompt.promise;
  if (!ok) { unlockPrompt.cooldown.set(origin, Date.now() + UNLOCK_COOLDOWN_MS); throw E.unauthorized('Wallet is locked and was not unlocked. Open the extension popup and unlock it first.'); }
}
// Drop stale pending-approval records left behind by a service-worker restart.
LOCAL.get(null).then((all) => {
  const stale = Object.keys(all || {}).filter((k) => k.startsWith('dwif_pending_'));
  if (stale.length) return LOCAL.remove(stale);
}).catch(() => {});

// ---- helpers: messages, typed data, transactions ---------------------------
function describeBytes(bytes) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(text)) return 'Message (text):\n' + text;
  } catch (e) {}
  return 'WARNING: binary data — you cannot read what you are signing.\nMessage (hex, ' + bytes.length + ' bytes):\n' + ethers.hexlify(bytes);
}
function messageBytes(data) {
  if (typeof data !== 'string') throw E.invalid('Message must be a string.');
  if (ethers.isHexString(data) && data.length % 2 === 0) return ethers.getBytes(data);
  return ethers.toUtf8Bytes(data);
}
function sameAddress(a, b) { return typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase(); }
// v0.3.5: after an approval, the wallet object that was shown must still be the unlocked one (no lock / account switch in between).
function stillActive(w) { if (unlockedWallet !== w) throw E.unauthorized('The wallet was locked or the account was changed while waiting for approval. Nothing was done.'); }

// Keep only the types reachable from primaryType, and drop EIP712Domain (ethers adds it itself).
function reachableTypes(types, primary) {
  const out = {};
  const walk = (name) => {
    if (out[name] || !types[name]) return;
    out[name] = types[name];
    for (const f of types[name]) walk(String(f.type).replace(/(\[\d*\])+$/, ''));
  };
  walk(primary);
  delete out.EIP712Domain;
  return out;
}
function parseTypedData(raw) {
  let typed;
  try { typed = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { throw E.invalid('Typed data is not valid JSON.'); }
  if (!typed || typeof typed !== 'object' || !typed.types || !typed.message || !typed.primaryType) throw E.invalid('Typed data needs types, primaryType and message.');
  const types = reachableTypes(typed.types, typed.primaryType);
  if (!types[typed.primaryType]) throw E.invalid('primaryType is not defined in types.');
  return { domain: typed.domain || {}, types, message: typed.message, primaryType: typed.primaryType };
}

function qty(name, v) {
  if (v === undefined || v === null) return undefined;
  let n;
  try { n = ethers.getBigInt(v); } catch (e) { throw E.invalid('Invalid ' + name + '.'); }
  if (n < 0n) throw E.invalid(name + ' cannot be negative.');
  return n;
}
function normalizeTx(raw, chainId, wallet) {
  if (!raw || typeof raw !== 'object') throw E.invalid('Transaction object required.');
  if (raw.from && !sameAddress(raw.from, wallet.address)) throw E.unauthorized('Transaction "from" does not match the connected wallet.');
  if (raw.chainId !== undefined && Number(raw.chainId) !== chainId) throw E.invalid('Transaction chainId does not match the active chain (' + chainId + ').');
  const tx = {};
  if (raw.to) {
    try { tx.to = ethers.getAddress(raw.to); } catch (e) { throw E.invalid('Invalid "to" address (bad format or checksum).'); }
  }
  const value = qty('value', raw.value); if (value !== undefined) tx.value = value;
  const gas = qty('gas limit', raw.gasLimit !== undefined ? raw.gasLimit : raw.gas); if (gas !== undefined) tx.gasLimit = gas;
  const gasPrice = qty('gasPrice', raw.gasPrice); if (gasPrice !== undefined) tx.gasPrice = gasPrice;
  const maxFee = qty('maxFeePerGas', raw.maxFeePerGas); if (maxFee !== undefined) tx.maxFeePerGas = maxFee;
  const maxTip = qty('maxPriorityFeePerGas', raw.maxPriorityFeePerGas); if (maxTip !== undefined) tx.maxPriorityFeePerGas = maxTip;
  if (gasPrice !== undefined && (maxFee !== undefined || maxTip !== undefined)) throw E.invalid('Use either gasPrice or EIP-1559 fee fields, not both.');
  const nonce = qty('nonce', raw.nonce); if (nonce !== undefined) tx.nonce = Number(nonce);
  const data = raw.data !== undefined ? raw.data : raw.input;
  if (data !== undefined && data !== null && data !== '') {
    if (!ethers.isHexString(data) || data.length % 2 !== 0) throw E.invalid('Invalid transaction data.');
    tx.data = data;
  }
  if (!tx.to && !tx.data) throw E.invalid('Transaction needs a "to" address or contract-creation data.');
  return tx;
}
// v0.3.3: fill gas limit, fees and nonce BEFORE the approval window so that what is shown is what is sent.
// If the RPC cannot answer, the field stays "auto" and the approval window says so (never blocks).
async function fillTx(tx, wallet, chainId) {
  const p = providerFor(chainId); const out = { ...tx }; const notes = [];
  const msgOf = (e) => String((e && (e.shortMessage || e.message)) || e).slice(0, 120);
  if (out.gasLimit === undefined) {
    try {
      const call = { from: wallet.address };
      if (out.to) call.to = out.to;
      if (out.value !== undefined) call.value = '0x' + out.value.toString(16);
      if (out.data) call.data = out.data;
      const g = BigInt(await p.send('eth_estimateGas', [call]));
      out.gasLimit = g + g / 5n;
      notes.push('Gas limit = RPC estimate ' + g + ' + 20% margin.');
    } catch (e) { notes.push('WARNING: gas estimate failed (' + msgOf(e) + '). The transaction may revert; gas limit will be chosen at send time.'); }
  }
  if (out.gasPrice === undefined && out.maxFeePerGas === undefined && out.maxPriorityFeePerGas === undefined) {
    try {
      const blk = await p.send('eth_getBlockByNumber', ['latest', false]);
      if (blk && blk.baseFeePerGas) {
        const tip = BigInt(await p.send('eth_maxPriorityFeePerGas', []));
        out.maxPriorityFeePerGas = tip;
        out.maxFeePerGas = 2n * BigInt(blk.baseFeePerGas) + tip;
        notes.push('Fees = 2 x current base fee + RPC priority tip.');
      } else {
        out.gasPrice = BigInt(await p.send('eth_gasPrice', []));
        notes.push('Gas price = RPC gas price.');
      }
    } catch (e) { notes.push('Fees could not be fetched (' + msgOf(e) + '); they will be chosen at send time.'); }
  }
  if (out.nonce === undefined) {
    try { out.nonce = Number(BigInt(await p.send('eth_getTransactionCount', [wallet.address, 'pending']))); }
    catch (e) { notes.push('Nonce could not be fetched; it will be chosen at send time.'); }
  }
  return { tx: out, notes };
}
const SELECTORS = {
  '0x095ea7b3': ['approve', ['address', 'uint256'], ['spender', 'amount']],
  '0x39509351': ['increaseAllowance', ['address', 'uint256'], ['spender', 'added amount']],
  '0xa9059cbb': ['transfer', ['address', 'uint256'], ['to', 'amount']],
  '0x23b872dd': ['transferFrom', ['address', 'address', 'uint256'], ['from', 'to', 'amount/id']],
  '0xa22cb465': ['setApprovalForAll', ['address', 'bool'], ['operator', 'approved']]
};
function decodeCall(data) {
  if (!data || data.length < 10) return '';
  const sel = SELECTORS[data.slice(0, 10).toLowerCase()];
  if (!sel) return '';
  try {
    const vals = ethers.AbiCoder.defaultAbiCoder().decode(sel[1], '0x' + data.slice(10));
    let out = 'Decoded call: ' + sel[0] + '(' + sel[2].map((n, i) => n + '=' + vals[i]).join(', ') + ')\n';
    const isMax = vals.some((v) => typeof v === 'bigint' && v === ethers.MaxUint256);
    if (isMax) out += 'WARNING: UNLIMITED token allowance — the spender can take every token of this kind, now and later.\n';
    if (sel[0] === 'setApprovalForAll' && vals[1] === true) out += 'WARNING: grants the operator control of ALL your tokens in this collection.\n';
    return out;
  } catch (e) { return ''; }
}
function describeTx(tx, net, chainId, from, origin, notes) {
  const symbol = net.symbol;
  const head = isCustom(chainId)
    ? 'CUSTOM NETWORK — treated as REAL VALUE. This wallet cannot verify what ' + net.name + ' is; it uses the RPC you approved earlier (' + net.rpc + '). Check every field before approving.\n'
    : isMainnet(chainId)
    ? 'MAINNET — REAL VALUE. This transaction spends real funds on ' + net.name + '. Check every field before approving.\n'
    : 'TESTNET — ' + net.name + ' (test tokens only).\n';
  const fee = tx.gasPrice !== undefined ? 'Gas price: ' + ethers.formatUnits(tx.gasPrice, 'gwei') + ' gwei'
    : tx.maxFeePerGas !== undefined ? 'Max fee: ' + ethers.formatUnits(tx.maxFeePerGas, 'gwei') + ' gwei, priority tip: ' + ethers.formatUnits(tx.maxPriorityFeePerGas || 0n, 'gwei') + ' gwei'
    : 'Gas price: auto';
  return head + (origin && origin.startsWith('http:') ? 'WARNING: this site uses unencrypted http.\n' : '') +
    'Chain: ' + net.name + ' (' + chainId + ')\nFrom: ' + from + '\nTo: ' + (tx.to || '(contract creation)') +
    '\nValue: ' + ethers.formatEther(tx.value || 0n) + ' ' + symbol +
    '\nGas limit: ' + (tx.gasLimit !== undefined ? tx.gasLimit.toString() : 'auto') + '\n' + fee +
    '\nNonce: ' + (tx.nonce !== undefined ? tx.nonce : 'auto') + '\n' + decodeCall(tx.data) +
    'Data: ' + (tx.data || '0x') + (notes && notes.length ? '\n' + notes.join('\n') : '');
}


// ---- v1.0.10: transaction simulation preview (venomeum review) -------------
// Before the approval window, eth_call the exact transaction (from/to/value/
// data) against the chain RPC and show the outcome in the approval detail:
// success, a decoded revert reason, or "simulation unavailable". This is a
// preview only — it never blocks the approval flow, never changes any shown
// or signed field, and state can change between simulation and inclusion.
function cleanReason(v) { return String(v).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, ' ').slice(0, 200); }
function decodeRevert(data) {
  if (typeof data !== 'string' || !/^0x[0-9a-fA-F]*$/.test(data) || data.length < 10) return '';
  const sel = data.slice(0, 10).toLowerCase();
  try {
    if (sel === '0x08c379a0') return 'revert reason: "' + cleanReason(ethers.AbiCoder.defaultAbiCoder().decode(['string'], '0x' + data.slice(10))[0]) + '"'; // Error(string)
    if (sel === '0x4e487b71') return 'panic code 0x' + BigInt('0x' + (data.slice(10, 74) || '0')).toString(16); // Panic(uint256)
  } catch (e) { return ''; }
  return 'custom error ' + sel;
}
async function simulateTx(tx, wallet, chainId) {
  const call = { from: wallet.address };
  if (tx.to) call.to = tx.to;
  if (tx.value !== undefined) call.value = '0x' + tx.value.toString(16);
  if (tx.data) call.data = tx.data;
  try {
    const ret = await providerFor(chainId).send('eth_call', [call, 'latest']);
    const shown = typeof ret === 'string' && ret !== '0x' ? ' — return data ' + ret.slice(0, 66) + (ret.length > 66 ? '…' : '') : '';
    return 'Simulation (eth_call): would succeed' + shown + '. Preview only — chain state can change before this transaction is included.';
  } catch (e) {
    const data = e && (e.data || (e.info && e.info.error && e.info.error.data) || (e.error && e.error.data));
    const msg = cleanReason((e && (e.shortMessage || e.message)) || e).slice(0, 160);
    if ((typeof data === 'string' && /^0x[0-9a-fA-F]*$/.test(data)) || (e && e.code === 'CALL_EXCEPTION') || /execution reverted/i.test(msg)) {
      const reason = decodeRevert(typeof data === 'string' ? data : '0x') || (msg.match(/execution reverted:?\s*(.+)$/i) ? 'revert reason: "' + cleanReason(msg.match(/execution reverted:?\s*(.+)$/i)[1]) + '"' : '');
      return 'WARNING: simulation reverted' + (reason ? ' — ' + reason : ' (no revert reason given)') + '. Approving will likely waste gas on a failing transaction.';
    }
    return 'Simulation unavailable (RPC error: ' + msg + '). This transaction was NOT simulated — check every field above carefully.';
  }
}

// ---- custom networks (v0.3.5) ---------------------------------------------
// wallet_addEthereumChain (EIP-3085) for chains that are not built in. Everything the site sends is untrusted:
// it is validated strictly, shown to the user in an approval window, and the RPC is contacted ONLY after approval,
// to confirm it really reports the chain ID that was shown. Nothing is saved unless that check passes.
const BAD_TEXT = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;
function cleanText(v, name, min, max) {
  if (typeof v !== 'string') throw E.invalid(name + ' must be a string.');
  const t = v.trim();
  if (t.length < min || t.length > max) throw E.invalid(name + ' must be ' + min + '-' + max + ' characters.');
  if (BAD_TEXT.test(t)) throw E.invalid(name + ' contains control or direction-changing characters.');
  return t;
}
function isLoopbackHost(h) { return h === 'localhost' || h === '127.0.0.1' || h === '[::1]'; }
function privateHostReason(h) { // h = URL.hostname after the browser normalised it (so 2130706433 / 0x7f.1 forms are already dotted)
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return 'a private or local network address';
    return '';
  }
  if (h.startsWith('[')) return 'an IPv6 address literal';
  if (!h.includes('.')) return 'a single-label host name (local network)';
  if (/\.(local|localhost|internal|lan|home|corp|intranet|home\.arpa)$/.test(h)) return 'a local network host name';
  return '';
}
// Returns { url, local }; throws E.invalid with the reason. wantLocal=false (explorer) never allows loopback / http.
function checkUrl(raw, name, allowLoopbackHttp) {
  if (typeof raw !== 'string' || raw.length > 2048) throw E.invalid(name + ' must be a URL string of at most 2048 characters.');
  if (BAD_TEXT.test(raw) || /\s/.test(raw)) throw E.invalid(name + ' contains spaces or control characters.');
  let u; try { u = new URL(raw); } catch (e) { throw E.invalid(name + ' is not a valid URL.'); }
  if (u.username || u.password) throw E.invalid(name + ' must not contain a user name or password.');
  if (u.hash) throw E.invalid(name + ' must not contain a #fragment.');
  const loop = isLoopbackHost(u.hostname);
  if (loop && allowLoopbackHttp) { if (u.protocol !== 'http:' && u.protocol !== 'https:') throw E.invalid(name + ' must use https (or http for a local node).'); return { url: u.href, local: true }; }
  if (u.protocol !== 'https:') throw E.invalid(name + ' must use https' + (allowLoopbackHttp ? ' (plain http is only accepted for a local node on localhost / 127.0.0.1)' : '') + '.');
  const why = privateHostReason(u.hostname);
  if (why) throw E.invalid(name + ' points to ' + why + ', which a website may not ask this wallet to contact.');
  return { url: u.href, local: false };
}
function parseAddChain(p) {
  if (!p || typeof p !== 'object') throw E.invalid('Chain parameters required.');
  const hex = p.chainId;
  if (typeof hex !== 'string' || !/^0x[1-9a-fA-F][0-9a-fA-F]*$/.test(hex)) throw E.invalid('chainId must be a hex string without leading zeros.');
  const id = parseInt(hex, 16);
  if (!Number.isSafeInteger(id)) throw E.invalid('chainId is too large.');
  const name = cleanText(p.chainName, 'chainName', 1, 64);
  const nc = p.nativeCurrency;
  if (!nc || typeof nc !== 'object') throw E.invalid('nativeCurrency is required.');
  const curName = cleanText(nc.name, 'nativeCurrency.name', 1, 50);
  const symbol = cleanText(nc.symbol, 'nativeCurrency.symbol', 1, 6);
  if (!/^[A-Za-z0-9]+$/.test(symbol)) throw E.invalid('nativeCurrency.symbol may only contain letters and digits.');
  if (nc.decimals !== 18) throw E.invalid('nativeCurrency.decimals must be 18 (this wallet formats amounts with 18 decimals).');
  if (!Array.isArray(p.rpcUrls) || p.rpcUrls.length < 1 || p.rpcUrls.length > 5) throw E.invalid('rpcUrls must list 1-5 URLs.');
  let rpc = null, firstErr = null;
  for (const u of p.rpcUrls) { try { rpc = checkUrl(u, 'rpcUrls', true); break; } catch (e) { firstErr = firstErr || e; } }
  if (!rpc) throw firstErr;
  let explorer = '';
  if (Array.isArray(p.blockExplorerUrls)) for (const u of p.blockExplorerUrls.slice(0, 3)) { try { explorer = checkUrl(u, 'blockExplorerUrls', false).url; break; } catch (e) {} }
  return { id, hex, name, curName, symbol, rpc: rpc.url, local: rpc.local, explorer };
}
// v1.0.9: probe failures are typed so the user sees WHY the check failed:
// 'unreachable' (fetch threw — DNS, network, timeout), 'http' (reachable, HTTP
// error status), 'badreply' (reachable, not a JSON-RPC eth_chainId reply).
// The wrong-chainId case is already a separate message in addCustomNetwork.
async function probeChainId(rpc) { // POST eth_chainId; no redirects, no cookies, small bounded reply
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), PROBE_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }), redirect: 'error', credentials: 'omit', cache: 'no-store', signal: ac.signal });
  } catch (e) {
    const err = new Error('RPC unreachable: ' + String((e && e.name) || 'fetch failed') + ' (' + String((e && e.message) || e).slice(0, 80) + ')');
    err.kind = 'unreachable'; throw err;
  } finally { clearTimeout(timer); }
  if (!res.ok) { const err = new Error('HTTP ' + res.status); err.kind = 'http'; err.status = res.status; throw err; }
  const text = await res.text();
  if (text.length > 4096) { const err = new Error('reply too large'); err.kind = 'badreply'; throw err; }
  let j; try { j = JSON.parse(text); } catch (e) { const err = new Error('not a JSON-RPC eth_chainId reply'); err.kind = 'badreply'; throw err; }
  if (!j || typeof j.result !== 'string' || !/^0x[0-9a-fA-F]+$/.test(j.result)) { const err = new Error('not a JSON-RPC eth_chainId reply'); err.kind = 'badreply'; throw err; }
  return parseInt(j.result, 16);
}
async function addCustomNetwork(origin, params, chainId) {
  const spec = parseAddChain(params[0]);
  if (Object.keys(CUSTOM).length >= MAX_CUSTOM) throw E.invalid('At most ' + MAX_CUSTOM + ' custom networks can be stored. Remove one in the wallet popup first.');
  const w = await requireWallet();
  let detail = 'CUSTOM NETWORK — treated as REAL VALUE. This wallet cannot tell whether it is a testnet.\n' +
    'A malicious network can show false balances, hide or censor transactions and see every address you query. Add it only if you trust the site AND the RPC below.\n\n' +
    'Name (chosen by the site): ' + spec.name + '\nChain ID: ' + spec.id + ' (' + spec.hex + ')\nCurrency: ' + spec.curName + ' (' + spec.symbol + '), 18 decimals\nRPC: ' + spec.rpc + '\nExplorer: ' + (spec.explorer || '(none)') + '\n';
  if (spec.local) detail += 'WARNING: this RPC is on this computer (localhost), reached over unencrypted http or https.\n';
  detail += '\nAfter you approve, the wallet contacts the RPC once to confirm it reports chain ID ' + spec.id + '. If it does not, nothing is saved. Approving also switches the wallet to this network.';
  const approved = await requestApproval({ kind: 'add_chain', origin, method: 'wallet_addEthereumChain', chainId: spec.id, chainName: spec.name, siteNamed: true, isMainnet: true, isCustom: true, address: w.address, detail });
  await logBridge(origin, 'wallet_addEthereumChain', approved ? 'approved' : 'rejected');
  if (!approved) throw E.rejected('User rejected adding the network.');
  stillActive(w);
  let reported;
  try { reported = await probeChainId(spec.rpc); }
  catch (e) {
    await logBridge(origin, 'wallet_addEthereumChain', 'approved, RPC check failed: ' + ((e && e.kind) || 'unknown'));
    // v1.0.9: tell the user WHICH failure happened — unreachable vs reachable-but-wrong.
    if (e && e.kind === 'unreachable') throw E.internal('The RPC at ' + spec.rpc + ' could not be reached from this browser (network error or timeout — check the URL and your connection). The network was not added.');
    if (e && e.kind === 'http') throw E.internal('The RPC is reachable, but it answered HTTP ' + (e.status || '?') + ' instead of an Ethereum JSON-RPC chain ID — it may not be an Ethereum RPC endpoint. The network was not added.');
    throw E.internal('The RPC is reachable, but it did not return a valid eth_chainId reply — it may not be an Ethereum JSON-RPC endpoint. The network was not added.');
  }
  if (reported !== spec.id) { await logBridge(origin, 'wallet_addEthereumChain', 'approved, RPC reports chain ' + reported); throw E.invalid('The RPC reports chain ID ' + reported + ', not ' + spec.id + '. The network was not added.'); }
  await touch();
  CUSTOM[spec.id] = { name: spec.name, rpc: spec.rpc, symbol: spec.symbol, currencyName: spec.curName, explorer: spec.explorer, added: new Date().toISOString(), origin };
  await LOCAL.set({ [CUSTOM_KEY]: CUSTOM, dwif_chain_id: spec.id });
  return null;
}

// ---- dApp request handler --------------------------------------------------

// ---- v1.0.0 native-origin auto-detect (DEFAULT ON) + multichain ----------
// Per-site origin memory: the chain + account index last approved for that
// origin. On connect, a remembered TESTNET chain is restored automatically;
// a remembered/hinted MAINNET or custom chain is only suggested inside the
// connect approval (never switched silently). Passive eth_chainId /
// eth_accounts page-load polls never switch anything. Toggle in popup
// (dwif_autodetect, default true).
const AUTODETECT_KEY = 'dwif_autodetect';
const ORIGIN_PREFS_KEY = 'dwif_origin_prefs';
async function getAutodetect() { const o = await LOCAL.get(AUTODETECT_KEY); return o[AUTODETECT_KEY] !== false; }
async function getOriginPrefs() { const o = await LOCAL.get(ORIGIN_PREFS_KEY); return o[ORIGIN_PREFS_KEY] || {}; }
async function rememberOrigin(origin, patch) {
  if (!origin || origin === 'unknown' || !(await getAutodetect())) return;
  const prefs = await getOriginPrefs();
  prefs[origin] = { ...(prefs[origin] || {}), ...patch, updated: new Date().toISOString() };
  await LOCAL.set({ [ORIGIN_PREFS_KEY]: prefs });
}
function chainHint(params) {
  const p = Array.isArray(params) ? params[0] : params;
  const raw = p && (p.chainId !== undefined ? p.chainId : (p.chain_id !== undefined ? p.chain_id : null));
  if (raw === null || raw === undefined) return null;
  const n = typeof raw === 'string' ? parseInt(raw, raw.startsWith('0x') ? 16 : 10) : Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
async function connectFlow(origin, method, params) {
  const w0 = await requireWallet();
  const autodetect = await getAutodetect();
  const prefs = autodetect ? (await getOriginPrefs())[origin] : null;
  const hint = chainHint(params);
  let chainId = await currentChainId();
  const manual = await LOCAL.get(['dwif_chain_manual_at', 'dwif_account_manual_at']);
  const prefsFresh = prefs && (!manual.dwif_chain_manual_at || Date.parse(prefs.updated || 0) > manual.dwif_chain_manual_at);
  const desired = hint || (prefsFresh && prefs.chainId) || null;
  let switchNote = '';
  let pendingSwitch = null;
  if (desired && desired !== chainId && netFor(desired)) {
    if (!isMainnet(desired)) {
      await LOCAL.set({ dwif_chain_id: desired }); // testnet restore: automatic, logged
      await logBridge(origin, 'autodetect_switch', 'testnet ' + chainId + ' -> ' + desired);
      switchNote = '\nAuto-detected this site\'s testnet: switched to ' + netFor(desired).name + ' (' + desired + ').';
      chainId = desired;
    } else {
      pendingSwitch = desired; // mainnet/custom: suggestion only, inside approval
      switchNote = '\nAuto-detected this site uses ' + netFor(desired).name + ' (' + desired + ') — MAINNET/REAL VALUE. Approving also switches to it.';
    }
  } else if (desired && !netFor(desired)) {
    switchNote = '\nThis site asked for chain ' + desired + ', which is not added. It can add it with wallet_addEthereumChain (approval + RPC check).';
  }
  const { dwif_account_index } = await LOCAL.get('dwif_account_index');
  const curIdx = dwif_account_index || 0;
  const acctFresh = prefs && (!manual.dwif_account_manual_at || Date.parse(prefs.updated || 0) > manual.dwif_account_manual_at);
  const wantIdx = acctFresh && Number.isInteger(prefs.accountIndex) ? prefs.accountIndex : curIdx;
  const accountNote = wantIdx !== curIdx ? '\nAuto-detected this site last used account #' + wantIdx + ' (active is #' + curIdx + '). Approving switches account.' : '';
  if ((await hasPerm(origin)) && !pendingSwitch && wantIdx === curIdx) {
    await rememberOrigin(origin, { chainId, accountIndex: curIdx });
    return w0;
  }
  const approved = await requestApproval({
    kind: 'connect', origin, method, chainId: pendingSwitch || chainId, address: w0.address,
    detail: 'This site wants to see your wallet address and connect. The connection is remembered until you revoke it in the extension popup.' + switchNote + accountNote
  });
  await logBridge(origin, method, approved ? 'approved' : 'rejected');
  if (!approved) throw E.rejected('User rejected the connection request.');
  stillActive(w0);
  await touch();
  let w = w0;
  if (wantIdx !== curIdx) {
    w = deriveAccount(await loadPayload(), wantIdx);
    unlockedWallet = w; unlockedAddress = w.address;
    await LOCAL.set({ dwif_account_index: wantIdx, dwif_address: w.address });
    await bumpTick();
  }
  if (pendingSwitch) { await LOCAL.set({ dwif_chain_id: pendingSwitch }); chainId = pendingSwitch; }
  await grantPerm(origin, w.address);
  await rememberOrigin(origin, { chainId, accountIndex: wantIdx });
  return w;
}
// Solana wallet-standard bridge (inject.js registers the wallet; every
// connect/sign/send still opens its own approval window).
async function solanaAccount() {
  const payload = await loadPayload();
  const { dwif_account_index } = await LOCAL.get('dwif_account_index');
  return ZyncMC.deriveFamily(payload, 'solana', dwif_account_index || 0, ethers, true);
}
async function handleSolana(origin, method, params) {
  const p = (Array.isArray(params) ? params[0] : params) || {};
  const cn = String(p.cluster || p.chain || '').replace(/^solana:/, '');
  const cluster = cn === 'mainnet-beta' || cn === 'mainnet' ? 'solana-mainnet' : cn === 'testnet' ? 'solana-testnet' : 'solana-devnet';
  const chain = ZyncMC.CHAINS[cluster];
  await idleCheck();
  if (method === 'solana:connect') {
    const acct = await solanaAccount();
    // v1.0.9: Solana needs its OWN per-origin approval — an EVM permission no
    // longer silently covers it (detection finding #1). The grant is recorded
    // in dwif_mc_origin under 'solana' (same store as the other families); a
    // cluster change re-prompts, like any network switch. EVM permission is
    // still granted alongside (pre-existing behaviour) so later eth_* calls work.
    const solRec = ((await mcState())[origin] || {}).solana || null;
    const hasEvmPerm = await hasPerm(origin);
    if (!solRec || solRec.chainId !== cluster) {
      const approved = await requestApproval({ kind: 'connect', mc: true, origin, method, chainId: cluster, chainName: chain.name, isMainnet: chain.mainnet, address: acct.address, detail: 'This site wants to connect your Solana address (' + acct.address + ') on ' + chain.name + (chain.mainnet ? ' — MAINNET, REAL VALUE.' : ' (testnet).') + (solRec ? ' (switching Solana cluster from ' + solRec.chainId + ' to ' + cluster + ')' : hasEvmPerm ? ' Note: this site already has EVM permission — Solana needs its own approval (once per site).' : '') });
      await logBridge(origin, method, approved ? 'approved' : 'rejected');
      if (!approved) throw E.rejected('User rejected the Solana connection.');
      await mcPut(origin, 'solana', { granted: new Date().toISOString(), chainId: cluster });
      await grantPerm(origin, acct.address);
    }
    await touch();
    return { address: acct.address, publicKey: ZyncMC._test.base58Encode(acct.pub), cluster };
  }
  await requirePerm(origin);
  const acct = await solanaAccount();
  const payload = await loadPayload();
  const { dwif_account_index } = await LOCAL.get('dwif_account_index');
  if (method === 'solana:signMessage') {
    const bytes = Uint8Array.from(atob(String(p.message || '')), (c) => c.charCodeAt(0));
    let text = ''; try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { text = '(binary ' + bytes.length + ' bytes)'; }
    const approved = await requestApproval({ kind: 'sign', mc: true, origin, method, chainId: cluster, chainName: chain.name, isMainnet: chain.mainnet, address: acct.address, detail: 'Solana message signature on ' + chain.name + ':\n' + text.slice(0, 2000) });
    if (!approved) throw E.rejected('User rejected the signature request.');
    await touch();
    const sig = await acct.sign(bytes);
    return { signature: btoa(String.fromCharCode(...sig)), address: acct.address };
  }
  if (method === 'solana:signTransaction' || method === 'solana:signAndSendTransaction') {
    const txBytes = Uint8Array.from(atob(String(p.transaction || '')), (c) => c.charCodeAt(0));
    if (txBytes.length < 65) throw E.invalid('Solana transaction too short.');
    const approved = await requestApproval({ kind: 'send', mc: true, origin, method, chainId: cluster, chainName: chain.name, isMainnet: chain.mainnet, address: acct.address, detail: (chain.mainnet ? 'MAINNET — REAL VALUE. ' : '') + 'Site-supplied Solana transaction on ' + chain.name + ' (' + txBytes.length + ' bytes). The wallet signs the exact bytes shown by hash: ' + ethers.sha256(txBytes) + '\nOnly approve if you recognise this transaction in the site UI.' });
    if (!approved) throw E.rejected('User rejected the Solana transaction.');
    await touch();
    // Legacy/v0 message = tx after signature count + 64-byte slots; sign message, place in first slot.
    let off = 0, shift = 0, count = 0;
    for (;;) { const b = txBytes[off++]; count |= (b & 0x7f) << shift; shift += 7; if (!(b & 0x80)) break; }
    if (count < 1 || txBytes.length < off + 64 * count) throw E.invalid('Malformed Solana transaction.');
    const message = txBytes.slice(off + 64 * count);
    const sig = await acct.sign(message);
    const signed = new Uint8Array(txBytes); signed.set(sig, off);
    const signedB64 = btoa(String.fromCharCode(...signed));
    if (method === 'solana:signTransaction') return { transaction: signedB64, address: acct.address };
    const res = await fetch(chain.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'sendTransaction', params: [signedB64, { encoding: 'base64', preflightCommitment: 'confirmed' }] }), credentials: 'omit' });
    const j = await res.json();
    if (j.error) throw E.internal('Solana broadcast failed: ' + String(j.error.message || '').slice(0, 200));
    return { signature: j.result, address: acct.address };
  }
  throw E.unsupported('Unsupported Solana method: ' + method);
}

// ---- v1.0.9: TON (TON Connect) ------------------------------------------------
// Wallet v4r2 (see ton.js). Per-origin grant in dwif_mc_origin under 'ton' (same
// store as the other families). Connect, signData and sendTransaction are each
// approval-gated; balance is grant-gated and read-only. Default network is TON
// testnet. TON Connect sendTransaction takes nanotons amounts and a validUntil
// (unix seconds, within the next hour); the wallet fetches the seqno, builds
// the signed v4r2 external message and broadcasts the BoC via toncenter.
// Kept out of MC_FAMILIES/handleFamily: TON Connect has its own method
// namespace (ton:*), but the chains are listed in the popup like the rest.
const TON_CHAINS = {
  'ton-testnet': { family: 'ton', name: 'TON Testnet', symbol: 'TON', decimals: 9, mainnet: false, rpc: 'https://testnet.toncenter.com/api/v2/jsonRPC', explorer: 'https://testnet.tonviewer.com', send: true, sign: true },
  'ton-mainnet': { family: 'ton', name: 'TON', symbol: 'TON', decimals: 9, mainnet: true, rpc: 'https://toncenter.com/api/v2/jsonRPC', explorer: 'https://tonviewer.com', send: true, sign: true }
};
const TON_DEFAULT_CHAIN = 'ton-testnet';
async function tonGrant(origin) { return ((await mcState())[origin] || {}).ton || null; }
async function tonTransfer(chainId, payload, index, messages, validUntil) {
  const network = chainId === 'ton-mainnet' ? 'mainnet' : 'testnet';
  const acct = await ZyncTon.tonDerive(payload, index, ethers);
  const address = network === 'mainnet' ? acct.mainnetAddress : acct.address;
  let seqno;
  try { seqno = await ZyncTon.tonSeqno(network, address); }
  catch (e) {
    const info = await ZyncTon.tonBalance(network, address).catch(() => null);
    if (info && info.state === 'uninitialized') seqno = 0; // first transfer deploys the wallet contract
    else throw e;
  }
  const parseCell = (s) => {
    if (!s) return null;
    try { return ZyncTon.TonCell.fromBoc(ZyncTon._test.b64dec(String(s)))[0]; } catch (e) { return null; }
  };
  const built = await ZyncTon.tonBuildTransfer({
    publicKey: acct.pub, sign: acct.sign, seqno, expireAt: validUntil, wc: 0,
    messages: messages.map((m) => {
      const payloadCell = parseCell(m.payload);
      return { to: m.to, amount: BigInt(m.amount), payload: payloadCell || (typeof m.payload === 'string' && m.payload ? m.payload : null), stateInitCell: parseCell(m.stateInit), sendMode: m.sendMode };
    })
  });
  const bocB64 = b64u8(await built.message.toBoc(false));
  const hash = await ZyncTon.tonSendBoc(network, bocB64);
  const explorer = network === 'mainnet' ? 'https://tonviewer.com/transaction/' : 'https://testnet.tonviewer.com/transaction/';
  return { hash, boc: bocB64, address, explorerTx: explorer + String(hash) };
}
async function handleTon(origin, method, params) {
  const p = (Array.isArray(params) ? params[0] : params) || {};
  if (!origin || origin === 'unknown') throw E.unauthorized();
  await idleCheck();
  const resolveNetwork = (name) => {
    const n = String(name || '').trim().toLowerCase().replace(/^ton:/, '');
    if (!n || n === 'testnet') return 'ton-testnet';
    if (n === 'mainnet') return 'ton-mainnet';
    return null;
  };
  if (method === 'ton:connect') {
    const id = resolveNetwork(p.network);
    if (!id) throw E.invalid('Unknown TON network: ' + String(p.network || '').slice(0, 40));
    const chain = TON_CHAINS[id];
    const payload = await loadPayload();
    const { dwif_account_index } = await LOCAL.get('dwif_account_index');
    const acct = await ZyncTon.tonDerive(payload, dwif_account_index || 0, ethers);
    const address = id === 'ton-mainnet' ? acct.mainnetAddress : acct.address;
    const rec = await tonGrant(origin);
    if (!rec || rec.chainId !== id) {
      const approved = await requestApproval({ kind: 'connect', mc: true, origin, method, chainId: id, chainName: chain.name, isMainnet: chain.mainnet, address, detail: 'This site wants to connect your TON address (' + address + ') on ' + chain.name + (chain.mainnet ? ' — MAINNET, REAL VALUE.' : ' (testnet).') + ' It stays connected until you revoke it in the popup.' });
      await logBridge(origin, method, approved ? 'approved' : 'rejected');
      if (!approved) throw E.rejected('User rejected the TON connection.');
      await touch();
    }
    await mcPut(origin, 'ton', { granted: (rec && rec.granted) || new Date().toISOString(), chainId: id });
    return { address, publicKey: b64u8(acct.pub), network: id.slice(4), chainId: id, mainnetAddress: acct.mainnetAddress, testnetAddress: acct.address, raw: acct.raw, mainnet: chain.mainnet };
  }
  if (method === 'ton:disconnect') { await mcPut(origin, 'ton', null); return {}; }
  if (method === 'ton:accounts') {
    const rec0 = await tonGrant(origin);
    if (!rec0) return [];
    const chain0 = TON_CHAINS[rec0.chainId] || TON_CHAINS[TON_DEFAULT_CHAIN];
    const payload0 = await loadPayload();
    const { dwif_account_index: idx0 } = await LOCAL.get('dwif_account_index');
    const acct0 = await ZyncTon.tonDerive(payload0, idx0 || 0, ethers);
    const address0 = chain0.mainnet ? acct0.mainnetAddress : acct0.address;
    return [{ address: address0, publicKey: b64u8(acct0.pub), network: rec0.chainId.slice(4), chainId: rec0.chainId, mainnet: chain0.mainnet }];
  }
  if (method === 'ton:network') {
    const rec0 = await tonGrant(origin);
    if (!rec0) throw E.unauthorized('Not connected to TON. Call ton.connect() first.');
    const chain0 = TON_CHAINS[rec0.chainId] || TON_CHAINS[TON_DEFAULT_CHAIN];
    return { network: rec0.chainId.slice(4), chainId: rec0.chainId, name: chain0.name, mainnet: chain0.mainnet };
  }
  const rec = await tonGrant(origin);
  if (!rec) throw E.unauthorized('Not connected to TON. Call ton.connect() first.');
  const chain = TON_CHAINS[rec.chainId] || TON_CHAINS[TON_DEFAULT_CHAIN];
  const network = chain.mainnet ? 'mainnet' : 'testnet';
  const payload = await loadPayload();
  const { dwif_account_index } = await LOCAL.get('dwif_account_index');
  const index = dwif_account_index || 0;
  const acct = await ZyncTon.tonDerive(payload, index, ethers);
  const address = chain.mainnet ? acct.mainnetAddress : acct.address;
  if (method === 'ton:balance') {
    const info = await ZyncTon.tonBalance(network, address);
    const raw = BigInt(info.balance || '0');
    return { chainId: rec.chainId, address, raw: raw.toString(), balance: ZyncMC.formatUnits(raw, 9), symbol: 'TON', state: info.state, mainnet: chain.mainnet };
  }
  if (method === 'ton:signData') {
    const data = String(p.data || '');
    if (!data || data.length > 65536) throw E.invalid('signData needs data (base64 BoC, or text) of 1-65536 characters.');
    let preview = data.slice(0, 500);
    try { const cells = ZyncTon.TonCell.fromBoc(ZyncTon._test.b64dec(data)); preview = 'BoC cell, hash ' + hexOf(await cells[0].hash()); } catch (e) {}
    const approved = await requestApproval({ kind: 'sign', mc: true, origin, method, chainId: rec.chainId, chainName: chain.name, isMainnet: chain.mainnet, address, detail: 'Sign TON data on ' + chain.name + ' as ' + address + ':\n' + preview + (chain.mainnet ? '\nMAINNET — REAL VALUE.' : '') });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the signature request.');
    await touch();
    const r = await ZyncTon.tonSignData({ data, sign: acct.sign, address });
    return { address, signature: b64u8(r.signature), hash: hexOf(r.hash) };
  }
  if (method === 'ton:sendTransaction') {
    const msgs = p.messages;
    if (!Array.isArray(msgs) || !msgs.length || msgs.length > 4) throw E.invalid('sendTransaction needs 1-4 messages.');
    const validUntil = Number(p.validUntil);
    if (!Number.isSafeInteger(validUntil) || validUntil <= Math.floor(Date.now() / 1000) || validUntil > Math.floor(Date.now() / 1000) + 3600) throw E.invalid('validUntil must be a unix timestamp within the next hour.');
    let total = 0n;
    const parsed = msgs.map((m, i) => {
      if (!m || typeof m !== 'object') throw E.invalid('Message ' + i + ' must be an object.');
      try { ZyncTon.parseTonAddress(String(m.address || '')); } catch (e) { throw E.invalid('Message ' + i + ' has an invalid TON address.'); }
      const amount = BigInt(String(m.amount || ''));
      if (amount <= 0n) throw E.invalid('Message ' + i + ' amount must be a positive nanotons string.');
      total += amount;
      return { to: String(m.address), amount: amount.toString(), payload: m.payload || null, stateInit: m.stateInit || null, sendMode: m.sendMode };
    });
    const detail = (chain.mainnet ? 'MAINNET — REAL VALUE. This spends real funds.\n' : 'Testnet transfer.\n') + 'Chain: ' + chain.name + '\nFrom: ' + address + '\n' + parsed.map((m, i) => 'Message ' + (i + 1) + ': ' + m.amount + ' nanotons (' + ZyncMC.formatUnits(BigInt(m.amount), 9) + ' TON) to ' + m.to + (m.payload ? ' + payload' : '')).join('\n') + '\nTotal: ' + total.toString() + ' nanotons (' + ZyncMC.formatUnits(total, 9) + ' TON)\nValid until: ' + new Date(validUntil * 1000).toISOString();
    const approved = await requestApproval({ kind: 'send', mc: true, origin, method, chainId: rec.chainId, chainName: chain.name, isMainnet: chain.mainnet, address, detail });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the transaction.');
    await touch();
    const res = await tonTransfer(rec.chainId, payload, index, parsed, validUntil);
    return { ...res, chainId: rec.chainId };
  }
  throw E.unsupported('Unsupported TON method: ' + method);
}

// ---- v1.0.0 non-EVM dApp bridge: Sui, Aptos, TRON, NEAR, Bitcoin (+ Solana network state) ----
// Per-origin, per-family grant + chosen network (testnet/devnet default; mainnet is flagged
// REAL VALUE in every approval). Connect, network switch, message signing and native sends are
// each approval-gated; nothing here signs or spends without its own window. Any network change
// (even to a testnet) needs approval. v1.0.2: Sui/Aptos transaction (BCS) signing, Bitcoin BIP-322
// message signing and NEAR NEP-413 are implemented (approval-gated). v1.0.9: Sui/Aptos send,
// Bitcoin PSBT, TRON transaction signing + contract calls, and Sui/Aptos dApp-built
// execute/submit are implemented (approval-gated) — nothing here is sign-only any more.
const MC_KEY = 'dwif_mc_origin';
const MC_FAMILIES = ['solana', 'sui', 'aptos', 'tron', 'near', 'bitcoin', 'cosmos', 'injective', 'substrate'];
const MC_DEFAULT = { solana: 'solana-devnet', sui: 'sui-testnet', aptos: 'aptos-testnet', tron: 'tron-nile', near: 'near-testnet', bitcoin: 'bitcoin-testnet', cosmos: 'cosmos-theta-testnet-001', injective: 'cosmos-in888', substrate: 'substrate-westend' };
// v1.0.4 unified registry: existing families + Cosmos/Injective (cosmos-<chainId>) + Substrate.
const ALL_MC = { ...ZyncMC.CHAINS, ...ZyncSubstrate.CHAINS };
for (const [cid, c] of Object.entries(ZyncCosmos.CHAINS)) ALL_MC['cosmos-' + cid] = { ...c, cosmosChainId: cid };
function cosmosChainOf(chain) { return ZyncCosmos.chainInfo(chain.cosmosChainId || chain.chainId); }
function mcResolve(family, name) {
  let n = String(name || '').trim().replace(/^[a-z]+:/, '');
  if (family === 'cosmos' || family === 'injective') {
    const info = ZyncCosmos.chainInfo(n) || ZyncCosmos.chainInfo(n.toLowerCase());
    return info && info.family === family ? 'cosmos-' + info.chainId : null;
  }
  n = n.toLowerCase();
  if (n === 'livenet' || n === 'mainnet-beta') n = 'mainnet';
  if (family === 'tron' && n === 'testnet') n = 'nile';
  const id = family + '-' + n;
  const c = ALL_MC[id];
  return c && c.family === family ? id : null;
}
async function mcState() { const o = await LOCAL.get(MC_KEY); return o[MC_KEY] || {}; }
async function mcPut(origin, fam, rec) {
  const st = await mcState(); st[origin] = st[origin] || {};
  if (rec) st[origin][fam] = rec; else delete st[origin][fam];
  if (!Object.keys(st[origin]).length) delete st[origin];
  await LOCAL.set({ [MC_KEY]: st });
}
async function mcAcct(fam, chain) {
  const payload = await loadPayload();
  const { dwif_account_index } = await LOCAL.get('dwif_account_index');
  const index = dwif_account_index || 0;
  let acct;
  if (fam === 'cosmos' || fam === 'injective') acct = ZyncCosmos.derive(payload, cosmosChainOf(chain), index, ethers);
  else if (fam === 'substrate') acct = await ZyncSubstrate.derive(payload, index, ethers, chain.ss58);
  else acct = await ZyncMC.deriveFamily(payload, fam, index, ethers, chain.mainnet);
  return { acct, payload, index };
}
const hexOf = (u) => [...u].map((x) => x.toString(16).padStart(2, '0')).join('');
const unb64u8 = (s) => Uint8Array.from(atob(String(s)), (c) => c.charCodeAt(0));
const b64u8 = (u) => btoa(String.fromCharCode(...u));
async function handleFamily(origin, method, params) {
  const m = /^mc:([a-z]+):([A-Za-z]+)$/.exec(method);
  if (!m || !MC_FAMILIES.includes(m[1])) throw E.unsupported('Unsupported method: ' + method);
  const fam = m[1], op = m[2];
  let p = Array.isArray(params) ? params[0] : params; if (p === undefined || p === null) p = {};
  if (typeof p !== 'object') throw E.invalid('Params must be an object.');
  if (!origin || origin === 'unknown') throw E.unauthorized();
  await idleCheck();
  const rec = ((await mcState())[origin] || {})[fam] || null;
  const curId = (rec && rec.chainId) || MC_DEFAULT[fam];
  const cur = ALL_MC[curId];
  const info = (c, id) => ({ chainId: id, network: id.slice(fam.length + 1), name: c.name, mainnet: c.mainnet });
  if (op === 'network') return info(cur, curId);
  if (op === 'accounts') {
    if (!rec) return [];
    await requireWallet();
    const { acct } = await mcAcct(fam, cur);
    return [{ address: acct.address, publicKey: b64u8(acct.pub || acct.pubCompressed), ...info(cur, curId) }];
  }
  if (op === 'disconnect') { await mcPut(origin, fam, null); return {}; }
  if (op === 'connect') {
    const wanted = p.network ? mcResolve(fam, p.network) : null;
    if (p.network && !wanted) throw E.invalid('Unknown ' + fam + ' network: ' + String(p.network).slice(0, 40));
    const id = wanted || curId, chain = ALL_MC[id];
    const { acct } = await mcAcct(fam, chain);
    if (!rec || id !== curId) {
      const approved = await requestApproval({ kind: 'connect', mc: true, origin, method, chainId: id, chainName: chain.name, isMainnet: chain.mainnet, address: acct.address,
        detail: 'This site wants to connect your ' + fam + ' address (' + acct.address + ') on ' + chain.name + (chain.mainnet ? ' — MAINNET, REAL VALUE.' : ' (' + (id.endsWith('devnet') ? 'devnet' : 'testnet') + ').') + ' It stays connected until you revoke it in the popup.' });
      await logBridge(origin, method, approved ? 'approved' : 'rejected');
      if (!approved) throw E.rejected('User rejected the ' + fam + ' connection.');
      await touch();
    }
    await mcPut(origin, fam, { granted: (rec && rec.granted) || new Date().toISOString(), chainId: id });
    return { address: acct.address, publicKey: b64u8(acct.pub || acct.pubCompressed), ...info(chain, id) };
  }
  if (!rec) throw E.unauthorized();
  if (op === 'switchNetwork') {
    const id = mcResolve(fam, p.network);
    if (!id) throw E.invalid('Unknown ' + fam + ' network: ' + String(p.network || '').slice(0, 40));
    const chain = ALL_MC[id];
    const { acct } = await mcAcct(fam, chain);
    if (id === curId) return { address: acct.address, publicKey: b64u8(acct.pub || acct.pubCompressed), ...info(chain, id) };
    const approved = await requestApproval({ kind: 'switch_chain', mc: true, origin, method, chainId: id, chainName: chain.name, isMainnet: chain.mainnet, address: acct.address,
      detail: 'This site wants to switch your ' + fam + ' network from ' + cur.name + ' to ' + chain.name + (chain.mainnet ? ' — MAINNET, REAL VALUE.' : '.') });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the network switch.');
    await touch();
    await mcPut(origin, fam, { ...rec, chainId: id });
    return { address: acct.address, publicKey: b64u8(acct.pub || acct.pubCompressed), ...info(chain, id) };
  }
  if (op === 'signMessage') {
    if (!cur.sign) throw E.unsupported(cur.name + ' message signing is not implemented.');
    let text;
    if (p.encoding === 'base64') {
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(String(p.message || '')), (c) => c.charCodeAt(0))); } catch (e) { throw E.invalid('Binary messages are not supported; send valid UTF-8 text.'); }
    } else text = String(p.message === undefined ? '' : p.message);
    if (!text || text.length > 4000) throw E.invalid('Message must be 1-4000 characters.');
    const { acct, payload, index } = await mcAcct(fam, cur);
    let toSign = text, full = null;
    if (fam === 'aptos') {
      const nonce = String(p.nonce === undefined ? '' : p.nonce).slice(0, 100);
      full = 'APTOS\n' + (p.address ? 'address: ' + acct.address + '\n' : '') + (p.application ? 'application: ' + origin + '\n' : '') + 'message: ' + text + '\nnonce: ' + nonce;
      toSign = full;
    }
    if (fam === 'near' && p.recipient) {
      // v1.0.2: NEP-413 — the standards-compliant NEAR message path, alongside the
      // legacy raw-ed25519 signMessage below (kept: used when no recipient is supplied).
      const approved413 = await requestApproval({ kind: 'sign', mc: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address,
        detail: 'Sign a NEAR NEP-413 message on ' + cur.name + ':\nMessage: ' + text + '\nRecipient: ' + String(p.recipient).slice(0, 200) + (p.callbackUrl ? '\nCallback URL: ' + String(p.callbackUrl).slice(0, 200) : '') + '\nNonce: ' + (p.nonce ? String(p.nonce).slice(0, 100) : '(generated by the wallet)') });
      await logBridge(origin, method, approved413 ? 'approved' : 'rejected');
      if (!approved413) throw E.rejected('User rejected the signature request.');
      await touch();
      const r413 = await ZyncMC.signNep413(curId, payload, index, { message: text, recipient: String(p.recipient), nonce: p.nonce === undefined ? undefined : p.nonce, callbackUrl: p.callbackUrl }, ethers);
      return { address: r413.address, signature: r413.signature, publicKey: r413.publicKey, nonce: r413.nonce, message: text, recipient: r413.recipient, callbackUrl: r413.callbackUrl, chainId: curId, nep413: true };
    }
    if (fam === 'cosmos' || fam === 'injective') {
      const approvedC = await requestApproval({ kind: 'sign', mc: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address, detail: (cur.mainnet ? 'MAINNET — REAL VALUE. ' : '') + 'Sign an ADR-036 message on ' + cur.name + ' as ' + acct.address + ':\n' + text.slice(0, 2000) });
      await logBridge(origin, method, approvedC ? 'approved' : 'rejected');
      if (!approvedC) throw E.rejected('User rejected the signature request.');
      await touch();
      const sig = await ZyncCosmos.signArbitrary(cosmosChainOf(cur), acct, acct.address, new TextEncoder().encode(text), ethers);
      return { address: acct.address, signature: sig.signature, pub_key: sig.pub_key, message: text, chainId: curId };
    }
    if (fam === 'substrate') {
      const approvedS = await requestApproval({ kind: 'sign', mc: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address, detail: (cur.mainnet ? 'MAINNET — REAL VALUE. ' : '') + 'Sign a Substrate (sr25519) message on ' + cur.name + ' as ' + acct.address + ' (wrapped in <Bytes>…</Bytes> per polkadot.js):\n' + text.slice(0, 2000) });
      await logBridge(origin, method, approvedS ? 'approved' : 'rejected');
      if (!approvedS) throw E.rejected('User rejected the signature request.');
      await touch();
      const sig = await ZyncSubstrate.signRaw(acct._kp, new TextEncoder().encode(text));
      return { address: acct.address, signature: '0x' + hexOf(sig), message: text, chainId: curId };
    }
    const approved = await requestApproval({ kind: 'sign', mc: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address, detail: 'Sign this ' + fam + ' message on ' + cur.name + ':\n' + toSign.slice(0, 2000) });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the signature request.');
    await touch();
    const r = await ZyncMC.signMessage(curId, payload, index, toSign, ethers);
    return { address: r.address, signature: r.signature, message: text, fullMessage: full, chainId: curId };
  }
  if (op === 'balance') { // read-only, grant-gated, no approval window (v1.0.2; used by compat-shaped getBalance)
    const { acct } = await mcAcct(fam, cur);
    if (fam === 'cosmos' || fam === 'injective') return ZyncCosmos.balance(cosmosChainOf(cur), acct.address);
    if (fam === 'substrate') return ZyncSubstrate.balance(cur.network, acct.pub);
    return ZyncMC.balance(curId, acct.address);
  }
  if (op === 'signTransaction') { // v1.0.2: Sui + Aptos transaction signing (signing only, never broadcast)
    if (fam === 'tron') { // v1.0.9: TRON transaction-object signing (signing only, never broadcast)
      const tx = p.transaction;
      if (!tx || typeof tx !== 'object') throw E.invalid('TRON signTransaction needs a transaction object.');
      const { acct, payload, index } = await mcAcct(fam, cur);
      const approved = await requestApproval({ kind: 'sign', mc: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address, detail: (cur.mainnet ? 'MAINNET — REAL VALUE. ' : '') + 'Sign a TRON transaction on ' + cur.name + '.\nTxID: ' + String(tx.txID || '').slice(0, 80) + '\nFrom: ' + acct.address + '\nThis signs the transaction only — it is NOT broadcast. Only approve if you recognise this transaction in the site UI.' });
      await logBridge(origin, method, approved ? 'approved' : 'rejected');
      if (!approved) throw E.rejected('User rejected the transaction signature.');
      await touch();
      const r = await ZyncMC.signTronTransaction(curId, payload, index, tx, ethers);
      return { ...r, chainId: curId };
    }
    if (fam !== 'sui' && fam !== 'aptos') throw E.unsupported(fam + ' transaction signing is not implemented.');
    const raw = p.transactionBlockBytes !== undefined ? p.transactionBlockBytes : (p.transaction !== undefined ? p.transaction : p.rawTransaction);
    let bytes;
    if (raw instanceof Uint8Array) bytes = raw;
    else if (typeof raw === 'string' && raw.startsWith('0x')) {
      if (!/^0x[0-9a-fA-F]*$/.test(raw) || raw.length % 2 !== 0) throw E.invalid('Transaction bytes must be hex (0x…) or base64.');
      bytes = new Uint8Array(raw.slice(2).match(/../g).map((h) => parseInt(h, 16)));
    } else if (typeof raw === 'string') {
      try { bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)); } catch (e) { throw E.invalid('Transaction bytes must be hex (0x…) or base64.'); }
    } else throw E.invalid('Transaction bytes required (base64 or 0x hex).');
    if (!bytes.length || bytes.length > 65536) throw E.invalid('Transaction bytes must be 1-65536 bytes.');
    const { acct, payload, index } = await mcAcct(fam, cur);
    const hash = ethers.sha256(bytes);
    let detailExtra = '';
    if (fam === 'aptos') {
      if (bytes.length < 40) throw E.invalid('Aptos transaction bytes too short to verify sender.');
      const sender = '0x' + [...bytes.slice(0, 32)].map((x) => x.toString(16).padStart(2, '0')).join('');
      if (!sameAddress(sender, acct.address)) throw E.unauthorized('Aptos transaction sender (' + sender + ') does not match your account (' + acct.address + '). Refusing to sign.');
      const seq = new DataView(bytes.buffer, bytes.byteOffset + 32, 8).getBigUint64(0, true);
      detailExtra = 'Sender (verified = your account): ' + sender + '\nSequence number: ' + seq + '\n';
    }
    if (fam === 'sui') {
      // Sui TransactionData BCS sender is not trivially at a fixed offset; require explicit
      // sender param when supplied and warn blind-signing otherwise (v1.0.3 hardening).
      const claimed = p.sender || p.address;
      if (claimed && !sameAddress(String(claimed), acct.address)) throw E.unauthorized('Sui transaction sender does not match your account. Refusing to sign.');
      detailExtra = 'WARNING: blind signing — Sui transaction contents cannot be fully decoded by this wallet' + (claimed ? '; sender param verified = your account' : '; no sender supplied to verify') + '.\n';
    }
    const approved = await requestApproval({ kind: 'sign', mc: true, blind: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address,
      detail: (cur.mainnet ? 'MAINNET — REAL VALUE. ' : '') + 'BLIND SIGN — WARNING: blind transaction signing. Sign a ' + fam + ' transaction on ' + cur.name + '.\n' + detailExtra + 'Transaction bytes: ' + bytes.length + ' bytes, SHA-256: ' + hash + '\nFrom: ' + acct.address + '\nThis signs the transaction only — it is NOT broadcast or executed. Only approve if you recognise this transaction in the site UI.' });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the transaction signature.');
    await touch();
    if (fam === 'sui') return ZyncMC.signSuiTransaction(curId, payload, index, bytes, ethers);
    return ZyncMC.signAptosTransaction(curId, payload, index, bytes, ethers);
  }
  if (op === 'sendNative') {
    if (!cur.send) throw E.unsupported(cur.name + ' send is not implemented yet.');
    const amount = String(p.amount === undefined ? '' : p.amount);
    const units = ZyncMC.parseUnits(amount, cur.decimals);
    const to = (fam === 'cosmos' || fam === 'injective') ? ZyncCosmos.validateRecipient(cosmosChainOf(cur), p.to) : await ZyncMC.validateRecipient(curId, p.to);
    const { acct, payload, index } = await mcAcct(fam, cur);
    const approved = await requestApproval({ kind: 'send', mc: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address,
      detail: (cur.mainnet ? 'MAINNET — REAL VALUE. This spends real funds.\n' : 'Testnet/devnet transfer.\n') + 'Chain: ' + cur.name + '\nFrom: ' + acct.address + '\nTo: ' + to + '\nAmount: ' + amount + ' ' + cur.symbol + ' (' + units.toString() + ' base units)' });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the transfer.');
    await touch();
    const res = (fam === 'cosmos' || fam === 'injective')
      ? await ZyncCosmos.sendNative(cosmosChainOf(cur), acct, to, units, ethers)
      : await ZyncMC.send(curId, payload, index, to, amount, ethers);
    return { ...res, chainId: curId };
  }
  // ---- v1.0.9: Bitcoin PSBT, TRON contract calls, Sui/Aptos execute/submit ----
  function psbtBytes(p) {
    const raw = p.transactionBlockBytes !== undefined ? p.transactionBlockBytes : (p.transaction !== undefined ? p.transaction : p.rawTransaction);
    if (raw instanceof Uint8Array) return raw;
    if (typeof raw === 'string' && raw.startsWith('0x')) {
      if (!/^0x[0-9a-fA-F]*$/.test(raw) || raw.length % 2 !== 0) throw E.invalid('Transaction bytes must be hex (0x…) or base64.');
      return new Uint8Array(raw.slice(2).match(/../g).map((h) => parseInt(h, 16)));
    }
    if (typeof raw === 'string') {
      try { return Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)); } catch (e) { throw E.invalid('Transaction bytes must be hex (0x…) or base64.'); }
    }
    throw E.invalid('Transaction bytes required (base64 or 0x hex).');
  }
  if (op === 'createPsbt') { // Bitcoin PSBT construction (unsigned — no signing, no broadcast)
    if (fam !== 'bitcoin') throw E.unsupported('createPsbt is only for Bitcoin.');
    const { acct, payload, index } = await mcAcct(fam, cur);
    const r = await ZyncMC.createPsbt(curId, payload, index, p.to, String(p.amount === undefined ? '' : p.amount), ethers);
    return { ...r, chainId: curId };
  }
  if (op === 'signPsbt') { // Bitcoin PSBT signing (signing only, never broadcast)
    if (fam !== 'bitcoin') throw E.unsupported('signPsbt is only for Bitcoin.');
    if (typeof p.psbt !== 'string' || !p.psbt.length) throw E.invalid('signPsbt needs a base64 PSBT.');
    const { acct, payload, index } = await mcAcct(fam, cur);
    const parsed = ZyncMC._test.parsePsbt(p.psbt);
    const ourScript = '0014' + hexOf(acct.hash160);
    let ours = 0;
    for (let i = 0; i < parsed.tx.inputs.length; i++) {
      const w = parsed.inputs[i].find(([k]) => k.length === 1 && k[0] === 0x01); // witness_utxo
      if (!w) continue;
      const v = w[1]; // value u64 + varint scriptLen + scriptPubKey
      let scriptOff = 8;
      const first = v[scriptOff];
      if (first < 0xfd) scriptOff += 1;
      else if (first === 0xfd) scriptOff += 3;
      else if (first === 0xfe) scriptOff += 5;
      else scriptOff += 9;
      if (hexOf(v.slice(scriptOff, scriptOff + 22)) === ourScript) ours++;
    }
    const approved = await requestApproval({ kind: 'sign', mc: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address, detail: (cur.mainnet ? 'MAINNET — REAL VALUE. ' : '') + 'Sign a Bitcoin PSBT on ' + cur.name + '.\nInputs: ' + parsed.tx.inputs.length + ' total, ' + ours + ' pay your P2WPKH address (' + acct.address + '). Only your inputs are signed; the PSBT is NOT broadcast.\nOnly approve if you recognise this PSBT in the site UI.' });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the PSBT signature.');
    await touch();
    const r = await ZyncMC.signPsbt(curId, payload, index, p.psbt, ethers);
    return { ...r, chainId: curId };
  }
  if (op === 'pushPsbt') { // Bitcoin PSBT sign + finalise + broadcast
    if (fam !== 'bitcoin') throw E.unsupported('pushPsbt is only for Bitcoin.');
    if (typeof p.psbt !== 'string' || !p.psbt.length) throw E.invalid('pushPsbt needs a base64 PSBT.');
    const { acct, payload, index } = await mcAcct(fam, cur);
    const approved = await requestApproval({ kind: 'send', mc: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address, detail: (cur.mainnet ? 'MAINNET — REAL VALUE. This broadcasts a real Bitcoin transaction.\n' : 'Testnet Bitcoin transaction.\n') + 'Chain: ' + cur.name + '\nFrom: ' + acct.address + '\nThe PSBT is signed, finalised and broadcast. Only approve if you recognise this PSBT in the site UI.' });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the PSBT broadcast.');
    await touch();
    const r = await ZyncMC.pushPsbt(curId, payload, index, p.psbt, ethers);
    return { ...r, chainId: curId };
  }
  if (op === 'contractCall' || op === 'contractCallRead') { // TRON smart-contract calls
    if (fam !== 'tron') throw E.unsupported('Contract calls are only for TRON.');
    if (!p.contractAddress || !p.abi || !p.functionName) throw E.invalid('contractCall needs contractAddress, abi and functionName.');
    const { acct, payload, index } = await mcAcct(fam, cur);
    const readOnly = op === 'contractCallRead';
    if (!readOnly) {
      const approved = await requestApproval({ kind: 'send', mc: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address, detail: (cur.mainnet ? 'MAINNET — REAL VALUE. This sends a real TRON contract transaction.\n' : 'Testnet TRON contract call.\n') + 'Chain: ' + cur.name + '\nContract: ' + String(p.contractAddress).slice(0, 64) + '\nFunction: ' + String(p.functionName).slice(0, 64) + '(' + (Array.isArray(p.args) ? p.args.map((a) => String(a).slice(0, 40)).join(', ') : '') + ')\nFee limit: ' + (p.feeLimit !== undefined ? p.feeLimit : 100000000) + ' sun' + (p.callValue ? '\nCall value: ' + p.callValue + ' sun' : '') + '\nFrom: ' + acct.address });
      await logBridge(origin, method, approved ? 'approved' : 'rejected');
      if (!approved) throw E.rejected('User rejected the contract call.');
      await touch();
    }
    const r = await ZyncMC.triggerTronContract(curId, payload, index, p, ethers, readOnly);
    return { ...r, chainId: curId };
  }
  if (op === 'broadcastTransaction') { // TRON: broadcast an already-signed transaction object
    if (fam !== 'tron') throw E.unsupported('broadcastTransaction is only for TRON.');
    const tx = p.signedTransaction || p.transaction;
    if (!tx || typeof tx !== 'object' || !tx.txID) throw E.invalid('broadcastTransaction needs a signed transaction object with txID.');
    const { acct } = await mcAcct(fam, cur);
    const approved = await requestApproval({ kind: 'send', mc: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address, detail: (cur.mainnet ? 'MAINNET — REAL VALUE. This broadcasts a real TRON transaction.\n' : 'Testnet TRON broadcast.\n') + 'TxID: ' + String(tx.txID).slice(0, 80) + '\nFrom: ' + acct.address });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the broadcast.');
    await touch();
    const r = await ZyncMC.broadcastTronTransaction(curId, tx);
    return { ...r, chainId: curId };
  }
  if (op === 'executeTransaction') { // Sui: sign a dApp-built PTB AND execute it
    if (fam !== 'sui') throw E.unsupported('executeTransaction is only for Sui.');
    const bytes = psbtBytes(p);
    if (!bytes.length || bytes.length > 65536) throw E.invalid('Transaction bytes must be 1-65536 bytes.');
    const { acct, payload, index } = await mcAcct(fam, cur);
    const approved = await requestApproval({ kind: 'send', mc: true, blind: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address, detail: (cur.mainnet ? 'MAINNET — REAL VALUE. This executes a real Sui transaction. ' : '') + 'BLIND SIGN — WARNING: blind transaction signing — the wallet executes the exact bytes the site supplied.\nTransaction bytes: ' + bytes.length + ' bytes, SHA-256: ' + ethers.sha256(bytes) + '\nFrom: ' + acct.address + '\nOnly approve if you recognise this transaction in the site UI.' });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the transaction.');
    await touch();
    const r = await ZyncMC.executeSuiTransaction(curId, payload, index, bytes, ethers);
    return { ...r, chainId: curId };
  }
  if (op === 'submitTransaction') { // Aptos: sign a dApp-built RawTransaction AND submit it
    if (fam !== 'aptos') throw E.unsupported('submitTransaction is only for Aptos.');
    const bytes = psbtBytes(p);
    if (!bytes.length || bytes.length > 65536) throw E.invalid('Transaction bytes must be 1-65536 bytes.');
    const { acct, payload, index } = await mcAcct(fam, cur);
    const sender = '0x' + hexOf(bytes.slice(0, 32));
    if (sender.toLowerCase() !== acct.address.toLowerCase()) throw E.unauthorized('Aptos transaction sender (' + sender + ') does not match your account (' + acct.address + '). Refusing to sign.');
    const approved = await requestApproval({ kind: 'send', mc: true, origin, method, chainId: curId, chainName: cur.name, isMainnet: cur.mainnet, address: acct.address, detail: (cur.mainnet ? 'MAINNET — REAL VALUE. This submits a real Aptos transaction. ' : '') + 'Submit an Aptos transaction on ' + cur.name + '.\nSender (verified = your account): ' + sender + '\nTransaction bytes: ' + bytes.length + ' bytes, SHA-256: ' + ethers.sha256(bytes) + '\nOnly approve if you recognise this transaction in the site UI.' });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the transaction.');
    await touch();
    const r = await ZyncMC.submitAptosTransaction(curId, payload, index, bytes, ethers);
    return { ...r, chainId: curId };
  }
  throw E.unsupported('Unsupported method: ' + method);
}

// ---- v1.0.4: Keplr-compatible Cosmos/Injective + polkadot.js Substrate -------
// Grants are per-origin (Keplr: per chainId; Substrate: per network). Every
// connect / suggest-chain / sign / broadcast opens its own approval window;
// mainnet approvals carry the REAL VALUE warning. Signer/address mismatch is
// refused before approval. Nothing signs or broadcasts silently.
const KEPLR_KEY = 'dwif_keplr_origin', COSMOS_CUSTOM_KEY = 'dwif_cosmos_custom', SUBSTRATE_KEY = 'dwif_substrate_origin';
async function keplrState() { const o = await LOCAL.get(KEPLR_KEY); return o[KEPLR_KEY] || {}; }
async function cosmosCustom() { const o = await LOCAL.get(COSMOS_CUSTOM_KEY); return o[COSMOS_CUSTOM_KEY] || {}; }
async function substrateState() { const o = await LOCAL.get(SUBSTRATE_KEY); return o[SUBSTRATE_KEY] || {}; }
async function cosmosAcct(chain) {
  const payload = await loadPayload();
  const { dwif_account_index } = await LOCAL.get('dwif_account_index');
  return { acct: ZyncCosmos.derive(payload, chain, dwif_account_index || 0, ethers), payload, index: dwif_account_index || 0 };
}
async function requireKeplrGrant(origin, chainId) {
  const rec = (await keplrState())[origin];
  if (!rec || !(rec.chains || []).includes(chainId)) throw E.unauthorized('Not connected to ' + chainId + '. Call enable() first.');
}
async function handleKeplr(origin, method, params) {
  if (!origin || origin === 'unknown') throw E.unauthorized();
  await idleCheck();
  const custom = await cosmosCustom();
  const resolve = (cid) => ZyncCosmos.chainInfo(String(cid || ''), custom);
  if (method === 'keplr:getChainInfosWithoutEndpoints') {
    const all = Object.keys(ZyncCosmos.CHAINS).concat(Object.keys(custom));
    return all.map((cid) => { const info = ZyncCosmos.keplrChainInfo(resolve(cid)); delete info.rpc; delete info.rest; return info; });
  }
  if (method === 'keplr:enable') {
    const ids = (Array.isArray(params[0]) ? params[0] : [params[0]]).map(String);
    if (!ids.length || ids.length > 20) throw E.invalid('enable(chainIds) needs 1-20 chain ids.');
    const chains = ids.map((id) => { const c = resolve(id); if (!c) throw E.invalid('Unknown Cosmos chain: ' + id.slice(0, 64) + '. Suggest it with experimentalSuggestChain first.'); return c; });
    const st = await keplrState(); const rec = st[origin] || { chains: [] };
    const fresh = chains.filter((c) => !rec.chains.includes(c.chainId));
    if (fresh.length) {
      const { acct } = await cosmosAcct(fresh[0]);
      const detail = 'This site wants to connect your Cosmos/Injective account:\n' + fresh.map((c) => '• ' + c.name + ' (' + c.chainId + ')' + (c.mainnet ? ' — MAINNET, REAL VALUE' : ' — testnet')).join('\n') + '\nAddress (first chain): ' + acct.address + '\nIt stays connected until you revoke it in the popup. Every signature still asks first.';
      const approved = await requestApproval({ kind: 'connect', mc: true, origin, method, chainId: fresh[0].chainId, chainName: fresh.map((c) => c.name).join(', '), isMainnet: fresh.some((c) => c.mainnet), address: acct.address, detail });
      await logBridge(origin, method, approved ? 'approved' : 'rejected');
      if (!approved) throw E.rejected('User rejected the Keplr connection.');
      await touch();
      rec.chains = [...new Set(rec.chains.concat(chains.map((c) => c.chainId)))];
      st[origin] = rec; await LOCAL.set({ [KEPLR_KEY]: st });
    } else await requireWallet();
    return {};
  }
  if (method === 'keplr:disable') {
    const st = await keplrState(); const rec = st[origin];
    if (rec) {
      const ids = params[0] ? (Array.isArray(params[0]) ? params[0] : [params[0]]).map(String) : null;
      rec.chains = ids ? rec.chains.filter((c) => !ids.includes(c)) : [];
      if (rec.chains.length) st[origin] = rec; else delete st[origin];
      await LOCAL.set({ [KEPLR_KEY]: st });
    }
    return {};
  }
  if (method === 'keplr:experimentalSuggestChain') {
    const info = params[0];
    let parsed;
    try { parsed = ZyncCosmos.parseSuggestChain(info); } catch (e) { throw E.invalid(e.message); }
    const chainId = String(info.chainId);
    if (ZyncCosmos.CHAINS[chainId]) return {}; // built-in: nothing to suggest, never overwritten
    if (custom[chainId]) return {};
    const detail = 'This site wants to add a Cosmos chain:\nChain: ' + parsed.name + ' (' + chainId + ')' + (parsed.mainnet ? ' — treated as MAINNET, REAL VALUE' : ' — testnet pattern') + '\nREST: ' + parsed.rest + '\nRPC: ' + (parsed.rpc || '(none)') + '\nBech32 prefix: ' + parsed.bech32 + ' · coin type ' + parsed.coinType + ' · denom ' + parsed.denom + ' (' + parsed.decimals + ' decimals)' + (parsed.ethKey ? '\nEth-style key derivation (Injective-type).' : '') + '\nOnly approve if you trust this site and these endpoints.';
    const approved = await requestApproval({ kind: 'add_chain', mc: true, origin, method, chainId, chainName: parsed.name, isMainnet: parsed.mainnet, detail });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the suggested chain.');
    await touch();
    custom[chainId] = { ...parsed, origin };
    await LOCAL.set({ [COSMOS_CUSTOM_KEY]: custom });
    return {};
  }
  // All remaining Keplr methods need a grant for the chain.
  const chain = resolve(params[0]);
  if (!chain) throw E.invalid('Unknown Cosmos chain: ' + String(params[0] || '').slice(0, 64));
  await requireKeplrGrant(origin, chain.chainId);
  const { acct } = await cosmosAcct(chain);
  if (method === 'keplr:getKey') {
    return { name: 'zync Wallet', algo: acct.algo, pubKey: b64u8(acct.pubCompressed), address: b64u8(acct.addressBytes), bech32Address: acct.address, ethereumHexAddress: chain.ethKey ? '0x' + hexOf(acct.addressBytes) : undefined, isNanoLedger: false, isKeystone: false };
  }
  const signer = String(params[1] || '');
  if (signer && signer !== acct.address) throw E.unauthorized('Signer (' + signer.slice(0, 64) + ') does not match your account (' + acct.address + '). Refusing.');
  if (method === 'keplr:signAmino') {
    const signDoc = params[2];
    if (!signDoc || typeof signDoc !== 'object') throw E.invalid('signAmino needs a signDoc.');
    if (signDoc.chain_id && signDoc.chain_id !== chain.chainId) throw E.invalid('signDoc chain_id (' + signDoc.chain_id + ') does not match ' + chain.chainId + '.');
    const msgs = Array.isArray(signDoc.msgs) ? signDoc.msgs : [];
    const detail = (chain.mainnet ? 'MAINNET — REAL VALUE. ' : '') + 'Sign an amino transaction on ' + chain.name + ' (' + chain.chainId + ') as ' + acct.address + '.\nMessages: ' + msgs.map((m) => m.type || '?').join(', ') + '\nFee: ' + JSON.stringify(signDoc.fee || {}) + '\nMemo: ' + String(signDoc.memo || '').slice(0, 200) + '\nAccount/sequence: ' + (signDoc.account_number || '?') + '/' + (signDoc.sequence || '?') + '\nWARNING: message contents beyond type/fee are not decoded — only approve if you recognise this transaction in the site UI.';
    const approved = await requestApproval({ kind: 'sign', mc: true, origin, method, chainId: chain.chainId, chainName: chain.name, isMainnet: chain.mainnet, address: acct.address, detail });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the signature request.');
    await touch();
    return ZyncCosmos.signAmino(chain, acct, signDoc, ethers);
  }
  if (method === 'keplr:signDirect') {
    const doc = params[2] || {};
    const bodyBytes = typeof doc.bodyBytes === 'string' ? unb64u8(doc.bodyBytes) : new Uint8Array(doc.bodyBytes || []);
    const authInfoBytes = typeof doc.authInfoBytes === 'string' ? unb64u8(doc.authInfoBytes) : new Uint8Array(doc.authInfoBytes || []);
    if (!bodyBytes.length || bodyBytes.length > 262144 || authInfoBytes.length > 262144) throw E.invalid('signDirect body/authInfo bytes must be 1-262144 bytes.');
    const detail = (chain.mainnet ? 'MAINNET — REAL VALUE. ' : '') + 'WARNING: blind protobuf signing. Sign a direct transaction on ' + chain.name + ' (' + chain.chainId + ') as ' + acct.address + '.\nBody: ' + bodyBytes.length + ' bytes, SHA-256 ' + ethers.sha256(bodyBytes) + '\nAuthInfo: ' + authInfoBytes.length + ' bytes, SHA-256 ' + ethers.sha256(authInfoBytes) + '\nAccount number: ' + String(doc.accountNumber || '0') + '\nOnly approve if you recognise this transaction in the site UI.';
    const approved = await requestApproval({ kind: 'sign', mc: true, origin, method, chainId: chain.chainId, chainName: chain.name, isMainnet: chain.mainnet, address: acct.address, detail });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the signature request.');
    await touch();
    const r = await ZyncCosmos.signDirect(chain, acct, { bodyBytes, authInfoBytes, chainId: chain.chainId, accountNumber: doc.accountNumber || '0' }, ethers);
    return { signed: { bodyBytes: b64u8(bodyBytes), authInfoBytes: b64u8(authInfoBytes), chainId: chain.chainId, accountNumber: String(doc.accountNumber || '0') }, signature: r.signature };
  }
  if (method === 'keplr:signArbitrary' || method === 'keplr:verifyArbitrary') {
    const data = typeof params[2] === 'string' ? unb64u8(params[2]) : new Uint8Array(params[2] || []);
    if (!data.length || data.length > 65536) throw E.invalid('Data must be 1-65536 bytes.');
    if (method === 'keplr:verifyArbitrary') {
      const sigObj = params[3] || {};
      const sig = unb64u8(sigObj.signature || '');
      if (sig.length !== 64 && sig.length !== 65) return false;
      const doc = { chain_id: '', account_number: '0', sequence: '0', fee: { gas: '0', amount: [] }, msgs: [{ type: 'sign/MsgSignData', value: { signer: acct.address, data: b64u8(data) } }], memo: '' };
      const bytes = ZyncCosmos._test.aminoBytes(doc);
      const digest = chain.ethKey ? ethers.keccak256(bytes) : ethers.sha256(bytes);
      for (const v of [27, 28]) {
        try {
          const pub = ethers.SigningKey.recoverPublicKey(digest, { r: '0x' + hexOf(sig.slice(0, 32)), s: '0x' + hexOf(sig.slice(32, 64)), v });
          if (ethers.SigningKey.computePublicKey(pub, true).toLowerCase() === ('0x' + hexOf(acct.pubCompressed)).toLowerCase()) return true;
        } catch (e) {}
      }
      return false;
    }
    let text = null;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch (e) {}
    const detail = (chain.mainnet ? 'MAINNET — REAL VALUE. ' : '') + 'Sign an ADR-036 message on ' + chain.name + ' as ' + acct.address + ':\n' + (text !== null ? text.slice(0, 2000) : 'WARNING: binary data (' + data.length + ' bytes), SHA-256 ' + ethers.sha256(data));
    const approved = await requestApproval({ kind: 'sign', mc: true, origin, method, chainId: chain.chainId, chainName: chain.name, isMainnet: chain.mainnet, address: acct.address, detail });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the signature request.');
    await touch();
    return ZyncCosmos.signArbitrary(chain, acct, acct.address, data, ethers);
  }
  if (method === 'keplr:sendTx') {
    const tx = typeof params[1] === 'string' ? unb64u8(params[1]) : new Uint8Array(params[1] || []);
    if (!tx.length || tx.length > 1048576) throw E.invalid('Tx bytes must be 1-1048576 bytes.');
    const mode = String(params[2] || 'sync');
    const detail = (chain.mainnet ? 'MAINNET — REAL VALUE. This broadcasts a real transaction. ' : 'Broadcast a testnet transaction. ') + 'Chain: ' + chain.name + ' (' + chain.chainId + ')\nTx: ' + tx.length + ' bytes, SHA-256 ' + ethers.sha256(tx) + '\nMode: ' + mode + '\nOnly approve if you recognise this transaction in the site UI.';
    const approved = await requestApproval({ kind: 'send', mc: true, origin, method, chainId: chain.chainId, chainName: chain.name, isMainnet: chain.mainnet, address: acct.address, detail });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the broadcast.');
    await touch();
    const modes = { sync: 'BROADCAST_MODE_SYNC', async: 'BROADCAST_MODE_ASYNC', block: 'BROADCAST_MODE_BLOCK' };
    const r = await ZyncCosmos.broadcast(chain, tx, modes[mode] || 'BROADCAST_MODE_SYNC');
    return { txhash: r.hash, hash: r.hash, code: r.code, rawLog: r.rawLog, explorerTx: r.explorerTx };
  }
  throw E.unsupported('Unsupported method: ' + method);
}
async function substrateAcct(networkId) {
  const net = ZyncSubstrate.NETWORKS[networkId];
  if (!net) throw E.invalid('Unknown Substrate network: ' + String(networkId || '').slice(0, 40));
  const payload = await loadPayload();
  const { dwif_account_index } = await LOCAL.get('dwif_account_index');
  const acct = await ZyncSubstrate.derive(payload, dwif_account_index || 0, ethers, net.ss58);
  return { acct, net, payload, index: dwif_account_index || 0 };
}
const SUBSTRATE_GENESIS = {
  polkadot: '0x91b171bb158e2d3848fa23a9f1c25182fb8e20313b2c1eb49219da7a70ce90c3',
  kusama: '0xb0a8d493285c2df73290dfb7e61f870f17b41801197a149ca93654499ea3dafe'
};
async function handleSubstrate(origin, method, params) {
  if (!origin || origin === 'unknown') throw E.unauthorized();
  await idleCheck();
  const p = (Array.isArray(params) ? params[0] : params) || {};
  const st = await substrateState(); const rec = st[origin] || null;
  if (method === 'substrate:enable') {
    const networkId = String(p.network || (rec && rec.network) || 'westend');
    const { acct, net } = await substrateAcct(networkId);
    if (!rec || rec.network !== networkId) {
      const detail = 'This site wants to connect your Substrate (sr25519) account on ' + net.name + (net.mainnet ? ' — MAINNET, REAL VALUE.' : ' (testnet).') + '\nAddress: ' + acct.address + '\nSS58 format: ' + net.ss58 + '\nIt stays connected until you revoke it in the popup. Every signature still asks first.';
      const approved = await requestApproval({ kind: 'connect', mc: true, origin, method, chainId: 'substrate-' + networkId, chainName: net.name, isMainnet: net.mainnet, address: acct.address, detail });
      await logBridge(origin, method, approved ? 'approved' : 'rejected');
      if (!approved) throw E.rejected('User rejected the Substrate connection.');
      await touch();
      st[origin] = { granted: (rec && rec.granted) || new Date().toISOString(), network: networkId };
      await LOCAL.set({ [SUBSTRATE_KEY]: st });
    }
    return { accounts: [{ address: acct.address, genesisHash: SUBSTRATE_GENESIS[networkId] || null, name: 'zync Wallet', type: 'sr25519' }], network: networkId, mainnet: net.mainnet };
  }
  if (!rec) throw E.unauthorized('Not connected. Call enable() first.');
  const networkId = String(p.network || rec.network || 'westend');
  const { acct, net } = await substrateAcct(networkId);
  if (method === 'substrate:accounts') {
    return [{ address: acct.address, genesisHash: SUBSTRATE_GENESIS[networkId] || null, name: 'zync Wallet', type: 'sr25519' }];
  }
  if (method === 'substrate:disconnect') { delete st[origin]; await LOCAL.set({ [SUBSTRATE_KEY]: st }); return {}; }
  if (method === 'substrate:balance') return ZyncSubstrate.balance(networkId, acct.pub);
  const checkAddress = (addr) => {
    if (!addr) return;
    let pub;
    try { pub = ZyncSubstrate.ss58Decode(String(addr)).pub; } catch (e) { throw E.invalid('Invalid SS58 address.'); }
    if (hexOf(pub) !== hexOf(acct.pub)) throw E.unauthorized('Address does not match your account. Refusing to sign.');
  };
  if (method === 'substrate:signRaw') {
    checkAddress(p.address);
    const data = typeof p.data === 'string' && p.data.startsWith('0x') ? ethers.getBytes(p.data) : new TextEncoder().encode(String(p.data || ''));
    if (!data.length || data.length > 65536) throw E.invalid('Data must be 1-65536 bytes.');
    let text = null;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch (e) {}
    const detail = (net.mainnet ? 'MAINNET — REAL VALUE. ' : '') + 'Sign a Substrate (sr25519) message on ' + net.name + ' as ' + acct.address + ' (text is wrapped in <Bytes>…</Bytes> per polkadot.js):\n' + (text !== null ? text.slice(0, 2000) : 'WARNING: binary data (' + data.length + ' bytes), SHA-256 ' + ethers.sha256(data));
    const approved = await requestApproval({ kind: 'sign', mc: true, origin, method, chainId: 'substrate-' + networkId, chainName: net.name, isMainnet: net.mainnet, address: acct.address, detail });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the signature request.');
    await touch();
    const sig = await ZyncSubstrate.signRaw(acct._kp, data);
    return { id: p.id || 0, signature: '0x01' + hexOf(sig) }; // polkadot.js signRaw returns MultiSignature-prefixed
  }
  if (method === 'substrate:signPayload') {
    const payload = p.payload || {};
    checkAddress(payload.address);
    const compact = (v) => { const x = BigInt(v || 0); if (x < 64n) return new Uint8Array([Number(x << 2n)]); if (x < 16384n) { const n = Number((x << 2n) | 1n); return new Uint8Array([n & 255, n >> 8]); } if (x < 1073741824n) { const n = Number((x << 2n) | 2n); return new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, n >> 24]); } const b = []; let y = x; while (y) { b.push(Number(y & 255n)); y >>= 8n; } return new Uint8Array([((b.length - 4) << 2) | 3, ...b]); };
    const u32 = (v) => { const n = Number(v || 0); return new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255]); };
    const hexBytes = (h) => h && typeof h === 'string' && h.startsWith('0x') ? ethers.getBytes(h) : new Uint8Array(0);
    const parts = [hexBytes(payload.method), hexBytes(payload.era), compact(payload.nonce), compact(payload.tip), u32(payload.specVersion), u32(payload.transactionVersion), hexBytes(payload.genesisHash), hexBytes(payload.blockHash)];
    const exts = Array.isArray(payload.signedExtensions) ? payload.signedExtensions : [];
    if (exts.includes('CheckMetadataHash')) {
      parts.push(new Uint8Array([payload.mode ? 1 : 0]));
      if (payload.metadataHash) parts.push(new Uint8Array([1]), hexBytes(payload.metadataHash));
      else parts.push(new Uint8Array([0]));
    }
    if (exts.includes('ChargeAssetTxPayment') || exts.includes('ChargeAssetId')) {
      if (payload.assetId) parts.push(new Uint8Array([1]), compact(payload.assetId));
      else parts.push(new Uint8Array([0]));
    }
    const bytes = parts.reduce((acc, x) => { const o = new Uint8Array(acc.length + x.length); o.set(acc); o.set(x, acc.length); return o; }, new Uint8Array(0));
    if (bytes.length < 10 || bytes.length > 1048576) throw E.invalid('Extrinsic payload size out of range.');
    const detail = (net.mainnet ? 'MAINNET — REAL VALUE. ' : '') + 'BLIND SIGN — WARNING: blind extrinsic signing (call contents are not decoded). Sign a Substrate extrinsic on ' + net.name + ' as ' + acct.address + '.\nMethod/call: ' + String(payload.method || '').slice(0, 130) + '…\nEra: ' + String(payload.era || '') + ' · nonce ' + String(payload.nonce || '0') + ' · tip ' + String(payload.tip || '0') + '\nSpec/tx version: ' + String(payload.specVersion || '?') + '/' + String(payload.transactionVersion || '?') + '\nGenesis: ' + String(payload.genesisHash || '') + '\nBlock: ' + String(payload.blockHash || '') + ' (#' + String(payload.blockNumber || '?') + ')\nSigned extensions: ' + exts.join(', ') + '\nPayload: ' + bytes.length + ' bytes' + (bytes.length > 256 ? ' (blake2b-256 hashed before signing, per Substrate rule)' : '') + ', SHA-256 ' + ethers.sha256(bytes) + '\nOnly approve if you recognise this transaction in the site UI.';
    const approved = await requestApproval({ kind: 'sign', mc: true, blind: true, origin, method, chainId: 'substrate-' + networkId, chainName: net.name, isMainnet: net.mainnet, address: acct.address, detail });
    await logBridge(origin, method, approved ? 'approved' : 'rejected');
    if (!approved) throw E.rejected('User rejected the signature request.');
    await touch();
    const sig = ZyncSubstrate.signPayloadBytes(acct._kp, bytes);
    return { id: payload.id || p.id || 0, signature: '0x01' + hexOf(sig) }; // 0x01 = sr25519 MultiSignature variant
  }
  throw E.unsupported('Unsupported method: ' + method);
}

async function handleProviderRequest(origin, method, params) {
  if (typeof method !== 'string') throw E.invalid('Method must be a string.');
  if (params === undefined || params === null) params = [];
  if (!Array.isArray(params)) params = [params];
  // v0.3.2: idle check FIRST, and no activity bump here. Passive requests (content scripts poll
  // eth_chainId / eth_accounts on every page load) must never keep the wallet unlocked.
  // Activity is recorded only for user-approved actions and wallet-UI interactions.
  await idleCheck();
  await loadCustom();
  await ensureUnlockedForRequest(origin, method); // v1.0.1 unlock-on-demand
  if (method.startsWith('ton:')) return handleTon(origin, method, params);
  if (method.startsWith('solana:')) return handleSolana(origin, method, params);
  if (method.startsWith('mc:')) return handleFamily(origin, method, params);
  if (method.startsWith('keplr:')) return handleKeplr(origin, method, params);
  if (method.startsWith('substrate:')) return handleSubstrate(origin, method, params);
  const chainId = await currentChainId();

  if (RPC_PASSTHROUGH.has(method)) return providerFor(chainId).send(method, params);

  switch (method) {
    case 'eth_accounts': {
      if (!(await hasPerm(origin))) return [];
      const w = await getWallet();
      return w ? [w.address] : [];
    }
    case 'eth_requestAccounts': {
      const w = await connectFlow(origin, method, params);
      return [w.address];
    }
    case 'wallet_getPermissions':
      return (await hasPerm(origin)) ? [{ parentCapability: 'eth_accounts', invoker: origin }] : [];
    case 'wallet_requestPermissions': {
      const w = await connectFlow(origin, method, params);
      return [{ parentCapability: 'eth_accounts', invoker: origin }];
    }
    case 'wallet_revokePermissions':
      await revokePerm(origin);
      return null;
    case 'eth_sendRawTransaction': {
      // v0.3.6: a connected site could previously relay any pre-signed tx without the user
      // ever seeing it. The raw tx is now decoded, checked, shown in an approval window,
      // and broadcast only after Approve — exactly like eth_sendTransaction.
      await requirePerm(origin);
      const w = await requireWallet();
      const raw = params[0];
      if (typeof raw !== 'string' || !ethers.isHexString(raw)) throw E.invalid('eth_sendRawTransaction needs a raw signed transaction hex string.');
      let decoded;
      try { decoded = ethers.Transaction.from(raw); } catch (e) { throw E.invalid('Raw transaction could not be decoded: ' + String((e && (e.shortMessage || e.message)) || e).slice(0, 120)); }
      if (Number(decoded.chainId) !== chainId) throw E.invalid('Raw transaction chainId (' + decoded.chainId + ') does not match the active chain (' + chainId + ').'); // ethers decodes chainId as a bigint
      if (decoded.from && !sameAddress(decoded.from, w.address)) throw E.unauthorized('Raw transaction was not signed by the connected wallet.');
      const net = netFor(chainId);
      const txView = { to: decoded.to, value: decoded.value, gasLimit: decoded.gasLimit, gasPrice: decoded.gasPrice, maxFeePerGas: decoded.maxFeePerGas, maxPriorityFeePerGas: decoded.maxPriorityFeePerGas, nonce: decoded.nonce, data: decoded.data };
      const detail = 'This is a PRE-SIGNED transaction supplied by the site — the wallet did not create it. It will be broadcast exactly as-is. Only approve if you recognise it.\n' + describeTx(txView, net, chainId, w.address, origin, ['Raw transaction hash: ' + decoded.hash]);
      const approved = await requestApproval({ kind: 'send_raw', origin, method, chainId, address: w.address, detail, raw: JSON.stringify(txView, (k, v) => typeof v === 'bigint' ? v.toString() : v) });
      await logBridge(origin, method, approved ? 'approved' : 'rejected');
      if (!approved) throw E.rejected('User rejected the raw transaction broadcast.');
      stillActive(w);
      await touch();
      return providerFor(chainId).send(method, [raw]);
    }
    case 'eth_chainId':
      return '0x' + chainId.toString(16);
    case 'net_version':
      return String(chainId);
    case 'eth_coinbase': {
      if (!(await hasPerm(origin))) return null;
      const w = await getWallet();
      return w ? w.address : null;
    }
    case 'personal_ecRecover': {
      const [msg, sig] = params;
      try { return ethers.verifyMessage(messageBytes(msg), sig); } catch (e) { throw E.invalid('Invalid message or signature.'); }
    }
    case 'personal_sign':
    case 'eth_sign': {
      await requirePerm(origin);
      const w = await requireWallet();
      // personal_sign: [message, address]; eth_sign: [address, message]
      const isEthSign = method === 'eth_sign';
      const data = isEthSign ? params[1] : params[0];
      const signer = isEthSign ? params[0] : params[1];
      if (signer && !sameAddress(signer, w.address)) throw E.unauthorized('Signer does not match the connected wallet.');
      const bytes = messageBytes(data);
      const approved = await requestApproval({ kind: 'sign', origin, method, chainId, address: w.address, detail: describeBytes(bytes), raw: ethers.hexlify(bytes) });
      await logBridge(origin, method, approved ? 'approved' : 'rejected');
      if (!approved) throw E.rejected('User rejected the signature request.');
      stillActive(w);
      await touch();
      return w.signMessage(bytes); // EIP-191 over the exact bytes shown, never a re-encoded string
    }
    case 'eth_signTypedData':
    case 'eth_signTypedData_v3':
    case 'eth_signTypedData_v4': {
      await requirePerm(origin);
      const w = await requireWallet();
      if (method === 'eth_signTypedData' && Array.isArray(params[0])) throw E.unsupported('Legacy eth_signTypedData (v1) is not supported. Use eth_signTypedData_v4.');
      const [signer, raw] = params;
      if (signer && !sameAddress(signer, w.address)) throw E.unauthorized('Signer does not match the connected wallet.');
      const t = parseTypedData(raw);
      let warn = '';
      if (t.domain.chainId !== undefined && Number(t.domain.chainId) !== chainId) warn += 'WARNING: signature domain chainId (' + t.domain.chainId + ') differs from the active chain (' + chainId + ').\n';
      if (/permit|order|delegat/i.test(t.primaryType)) warn += 'WARNING: "' + t.primaryType + '" signatures can authorise token spending or trades without an on-chain transaction.\n';
      const detail = warn + 'Primary type: ' + t.primaryType + '\nDomain: ' + JSON.stringify(t.domain, null, 2) + '\nMessage: ' + JSON.stringify(t.message, null, 2);
      const approved = await requestApproval({ kind: 'sign_typed', origin, method, chainId, address: w.address, detail, raw: JSON.stringify(t) });
      await logBridge(origin, method, approved ? 'approved' : 'rejected');
      if (!approved) throw E.rejected('User rejected the signature request.');
      stillActive(w);
      await touch();
      return w.signTypedData(t.domain, t.types, t.message);
    }
    case 'eth_sendTransaction': {
      await requirePerm(origin);
      const w = await requireWallet();
      const net = netFor(chainId);
      const filled = await fillTx(normalizeTx(params[0], chainId, w), w, chainId);
      const tx = filled.tx;
      const simNote = await simulateTx(tx, w, chainId); // v1.0.10: eth_call preview shown in the approval; never blocks, never alters the tx
      const approved = await requestApproval({ kind: 'send', origin, method, chainId, address: w.address, detail: describeTx(tx, net, chainId, w.address, origin, [...filled.notes, simNote]), raw: JSON.stringify(tx, (k, v) => typeof v === 'bigint' ? v.toString() : v) });
      await logBridge(origin, method, approved ? 'approved' : 'rejected');
      if (!approved) throw E.rejected('User rejected the transaction.');
      stillActive(w);
      await touch();
      const sent = await w.connect(providerFor(chainId)).sendTransaction(tx); // exactly the fields that were displayed
      return sent.hash;
    }
    case 'wallet_switchEthereumChain':
    case 'wallet_addEthereumChain': {
      const hex = params[0] && params[0].chainId;
      if (typeof hex !== 'string' || !/^0x[0-9a-fA-F]+$/.test(hex)) throw E.invalid('chainId must be a hex string.');
      await requirePerm(origin); // v0.3.2: unconnected sites cannot change the wallet's global network
      const target = parseInt(hex, 16);
      const targetNet = netFor(target);
      if (!targetNet) {
        if (method === 'wallet_switchEthereumChain') throw E.unrecognizedChain('Unrecognized chain ID ' + hex + '. Add it first with wallet_addEthereumChain.');
        const _r = await addCustomNetwork(origin, params, chainId); await rememberOrigin(origin, { chainId: target }); return _r; // v0.3.5: validated, approved, RPC-verified, then saved
      }
      if (isMainnet(target)) {
        const w = await getWallet();
        const custom = isCustom(target);
        const approved = await requestApproval({
          kind: 'switch_chain', origin, method, chainId: target, address: w ? w.address : null,
          detail: (custom ? 'CUSTOM NETWORK — treated as REAL VALUE. ' : 'MAINNET — REAL VALUE. ') + 'This site wants to ' + (method === 'wallet_addEthereumChain' ? 'add / ' : '') + 'switch the wallet to ' + targetNet.name + ' (' + target + ', gas in ' + targetNet.symbol + ')' + (custom ? ' using RPC ' + targetNet.rpc : '') + '. After switching, signs and sends on this chain spend real funds. Approve only if you chose this network for this task.' + (custom && method === 'wallet_addEthereumChain' ? '\nThe RPC and details this site supplied are ignored: the saved network is used unchanged.' : '')
        });
        await logBridge(origin, method, approved ? 'approved' : 'rejected');
        if (!approved) throw E.rejected('User rejected the network switch.');
      }
      await LOCAL.set({ dwif_chain_id: target });
      const { dwif_account_index: _ai } = await LOCAL.get('dwif_account_index');
      await rememberOrigin(origin, { chainId: target, accountIndex: _ai || 0 });
      return null;
    }
    default:
      throw E.unsupported('Unsupported method: ' + method);
  }
}

// ---- internal (popup / approval window) messages ---------------------------
function isInternalSender(sender) {
  return !!sender && sender.id === chrome.runtime.id && typeof sender.url === 'string' && sender.url.startsWith(chrome.runtime.getURL(''));
}
async function handleInternal(msg, sender) {
  await loadCustom();
  switch (msg.type) {
    case 'get_status': {
      const { dwif_encrypted_seed, dwif_chain_id, dwif_address, dwif_account_index, dwif_has_passphrase } = await LOCAL.get(['dwif_encrypted_seed', 'dwif_chain_id', 'dwif_address', 'dwif_account_index', 'dwif_has_passphrase']);
      const w = await getWallet();
      const cid = netFor(dwif_chain_id) ? dwif_chain_id : 11155111;
      const net = netFor(cid);
      return { hasWallet: !!dwif_encrypted_seed, unlocked: !!w, address: w ? w.address : null, storedAddress: dwif_address || null, chainId: cid, chainName: net.name, isMainnet: isMainnet(cid), isCustom: isCustom(cid), version: VERSION, compatMode: await getCompat(), compatSites: await getCompatSites(), nativeSites: await getNativeSites(), accountIndex: dwif_account_index || 0, hasPassphrase: !!dwif_has_passphrase, autodetect: await getAutodetect() };
    }
    case 'import_wallet': {
      const { dwif_encrypted_seed } = await LOCAL.get('dwif_encrypted_seed');
      if (dwif_encrypted_seed) throw E.invalid('A wallet is already stored. Forget it first before importing another.');
      const seed = normalizeSeed(msg.seed);
      if (!ethers.Mnemonic.isValidMnemonic(seed)) throw E.invalid('That is not a valid BIP-39 seed phrase (12, 15, 18, 21 or 24 words).');
      if (typeof msg.password !== 'string' || msg.password.length < 12) throw E.invalid('Password must be at least 12 characters.'); // v1.0.10: raised 8 -> 12 for new imports (existing wallets unlock unchanged)
      const pass = msg.passphrase === undefined || msg.passphrase === null ? '' : msg.passphrase;
      if (typeof pass !== 'string' || pass.length > 256) throw E.invalid('Passphrase must be a string of at most 256 characters.');
      const payload = { seed, pass };
      const wallet = deriveAccount(payload, 0);
      const { blob, keyB64 } = await encryptSeed(packPayload(seed, pass), msg.password);
      await LOCAL.set({ dwif_encrypted_seed: blob, dwif_address: wallet.address, dwif_account_index: 0, dwif_has_passphrase: !!pass });
      await setUnlocked(wallet, keyB64);
      return { address: wallet.address };
    }
    case 'unlock_wallet': {
      const { dwif_encrypted_seed } = await LOCAL.get('dwif_encrypted_seed');
      if (!dwif_encrypted_seed) throw E.invalid('No wallet imported yet.');
      await checkThrottle();
      let res;
      try { res = await decryptSeed(dwif_encrypted_seed, String(msg.password || '')); }
      catch (e) { await recordUnlockFail(); throw E.invalid('Wrong password.'); }
      await LOCAL.remove('dwif_unlock_fail');
      const { dwif_account_index } = await LOCAL.get('dwif_account_index');
      const wallet = deriveAccount(unpackPayload(res.seed), dwif_account_index || 0);
      await LOCAL.set({ dwif_address: wallet.address });
      let keyB64 = res.keyB64;
      if ((dwif_encrypted_seed.iter || KDF_ITER_LEGACY) < KDF_ITER_NEW) { // upgrade a v0.3.0 blob to 600k iterations
        const up = await encryptSeed(res.seed, msg.password);
        await LOCAL.set({ dwif_encrypted_seed: up.blob });
        keyB64 = up.keyB64;
      }
      await setUnlocked(wallet, keyB64);
      return { address: wallet.address };
    }
    case 'lock_wallet':
      await clearUnlocked();
      return {};
    case 'forget_wallet':
      await clearUnlocked();
      // v0.3.6: also clear custom networks, the selected chain and the compat mode — a forgotten
      // wallet used to leave its custom RPCs configured.
      await LOCAL.remove(['dwif_encrypted_seed', 'dwif_address', 'dwif_bridge_log', 'dwif_permissions', 'dwif_unlock_fail', 'dwif_account_index', 'dwif_has_passphrase', CUSTOM_KEY, 'dwif_chain_id', 'dwif_compat_mode', COMPAT_SITES_KEY, NATIVE_SITES_KEY, ORIGIN_PREFS_KEY, 'dwif_mc_origin', 'dwif_keplr_origin', 'dwif_cosmos_custom', 'dwif_substrate_origin']);
      CUSTOM = {};
      return {};
    case 'set_chain': {
      await touch();
      // The popup confirms mainnet choices before sending this; dApp switches go through approval instead.
      if (!netFor(msg.chainId)) throw E.invalid('Unsupported chain: ' + msg.chainId);
      await LOCAL.set({ dwif_chain_id: msg.chainId, dwif_chain_manual_at: Date.now() });
      return { chainId: msg.chainId, isMainnet: isMainnet(msg.chainId) };
    }
    case 'get_balance': {
      const chainId = await currentChainId();
      if (!ethers.isAddress(msg.address)) throw E.invalid('Invalid address.');
      const hex = await providerFor(chainId).send('eth_getBalance', [msg.address, 'latest']);
      return { balance: ethers.formatEther(BigInt(hex)), chainId };
    }
    case 'get_bridge_log': {
      const { dwif_bridge_log = [] } = await LOCAL.get('dwif_bridge_log');
      return { entries: dwif_bridge_log };
    }
    case 'get_accounts': {
      const payload = await loadPayload();
      const { dwif_account_index } = await LOCAL.get('dwif_account_index');
      const base = ethers.HDNodeWallet.fromMnemonic(ethers.Mnemonic.fromPhrase(payload.seed, payload.pass || ''), ACCOUNT_BASE);
      const accounts = []; for (let i = 0; i < 10; i++) accounts.push({ index: i, address: base.deriveChild(i).address });
      return { active: dwif_account_index || 0, accounts };
    }
    case 'set_account': {
      const idx = msg.index;
      if (!Number.isInteger(idx) || idx < 0 || idx > MAX_ACCOUNT_INDEX) throw E.invalid('Account index must be an integer from 0 to ' + MAX_ACCOUNT_INDEX + '.');
      const cur = await requireWallet();
      const next = deriveAccount(await loadPayload(), idx);
      const perms = await getPerms();                       // migrate legacy grants to the account they were made for
      for (const o of Object.keys(perms)) if (!Array.isArray(perms[o].accounts)) perms[o].accounts = [cur.address];
      for (const e of pendingApprovals.values()) e.settle(false); // nothing pending may be answered for a different account
      unlockedWallet = next; unlockedAddress = next.address;
      await LOCAL.set({ dwif_account_index: idx, dwif_address: next.address, dwif_permissions: perms, dwif_account_manual_at: Date.now() });
      await touch(); await bumpTick();
      return { address: next.address, index: idx };
    }
    case 'get_networks': {
      const list = (tbl, isMain, custom) => Object.keys(tbl).map((id) => { const o = { chainId: Number(id), name: tbl[id].name, symbol: tbl[id].symbol, isMainnet: isMain }; if (custom) { o.isCustom = true; o.rpc = tbl[id].rpc; o.origin = tbl[id].origin || ''; } return o; });
      return { networks: list(TESTNETS, false).concat(list(MAINNETS, true), list(CUSTOM, true, true)) };
    }
    case 'remove_custom_network': {
      const id = msg.chainId;
      if (!Number.isSafeInteger(id) || !CUSTOM[id] || TESTNETS[id] || MAINNETS[id]) throw E.invalid('Not a custom network.');
      delete CUSTOM[id];
      const { dwif_chain_id } = await LOCAL.get('dwif_chain_id');
      const set = { [CUSTOM_KEY]: CUSTOM };
      if (dwif_chain_id === id) set.dwif_chain_id = 11155111; // the active chain vanished: back to Sepolia
      await LOCAL.set(set); await touch();
      return { removed: id, activeChainId: set.dwif_chain_id || dwif_chain_id };
    }

    case 'get_autodetect': return { enabled: await getAutodetect(), prefs: await getOriginPrefs() };
    case 'set_autodetect': {
      await LOCAL.set({ [AUTODETECT_KEY]: !!msg.enabled });
      if (!msg.enabled) await LOCAL.remove(ORIGIN_PREFS_KEY); // turning off forgets site memory
      return { enabled: !!msg.enabled };
    }
    case 'mc_chains': {
      return { chains: [...Object.keys(ALL_MC).map((id) => ({ id, ...ALL_MC[id], rpc: undefined, api: undefined, rest: undefined })), ...Object.keys(TON_CHAINS).map((id) => ({ id, ...TON_CHAINS[id], rpc: undefined }))] };
    }
    case 'mc_addresses': {
      const payload = await loadPayload();
      const { dwif_account_index } = await LOCAL.get('dwif_account_index');
      const index = dwif_account_index || 0;
      const addresses = await ZyncMC.deriveAll(payload, index, ethers);
      const tonAcct = await ZyncTon.tonDerive(payload, index, ethers); // v1.0.9: TON
      addresses['ton-testnet'] = { address: tonAcct.address, path: tonAcct.path, family: 'ton' };
      addresses['ton-mainnet'] = { address: tonAcct.mainnetAddress, path: tonAcct.path, family: 'ton' };
      addresses.ton = addresses['ton-testnet'];
      for (const [id, chain] of Object.entries(ALL_MC)) {
        if (chain.family === 'cosmos' || chain.family === 'injective') {
          const a = ZyncCosmos.derive(payload, cosmosChainOf(chain), index, ethers);
          addresses[id] = { address: a.address, path: a.path, family: chain.family };
          if (!addresses[chain.family]) addresses[chain.family] = addresses[id];
        } else if (chain.family === 'substrate') {
          const a = await ZyncSubstrate.derive(payload, index, ethers, chain.ss58);
          addresses[id] = { address: a.address, path: a.path, family: 'substrate' };
          if (id === 'substrate-generic') addresses.substrate = addresses[id];
        }
      }
      return { accountIndex: index, addresses };
    }
    case 'mc_balance': {
      const chain = ALL_MC[msg.chainId] || TON_CHAINS[msg.chainId]; if (!chain) throw E.invalid('Unknown chain: ' + msg.chainId);
      if (chain.family === 'ton') { // v1.0.9: TON balance via toncenter
        const payload = await loadPayload();
        const { dwif_account_index } = await LOCAL.get('dwif_account_index');
        const acct = await ZyncTon.tonDerive(payload, dwif_account_index || 0, ethers);
        const address = chain.mainnet ? acct.mainnetAddress : acct.address;
        const info = await ZyncTon.tonBalance(chain.mainnet ? 'mainnet' : 'testnet', address);
        const raw = BigInt(info.balance || '0');
        return { chainId: msg.chainId, address, raw: raw.toString(), balance: ZyncMC.formatUnits(raw, 9), symbol: 'TON', mainnet: chain.mainnet };
      }
      const payload = await loadPayload();
      const { dwif_account_index } = await LOCAL.get('dwif_account_index');
      const { acct } = await mcAcct(chain.family, chain);
      if (chain.family === 'cosmos' || chain.family === 'injective') return ZyncCosmos.balance(cosmosChainOf(chain), acct.address);
      if (chain.family === 'substrate') return ZyncSubstrate.balance(chain.network, acct.pub);
      return ZyncMC.balance(msg.chainId, acct.address);
    }
    case 'mc_send': {
      const chain = ALL_MC[msg.chainId] || TON_CHAINS[msg.chainId]; if (!chain) throw E.invalid('Unknown chain: ' + msg.chainId);
      if (!chain.send) throw E.unsupported(chain.name + ' send is not implemented yet (address/balance/sign only).');
      if (chain.family === 'ton') { // v1.0.9: TON send from the popup (wallet v4r2 transfer)
        const payload = await loadPayload();
        const { dwif_account_index } = await LOCAL.get('dwif_account_index');
        const index = dwif_account_index || 0;
        const acct = await ZyncTon.tonDerive(payload, index, ethers);
        const from = chain.mainnet ? acct.mainnetAddress : acct.address;
        let dest; try { dest = ZyncTon.parseTonAddress(String(msg.to || '')); } catch (e) { throw E.invalid('Invalid TON address: ' + String(msg.to || '').slice(0, 48)); }
        void dest;
        const units = ZyncMC.parseUnits(msg.amount, 9);
        const approved = await requestApproval({
          kind: 'mc_send', mc: true, origin: 'popup', method: 'mc_send', chainId: msg.chainId, chainName: chain.name,
          isMainnet: chain.mainnet, address: from,
          detail: (chain.mainnet ? 'MAINNET — REAL VALUE. This spends real funds.\n' : 'Testnet transfer.\n') +
            'Chain: ' + chain.name + '\nFrom: ' + from + '\nTo: ' + msg.to + '\nAmount: ' + msg.amount + ' TON (' + units.toString() + ' nanotons)\nPath: ' + acct.path
        });
        await logBridge('popup', 'mc_send:' + msg.chainId, approved ? 'approved' : 'rejected');
        if (!approved) throw E.rejected('User rejected the transfer.');
        await touch();
        const res = await tonTransfer(msg.chainId, payload, index, [{ to: String(msg.to), amount: units.toString() }], Math.floor(Date.now() / 1000) + 120);
        return { ...res, chainId: msg.chainId };
      }
      const units = ZyncMC.parseUnits(msg.amount, chain.decimals);
      const to = (chain.family === 'cosmos' || chain.family === 'injective') ? ZyncCosmos.validateRecipient(cosmosChainOf(chain), msg.to) : await ZyncMC.validateRecipient(msg.chainId, msg.to);
      const { acct, payload, index: dwif_account_index } = await mcAcct(chain.family, chain);
      const approved = await requestApproval({
        kind: 'mc_send', mc: true, origin: 'popup', method: 'mc_send', chainId: msg.chainId, chainName: chain.name,
        isMainnet: chain.mainnet, address: acct.address,
        detail: (chain.mainnet ? 'MAINNET — REAL VALUE. This spends real funds.\n' : 'Testnet transfer.\n') +
          'Chain: ' + chain.name + '\nFrom: ' + acct.address + '\nTo: ' + to + '\nAmount: ' + msg.amount + ' ' + chain.symbol + ' (' + units.toString() + ' base units)\nPath: ' + acct.path
      });
      await logBridge('popup', 'mc_send:' + msg.chainId, approved ? 'approved' : 'rejected');
      if (!approved) throw E.rejected('User rejected the transfer.');
      await touch();
      const res = (chain.family === 'cosmos' || chain.family === 'injective')
        ? await ZyncCosmos.sendNative(cosmosChainOf(chain), acct, to, units, ethers)
        : await ZyncMC.send(msg.chainId, payload, dwif_account_index, to, msg.amount, ethers);
      return { ...res, chainId: msg.chainId };
    }
    case 'mc_sign_message': {
      const chain = ALL_MC[msg.chainId] || TON_CHAINS[msg.chainId]; if (!chain) throw E.invalid('Unknown chain: ' + msg.chainId);
      if (!chain.sign) throw E.unsupported(chain.name + ' message signing is not implemented.');
      if (typeof msg.message !== 'string' || !msg.message || msg.message.length > 4000) throw E.invalid('Message must be 1-4000 characters.');
      if (chain.family === 'ton') { // v1.0.9: TON signData (plain text signed as SHA-256)
        const payload = await loadPayload();
        const { dwif_account_index } = await LOCAL.get('dwif_account_index');
        const acct = await ZyncTon.tonDerive(payload, dwif_account_index || 0, ethers);
        const address = chain.mainnet ? acct.mainnetAddress : acct.address;
        const approved = await requestApproval({
          kind: 'mc_sign', mc: true, origin: 'popup', method: 'mc_sign_message', chainId: msg.chainId, chainName: chain.name,
          isMainnet: chain.mainnet, address,
          detail: 'Sign message on ' + chain.name + ' as ' + address + ':\n' + msg.message
        });
        if (!approved) throw E.rejected('User rejected the signature request.');
        await touch();
        const r = await ZyncTon.tonSignData({ data: msg.message, sign: acct.sign, address });
        return { address, signature: b64u8(r.signature), hash: hexOf(r.hash), chainId: msg.chainId };
      }
      const { acct, payload, index: dwif_account_index } = await mcAcct(chain.family, chain);
      const approved = await requestApproval({
        kind: 'mc_sign', mc: true, origin: 'popup', method: 'mc_sign_message', chainId: msg.chainId, chainName: chain.name,
        isMainnet: chain.mainnet, address: acct.address,
        detail: 'Sign message on ' + chain.name + ' as ' + acct.address + ':\n' + msg.message
      });
      if (!approved) throw E.rejected('User rejected the signature request.');
      await touch();
      if (chain.family === 'cosmos' || chain.family === 'injective') {
        const sig = await ZyncCosmos.signArbitrary(cosmosChainOf(chain), acct, acct.address, new TextEncoder().encode(msg.message), ethers);
        return { address: acct.address, signature: sig.signature, pub_key: sig.pub_key, chainId: msg.chainId };
      }
      if (chain.family === 'substrate') {
        const sig = await ZyncSubstrate.signRaw(acct._kp, new TextEncoder().encode(msg.message));
        return { address: acct.address, signature: '0x' + hexOf(sig), chainId: msg.chainId };
      }
      return ZyncMC.signMessage(msg.chainId, payload, dwif_account_index, msg.message, ethers);
    }
    case 'get_compat': return { mode: await getCompat(), sites: await getCompatSites(), nativeSites: await getNativeSites() };
    case 'add_compat_site': {
      const o = normCompatOrigin(msg.origin);
      const l = await getCompatSites();
      if (!l.includes(o)) {
        if (l.length >= MAX_COMPAT_SITES) throw E.invalid('Too many compat sites (max ' + MAX_COMPAT_SITES + ').');
        l.push(o); await LOCAL.set({ [COMPAT_SITES_KEY]: l });
      }
      return { sites: l };
    }
    case 'remove_compat_site': {
      const o = String(msg.origin);
      const l = (await getCompatSites()).filter((x) => x !== o);
      await LOCAL.set({ [COMPAT_SITES_KEY]: l });
      return { sites: l };
    }
    case 'add_native_site': {
      const o = normCompatOrigin(msg.origin);
      const l = await getNativeSites();
      if (!l.includes(o)) {
        if (l.length >= MAX_COMPAT_SITES) throw E.invalid('Too many native sites (max ' + MAX_COMPAT_SITES + ').');
        l.push(o); await LOCAL.set({ [NATIVE_SITES_KEY]: l });
      }
      return { ok: true, nativeSites: l };
    }
    case 'remove_native_site': {
      const o = normCompatOrigin(msg.origin);
      const l = (await getNativeSites()).filter((x) => x !== o);
      await LOCAL.set({ [NATIVE_SITES_KEY]: l });
      return { ok: true, nativeSites: l };
    }
    case 'set_compat': {
      if (!COMPAT_MODES.includes(msg.mode)) throw E.invalid('Unknown compatibility mode.');
      await LOCAL.set({ dwif_compat_mode: msg.mode });
      return { mode: msg.mode };
    }
    case 'get_permissions':
      return { origins: Object.keys(await getPerms()) };
    case 'revoke_permission':
      await revokePerm(String(msg.origin));
      return {};
    case 'get_pending': {
      const stored = await LOCAL.get('dwif_pending_' + msg.id);
      return { request: stored['dwif_pending_' + msg.id] || null };
    }
    case 'approval_response': {
      const entry = pendingApprovals.get(msg.id);
      // v0.3.6: the approval window that was opened is the ONLY page that may answer.
      // The old `windowId == null` fallback let any extension page answer when no id was recorded.
      const fromOwnWindow = entry && entry.windowId != null && sender.tab && sender.tab.windowId === entry.windowId;
      if (entry && fromOwnWindow) { await touch(); entry.settle(!!msg.approved); }
      return {};
    }
    default:
      throw E.invalid('Unknown message type: ' + msg.type);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (!msg || typeof msg.type !== 'string') throw E.invalid('Bad message.');
      if (msg.type === 'provider_request') {
        // Only web pages (via our content script) may send these; origin comes from the browser, not the page.
        if (isInternalSender(sender) || !sender.tab || !/^https?:/.test(sender.url || '')) throw E.unauthorized('Bad sender.');
        const origin = sender.origin || new URL(sender.url).origin;
        const result = await handleProviderRequest(origin, msg.method, msg.params);
        sendResponse({ ok: true, result });
      } else {
        if (!isInternalSender(sender)) throw E.unauthorized('Only the wallet UI may send this message.');
        const res = await handleInternal(msg, sender);
        sendResponse({ ok: true, ...res });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String((e && e.message) || e), code: (e && typeof e.code === 'number') ? e.code : -32603 });
    }
  })();
  return true; // async response
});

// Inactivity auto-lock: checked every minute; any dApp request resets the timer.
chrome.alarms.get('dwif_autolock').then((a) => { if (!a) chrome.alarms.create('dwif_autolock', { periodInMinutes: 1 }); }).catch(() => {});
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === 'dwif_autolock') idleCheck(); });
