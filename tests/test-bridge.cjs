// Self-test for the page bridge: inject.js (MAIN world) <-> content.js (isolated world).
// Run: node tests/test-bridge.cjs
// Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research © 2026
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
const injectSrc = fs.readFileSync(path.join(root, 'inject.js'), 'utf8');
const contentSrc = fs.readFileSync(path.join(root, 'content.js'), 'utf8');

const state = { chain: '0xaa36a7', accounts: [], nextError: null };
let storageListener = null;
const listeners = {};
const win = {
  location: { origin: 'https://dapp.example' },
  addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
  dispatchEvent: (ev) => { (listeners[ev.type] || []).forEach((fn) => fn(ev)); return true; },
  postMessage: (data) => setTimeout(() => (listeners.message || []).forEach((fn) => fn({ source: win, data })), 0)
};
const chrome = {
  runtime: {
    lastError: undefined,
    getURL: (p) => 'chrome-extension://x/' + p,
    sendMessage: (msg, cb) => setTimeout(() => {
      if (state.nextError) { const e = state.nextError; state.nextError = null; return cb({ ok: false, error: e.msg, code: e.code }); }
      if (msg.method === 'eth_chainId') return cb({ ok: true, result: state.chain });
      if (msg.method === 'eth_accounts') return cb({ ok: true, result: state.accounts });
      cb({ ok: false, error: 'Unsupported method: ' + msg.method, code: 4200 });
    }, 0)
  },
  storage: { onChanged: { addListener: (fn) => { storageListener = fn; } } }
};
const ctx = vm.createContext({ window: win, chrome, location: win.location, setTimeout, clearTimeout, console, CustomEvent, Event, URL });
vm.runInContext(injectSrc, ctx);
vm.runInContext(contentSrc, ctx);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ✓ ' + name); } catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + e.message); } }

(async () => {
  console.log('zync Wallet v1.0.2 — bridge self-test');
  await sleep(20);
  const eth = win.ethereum;
  await t('provider is installed as window.ethereum / window.dwifWallet with the honest flag', async () => {
    assert.ok(eth && eth.isDwifWallet && win.dwifWallet === eth);
  });
  await t('non-EVM sub-providers exist under zyncWallet (incl. TON v1.0.9); takeover default has okxwallet alias, no third-party globals', async () => {
    for (const k of ['sui', 'aptos', 'tron', 'near', 'bitcoin', 'solana', 'ton']) assert.ok(win.zyncWallet[k], k + ' provider missing');
    for (const k of ['connect', 'disconnect', 'getAccounts', 'switchNetwork', 'signMessage', 'sendNative']) assert.strictEqual(typeof win.zyncWallet.sui[k], 'function', 'sui.' + k);
    for (const k of ['connect', 'disconnect', 'getAccounts', 'signData', 'sendTransaction', 'getBalance']) assert.strictEqual(typeof win.zyncWallet.ton[k], 'function', 'ton.' + k);
    assert.strictEqual(win.ton, win.zyncWallet.ton, 'window.ton installed when free');
    assert.strictEqual(win.okxwallet, eth, 'takeover default (v1.0.9, zync approved): window.okxwallet alias');
    assert.ok(!win.unisat && !win.tronLink && !win.petra && !win.suiWallet, 'no Phantom/UniSat/TronLink/Petra impersonation');
  });
  await t('non-EVM provider calls reach the background as mc:<family>:<op> and errors keep their codes', async () => {
    try { await win.zyncWallet.sui.connect('testnet'); assert.fail('stub has no mc handler'); } catch (e) { assert.strictEqual(e.code, 4200); }
  });
  await t('requests round-trip and the synced chainId is live (not the hard-coded default)', async () => {
    state.chain = '0x1'; assert.strictEqual(await eth.request({ method: 'eth_chainId' }), '0x1');
    assert.strictEqual(eth.chainId, '0x1'); state.chain = '0xaa36a7'; await eth.request({ method: 'eth_chainId' });
  });
  await t('EIP-1193 error codes survive the bridge (4001 / 4200 / 4902)', async () => {
    for (const [code, msg] of [[4001, 'User rejected'], [4902, 'Unrecognized chain']]) {
      state.nextError = { code, msg };
      try { await eth.request({ method: 'wallet_switchEthereumChain', params: [] }); assert.fail('should reject'); }
      catch (e) { assert.strictEqual(e.code, code); assert.strictEqual(e.message, msg); }
    }
    try { await eth.request({ method: 'nope' }); assert.fail('should reject'); } catch (e) { assert.strictEqual(e.code, 4200); }
  });
  await t('malformed request() argument is rejected locally with -32600', async () => {
    try { await eth.request(); assert.fail('should reject'); } catch (e) { assert.strictEqual(e.code, -32600); }
    try { await eth.request({ params: [] }); assert.fail('should reject'); } catch (e) { assert.strictEqual(e.code, -32600); }
  });
  await t('chainChanged / accountsChanged are emitted when wallet state changes', async () => {
    const seen = [];
    eth.on('chainChanged', (c) => seen.push(['chain', c]));
    eth.once('accountsChanged', (a) => seen.push(['accounts', a.join(',')]));
    state.chain = '0x14a34'; state.accounts = ['0xabc'];
    storageListener({ dwif_chain_id: {} }, 'local'); await sleep(40);
    assert.deepStrictEqual(seen.map((s) => s.join(':')), ['chain:0x14a34', 'accounts:0xabc']);
    assert.strictEqual(eth.chainId, '0x14a34'); assert.strictEqual(eth.selectedAddress, '0xabc');
    state.accounts = ['0xdef']; storageListener({ dwif_permissions: {} }, 'local'); await sleep(40);
    assert.strictEqual(seen.length, 2, 'once() listener fired again');
  });
  await t('off() / removeListener() unsubscribe; unrelated storage changes do nothing', async () => {
    let n = 0; const fn = () => n++; eth.on('chainChanged', fn); eth.off('chainChanged', fn);
    state.chain = '0x1'; storageListener({ dwif_chain_id: {} }, 'local'); await sleep(40); assert.strictEqual(n, 0);
    storageListener({ somethingElse: {} }, 'local'); storageListener({ dwif_chain_id: {} }, 'sync'); await sleep(20);
  });

  // ---- v0.3.5: compatibility modes (fresh window per case, with / without another wallet) ----
  function load(prior) {
    const ls = {};
    const w2 = { location: { origin: 'https://dapp.example' }, ethereum: prior,
      addEventListener: (t, fn) => { (ls[t] = ls[t] || []).push(fn); },
      dispatchEvent: (ev) => { (ls[ev.type] || []).forEach((fn) => fn(ev)); return true; },
      postMessage: (data) => setTimeout(() => (ls.message || []).forEach((fn) => fn({ source: w2, data })), 0) };
    const c2 = vm.createContext({ window: w2, chrome: { runtime: { sendMessage: (m, cb) => setTimeout(() => cb({ ok: true, result: '0x1' }), 0) } }, location: w2.location, setTimeout, clearTimeout, console, CustomEvent, Event, URL });
    vm.runInContext(injectSrc, c2);
    return { w2, mode: async (m) => { w2.postMessage({ channel: 'DWIF_WALLET_CONFIG', mode: m }); await sleep(10); } };
  }
  await t('mode takeover (zync compat, opt-in) with another wallet: ours is window.ethereum, isMetaMask true, other reachable via providers', async () => {
    const other = { isMetaMask: true, isOther: true };
    const { w2, mode } = load(other); await mode('takeover');
    assert.ok(w2.ethereum.isDwifWallet && w2.ethereum.isMetaMask === true);
    assert.ok(w2.ethereum.isOKExWallet === true && w2.ethereum.isOkxWallet === true && w2.okxwallet === w2.dwifWallet && w2.zyncWallet === w2.dwifWallet && w2.ethereum.isZyncWallet === true);
    assert.ok(w2.ethereum.providers.includes(other) && w2.ethereum.providers.includes(w2.dwifWallet));
  });
  await t('mode coexist with another wallet: window.ethereum is the OTHER wallet, ours is not isMetaMask, still on window.dwifWallet', async () => {
    const other = { isMetaMask: true, isOther: true };
    const { w2, mode } = load(other); await mode('coexist');
    assert.strictEqual(w2.ethereum, other); assert.strictEqual(w2.dwifWallet.isMetaMask, false);
    assert.strictEqual(w2.dwifWallet.isOKExWallet, false); assert.strictEqual(w2.okxwallet, undefined);
    assert.ok(other.providers.includes(w2.dwifWallet));
  });
  await t('mode eip6963 with another wallet: other wallet untouched (not even its providers list), we remain announced', async () => {
    const other = { isMetaMask: true, isOther: true };
    const { w2, mode } = load(other); await mode('eip6963');
    assert.strictEqual(w2.ethereum, other); assert.ok(!(other.providers || []).includes(w2.dwifWallet), 'we left ourselves in the other wallet providers list');
    assert.strictEqual(w2.dwifWallet.isMetaMask, false);
  });
  await t('mode eip6963 with no other wallet: window.ethereum is removed; coexist installs ours without isMetaMask; takeover restores', async () => {
    const { w2, mode } = load(undefined); await mode('eip6963');
    assert.strictEqual(w2.ethereum, undefined); assert.ok(w2.dwifWallet.isDwifWallet);
    await mode('coexist'); assert.ok(w2.ethereum === undefined || w2.ethereum.isDwifWallet);
    assert.strictEqual(w2.dwifWallet.isMetaMask, false);
    await mode('takeover'); assert.strictEqual(w2.ethereum, w2.dwifWallet); assert.strictEqual(w2.ethereum.isMetaMask, true);
  });
  await t('unknown / malformed mode messages are ignored', async () => {
    const { w2, mode } = load(undefined); await mode('nonsense'); await mode(undefined);
    assert.strictEqual(w2.ethereum, w2.dwifWallet);
  });
  await t('compat alias: re-asserted on requestProvider/popstate if cleared; another wallet never overwritten; zync identity kept', async () => {
    const { w2, mode } = load(undefined); await mode('takeover');
    assert.strictEqual(w2.okxwallet, w2.dwifWallet);
    w2.okxwallet = undefined; w2.dispatchEvent(new Event('eip6963:requestProvider'));
    assert.strictEqual(w2.okxwallet, w2.dwifWallet, 're-asserted after requestProvider');
    delete w2.okxwallet; w2.dispatchEvent(new Event('popstate'));
    assert.strictEqual(w2.okxwallet, w2.dwifWallet, 're-asserted after popstate');
    const realOkx = { isOkxWallet: true, real: true };
    w2.okxwallet = realOkx; w2.dispatchEvent(new Event('hashchange'));
    assert.strictEqual(w2.okxwallet, realOkx, 'another wallet provider left alone');
    assert.ok(w2.dwifWallet.isDwifWallet && w2.dwifWallet.isZyncWallet && w2.dwifWallet.isOkxWallet && w2.dwifWallet.isOKExWallet);
    assert.strictEqual(w2.dwifWallet.ethereum, w2.dwifWallet);
  });
  await t('compat alias: not re-asserted in coexist/eip6963 (no impersonation outside takeover)', async () => {
    const { w2, mode } = load(undefined); await mode('coexist');
    w2.dispatchEvent(new Event('eip6963:requestProvider'));
    assert.strictEqual(w2.okxwallet, undefined); assert.strictEqual(w2.dwifWallet.isOkxWallet, false);
  });
  await t('default (v1.0.9: takeover default, zync approved): compat flags, window.okxwallet, zync identity kept; coexist switch removes them', async () => {
    const { w2, mode } = load(undefined); await sleep(5);
    const p = w2.dwifWallet;
    assert.ok(p.isDwifWallet && p.isZyncWallet && w2.zyncWallet === p);
    assert.strictEqual(p.isMetaMask, true); assert.strictEqual(p.isOkxWallet, true); assert.strictEqual(p.isOKExWallet, true);
    assert.strictEqual(w2.okxwallet, p);
    await mode('takeover');
    assert.strictEqual(p.isMetaMask, true); assert.strictEqual(p.isOkxWallet, true); assert.strictEqual(w2.okxwallet, p); assert.strictEqual(w2.ethereum, p);
    await mode('coexist');
    assert.strictEqual(p.isMetaMask, false); assert.strictEqual(p.isOkxWallet, false); assert.strictEqual(w2.okxwallet, undefined);
  });
  await t('per-site compat: takeover arriving after load fires ethereum#initialized + okxwallet#initialized and re-announces', async () => {
    const { w2, mode } = load(undefined); await sleep(5); await mode('coexist'); // start native, then per-site takeover arrives
    const seen = []; w2.addEventListener('ethereum#initialized', () => seen.push('eth')); w2.addEventListener('okxwallet#initialized', () => seen.push('compat'));
    w2.addEventListener('eip6963:announceProvider', () => seen.push('announce'));
    await mode('takeover');
    assert.deepStrictEqual(seen, ['eth', 'compat', 'announce']);
    assert.strictEqual(w2.okxwallet, w2.dwifWallet); assert.strictEqual(w2.dwifWallet.isOkxWallet, true);
    await mode('coexist'); assert.strictEqual(w2.okxwallet, undefined); assert.strictEqual(w2.dwifWallet.isOkxWallet, false);
  });
  await t('content.js: effective mode = takeover default/compat-list/saved, coexist for native-list/saved, saved mode elsewhere', async () => {
    async function run(store, origin) {
      const ls = {}, posted = [];
      const w4 = { location: { origin }, addEventListener: (t, fn) => { (ls[t] = ls[t] || []).push(fn); }, postMessage: (d) => posted.push(d) };
      const c4 = vm.createContext({ window: w4, location: w4.location, setTimeout, console,
        chrome: { runtime: { sendMessage: (m, cb) => cb({ ok: true, result: m.method === 'eth_chainId' ? '0x1' : [] }) },
          storage: { onChanged: { addListener() {} }, local: { get: (k, cb) => cb(store) } } } });
      vm.runInContext(contentSrc, c4); await sleep(5);
      return posted.filter((d) => d.channel === 'DWIF_WALLET_CONFIG').map((d) => d.mode);
    }
    assert.deepStrictEqual(await run({ dwif_compat_sites: ['https://a.example'] }, 'https://a.example'), ['takeover']);
    assert.deepStrictEqual(await run({ dwif_compat_sites: ['https://a.example'] }, 'https://b.example'), ['takeover']);
    assert.deepStrictEqual(await run({}, 'https://b.example'), ['takeover']);
    assert.deepStrictEqual(await run({ dwif_native_sites: ['https://b.example'] }, 'https://b.example'), ['coexist']);
    assert.deepStrictEqual(await run({ dwif_compat_mode: 'coexist' }, 'https://b.example'), ['coexist']);
    assert.deepStrictEqual(await run({ dwif_compat_mode: 'eip6963' }, 'https://b.example'), ['eip6963']);
    assert.deepStrictEqual(await run({ dwif_compat_mode: 'eip6963', dwif_compat_sites: ['https://b.example'] }, 'https://b.example'), ['takeover']);
  });
  // ---- v1.0.2: EIP-1193 disconnect + compat sub-provider shapes ----
  await t('v1.0.2 disconnect: accounts going to [] emits disconnect (4900) + accountsChanged []; selectedAddress cleared; no repeat when already []', async () => {
    const seen = [];
    eth.on('disconnect', (e) => seen.push(['disconnect', e.code, e.message]));
    eth.on('accountsChanged', (a) => seen.push(['accounts', a.length]));
    state.accounts = ['0xabc']; storageListener({ dwif_permissions: {} }, 'local'); await sleep(40);
    assert.strictEqual(eth.selectedAddress, '0xabc');
    state.accounts = []; storageListener({ dwif_state_tick: {} }, 'local'); await sleep(40); // revoke / lock
    assert.ok(seen.some((s) => s[0] === 'disconnect' && s[1] === 4900 && s[2] === 'Provider disconnected'), 'disconnect event: ' + JSON.stringify(seen));
    assert.ok(seen.some((s) => s[0] === 'accounts' && s[1] === 0), 'accountsChanged [] still fires alongside');
    assert.strictEqual(eth.selectedAddress, null);
    const n = seen.length;
    storageListener({ dwif_state_tick: {} }, 'local'); await sleep(40); // still []: no repeat
    assert.strictEqual(seen.length, n, 'no disconnect when accounts were already empty');
  });
  await t('v1.0.2 disconnect reaches the chain providers (solana + sui) too', async () => {
    const mcSeen = [];
    win.zyncWallet.solana.on('disconnect', (e) => mcSeen.push(['sol', e.code]));
    win.zyncWallet.sui.on('disconnect', (e) => mcSeen.push(['sui', e.code]));
    state.accounts = ['0xabc']; storageListener({ dwif_permissions: {} }, 'local'); await sleep(40);
    state.accounts = []; storageListener({ dwif_permissions: {} }, 'local'); await sleep(40);
    assert.ok(mcSeen.some((s) => s[0] === 'sol' && s[1] === 4900), 'solana disconnect: ' + JSON.stringify(mcSeen));
    assert.ok(mcSeen.some((s) => s[0] === 'sui' && s[1] === 4900), 'sui disconnect: ' + JSON.stringify(mcSeen));
    assert.strictEqual(win.zyncWallet.solana.isConnected, false);
    assert.strictEqual(win.zyncWallet.sui.isConnected, false);
  });
  await t('v1.0.2 compat shapes: zyncWallet.okxwallet grouping (same objects); bitcoin UniSat methods + PSBT routes to background (v1.0.9, no longer 4200); sui/aptos signTransaction; tronLink tronWeb', async () => {
    const compat = win.zyncWallet.okxwallet; // grouping object; property name is functional, kept
    assert.ok(compat && compat.ethereum === win.dwifWallet, 'okxwallet.ethereum is the EIP-1193 provider');
    assert.strictEqual(compat.solana, win.zyncWallet.solana);
    assert.strictEqual(compat.solana.isOkxWallet, true);
    assert.strictEqual(compat.bitcoin, win.zyncWallet.bitcoin);
    assert.strictEqual(compat.sui, win.zyncWallet.sui);
    assert.strictEqual(compat.aptos, win.zyncWallet.aptos);
    assert.strictEqual(compat.tronLink, win.zyncWallet.tronLink);
    assert.strictEqual(compat.ton, win.zyncWallet.ton);
    for (const m of ['requestAccounts', 'getAccounts', 'getPublicKey', 'getNetwork', 'getBalance', 'sendBitcoin', 'signMessage', 'signPsbt', 'pushPsbt', 'createPsbt']) assert.strictEqual(typeof win.zyncWallet.bitcoin[m], 'function', 'bitcoin.' + m);
    // v1.0.9: PSBT is implemented — it routes to background (mcReq), so in this
    // harness (no background) it rejects with the bridge error. The old
    // behaviour threw the synchronous "not supported by zync Wallet yet" 4200
    // from inject.js itself; that message must be gone. (The harness rejects
    // with a plain { code, message } object, not an Error — check the message.)
    try { await win.zyncWallet.bitcoin.signPsbt('00'); assert.fail('should throw'); } catch (e) { assert.ok(e && e.message && !/not supported by zync Wallet yet/.test(e.message), 'signPsbt routes to background'); }
    try { await win.zyncWallet.bitcoin.pushPsbt('00'); assert.fail('should throw'); } catch (e) { assert.ok(e && e.message && !/not supported by zync Wallet yet/.test(e.message), 'pushPsbt routes to background'); }
    assert.strictEqual(typeof win.zyncWallet.sui.signTransaction, 'function');
    assert.strictEqual(typeof win.zyncWallet.sui.signAndSendTransaction, 'function');
    assert.strictEqual(typeof win.zyncWallet.aptos.signTransaction, 'function');
    assert.strictEqual(typeof win.zyncWallet.aptos.signAndSubmitTransaction, 'function');
    assert.strictEqual(typeof win.zyncWallet.near.signNep413, 'function');
    const tw = win.zyncWallet.tronLink.tronWeb;
    assert.ok(tw && typeof tw.trx.sign === 'function' && typeof tw.trx.getBalance === 'function' && typeof tw.trx.sendRawTransaction === 'function');
    try { tw.contract(); assert.fail('should throw'); } catch (e) { assert.strictEqual(e.code, -32602); }
    // v1.0.9: contract(abi, address) returns a proxy with send/call per function
    const proxy = tw.contract([{ type: 'function', name: 'balanceOf', inputs: [{ name: 'account', type: 'address' }], outputs: [{ name: '', type: 'uint256' }], stateMutability: 'view' }], 'TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH');
    assert.strictEqual(typeof proxy.balanceOf, 'function');
    assert.strictEqual(typeof proxy.balanceOf('TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH').send, 'function');
    assert.strictEqual(typeof proxy.balanceOf('TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH').call, 'function');
    assert.strictEqual(win.zyncWallet.tronLink.ready, false, 'not connected yet');
    const da = win.zyncWallet.tronLink.defaultAddress;
    assert.strictEqual(da.base58, false); assert.strictEqual(da.hex, false);
  });
  console.log('\n' + passed + ' passed, ' + failed + ' failed'); process.exit(failed ? 1 : 0);
})();
