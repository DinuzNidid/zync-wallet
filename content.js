// Content script (ISOLATED world) — the dApp bridge, zync Wallet v1.0.3.
// Forwards window.postMessage requests from inject.js (MAIN world, registered
// in manifest.json) to background.js via chrome.runtime messaging, and returns
// the response. It never sees a seed or private key and never approves anything.
// It also turns wallet state changes (chain switch, connect/revoke, lock/unlock)
// into EIP-1193 events (chainChanged / accountsChanged / disconnect) for the page.
// v1.0.2: when the connected accounts go from non-empty to [] (revoke, lock,
// auto-lock), the page also gets a `disconnect` event carrying a ProviderRpcError
// (code 4900, "Provider disconnected"), alongside the accountsChanged [] event.
// Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026
(function () {
  const TARGET = (location.origin && location.origin !== 'null') ? location.origin : '*';

  function ask(method, params) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: 'provider_request', method, params: params || [] }, (res) => {
          void chrome.runtime.lastError; // swallow "receiving end does not exist"
          resolve(res || { ok: false });
        });
      } catch (e) { resolve({ ok: false }); }
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.channel !== 'DWIF_WALLET_BRIDGE' || typeof data.method !== 'string') return;
    chrome.runtime.sendMessage(
      { type: 'provider_request', method: data.method, params: data.params === undefined ? [] : data.params },
      (response) => {
        const lastErr = chrome.runtime.lastError;
        const res = response || { ok: false, error: lastErr ? lastErr.message : 'No response from wallet background.' };
        window.postMessage({
          channel: 'DWIF_WALLET_BRIDGE_RESPONSE',
          id: data.id,
          ok: !!res.ok,
          result: res.result,
          error: res.error,
          code: res.code
        }, TARGET);
      }
    );
  });

  // ---- wallet events -> page ----
  let lastChain = null;
  let lastAccounts = null;
  function emit(event, data) { window.postMessage({ channel: 'DWIF_WALLET_EVENT', event, data }, TARGET); }
  async function sync(initial) {
    const c = await ask('eth_chainId');
    const a = await ask('eth_accounts');
    if (c.ok && typeof c.result === 'string') {
      if (lastChain !== null && c.result !== lastChain) emit('chainChanged', c.result);
      if (initial) emit('connect', { chainId: c.result });
      lastChain = c.result;
    }
    if (a.ok && Array.isArray(a.result)) {
      const key = JSON.stringify(a.result);
      if (lastAccounts !== null && key !== lastAccounts) {
        emit('accountsChanged', a.result);
        // v1.0.2: EIP-1193 disconnect — the site was connected and now has no accounts
        // (permission revoked in the popup, or the wallet locked / auto-locked).
        let was = null; try { was = JSON.parse(lastAccounts); } catch (e) {}
        if (Array.isArray(was) && was.length && a.result.length === 0) emit('disconnect', { code: 4900, message: 'Provider disconnected' });
      }
      lastAccounts = key;
    }
  }
  // Compatibility mode (coexist = zync-native / takeover = OKX+MetaMask compat / eip6963) chosen in the popup; inject.js applies it.
  function pushMode(mode) { window.postMessage({ channel: 'DWIF_WALLET_CONFIG', mode }, TARGET); }
  // v1.0.3 identity switch: OKX compat (takeover) by default. Compat-list sites force takeover;
  // native-list sites force zync-native (coexist); everywhere else saved mode (default takeover).
  function loadMode() {
    try {
      chrome.storage.local.get(['dwif_compat_mode', 'dwif_compat_sites', 'dwif_native_sites'], (r) => {
        void chrome.runtime.lastError;
        const sites = r && Array.isArray(r.dwif_compat_sites) ? r.dwif_compat_sites : [];
        const saved = r && r.dwif_compat_mode;
        const base = (saved === 'takeover' || saved === 'coexist' || saved === 'eip6963') ? saved : 'takeover';
        const native = r && Array.isArray(r.dwif_native_sites) ? r.dwif_native_sites : [];
        pushMode(native.includes(location.origin) ? 'coexist' : (sites.includes(location.origin) ? 'takeover' : base));
      });
    } catch (e) {}
  }
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.dwif_chain_id || changes.dwif_permissions || changes.dwif_state_tick) sync(false);
      if (changes.dwif_compat_mode || changes.dwif_compat_sites || changes.dwif_native_sites) loadMode();
    });
  } catch (e) {}
  loadMode();
  sync(true);
})();
