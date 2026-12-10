// v1.0.0 popup UI cherry-pick tests (🔬 zync + 🦞) — static, no browser.
// Guards: demo UX present, demo traps absent, dwif security surface unchanged.
const fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ✓ ' + name); } catch (e) { fail++; console.log('  ✗ ' + name + '\n      ' + e.message); } }
console.log('zync Wallet v1.0.3 — popup UI self-test');
t('version bumped to 1.0.10', () => assert.strictEqual(manifest.version, '1.0.10'));
t('hero card + quick actions present', () => { for (const id of ['hero', 'hero-balance', 'qa-copy', 'qa-receive', 'qa-network', 'qa-lock', 'receive-panel']) assert.ok(html.includes('id="' + id + '"'), id); });
t('tabs present (wallet/network/sites/settings)', () => { for (const tab of ['wallet', 'network', 'sites', 'settings']) assert.ok(html.includes('data-tab="' + tab + '"'), tab); });
t('network pills + account cards + token row present', () => { for (const id of ['network-pills', 'account-cards', 'token-ico', 'balance']) assert.ok(html.includes('id="' + id + '"'), id); });
t('demo palette + tabular numbers + reduced motion in CSS', () => { assert.ok(css.includes('#12151A') && css.includes('#191D24') && css.includes('tabular-nums') && css.includes('prefers-reduced-motion')); });
t('no demo traps: no mock balances/passcode/localStorage/fake hashes', () => {
  const all = html + js + css;
  for (const bad of ['zync-demo', '1.842', '4,280', 'generateTxHash', 'localStorage']) assert.ok(!all.includes(bad), bad);
});
t('security UI intact: mainnet warning + seed warning; no hardcoded reference address (v1.0.10)', () => {
  assert.ok(html.includes('MAINNET &mdash; REAL VALUE') && html.includes('Do NOT fund mainnet'));
  assert.ok(!js.includes('EXPECTED_EVM') && !js.includes('0xE3da2F9545d560873646E6C5CbD9f2cb9a5863D1'), 'hardcoded reference address must be gone');
});
t('v1.0.10: password minimum 12 in popup validation + copy', () => {
  assert.ok(js.includes('password.length < 12') && js.includes('at least 12 characters'));
  assert.ok(html.includes('12+ characters') && !html.includes('8+ characters'));
});
t('v1.0.10: takeover identity-spoofing warning present and status-driven', () => {
  assert.ok(html.includes('id="takeover-warning"') && html.includes('Identity spoofing active'));
  assert.ok(js.includes("el('takeover-warning')") && js.includes("status.compatMode === 'takeover'"));
});
t('v1.0.10: approval window has a BLIND SIGN banner wired to req.blind', () => {
  const ahtml = fs.readFileSync(path.join(root, 'approval.html'), 'utf8');
  const ajs = fs.readFileSync(path.join(root, 'approval.js'), 'utf8');
  assert.ok(ahtml.includes('id="blind-banner"') && ahtml.includes('BLIND SIGN'));
  assert.ok(ajs.includes('blind-banner') && ajs.includes('req.blind'));
});
t('permissions unchanged: storage+alarms only, no broad host perms', () => {
  assert.deepStrictEqual(manifest.permissions.sort(), ['alarms', 'storage']);
  assert.ok(!manifest.host_permissions.some((h) => h === 'https://*/*'));
});
t('popup messages allowlisted (mc sends are approval-gated in background)', () => {
  const types = [...js.matchAll(/type: '([a-z_]+)'/g)].map((m) => m[1]);
  const allowed = new Set(['get_status', 'get_accounts', 'get_networks', 'remove_custom_network', 'get_balance', 'get_permissions', 'revoke_permission', 'get_bridge_log', 'import_wallet', 'unlock_wallet', 'lock_wallet', 'forget_wallet', 'set_chain', 'set_account', 'set_compat', 'add_compat_site', 'remove_compat_site', 'add_native_site', 'remove_native_site', 'mc_chains', 'mc_addresses', 'mc_balance', 'mc_send', 'mc_sign_message', 'set_autodetect']);
  for (const ty of types) assert.ok(allowed.has(ty), ty);
});
t('truncateAddr logic', () => {
  const m = js.match(/function truncateAddr[\s\S]*?\n}/); assert.ok(m);
  const truncateAddr = new Function(m[0] + '; return truncateAddr;')();
  assert.strictEqual(truncateAddr('0xE4C6F36E94c41d9DE389f9421B59fcD0FB2cF83B'), '0xE4C6F3…2cF83B');
  assert.strictEqual(truncateAddr(null), '—');
});
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
