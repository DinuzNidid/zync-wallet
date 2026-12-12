// Injected into the page (MAIN world) — the EIP-1193 provider dApps talk to.
// zync Wallet v1.0.9. Registered as a MAIN-world content script in manifest.json
// (no <script> tag, no web_accessible_resources, works under strict page CSP).
// Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026
// Talks to content.js only via window.postMessage, channel DWIF_WALLET_BRIDGE.
// Never holds a seed or private key. Never signs locally — signing happens in
// background.js, only after the user approves in an approval window.
//
// Compat-mode learnings (applied here since v0.3.0) — how broad-detection
// wallets present themselves so MetaMask-only dApps find them:
// - Such wallets inject `window.okxwallet` as the EVM provider itself, AND
//   override `window.ethereum` with the same provider, setting
//   `isMetaMask: true` on it. dApps that only look for MetaMask (including
//   OpenSea's "MetaMask" button) therefore detect them. We do the same for
//   zync Wallet: our provider is `window.dwifWallet` and `window.ethereum`,
//   with `isMetaMask: true` (a detection flag only — we are not MetaMask,
//   and `isDwifWallet: true` is the honest identifier). The compat flags
//   `isOKExWallet`/`isOkxWallet` are set the same way.
// - EIP-6963 multi-provider discovery: wallets announce themselves with
//   info { name, icon, rdns } on `eip6963:announceProvider` and answer
//   `eip6963:requestProvider`. We announce with rdns 'com.zync.wallet',
//   name 'zync Wallet', so EIP-6963 dApps (wagmi, RainbowKit, OpenSea) can
//   list us by name instead of guessing from `window.ethereum` alone.
// - Compat wallets re-inject after every navigation, because SPA route
//   changes can stale the provider reference. Our content script runs at
//   document_start on every navigation; this script also re-announces on
//   `eip6963:requestProvider` and on `popstate`/`hashchange`.
// - Chain-specific sub-providers are exposed under `window.okxwallet`
//   (`.ethereum`, `.solana`, `.bitcoin`, …). We expose the same shapes on
//   `window.zyncWallet` (always) and, in takeover mode, `window.okxwallet`
//   is the EVM provider itself (kept: existing dApps/tests rely on that),
//   so `window.okxwallet.<chain>` resolves to the same sub-provider objects.
//   The grouping object is also available as `window.zyncWallet.okxwallet`.
//   Solana's sub-provider carries `isOkxWallet: true` (compat shape); the
//   EVM provider's compat flags stay takeover-only, and zync identity
//   (isDwifWallet / isZyncWallet, EIP-6963 name + rdns) is untouched.
(function () {
  if (window.ethereum && window.ethereum.isDwifWallet) return;

  let requestId = 0;
  const pending = new Map();
  const listeners = {};

  function emit(event, data) {
    (listeners[event] || []).forEach((fn) => { try { fn(data); } catch (e) {} });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.channel !== 'DWIF_WALLET_BRIDGE_RESPONSE') return;
    const entry = pending.get(data.id);
    if (!entry) return;
    pending.delete(data.id);
    if (data.ok) entry.resolve(data.result);
    else {
      const err = new Error(data.error || 'Wallet request failed');
      err.code = typeof data.code === 'number' ? data.code : -32603; // EIP-1193 code (4001 rejected, 4100, 4200, 4902…)
      entry.reject(err);
    }
  });

  // Wallet events pushed by content.js (chainChanged / accountsChanged / connect / disconnect).
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.channel !== 'DWIF_WALLET_EVENT') return;
    if (data.event === 'chainChanged' && typeof data.data === 'string') {
      provider.chainId = data.data;
      provider.networkVersion = String(parseInt(data.data, 16));
    } else if (data.event === 'accountsChanged' && Array.isArray(data.data)) {
      provider.selectedAddress = data.data[0] || null;
    } else if (data.event === 'disconnect') {
      // v1.0.2: EIP-1193 disconnect (revoke / lock). The EVM provider clears its
      // selected address; the chain providers clear theirs too (pageDisconnect, below).
      provider.selectedAddress = null;
      if (typeof pageDisconnect === 'function') pageDisconnect(data.data);
    }
    emit(data.event, data.data);
  });

  function request(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++requestId;
      pending.set(id, { resolve, reject });
      window.postMessage({ channel: 'DWIF_WALLET_BRIDGE', id, method, params: params || [] }, '*');
      setTimeout(() => {
        if (pending.has(id)) { pending.delete(id); reject(new Error('Wallet request timed out (5 min).')); }
      }, 5 * 60 * 1000);
    });
  }

  const provider = {
    isDwifWallet: true,
    isZyncWallet: true,
    // Compat detection flag: dApps that check isMetaMask (OpenSea, etc.)
    // will treat this injected provider as a usable browser wallet.
    // isDwifWallet is the true identifier; isMetaMask is for compatibility.
    isMetaMask: true, // v1.0.3 zync compat default; identity switch can set zync-native (coexist)
    // zync-compat detection flags: true by default (v1.0.3, zync choice). Identity switch
    // (global or per site) can select zync-native, clearing them via applyMode.
    isOKExWallet: true,
    isOkxWallet: true,
    isConnected: () => true,
    chainId: '0xaa36a7', // Sepolia testnet by default; background is source of truth
    networkVersion: '11155111',
    selectedAddress: null,
    request: async (args) => {
      if (!args || typeof args !== 'object' || typeof args.method !== 'string') {
        const err = new Error('Invalid request: expected { method, params }.'); err.code = -32600; throw err;
      }
      const method = args.method;
      const result = await request(method, args.params);
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') {
        provider.selectedAddress = (result && result[0]) || null;
      }
      if (method === 'eth_chainId' && typeof result === 'string') {
        provider.chainId = result;
        provider.networkVersion = String(parseInt(result, 16));
      }
      return result;
    },
    // Legacy dApp compatibility
    send: async (method, params) => {
      if (typeof method === 'string') return provider.request({ method, params });
      return provider.request({ method: method.method, params: method.params });
    },
    sendAsync: (payload, callback) => {
      provider.request({ method: payload.method, params: payload.params || [] })
        .then((result) => callback(null, { jsonrpc: '2.0', id: payload.id, result }))
        .catch((err) => callback(err, null));
    },
    on: (event, fn) => { (listeners[event] = listeners[event] || []).push(fn); return provider; },
    removeListener: (event, fn) => {
      if (listeners[event]) listeners[event] = listeners[event].filter((f) => f !== fn);
      return provider;
    },
    addListener: (event, fn) => provider.on(event, fn),
    off: (event, fn) => provider.removeListener(event, fn),
    once: (event, fn) => {
      const wrapped = (d) => { provider.removeListener(event, wrapped); fn(d); };
      return provider.on(event, wrapped);
    },
    enable: () => provider.request({ method: 'eth_requestAccounts' }),
    removeAllListeners: (event) => {
      if (event) delete listeners[event]; else for (const k in listeners) delete listeners[k];
      return provider;
    },
    _emit: emit
  };
  provider.ethereum = provider;

  // EIP-6963 provider discovery (we announce rdns com.zync.wallet)
  const EIP6963_INFO = {
    uuid: '7c3aed00-5a1e-4c0d-9b2e-1f6d5a9c0e11', // EIP-6963 requires a UUIDv4 (v1.0.1)
    name: 'zync Wallet',
    icon: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48Y2lyY2xlIGN4PSI1MCIgY3k9IjUwIiByPSI0NSIgZmlsbD0iIzdjM2FlZCIvPjx0ZXh0IHg9IjUwIiB5PSI2MiIgZm9udC1zaXplPSI0OCIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZmlsbD0id2hpdGUiIGZvbnQtZmFtaWx5PSJzYW5zLXNlcmlmIj56PC90ZXh0Pjwvc3ZnPg==', // base64 data URI (wallet-standard WalletIcon + EIP-6963)
    rdns: 'com.zync.wallet'
  };
  function announceProvider() {
    try {
      window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info: EIP6963_INFO, provider } }));
    } catch (e) {}
  }
  function reannounce() { assertOkxAlias(); announceProvider(); }
  window.addEventListener('eip6963:requestProvider', reannounce);
  // Re-announce on SPA route changes, like compat wallets re-injecting after navigation.
  window.addEventListener('popstate', reannounce);
  window.addEventListener('hashchange', reannounce);

  // ---- window.ethereum handling: compatibility modes (v0.3.5) ---------------------------------
  // coexist (optional, "zync-native"): zync identity only — no compat flags, no window.okxwallet.
  //   Takes window.ethereum only if nobody else did.
  // takeover (DEFAULT v1.0.3 "zync compat", switchable global/per site): window.ethereum = this provider, isMetaMask: true, the previous
  //   provider stays reachable through .providers.
  //   (coexist detail: a previous provider is left in place and this one is added to its .providers list.)
  // eip6963: window.ethereum is never touched; dApps find the wallet via EIP-6963 only.
  // The default (takeover / zync compat) is installed synchronously so dApps that read window.ethereum at load
  // keep working; the saved mode arrives from content.js a moment later and re-applies. Switching
  // to a different mode in the popup applies live; reload open dApp tabs to be sure.
  const prior = (window.ethereum && !window.ethereum.isDwifWallet) ? window.ethereum : null;
  let addedToPrior = false;
  let currentMode = null;
  let booted = false;
  function listIn(p) { return Array.isArray(p && p.providers) ? p.providers : null; }
  function leavePrior() {
    if (prior && addedToPrior) {
      const l = listIn(prior); if (l) { const i = l.indexOf(provider); if (i >= 0) l.splice(i, 1); }
      addedToPrior = false;
    }
  }
  // zync-compat alias (takeover only). Never overwrites another installed wallet's
  // provider; re-asserted after SPA navigation / provider re-requests in case a
  // page script cleared it. zync identity is kept
  // (isDwifWallet / isZyncWallet, EIP-6963 name + rdns com.zync.wallet are untouched).
  function isOurs(p) { return !!p && (p === provider || p.isDwifWallet === true); }
  function assertOkxAlias() {
    if (currentMode !== 'takeover') return;
    provider.isOKExWallet = true; provider.isOkxWallet = true;
    if (!window.okxwallet || isOurs(window.okxwallet)) {
      if (window.okxwallet !== provider) window.okxwallet = provider;
    }
  }
  function applyMode(mode) {
    if (mode !== 'takeover' && mode !== 'coexist' && mode !== 'eip6963') return;
    const was = currentMode;
    provider.isMetaMask = (mode === 'takeover');
    provider.isOKExWallet = (mode === 'takeover');
    provider.isOkxWallet = (mode === 'takeover');
    if (mode === 'takeover') {
      // zync-compat alias so dApps probing window.okxwallet detect us.
      // Never overwrite another installed wallet's provider.
      currentMode = 'takeover';
      assertOkxAlias();
      if (prior) {
        const l = listIn(prior) || (prior.providers = [prior]);
        if (!l.includes(provider)) { l.push(provider); addedToPrior = true; }
        provider.providers = [prior, provider];
      } else {
        provider.providers = [provider];
      }
      window.ethereum = provider;
    } else if (mode === 'coexist') {
      if (window.okxwallet === provider) { try { delete window.okxwallet; } catch (e) { window.okxwallet = undefined; } }
      if (prior) {
        const l = listIn(prior) || (prior.providers = [prior]);
        if (!l.includes(provider)) { l.push(provider); addedToPrior = true; }
        window.ethereum = prior;
      } else {
        provider.providers = [provider];
        window.ethereum = provider;
      }
    } else { // eip6963
      if (window.okxwallet === provider) { try { delete window.okxwallet; } catch (e) { window.okxwallet = undefined; } }
      leavePrior();
      if (prior) window.ethereum = prior;
      else if (window.ethereum === provider) { try { delete window.ethereum; } catch (e) { window.ethereum = undefined; } }
    }
    currentMode = mode;
    if (booted && mode === 'takeover' && was !== 'takeover') {
      // Per-site compat arrives just after load: tell dApps the compat provider is now there.
      try { window.dispatchEvent(new Event('ethereum#initialized')); window.dispatchEvent(new Event('okxwallet#initialized')); } catch (e) {}
      announceProvider();
    }
  }
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (data && data.channel === 'DWIF_WALLET_CONFIG' && data.mode !== currentMode) applyMode(data.mode);
  });
  applyMode('takeover'); // v1.0.9 takeover default (zync approved); content.js pushes saved/per-site identity switch
  window.dwifWallet = provider;
    window.zyncWallet = provider;
  window.dwifwallet = provider;
  window.dispatchEvent(new Event('ethereum#initialized'));
  announceProvider();
  booted = true;
  // Sync chainId from background on load (MetaMask/Bitget/Trust and other
  // compat wallets all report the live chain, not a hardcoded default). If the wallet is
  // locked this just fails silently and the default stays.
  request('eth_chainId', []).then((cid) => {
    if (typeof cid === 'string') { provider.chainId = cid; provider.networkVersion = String(parseInt(cid, 16)); }
  }).catch(() => {});

  // ---- Solana: wallet-standard + Phantom-style provider (v1.0.0) ----------
  // Auto-detect: dApps discover us via wallet-standard register-wallet and
  // window.solana (only if free). Cluster defaults to devnet; mainnet
  // requests are approval-gated in background with a REAL VALUE warning.
  const B58A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  function b58decode(str) {
    const bytes = [0];
    for (const ch of str) { const v = B58A.indexOf(ch); if (v < 0) throw new Error('bad base58'); let carry = v; for (let j = 0; j < bytes.length; j++) { carry += bytes[j] * 58; bytes[j] = carry & 0xff; carry >>= 8; } while (carry) { bytes.push(carry & 0xff); carry >>= 8; } }
    let zeros = 0; while (zeros < str.length && str[zeros] === '1') zeros++;
    return new Uint8Array([...new Array(zeros).fill(0), ...(zeros === str.length ? [] : bytes.reverse())]);
  }
  const b64enc = (b) => btoa(String.fromCharCode(...b));
  const b64dec = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  let solAccount = null;
  const solListeners = {};
  function solEmit(ev, data) { (solListeners[ev] || []).forEach((f) => { try { f(data); } catch (e) {} }); }
  async function solConnect(cluster) {
    const r = await request('solana:connect', [{ cluster: cluster || 'devnet' }]);
    solAccount = { address: r.address, publicKey: b58decode(r.address), chains: ['solana:devnet', 'solana:testnet', 'solana:mainnet'], features: ['solana:signMessage', 'solana:signTransaction', 'solana:signAndSendTransaction'] };
    solanaProvider.publicKey = { toString: () => r.address, toBytes: () => solAccount.publicKey, toBase58: () => r.address };
    solanaProvider.isConnected = true;
    solEmit('connect', solanaProvider.publicKey);
    solEmit('change', { accounts: [solAccount] });
    return solAccount;
  }
  const solanaProvider = {
    isZyncWallet: true, isDwifWallet: true, isPhantom: false,
    // v1.0.2: compat shape — the Solana sub-provider reports isOkxWallet: true
    // so dApps probing for it find us. Additive only: zync identity flags above are untouched.
    isOkxWallet: true,
    publicKey: null, isConnected: false,
    connect: async (opts) => { const a = await solConnect(opts && opts.cluster); return { publicKey: solanaProvider.publicKey }; },
    disconnect: async () => { solAccount = null; solanaProvider.publicKey = null; solanaProvider.isConnected = false; solEmit('disconnect'); solEmit('change', { accounts: [] }); },
    signMessage: async (message) => {
      const r = await request('solana:signMessage', [{ message: b64enc(message) }]);
      return { signature: b64dec(r.signature), publicKey: solanaProvider.publicKey };
    },
    signTransaction: async (tx) => {
      const raw = tx.serialize ? tx.serialize({ requireAllSignatures: false }) : tx;
      const r = await request('solana:signTransaction', [{ transaction: b64enc(raw) }]);
      return b64dec(r.transaction);
    },
    signAndSendTransaction: async (tx, opts) => {
      const raw = tx.serialize ? tx.serialize({ requireAllSignatures: false }) : tx;
      const r = await request('solana:signAndSendTransaction', [{ transaction: b64enc(raw), cluster: opts && opts.cluster }]);
      return { signature: r.signature };
    },
    on: (ev, fn) => { (solListeners[ev] = solListeners[ev] || []).push(fn); return solanaProvider; },
    off: (ev, fn) => { if (solListeners[ev]) solListeners[ev] = solListeners[ev].filter((f) => f !== fn); return solanaProvider; }
  };
  provider.solana = solanaProvider;
  if (!window.solana) window.solana = solanaProvider;
  const solWallet = {
    version: '1.0.0', name: 'zync Wallet',
    icon: EIP6963_INFO.icon,
    chains: ['solana:devnet', 'solana:testnet', 'solana:mainnet'],
    get accounts() { return solAccount ? [solAccount] : []; },
    features: {
      'standard:connect': { version: '1.0.0', connect: async () => ({ accounts: [await solConnect('devnet')] }) },
      'standard:disconnect': { version: '1.0.0', disconnect: async () => solanaProvider.disconnect() },
      'standard:events': { version: '1.0.0', on: (ev, fn) => { solanaProvider.on(ev, fn); return () => solanaProvider.off(ev, fn); } },
      'solana:signMessage': { version: '1.0.0', signMessage: async ({ message }) => { const r = await solanaProvider.signMessage(message); return [{ signedMessage: message, signature: r.signature }]; } },
      'solana:signTransaction': { version: '1.0.0', supportedTransactionVersions: ['legacy', 0], signTransaction: async ({ transaction, chain }) => { const raw = transaction; const r = await request('solana:signTransaction', [{ transaction: b64enc(raw), chain }]); return [{ signedTransaction: b64dec(r.transaction) }]; } },
      'solana:signAndSendTransaction': { version: '1.0.0', supportedTransactionVersions: ['legacy', 0], signAndSendTransaction: async ({ transaction, chain }) => { const r = await request('solana:signAndSendTransaction', [{ transaction: b64enc(transaction), chain }]); return [{ signature: b58decode(r.signature) }]; } }
    }
  };
  // wallet-standard (v1.0.1 fix): the register-wallet event's `detail` MUST be a callback `(api) => api.register(wallet)`,
  // and `wallet-standard:app-ready` carries the app's `api` in `detail`. v1.0.0 sent `{register}` instead, so real
  // wallet-standard apps (Solana wallet-adapter, Sui dApp Kit, Jupiter, ...) threw "callback is not a function" and never saw us.
  const stdWallets = [];
  function registerStdWallet(wallet) {
    stdWallets.push(wallet);
    const callback = (api) => { try { api.register(wallet); } catch (e) {} };
    try { window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: callback })); } catch (e) {}
  }
  window.addEventListener('wallet-standard:app-ready', (event) => {
    const api = event && event.detail;
    if (!api || typeof api.register !== 'function') return;
    for (const w of stdWallets) { try { api.register(w); } catch (e) {} }
  });
  registerStdWallet(solWallet);

  // ---- Sui / Aptos / TRON / NEAR / Bitcoin (v1.0.0) --------------------------------------------
  // zync-shaped providers under window.zyncWallet.<chain> (no impersonation of Phantom/Petra/
  // TronLink/UniSat globals; in per-site compat mode the whole provider object is okxwallet, so
  // okxwallet.sui / .aptos / .tronLink / .bitcoin / .near resolve too). Sui also registers via
  // wallet-standard. Every connect, network switch, signature and send opens its own approval
  // window; networks default to testnet/devnet.
  // v1.0.9: nothing here is sign-only any more — Sui/Aptos send (PTB/RawTransaction),
  // Sui execute + Aptos submit, Bitcoin PSBT sign/push, TRON tx signing + contract
  // calls, and TON (wallet v4r2, TON Connect) are all implemented. See background.js.
  // Implemented in v1.0.2: Sui/Aptos transaction signing, Bitcoin BIP-322 message
  // signing, NEAR NEP-413, EIP-1193 `disconnect`, compat sub-provider shapes.
  const mcReq = (fam, op, p) => request('mc:' + fam + ':' + op, [p || {}]);
  const toHex = (u) => Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
  function fmtUnits(v, dec) { const s = BigInt(v).toString().padStart(dec + 1, '0'); const w = s.slice(0, s.length - dec), f = s.slice(s.length - dec).replace(/0+$/, ''); return f ? w + '.' + f : w; }
  function famProvider(fam) {
    const L = {};
    const emit = (ev, d) => (L[ev] || []).forEach((f) => { try { f(d); } catch (e) {} });
    const P = {
      isZyncWallet: true, isDwifWallet: true, family: fam, address: null, publicKey: null, network: null, isConnected: false,
      on: (ev, fn) => { (L[ev] = L[ev] || []).push(fn); return P; },
      off: (ev, fn) => { if (L[ev]) L[ev] = L[ev].filter((f) => f !== fn); return P; },
      removeListener: (ev, fn) => P.off(ev, fn),
      _apply(r) { const was = P.address; P.address = r.address; P.publicKey = r.publicKey; P.network = r.network; P.isConnected = true; if (was !== r.address) emit('accountsChanged', [r.address]); return r; },
      // v1.0.2: called when the page receives an EIP-1193 `disconnect` (revoke / lock).
      // Clears local state and re-emits `disconnect` (+ accountsChanged []) to this
      // family's listeners; the wallet-standard wrappers clear theirs in pageDisconnect.
      _disconnectLocal(err) { P.address = null; P.publicKey = null; P.isConnected = false; emit('disconnect', err || { code: 4900, message: 'Provider disconnected' }); emit('accountsChanged', []); },
      connect: async (network) => P._apply(await mcReq(fam, 'connect', { network })),
      disconnect: async () => { await mcReq(fam, 'disconnect'); P.address = null; P.publicKey = null; P.isConnected = false; emit('disconnect'); emit('accountsChanged', []); },
      getAccounts: async () => { const a = await mcReq(fam, 'accounts'); if (a.length) P._apply(a[0]); return a.map((x) => x.address); },
      getNetwork: async () => (await mcReq(fam, 'network')).network,
      switchNetwork: async (network) => { const r = await mcReq(fam, 'switchNetwork', { network }); P.network = r.network; emit('networkChanged', r.network); emit('chainChanged', r.chainId); return r.network; },
      signMessage: async (message) => {
        const isObj = message && typeof message === 'object' && !(message instanceof Uint8Array);
        const m = isObj ? message.message : message;
        const bytes = m instanceof Uint8Array;
        return mcReq(fam, 'signMessage', Object.assign({}, isObj ? message : {}, { message: bytes ? b64enc(m) : String(m), encoding: bytes ? 'base64' : 'utf8' }));
      },
      sendNative: async (to, amount) => mcReq(fam, 'sendNative', { to, amount: String(amount) })
    };
    return P;
  }
  const zSui = famProvider('sui'), zAptos = famProvider('aptos'), zTron = famProvider('tron'), zNear = famProvider('near'), zBtc = famProvider('bitcoin');
  // Aptos: Petra-style shape (connect/account/network/signMessage) — AIP-62 transaction features are not offered.
  zAptos.account = async () => { const a = await mcReq('aptos', 'accounts'); if (!a.length) throw Object.assign(new Error('Not connected'), { code: 4100 }); return { address: a[0].address, publicKey: '0x' + toHex(b64dec(a[0].publicKey)) }; };
  zAptos.network = async () => ({ testnet: 'Testnet', devnet: 'Devnet', mainnet: 'Mainnet' }[await zAptos.getNetwork()]);
  const aptosSign = zAptos.signMessage;
  zAptos.signMessage = async (o) => { const r = await aptosSign(o); return { prefix: 'APTOS', fullMessage: r.fullMessage, message: r.message, nonce: String(o && o.nonce !== undefined ? o.nonce : ''), signature: toHex(b64dec(r.signature)) }; };
  // v1.0.2: Aptos transaction signing (Petra-style). Input: BCS RawTransaction bytes
  // (Uint8Array), a 0x-hex string, a base64 string, or { transaction | rawTransaction }.
  // Returns { signature: '0x…', publicKey: '0x…', authenticator } — the signature is over
  // SHA3-256("APTOS::RawTransaction") || BCS bytes (Aptos spec); signing only, no broadcast.
  zAptos.signTransaction = async (input) => {
    let tx = input && typeof input === 'object' && !(input instanceof Uint8Array) ? (input.transaction !== undefined ? input.transaction : input.rawTransaction) : input;
    const p = {};
    if (tx instanceof Uint8Array) p.transaction = b64enc(tx);
    else if (typeof tx === 'string' && tx.startsWith('0x')) p.rawTransaction = tx;
    else if (typeof tx === 'string') p.transaction = tx;
    else throw Object.assign(new Error('signTransaction needs BCS transaction bytes (Uint8Array, 0x hex or base64).'), { code: -32602 });
    return mcReq('aptos', 'signTransaction', p);
  };
  // v1.0.9: Aptos sign-and-submit. Same input shape as signTransaction; signs a
  // dApp-built RawTransaction AND submits it (approval-gated; the sender must
  // equal your account — checked in background.js). zAptos.sendNative builds a
  // native transfer and sends it (v1.0.9: real send, not sign-only).
  zAptos.signAndSubmitTransaction = async (input) => {
    let tx = input && typeof input === 'object' && !(input instanceof Uint8Array) ? (input.transaction !== undefined ? input.transaction : input.rawTransaction) : input;
    const p = {};
    if (tx instanceof Uint8Array) p.transaction = b64enc(tx);
    else if (typeof tx === 'string' && tx.startsWith('0x')) p.rawTransaction = tx;
    else if (typeof tx === 'string') p.transaction = tx;
    else throw Object.assign(new Error('signAndSubmitTransaction needs BCS transaction bytes (Uint8Array, 0x hex or base64).'), { code: -32602 });
    return mcReq('aptos', 'submitTransaction', p);
  };
  // NEAR: NEP-413 as an explicit method next to the legacy raw signMessage (kept working).
  // signMessage({ message, recipient, nonce?, callbackUrl? }) also routes to NEP-413 in background.
  zNear.signNep413 = async (o) => mcReq('near', 'signMessage', Object.assign({}, o || {}, { recipient: o && o.recipient }));
  // Bitcoin: UniSat-style method names on OUR object (not window.unisat). Signing is not offered (BIP-322 missing).
  zBtc.requestAccounts = async () => [(await zBtc.connect()).address];
  zBtc.getPublicKey = async () => toHex(b64dec((await mcReq('bitcoin', 'accounts'))[0].publicKey));
  zBtc.getNetwork = async () => ((await mcReq('bitcoin', 'network')).mainnet ? 'livenet' : 'testnet');
  zBtc.sendBitcoin = async (to, satoshis) => (await mcReq('bitcoin', 'sendNative', { to, amount: fmtUnits(satoshis, 8) })).txid;
  // v1.0.2: Bitcoin BIP-322 message signing (UniSat-style: returns the signature string).
  const btcSignMsg = zBtc.signMessage;
  zBtc.signMessage = async (message) => { const r = await btcSignMsg(message); return r.signature; };
  zBtc.getBalance = async () => { const r = await mcReq('bitcoin', 'balance'); return { confirmed: Number(r.confirmed !== undefined ? r.confirmed : r.raw), unconfirmed: Number(r.unconfirmed || 0), total: Number(r.raw) }; };
  // v1.0.9: Bitcoin PSBT (BIP-174, P2WPKH). signPsbt(base64) returns the PSBT with
  // our partial signatures added (no broadcast); pushPsbt signs + finalises +
  // broadcasts; createPsbt builds an unsigned PSBT from our confirmed UTXOs.
  // Each opens its own approval window in background.js.
  zBtc.signPsbt = async (psbt) => mcReq('bitcoin', 'signPsbt', { psbt: typeof psbt === 'string' ? psbt : '' });
  zBtc.pushPsbt = async (psbt) => mcReq('bitcoin', 'pushPsbt', { psbt: typeof psbt === 'string' ? psbt : '' });
  zBtc.createPsbt = async (to, amount) => mcReq('bitcoin', 'createPsbt', { to, amount: String(amount) });
  // TRON: TIP-1193-style request(); zync-shaped (not window.tronLink / TronWeb).
  zTron.request = async ({ method }) => {
    if (method === 'tron_requestAccounts') return [(await zTron.connect()).address];
    if (method === 'tron_accounts') return zTron.getAccounts();
    throw Object.assign(new Error('Unsupported TRON method: ' + String(method)), { code: 4200 });
  };
  // v1.0.2: compat tronWeb surface on the same object (additive; request() above is kept).
  // tronWeb.ready / defaultAddress track the connection; trx.sign signs a message string
  // or a TRON transaction object (v1.0.9); contract calls are implemented in v1.0.9.
  Object.defineProperty(zTron, 'ready', { get: () => zTron.isConnected, configurable: true });
  Object.defineProperty(zTron, 'defaultAddress', { get: () => zTron.address ? { base58: zTron.address, hex: '0x' + toHex(b58decode(zTron.address).slice(0, 21)) } : { base58: false, hex: false }, configurable: true });
  // v1.0.9: TRON transaction signing + contract calls (TronGrid).
  // trx.sign(string) signs a message; trx.sign(txObject) signs the transaction
  // object and returns the signature hex (TronWeb shape); sendRawTransaction
  // broadcasts a signed transaction object. contract(abi, address) returns a
  // proxy: each ABI function is callable and returns { send(opts), call() } —
  // encoding happens in background.js (ethers lives there), so the page never
  // needs its own ABI coder.
  zTron.tronWeb = {
    get ready() { return zTron.isConnected; },
    get defaultAddress() { return zTron.defaultAddress; },
    trx: {
      sign: async (tx) => {
        if (typeof tx === 'string') { const r = await mcReq('tron', 'signMessage', { message: tx, encoding: 'utf8' }); return '0x' + r.signature; }
        if (tx && typeof tx === 'object') { const r = await mcReq('tron', 'signTransaction', { transaction: tx }); return '0x' + r.signature; }
        throw Object.assign(new Error('trx.sign needs a message string or a TRON transaction object.'), { code: -32602 });
      },
      sendRawTransaction: async (signedTx) => mcReq('tron', 'broadcastTransaction', { signedTransaction: signedTx }),
      getBalance: async () => { const r = await mcReq('tron', 'balance'); return Number(r.raw); } // sun
    },
    contract: (abi, address) => {
      if (!Array.isArray(abi) || !address) throw Object.assign(new Error('contract(abi, address) needs an ABI array and a contract address.'), { code: -32602 });
      const proxy = { address };
      for (const fn of abi) {
        if (!fn || fn.type !== 'function' || !fn.name) continue;
        proxy[fn.name] = (...args) => ({
          send: async (opts) => mcReq('tron', 'contractCall', { contractAddress: address, abi, functionName: fn.name, args, feeLimit: opts && opts.feeLimit, callValue: opts && opts.callValue }),
          call: async () => mcReq('tron', 'contractCallRead', { contractAddress: address, abi, functionName: fn.name, args })
        });
      }
      return proxy;
    }
  };
  // v1.0.2: Sui transaction signing. Input: BCS TransactionData bytes (Uint8Array),
  // a base64 string, a 0x-hex string, or { transactionBlockBytes }. Returns
  // { signature, transactionBlockBytes } — signing only, nothing is executed/broadcast.
  zSui.signTransaction = async (input) => {
    let tx = input && typeof input === 'object' && !(input instanceof Uint8Array) ? (input.transactionBlockBytes !== undefined ? input.transactionBlockBytes : input.transaction) : input;
    let b64tx;
    if (tx instanceof Uint8Array) b64tx = b64enc(tx);
    else if (typeof tx === 'string' && tx.startsWith('0x')) b64tx = b64enc(Uint8Array.from(tx.slice(2).match(/../g).map((h) => parseInt(h, 16))));
    else if (typeof tx === 'string') b64tx = tx;
    else throw Object.assign(new Error('signTransaction needs BCS transaction bytes (Uint8Array, 0x hex or base64).'), { code: -32602 });
    return mcReq('sui', 'signTransaction', { transactionBlockBytes: b64tx });
  };
  // v1.0.9: Sui sign-and-execute. Same input shape as signTransaction; signs a
  // dApp-built PTB AND executes it (approval-gated, blind-signing warning in
  // background.js). zSui.sendNative builds a native transfer and sends it
  // (v1.0.9: real send, not sign-only).
  zSui.signAndSendTransaction = async (input) => {
    let tx = input && typeof input === 'object' && !(input instanceof Uint8Array) ? (input.transactionBlockBytes !== undefined ? input.transactionBlockBytes : input.transaction) : input;
    let b64tx;
    if (tx instanceof Uint8Array) b64tx = b64enc(tx);
    else if (typeof tx === 'string' && tx.startsWith('0x')) b64tx = b64enc(Uint8Array.from(tx.slice(2).match(/../g).map((h) => parseInt(h, 16))));
    else if (typeof tx === 'string') b64tx = tx;
    else throw Object.assign(new Error('signAndSendTransaction needs BCS transaction bytes (Uint8Array, 0x hex or base64).'), { code: -32602 });
    return mcReq('sui', 'executeTransaction', { transactionBlockBytes: b64tx });
  };
  provider.sui = zSui; provider.aptos = zAptos; provider.tron = zTron; provider.tronLink = zTron; provider.near = zNear; provider.bitcoin = zBtc;
  // ---- TON (v1.0.9, wallet v4r2, TON Connect) -------------------------------------
  // zync-shaped provider (not the TON Connect bridge protocol — that runs over a
  // bridge URL, not window.ton). connect(network?) opens the TON approval
  // (testnet default; pass 'mainnet' for mainnet). sendTransaction takes TON
  // Connect messages [{ address, amount (nanotons string), payload?, stateInit? }]
  // + validUntil (unix seconds, within the next hour). signData signs a base64
  // BoC (its root-cell hash) or plain text (SHA-256 of the text). Every connect, signature
  // and send opens its own approval window in background.js; balance is
  // grant-gated and read-only. window.ton is installed only if free (never
  // overwrites another wallet's TON provider).
  const zTon = {
    isZyncWallet: true, isDwifWallet: true, family: 'ton', address: null, publicKey: null, network: null, isConnected: false,
    _l: {},
    on(ev, fn) { (zTon._l[ev] = zTon._l[ev] || []).push(fn); return zTon; },
    off(ev, fn) { if (zTon._l[ev]) zTon._l[ev] = zTon._l[ev].filter((f) => f !== fn); return zTon; },
    _emit(ev, d) { (zTon._l[ev] || []).forEach((f) => { try { f(d); } catch (e) {} }); },
    _apply(r) { const was = zTon.address; zTon.address = r.address; zTon.publicKey = r.publicKey; zTon.network = r.network; zTon.isConnected = true; if (was !== r.address) zTon._emit('accountsChanged', [r.address]); return r; },
    _disconnectLocal(err) { zTon.address = null; zTon.publicKey = null; zTon.isConnected = false; zTon._emit('disconnect', err || { code: 4900, message: 'Provider disconnected' }); zTon._emit('accountsChanged', []); },
    connect: async (network) => zTon._apply(await request('ton:connect', [{ network: network || 'testnet' }])),
    disconnect: async () => { await request('ton:disconnect', []).catch(() => {}); zTon._disconnectLocal(); },
    getAccounts: async () => { const a = await request('ton:accounts', []).catch(() => []); if (a.length) zTon._apply(a[0]); return a.map((x) => x.address); },
    getAccount: async () => { const a = await zTon.getAccounts(); if (!a.length) throw Object.assign(new Error('Not connected'), { code: 4100 }); return { address: a[0], publicKey: zTon.publicKey }; },
    getNetwork: async () => { const n = await request('ton:network', []).catch(() => null); return n || (zTon.network ? { network: zTon.network } : null); },
    getBalance: async () => { const r = await request('ton:balance', []); return { address: r.address, balance: r.raw, formatted: r.balance, symbol: r.symbol, chainId: r.chainId }; },
    signData: async (data) => request('ton:signData', [{ data: typeof data === 'string' ? data : b64enc(data) }]),
    signMessage: async (message) => { const text = typeof message === 'string' ? message : new TextDecoder().decode(message); return zTon.signData(text); },
    sendTransaction: async (input) => request('ton:sendTransaction', [input || {}])
  };
  provider.ton = zTon;
  if (typeof window !== 'undefined' && !window.ton) window.ton = zTon;
  // v1.0.2: page-level disconnect (EIP-1193 `disconnect` from content.js, e.g. revoke /
  // lock). Clears every chain provider's local state and re-emits `disconnect` on each,
  // so Solana / Sui / Aptos / TRON / NEAR / Bitcoin listeners hear it too — the same
  // ProviderRpcError (code 4900) the EVM provider emits. (Function declaration: hoisted,
  // so the DWIF_WALLET_EVENT handler registered earlier can call it.)
  function pageDisconnect(err) {
    const e = err || { code: 4900, message: 'Provider disconnected' };
    solAccount = null; solanaProvider.publicKey = null; solanaProvider.isConnected = false; solEmit('disconnect', e); solEmit('change', { accounts: [] });
    for (const P of [zSui, zAptos, zTron, zNear, zBtc, zTon]) P._disconnectLocal(e); if (typeof zSubstrate !== 'undefined') zSubstrate._disconnectLocal(e);
    suiAcct = null; suiEmit('change', { accounts: [] }); suiEmit('disconnect', e);
    aptosAcct = null; aptosEmit('change', { accounts: [] }); aptosEmit('disconnect', e);
  }
  // v1.0.2: zync sub-provider surface (same objects as window.zyncWallet.<chain>).
  // Always present under window.zyncWallet.okxwallet; in takeover mode window.okxwallet
  // is the EVM provider itself (existing behaviour, kept), so its .<chain> properties
  // resolve to these same objects. Never overwrites another installed wallet's
  // provider (takeover alias logic above only installs it when window.okxwallet
  // is absent or already ours).
  const okxWallet = { ethereum: provider, solana: solanaProvider, bitcoin: zBtc, sui: zSui, aptos: zAptos, tronLink: zTron, ton: zTon };
  provider.okxwallet = okxWallet;
  // Sui wallet-standard (connect + personal-message signing + v1.0.2 transaction signing).
  let suiAcct = null; const suiL = {};
  const suiEmit = (ev, d) => (suiL[ev] || []).forEach((f) => { try { f(d); } catch (e) {} });
  const SUI_CHAINS = ['sui:devnet', 'sui:testnet', 'sui:mainnet'];
  async function suiConnect() { const r = await zSui.connect(); suiAcct = { address: r.address, publicKey: b64dec(r.publicKey), chains: SUI_CHAINS, features: ['sui:signPersonalMessage', 'sui:signTransaction', 'sui:signAndSendTransaction'], label: 'zync' }; suiEmit('change', { accounts: [suiAcct] }); return suiAcct; }
  const suiWallet = {
    version: '1.0.0', name: 'zync Wallet', icon: EIP6963_INFO.icon, chains: SUI_CHAINS,
    get accounts() { return suiAcct ? [suiAcct] : []; },
    features: {
      'standard:connect': { version: '1.0.0', connect: async () => ({ accounts: [await suiConnect()] }) },
      'standard:disconnect': { version: '1.0.0', disconnect: async () => { await zSui.disconnect(); suiAcct = null; suiEmit('change', { accounts: [] }); } },
      'standard:events': { version: '1.0.0', on: (ev, fn) => { (suiL[ev] = suiL[ev] || []).push(fn); return () => { suiL[ev] = (suiL[ev] || []).filter((f) => f !== fn); }; } },
      'sui:signPersonalMessage': { version: '1.1.0', signPersonalMessage: async ({ message }) => { const mb = message instanceof Uint8Array ? message : new TextEncoder().encode(String(message)); const r = await zSui.signMessage(mb); return { bytes: b64enc(mb), signature: r.signature }; } },
      // v1.0.2: Sui transaction signing (signing only — nothing is executed/broadcast).
      'sui:signTransaction': { version: '1.0.0', signTransaction: async ({ transactionBlockBytes }) => { const r = await zSui.signTransaction(transactionBlockBytes); return { signature: r.signature, transactionBlockBytes: r.transactionBlockBytes }; } },
      // v1.0.9: Sui sign-and-execute (signs a dApp-built PTB AND executes it).
      'sui:signAndSendTransaction': { version: '1.0.0', signAndSendTransaction: async ({ transactionBlockBytes }) => { const r = await zSui.signAndSendTransaction(transactionBlockBytes); return { digest: r.digest, signature: r.signature, transactionBlockBytes }; } }
    }
  };
  registerStdWallet(suiWallet);
  // Aptos wallet-standard (v1.0.2, additive: the Petra-style zAptos provider above is kept).
  // AIP-62 signMessage shape + the new signTransaction feature.
  let aptosAcct = null; const aptosL = {};
  const aptosEmit = (ev, d) => (aptosL[ev] || []).forEach((f) => { try { f(d); } catch (e) {} });
  const APTOS_CHAINS = ['aptos:devnet', 'aptos:testnet', 'aptos:mainnet'];
  async function aptosConnect() { const r = await zAptos.connect(); aptosAcct = { address: r.address, publicKey: b64dec(r.publicKey), chains: APTOS_CHAINS, features: ['aptos:signMessage', 'aptos:signTransaction', 'aptos:signAndSubmitTransaction'], label: 'zync' }; aptosEmit('change', { accounts: [aptosAcct] }); return aptosAcct; }
  const aptosWallet = {
    version: '1.0.0', name: 'zync Wallet', icon: EIP6963_INFO.icon, chains: APTOS_CHAINS,
    get accounts() { return aptosAcct ? [aptosAcct] : []; },
    features: {
      'standard:connect': { version: '1.0.0', connect: async () => ({ accounts: [await aptosConnect()] }) },
      'standard:disconnect': { version: '1.0.0', disconnect: async () => { await zAptos.disconnect(); aptosAcct = null; aptosEmit('change', { accounts: [] }); } },
      'standard:events': { version: '1.0.0', on: (ev, fn) => { (aptosL[ev] = aptosL[ev] || []).push(fn); return () => { aptosL[ev] = (aptosL[ev] || []).filter((f) => f !== fn); }; } },
      'aptos:signMessage': { version: '1.0.0', signMessage: async (input) => zAptos.signMessage(input) },
      'aptos:signTransaction': { version: '1.0.0', signTransaction: async ({ transaction, rawTransaction }) => zAptos.signTransaction(transaction !== undefined ? transaction : rawTransaction) },
      // v1.0.9: Aptos sign-and-submit (signs a dApp-built RawTransaction AND submits it).
      'aptos:signAndSubmitTransaction': { version: '1.0.0', signAndSubmitTransaction: async ({ transaction, rawTransaction }) => zAptos.signAndSubmitTransaction(transaction !== undefined ? transaction : rawTransaction) }
    }
  };
  registerStdWallet(aptosWallet);
  // ---- Cosmos / Injective: Keplr-compatible (v1.0.4) --------------------------------
  // window.keplr is installed only if free (never overwrites real Keplr) and only in
  // takeover/compat identity mode; zync-native mode removes ours. The same object is
  // always at window.zyncWallet.keplr / .cosmos / .injective. Every enable/sign/
  // broadcast is approval-gated in background; mainnet shows REAL VALUE.
  const keplrReq = (op, params) => request('keplr:' + op, params || []);
  function offlineSigner(chainId, aminoOnly) {
    const signer = {
      getAccounts: async () => {
        const k = await keplrObj.getKey(chainId);
        return [{ address: k.bech32Address, algo: k.algo, pubkey: k.pubKey }];
      },
      signAmino: async (signerAddress, signDoc) => keplrObj.signAmino(chainId, signerAddress, signDoc, {}),
      signDirect: async (signerAddress, signDoc) => {
        if (aminoOnly) throw Object.assign(new Error('signDirect not available on amino-only signer.'), { code: 4200 });
        return keplrObj.signDirect(chainId, signerAddress, signDoc, {});
      }
    };
    return signer;
  }
  const keplrObj = {
    isZyncWallet: true, isDwifWallet: true, version: '1.0.10', mode: 'extension',
    defaultOptions: { sign: { preferNoSetFee: false, preferNoSetMemo: false, disableBalanceCheck: false } },
    enable: async (chainIds) => { await keplrReq('enable', [chainIds]); },
    disable: async (chainIds) => { await keplrReq('disable', [chainIds]); },
    getKey: async (chainId) => {
      const k = await keplrReq('getKey', [chainId]);
      return { name: k.name, algo: k.algo, pubKey: b64dec(k.pubKey), address: b64dec(k.address), bech32Address: k.bech32Address, ethereumHexAddress: k.ethereumHexAddress, isNanoLedger: false, isKeystone: false };
    },
    signAmino: async (chainId, signer, signDoc, signOptions) => keplrReq('signAmino', [chainId, signer, signDoc, signOptions || {}]),
    signDirect: async (chainId, signer, signDoc, signOptions) => {
      const r = await keplrReq('signDirect', [chainId, signer, {
        bodyBytes: b64enc(signDoc.bodyBytes), authInfoBytes: b64enc(signDoc.authInfoBytes),
        chainId: signDoc.chainId || chainId, accountNumber: String(signDoc.accountNumber)
      }, signOptions || {}]);
      return {
        signed: { bodyBytes: b64dec(r.signed.bodyBytes), authInfoBytes: b64dec(r.signed.authInfoBytes), chainId: r.signed.chainId, accountNumber: BigInt(r.signed.accountNumber) },
        signature: r.signature
      };
    },
    signArbitrary: async (chainId, signer, data) => {
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      return keplrReq('signArbitrary', [chainId, signer, b64enc(bytes)]);
    },
    verifyArbitrary: async (chainId, signer, data, signature) => {
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      return keplrReq('verifyArbitrary', [chainId, signer, b64enc(bytes), signature]);
    },
    experimentalSuggestChain: async (chainInfo) => { await keplrReq('experimentalSuggestChain', [chainInfo]); },
    sendTx: async (chainId, tx, mode) => {
      const r = await keplrReq('sendTx', [chainId, b64enc(tx), mode || 'sync']);
      const hash = String(r.txhash || r.hash || '');
      return Uint8Array.from(hash.match(/../g) || [], (h) => parseInt(h, 16));
    },
    getOfflineSigner: (chainId) => offlineSigner(chainId, false),
    getOfflineSignerOnlyAmino: (chainId) => offlineSigner(chainId, true),
    getOfflineSignerAuto: async (chainId) => offlineSigner(chainId, false),
    getChainInfosWithoutEndpoints: async () => keplrReq('getChainInfosWithoutEndpoints', []),
    experimentalSignEIP712CosmosTx_v0: async () => { throw Object.assign(new Error('EIP-712 Cosmos tx signing not supported yet; use signAmino/signDirect.'), { code: 4200 }); },
    getEnigmaUtils: async () => { throw Object.assign(new Error('Enigma/Secret utils not supported.'), { code: 4200 }); },
    getSecret20ViewingKey: async () => { throw Object.assign(new Error('Secret viewing keys not supported.'), { code: 4200 }); }
  };
  provider.keplr = keplrObj; provider.cosmos = keplrObj; provider.injective = keplrObj;
  okxWallet.cosmos = keplrObj; okxWallet.keplr = keplrObj;
  let keplrOurs = false;
  function applyKeplrGlobal() {
    if (currentMode === 'takeover') {
      if (!window.keplr || window.keplr === keplrObj) { window.keplr = keplrObj; keplrOurs = true; }
    } else if (keplrOurs && window.keplr === keplrObj) {
      try { delete window.keplr; } catch (e) { window.keplr = undefined; }
      keplrOurs = false;
    }
  }
  applyKeplrGlobal();
  window.addEventListener('message', (event) => {
    if (event.source === window && event.data && event.data.channel === 'DWIF_WALLET_CONFIG') setTimeout(applyKeplrGlobal, 0);
  });
  try { window.dispatchEvent(new Event('keplr_keystorechange')); } catch (e) {}

  // ---- Substrate: polkadot.js-compatible (v1.0.4) ------------------------------------
  // Honest enumeration: window.injectedWeb3['zync-wallet'] (never impersonates
  // 'polkadot-js'). enable(origin) -> { accounts, signer, metadata } per polkadot.js
  // extension interface. sr25519 signing approval-gated; mainnet REAL VALUE.
  const subReq = (op, p) => request('substrate:' + op, [p || {}]);
  const zSubstrate = famProvider('substrate');
  provider.substrate = zSubstrate; provider.polkadot = zSubstrate;
  okxWallet.substrate = zSubstrate;
  let subAccounts = [];
  const injected = {
    version: '1.0.10',
    enable: async (origin) => {
      const r = await subReq('enable', {});
      subAccounts = r.accounts || [];
      return {
        accounts: {
          get: async () => { subAccounts = await subReq('accounts', {}); return subAccounts; },
          subscribe: (cb) => { subReq('accounts', {}).then((a) => { subAccounts = a; try { cb(a); } catch (e) {} }).catch(() => {}); return () => {}; }
        },
        signer: {
          signPayload: async (payload) => subReq('signPayload', { payload }),
          signRaw: async (raw) => subReq('signRaw', { address: raw.address, data: raw.data, type: raw.type, id: raw.id })
        },
        metadata: {
          get: async () => [],
          provide: async () => false
        },
        provider: zSubstrate
      };
    }
  };
  provider.injectedWeb3 = { 'zync-wallet': injected };
  window.injectedWeb3 = window.injectedWeb3 || {};
  if (!window.injectedWeb3['zync-wallet']) window.injectedWeb3['zync-wallet'] = injected;
})();
