// Popup UI for zync Wallet v1.0.9 — testnet-first, mainnet opt-in.
// Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026
// Never logs or stores a seed phrase / private key. All crypto work is in background.js.
// Default network is Sepolia testnet. Mainnet chains are listed below, but
// selecting one shows a MAINNET — REAL VALUE warning and needs a confirm.
// v0.3.4: the chain table lives only in background.js; the popup asks for it (get_networks).
// v0.3.5: custom networks (added by a site through wallet_addEthereumChain + approval) are listed, always real-value, removable here.
let NETWORKS = [];
const EXPECTED_EVM = '0xE3da2F9545d560873646E6C5CbD9f2cb9a5863D1';

function send(msg) {
  return new Promise((resolve) => chrome.runtime.sendMessage(msg, (r) => resolve(r || { ok: false, error: 'no response' })));
}
function el(id) { return document.getElementById(id); }
function showMsg(text, isErr) {
  const m = el('import-message');
  m.textContent = text;
  m.className = isErr ? 'bad' : 'ok';
}

// v0.3.8 (🔬 zync + 🦞): demo UX cherry-picks — hero card, tabs, network pills,
// account cards, token row. Presentation only; every action reuses the existing
// background messages and confirm flows. No mock data, no new signing surface.
let ACTIVE_TAB = 'wallet';
let LAST_ADDRESS = null;
function truncateAddr(a) { return a && a.length > 14 ? a.slice(0, 8) + '…' + a.slice(-6) : (a || '—'); }
function applyTabs() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ACTIVE_TAB));
  document.querySelectorAll('[data-pane]').forEach((p) => {
    if (document.body.dataset.state !== 'unlocked') {
      p.style.display = p.id === 'wallet-section' ? '' : 'none';
      return;
    }
    if (!p.dataset.forceHidden) p.style.display = p.dataset.pane === ACTIVE_TAB ? '' : 'none';
  });
}
function renderIdenticon(addr) {
  const box = el('hdr-identicon'); if (!box || !addr) return;
  let h = 2166136261;
  for (let i = 0; i < addr.length; i++) { h ^= addr.charCodeAt(i); h = Math.imul(h, 16777619); }
  const hue = Math.abs(h) % 360;
  const fg = 'hsl(' + hue + ', 70%, 60%)';
  const bg = '#18181B';
  let rects = '<rect width="28" height="28" fill="' + bg + '"/>';
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 3; x++) {
      h = Math.imul(h ^ (y * 7 + x), 16777619);
      if ((h & 1) === 0) {
        rects += '<rect x="' + (4 + x * 4) + '" y="' + (4 + y * 4) + '" width="4" height="4" fill="' + fg + '"/>';
        if (x < 2) rects += '<rect x="' + (4 + (4 - x) * 4) + '" y="' + (4 + y * 4) + '" width="4" height="4" fill="' + fg + '"/>';
      }
    }
  }
  box.innerHTML = '<svg viewBox="0 0 28 28" width="28" height="28">' + rects + '</svg>';
}
function renderHero(status, current, balText) {
  const hero = el('hero'); if (!hero) return;
  const addr = status.address || status.storedAddress;
  LAST_ADDRESS = addr || null;
  hero.hidden = !(status.hasWallet && status.unlocked && addr);
  if (!status.hasWallet || !status.unlocked || !addr) return;
  const pill = el('hero-net');
  pill.textContent = (current && current.isMainnet ? 'MAINNET — REAL VALUE' : 'TESTNET') + (current ? ' · ' + current.name : '');
  pill.classList.toggle('mainnet', !!(current && current.isMainnet));
  el('hero-balance').textContent = balText || '0'; // v1.0.8-fixed: zero-balance wallets show 0, not '—'.
  el('hero-symbol').textContent = current ? current.symbol : '';
  el('hero-addr').textContent = truncateAddr(addr) + ' · #' + (status.accountIndex || 0);
  el('receive-addr').textContent = addr;
  const hdrName = el('hdr-acct-name');
  if (hdrName) hdrName.innerHTML = 'Account #' + (status.accountIndex || 0) + ' <span class="chev">▾</span>';
  const hdrAddr = el('hdr-acct-addr');
  if (hdrAddr) hdrAddr.textContent = truncateAddr(addr);
  renderIdenticon(addr);
  const lockSvg = status.unlocked
    ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>'
    : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';
  el('qa-lock').innerHTML = '<span class="ico">' + lockSvg + '</span>' + (status.unlocked ? 'Lock' : 'Unlock');
}
function renderPills(status) {
  const wrap = el('network-pills'); if (!wrap) return;
  wrap.textContent = '';
  const groups = [['Testnets', (n) => !n.isMainnet && !n.isCustom], ['Mainnets — REAL VALUE', (n) => n.isMainnet && !n.isCustom], ['Custom — REAL VALUE', (n) => n.isCustom]];
  for (const [label, pred] of groups) {
    const nets = NETWORKS.filter(pred); if (!nets.length) continue;
    const l = document.createElement('div'); l.className = 'pill-group-label'; l.textContent = label; wrap.appendChild(l);
    for (const n of nets) {
      const b = document.createElement('button'); b.type = 'button';
      b.className = 'pill' + (n.isMainnet ? ' mainnet' : '') + (n.chainId === (status.chainId || 11155111) ? ' active' : '');
      b.textContent = n.name + ' · ' + n.symbol;
      b.addEventListener('click', () => { const sel = el('network-select'); sel.value = String(n.chainId); sel.dispatchEvent(new Event('change')); });
      wrap.appendChild(b);
    }
  }
}
function renderAccountCards(accounts, active) {
  const wrap = el('account-cards'); if (!wrap) return;
  wrap.textContent = '';
  for (const a of accounts || []) {
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'acct-card' + (a.index === active ? ' active' : '');
    const ico = document.createElement('span'); ico.className = 'token-ico'; ico.textContent = '#' + a.index;
    const grow = document.createElement('span'); grow.className = 'grow';
    const t = document.createElement('div'); t.textContent = 'Account #' + a.index + (a.index === active ? ' · active' : '');
    const m = document.createElement('div'); m.className = 'mono'; m.textContent = a.address;
    grow.appendChild(t); grow.appendChild(m); b.appendChild(ico); b.appendChild(grow);
    b.addEventListener('click', () => switchAccount(a.index));
    wrap.appendChild(b);
  }
}

async function refresh() {
  const status = await send({ type: 'get_status' });
  // v1.0.8-fixed: version display reads from the background (manifest) at runtime, never hardcoded.
  const verEl = el('app-version');
  if (verEl) { let v = status.version; if (!v && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getManifest) { try { v = chrome.runtime.getManifest().version; } catch (e) { /* keep the static fallback text */ } } if (v) verEl.textContent = 'v' + v; }
  const has = !!status.hasWallet;
  const unlocked = !!status.unlocked;
  document.body.dataset.state = !has ? 'empty' : unlocked ? 'unlocked' : 'locked';
  const hdr = el('app-header'); if (hdr) hdr.hidden = !(has && unlocked);
  const tabsEl = el('tabs'); if (tabsEl) tabsEl.hidden = !(has && unlocked);
  const lockHero = el('lock-hero'); if (lockHero) lockHero.hidden = has && unlocked;
  const ws = el('wallet-status');
  if (ws) {
    ws.hidden = has && !unlocked;
    ws.textContent = !has
      ? 'Import your seed phrase to get started.'
      : unlocked
        ? 'Unlocked · ' + (status.address || '')
        : 'Wallet locked.';
  }
  el('import-form').hidden = has;
  el('unlock-form').hidden = !has || unlocked;
  el('lock-btn').hidden = !has || !unlocked;
  el('forget-btn').hidden = !has;
  const shownAddress = status.address || status.storedAddress;
  if (has && unlocked && shownAddress && shownAddress.toLowerCase() !== EXPECTED_EVM.toLowerCase()) {
    // v1.0.8-fixed: reworded — this note is a sanity check against the dwif reference address, not an import error.
    // It is expected for any seed other than the dwif reference seed; it does not mean the import failed.
    showMsg('Note: the active address differs from the reference dwif EVM address — this is expected for any seed other than the dwif reference seed, and does not mean the import failed' + ((status.accountIndex || status.hasPassphrase) ? ' (account #' + (status.accountIndex || 0) + (status.hasPassphrase ? ', passphrase wallet' : '') + ').' : '.'), true);
  }
  el('connected-address').textContent = 'Wallet EVM address: ' + (shownAddress || '—') + (has ? '  (account #' + (status.accountIndex || 0) + (status.hasPassphrase ? ', passphrase' : '') + ')' : '');
  const accSec = el('accounts-section'); accSec.hidden = !(has && unlocked);
  if (has && unlocked) {
    const ar = await send({ type: 'get_accounts' });
    const asel = el('account-select');
    if (ar.ok && document.activeElement !== asel) {
      asel.textContent = '';
      for (const a of ar.accounts) { const o = document.createElement('option'); o.value = String(a.index); o.textContent = '#' + a.index + '  ' + a.address; asel.appendChild(o); }
      if (ar.active >= ar.accounts.length) { const o = document.createElement('option'); o.value = String(ar.active); o.textContent = '#' + ar.active + '  ' + (status.address || ''); asel.appendChild(o); }
      asel.value = String(ar.active);
      renderAccountCards(ar.accounts, ar.active);
    }
  }

  const nr = await send({ type: 'get_networks' });
  const nextNets = (nr && nr.networks) || [];
  const sig = (l) => l.map((n) => n.chainId + ':' + n.name).join('|');
  const rebuild = sig(nextNets) !== sig(NETWORKS);
  NETWORKS = nextNets;
  const sel = el('network-select');
  if ((rebuild || !sel.options.length) && NETWORKS.length) {
    sel.textContent = '';
    const testGroup = document.createElement('optgroup');
    testGroup.label = 'Testnets (default — Sepolia)';
    const mainGroup = document.createElement('optgroup');
    mainGroup.label = 'Mainnets — REAL VALUE, opt-in only';
    const customGroup = document.createElement('optgroup');
    customGroup.label = 'Custom networks — treated as REAL VALUE';
    for (const n of NETWORKS) {
      const o = document.createElement('option');
      o.value = String(n.chainId);
      o.textContent = (n.isCustom ? 'CUSTOM — ' : n.isMainnet ? 'MAINNET — ' : '') + n.name + ' (' + n.chainId + ') — ' + n.symbol;
      (n.isCustom ? customGroup : n.isMainnet ? mainGroup : testGroup).appendChild(o);
    }
    sel.appendChild(testGroup);
    sel.appendChild(mainGroup);
    if (customGroup.children.length) sel.appendChild(customGroup);
  }
  const customs = NETWORKS.filter((n) => n.isCustom);
  el('custom-section').hidden = !customs.length;
  const cl = el('custom-list'); cl.textContent = '';
  for (const n of customs) {
    const row = document.createElement('div'); row.className = 'site-row';
    const label = document.createElement('span'); label.textContent = n.name + ' (' + n.chainId + ', ' + n.symbol + ')\n' + n.rpc + (n.origin ? '\nadded via ' + n.origin : '');
    label.style.whiteSpace = 'pre-wrap';
    const btn = document.createElement('button'); btn.className = 'secondary'; btn.textContent = 'Remove';
    btn.addEventListener('click', async () => {
      if (!confirm('Remove the custom network ' + n.name + ' (' + n.chainId + ')? Sites must ask again (and you must approve) to add it back.')) return;
      const r = await send({ type: 'remove_custom_network', chainId: n.chainId });
      el('custom-note').textContent = r.ok ? 'Removed ' + n.name + '.' : 'Could not remove: ' + (r.error || 'error');
      refresh();
    });
    row.appendChild(label); row.appendChild(btn); cl.appendChild(row);
  }
  if (document.activeElement !== sel) sel.value = String(status.chainId || 11155111); // don't fight an open dropdown
  const cm = el('compat-select');
  if (cm && document.activeElement !== cm && status.compatMode) cm.value = status.compatMode;
  const cs = el('compat-sites');
  if (cs) {
    cs.textContent = '';
    (status.compatSites || []).forEach((o) => {
      const row = document.createElement('div');
      const lab = document.createElement('span'); lab.textContent = o + ' ';
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Remove';
      b.addEventListener('click', async () => { await send({ type: 'remove_compat_site', origin: o }); refresh(); });
      row.appendChild(lab); row.appendChild(b); cs.appendChild(row);
    });
  }
  const ns = el('native-sites');
  if (ns) {
    ns.textContent = '';
    (status.nativeSites || []).forEach((o) => {
      const row = document.createElement('div');
      const lab = document.createElement('span'); lab.textContent = o + ' ';
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Remove';
      b.addEventListener('click', async () => { await send({ type: 'remove_native_site', origin: o }); refresh(); });
      row.appendChild(lab); row.appendChild(b); ns.appendChild(row);
    });
  }
  const current = NETWORKS.find((n) => n.chainId === (status.chainId || 11155111));
  const warnEl = el('mainnet-warning');
  if (warnEl) warnEl.hidden = !(current && current.isMainnet);
  let balText = null;
  if (shownAddress) {
    const bal = await send({ type: 'get_balance', address: shownAddress });
    if (bal.ok) balText = bal.balance;
    el('balance').textContent = bal.ok ? bal.balance + ' ' + (current ? current.symbol : '') : 'unavailable';
    if (!bal.ok) el('token-net').textContent = 'Balance unavailable (' + (bal.error || 'error') + ')';
  } else {
    el('balance').textContent = '—';
  }
  if (current) { el('token-name').textContent = current.symbol + ' · ' + current.name; el('token-net').textContent = (current.isMainnet ? 'MAINNET — REAL VALUE' : 'Testnet') + ' · chain ' + current.chainId; el('token-ico').textContent = current.symbol.slice(0, 2); }
  renderHero(status, current, balText);
  renderPills(status);
  applyTabs();

  const perms = await send({ type: 'get_permissions' });
  const sites = el('sites-list');
  sites.textContent = '';
  if (perms.origins && perms.origins.length) {
    for (const origin of perms.origins) {
      const row = document.createElement('div'); row.className = 'site-row';
      const label = document.createElement('span'); label.textContent = origin;
      const btn = document.createElement('button'); btn.className = 'secondary'; btn.textContent = 'Disconnect';
      btn.addEventListener('click', async () => { await send({ type: 'revoke_permission', origin }); refresh(); });
      row.appendChild(label); row.appendChild(btn); sites.appendChild(row);
    }
  } else { sites.textContent = 'No sites connected.'; }

  const log = await send({ type: 'get_bridge_log' });
  el('bridge-log').textContent = (log.entries && log.entries.length)
    ? log.entries.map((e) => e.time + '  ' + e.origin + '  ' + e.method + '  → ' + e.result).join('\n')
    : 'No requests yet.';
}

el('import-btn').addEventListener('click', async () => {
  const seed = el('seed-input').value.trim();
  const password = el('password-input').value;
  const words = seed ? seed.split(/\s+/).length : 0;
  if (![12, 15, 18, 21, 24].includes(words)) { showMsg('Enter a 12, 15, 18, 21 or 24 word seed phrase.', true); return; }
  if (!password || password.length < 8) { showMsg('Choose a password of at least 8 characters.', true); return; }
  if (password !== el('password-confirm').value) { showMsg('The two passwords do not match.', true); return; }
  showMsg('Importing…');
  const passphrase = el('passphrase-input').value;
  const r = await send({ type: 'import_wallet', seed, password, passphrase });
  // Clear the seed field immediately, whatever happened.
  el('seed-input').value = '';
  el('password-input').value = '';
  el('password-confirm').value = '';
  el('passphrase-input').value = '';
  if (r.ok) { showMsg('Imported. EVM address: ' + r.address); } else { showMsg('Import failed: ' + (r.error || 'unknown'), true); }
  refresh();
});

el('unlock-btn').addEventListener('click', async () => {
  const password = el('unlock-password').value;
  const r = await send({ type: 'unlock_wallet', password });
  el('unlock-password').value = '';
  if (r.ok) { showMsg('Unlocked.'); if (/[?&]unlock=1/.test(location.search)) setTimeout(() => { try { window.close(); } catch (e) {} }, 300); } else { showMsg('Unlock failed: ' + (r.error || 'wrong password?'), true); }
  refresh();
});

el('lock-btn').addEventListener('click', async () => { await send({ type: 'lock_wallet' }); showMsg('Locked.'); refresh(); });
el('forget-btn').addEventListener('click', async () => {
  if (!confirm('Forget this wallet in this browser? The encrypted seed will be deleted. Keep your backup safe.')) return;
  await send({ type: 'forget_wallet' });
  showMsg('Wallet forgotten in this browser.');
  refresh();
});

el('network-select').addEventListener('change', async (e) => {
  const target = NETWORKS.find((n) => n.chainId === Number(e.target.value));
  if (target && target.isMainnet) {
    const ok = confirm((target.isCustom ? 'CUSTOM NETWORK — treated as REAL VALUE.\n\nThis wallet cannot verify what this network is. RPC: ' + target.rpc + '\n\n' : 'MAINNET — REAL VALUE.\n\n') + 'You are switching to ' + target.name + ' (' + target.chainId + ', gas in ' + target.symbol + ').\nSigns and sends on this chain spend real funds.\n\nFLOP work stays TESTNET ONLY. The FLOP seed was pasted in chat once — do not fund mainnet addresses from it with large real value; use a fresh offline seed for real funds.\n\nSwitch to mainnet for this task?');
    if (!ok) { refresh(); return; }
  }
  await send({ type: 'set_chain', chainId: Number(e.target.value) });
  refresh();
});

async function switchAccount(index) {
  const r = await send({ type: 'set_account', index });
  el('account-note').textContent = r.ok ? 'Active account: #' + r.index + ' ' + r.address : 'Could not switch: ' + (r.error || 'error');
  refresh();
}
el('account-select').addEventListener('change', (e) => switchAccount(Number(e.target.value)));
el('account-go').addEventListener('click', () => {
  const v = el('account-index').value.trim();
  if (!/^\d+$/.test(v)) { el('account-note').textContent = 'Enter a whole number, 0 or higher.'; return; }
  switchAccount(Number(v));
});

el('compat-select').addEventListener('change', async (e) => {
  const r = await send({ type: 'set_compat', mode: e.target.value });
  el('compat-note').textContent = r.ok ? 'Saved. Reload open dApp tabs for the change to apply everywhere.' : 'Could not save: ' + (r.error || 'error');
  refresh();
});

el('compat-site-add').addEventListener('click', async () => {
  const inp = el('compat-site-input');
  const r = await send({ type: 'add_compat_site', origin: inp.value });
  el('compat-note').textContent = r.ok ? 'Site added. Reload that dApp tab.' : 'Could not add: ' + (r.error || 'error');
  if (r.ok) inp.value = '';
  refresh();
});

el('native-site-add').addEventListener('click', async () => {
  const inp = el('native-site-input');
  const r = await send({ type: 'add_native_site', origin: inp.value });
  el('compat-note').textContent = r.ok ? 'Native site added. Reload that dApp tab.' : 'Could not add: ' + (r.error || 'error');
  if (r.ok) inp.value = '';
  refresh();
});

document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => { ACTIVE_TAB = b.dataset.tab; applyTabs(); }));
el('qa-copy').addEventListener('click', async () => { if (LAST_ADDRESS) { try { await navigator.clipboard.writeText(LAST_ADDRESS); showMsg('Address copied.'); } catch (e) { showMsg('Copy failed — use Receive to see the full address.', true); } } });
el('qa-receive').addEventListener('click', () => { const p = el('receive-panel'); p.hidden = !p.hidden; });
el('qa-network').addEventListener('click', () => { ACTIVE_TAB = 'network'; applyTabs(); });
el('qa-lock').addEventListener('click', async () => { const st = await send({ type: 'get_status' }); if (st.unlocked) { await send({ type: 'lock_wallet' }); showMsg('Locked.'); } else { ACTIVE_TAB = 'wallet'; applyTabs(); const u = el('unlock-password'); if (u) u.focus(); } refresh(); });
if (el('qa-send')) el('qa-send').addEventListener('click', () => { ACTIVE_TAB = 'wallet'; applyTabs(); const inp = el('mc-to'); if (inp) { inp.scrollIntoView({ behavior: 'smooth', block: 'center' }); inp.focus(); } });
if (el('hdr-copy-btn')) el('hdr-copy-btn').addEventListener('click', () => el('qa-copy').click());
if (el('hdr-acct-btn')) el('hdr-acct-btn').addEventListener('click', () => { ACTIVE_TAB = 'wallet'; applyTabs(); const s = el('accounts-section'); if (s) s.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
if (el('hdr-net-btn')) el('hdr-net-btn').addEventListener('click', () => { ACTIVE_TAB = 'network'; applyTabs(); });
if (el('hdr-menu-btn') && el('hdr-dropdown')) {
  const mBtn = el('hdr-menu-btn'), dd = el('hdr-dropdown');
  mBtn.addEventListener('click', (e) => { e.stopPropagation(); const open = dd.hidden; dd.hidden = !open; mBtn.setAttribute('aria-expanded', String(open)); });
  document.addEventListener('click', (e) => { if (!dd.hidden && !dd.contains(e.target) && e.target !== mBtn) { dd.hidden = true; mBtn.setAttribute('aria-expanded', 'false'); } });
  if (el('menu-runner')) el('menu-runner').addEventListener('click', () => { dd.hidden = true; location.href = '/runner/'; });
  if (el('menu-sites')) el('menu-sites').addEventListener('click', () => { dd.hidden = true; ACTIVE_TAB = 'sites'; applyTabs(); });
  if (el('menu-lock')) el('menu-lock').addEventListener('click', async () => { dd.hidden = true; await send({ type: 'lock_wallet' }); showMsg('Locked.'); refresh(); });
  if (el('menu-settings')) el('menu-settings').addEventListener('click', () => { dd.hidden = true; ACTIVE_TAB = 'settings'; applyTabs(); });
}
if (el('dismiss-seed-banner') && el('seed-banner')) {
  el('dismiss-seed-banner').addEventListener('click', () => { el('seed-banner').hidden = true; });
}
if (el('unlock-password')) {
  const up = el('unlock-password'), ub = el('unlock-btn');
  const syncUnlockBtn = () => { if (ub) ub.classList.toggle('ready', up.value.length > 0); };
  up.addEventListener('input', syncUnlockBtn);
  up.addEventListener('keydown', (e) => { if (e.key === 'Enter' && ub) ub.click(); });
  if (el('unlock-eye')) {
    el('unlock-eye').addEventListener('click', () => {
      const show = up.type === 'password';
      up.type = show ? 'text' : 'password';
      el('unlock-eye').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  }
}

refresh();
setInterval(() => refresh(), 15000);

// ---- v1.0.0 multichain + native-origin auto-detect toggle -----------------
let MC_CHAINS = [], MC_ADDRS = null;
async function refreshMultichain(status) {
  const toggle = el('autodetect-toggle');
  if (toggle && document.activeElement !== toggle) toggle.checked = status.autodetect !== false;
  if (!MC_CHAINS.length) {
    const r = await send({ type: 'mc_chains' });
    MC_CHAINS = (r && r.chains) || [];
    const sel = el('mc-chain'); sel.textContent = '';
    for (const c of MC_CHAINS) { const o = document.createElement('option'); o.value = c.id; o.textContent = (c.mainnet ? 'MAINNET — ' : '') + c.name + ' · ' + c.symbol + (c.send ? '' : ' (no send yet)'); sel.appendChild(o); }
    sel.value = 'solana-devnet';
  }
  const box = el('mc-addresses');
  if (!status.unlocked) { box.textContent = 'Unlock to derive multichain addresses.'; MC_ADDRS = null; return; }
  const r = await send({ type: 'mc_addresses' });
  if (!r.ok) { box.textContent = 'Could not derive: ' + (r.error || 'error'); return; }
  MC_ADDRS = r.addresses;
  box.textContent = '';
  for (const [fam, a] of Object.entries(MC_ADDRS)) {
    const d = document.createElement('div'); d.className = 'addr';
    const b = document.createElement('b'); b.textContent = fam + ' '; d.appendChild(b);
    d.appendChild(document.createTextNode(a.address + '  (' + a.path + ')'));
    box.appendChild(d);
  }
  await refreshMcBalance();
}
async function refreshMcBalance() {
  const sel = el('mc-chain'); if (!sel || !sel.value) return;
  const c = MC_CHAINS.find((x) => x.id === sel.value);
  el('mc-chain-name').textContent = c ? (c.mainnet ? 'MAINNET — REAL VALUE · ' : 'Testnet · ') + c.name : '—';
  const fam = c && c.family;
  const addr = MC_ADDRS && (MC_ADDRS[sel.value] || MC_ADDRS[fam]);
  el('mc-addr').textContent = addr ? addr.address : '—';
  el('mc-balance').textContent = '…';
  const r = await send({ type: 'mc_balance', chainId: sel.value });
  el('mc-balance').textContent = r.ok ? r.balance + ' ' + r.symbol : 'unavailable';
  if (!r.ok) el('mc-note').textContent = 'Balance unavailable: ' + (r.error || 'error');
}
el('mc-chain').addEventListener('change', refreshMcBalance);
el('mc-send-btn').addEventListener('click', async () => {
  const chainId = el('mc-chain').value, to = el('mc-to').value.trim(), amount = el('mc-amount').value.trim();
  const c = MC_CHAINS.find((x) => x.id === chainId);
  if (c && c.mainnet && !confirm('MAINNET — REAL VALUE.\nSend ' + amount + ' ' + c.symbol + ' on ' + c.name + ' to ' + to + '?\nAn approval window will also ask.')) return;
  el('mc-note').textContent = 'Waiting for approval…';
  const r = await send({ type: 'mc_send', chainId, to, amount });
  el('mc-note').textContent = r.ok ? 'Sent: ' + r.hash + (r.explorerTx ? '  ' + r.explorerTx : '') : 'Send failed: ' + (r.error || 'error');
  refreshMcBalance();
});
el('mc-sign-btn').addEventListener('click', async () => {
  const r = await send({ type: 'mc_sign_message', chainId: el('mc-chain').value, message: el('mc-message').value });
  el('mc-note').textContent = r.ok ? 'Signature: ' + r.signature : 'Sign failed: ' + (r.error || 'error');
});
el('autodetect-toggle').addEventListener('change', async (e) => {
  const r = await send({ type: 'set_autodetect', enabled: e.target.checked });
  el('compat-note').textContent = r.ok ? ('Native-origin auto-detect ' + (r.enabled ? 'ON (default).' : 'OFF — site memory forgotten.')) : 'Could not save.';
});
const _refreshOrig = refresh;
refresh = async function () { await _refreshOrig(); const st = await send({ type: 'get_status' }); await refreshMultichain(st); };
refresh();

// v1.0.9: live-refresh — a dApp adding/switching chains, connecting, locking or
// changing identity while the popup is open updates the UI without waiting for
// the 15 s poll. Debounced so a burst of storage writes refreshes once.
let _liveRefreshTimer = null;
if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.dwif_chain_id || changes.dwif_state_tick || changes.dwif_custom_networks || changes.dwif_permissions || changes.dwif_encrypted_seed || changes.dwif_compat_mode || changes.dwif_mc_origin) {
      if (_liveRefreshTimer) clearTimeout(_liveRefreshTimer);
      _liveRefreshTimer = setTimeout(() => refresh(), 300);
    }
  });
}
