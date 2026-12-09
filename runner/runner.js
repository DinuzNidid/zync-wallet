// dApp Runner — local test dApp for the zync Wallet extension (v1.0.9).
// Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026
// Uses only window.ethereum (injected by the extension). No seed, no private
// key, no transaction by default. The send test is gated behind a checkbox
// and still needs an approval in the extension.
const out = document.getElementById('output');
const checks = {};
document.querySelectorAll('#checklist li').forEach((li) => { checks[li.dataset.check] = li; });
function tick(name, ok) {
  const li = checks[name];
  if (!li) return;
  li.className = ok ? 'ok' : 'bad';
  li.textContent = (ok ? '✓ ' : '✗ ') + li.textContent.replace(/^[✓✗] /, '');
}
function show(text) { out.textContent = text; }
const TESTNETS = [11155111, 84532, 421614, 11155420, 80002, 97, 5042002, 46630, 560048, 59141, 534351, 300, 5003, 43113, 10143, 10200, 1439, 2910, 4441, 6343, 91342]; // v1.0.8-fixed: + Morph Hoodi 2910, LitVM LiteForge 4441, MegaETH 6343, GIWA Sepolia 91342 (kept in sync with background.js TESTNETS)
let connectedAddress = null;
let lastSignature = null;
let lastMessage = null;

function providerPresent() {
  const ok = !!(window.ethereum && window.ethereum.isDwifWallet);
  document.getElementById('status').textContent = ok
    ? 'Extension provider: detected (window.ethereum.isDwifWallet = true)'
    : (location.protocol === 'chrome-extension:'
        ? 'Extension provider: NOT detected. Chrome does not inject wallets into extension pages. Serve this folder locally (python3 -m http.server 8000) and open http://localhost:8000/runner/ instead.'
        : 'Extension provider: NOT detected. Load the extension in Chrome first (see README), then reload this page.');
  tick('provider', ok);
  return ok;
}

document.getElementById('connect-btn').addEventListener('click', async () => {
  if (!providerPresent()) return;
  try {
    const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
    connectedAddress = accounts[0];
    const chainId = await window.ethereum.request({ method: 'eth_chainId' });
    const cid = parseInt(chainId, 16);
    const isMainnet = [1, 8453, 42161, 10, 137, 56, 5042, 4663, 59144, 534352, 324, 5000, 43114, 100, 42220, 1776].includes(cid);
    show('Connected: ' + connectedAddress + '\nChain: ' + chainId + ' (' + cid + ')' + (isMainnet ? '\nMAINNET — REAL VALUE. You chose mainnet for this task.' : '\nTestnet (default).'));
    tick('connected', true);
    tick('testnet', TESTNETS.includes(cid) || isMainnet);
  } catch (e) { show('Connect failed / rejected: ' + e.message); }
});

document.getElementById('balance-btn').addEventListener('click', async () => {
  if (!connectedAddress) { show('Connect first.'); return; }
  try {
    const bal = await window.ethereum.request({ method: 'eth_getBalance', params: [connectedAddress, 'latest'] });
    const eth = window.ethers ? window.ethers.formatEther(bal) : (Number(bal) / 1e18).toString();
    const cid = parseInt(await window.ethereum.request({ method: 'eth_chainId' }), 16);
    show('Balance for ' + connectedAddress + ' on chain ' + cid + ': ' + eth + ' (native token)');
    tick('balance', true);
  } catch (e) { show('Balance read failed: ' + e.message); }
});

document.getElementById('sign-btn').addEventListener('click', async () => {
  if (!connectedAddress) { show('Connect first.'); return; }
  lastMessage = 'zync.muse dApp Runner test — 2026-12-01 — testnet-first, no transaction';
  try {
    const hex = window.ethers ? window.ethers.hexlify(window.ethers.toUtf8Bytes(lastMessage)) : '0x' + [...new TextEncoder().encode(lastMessage)].map((b) => b.toString(16).padStart(2, '0')).join('');
    lastSignature = await window.ethereum.request({ method: 'personal_sign', params: [hex, connectedAddress] });
    show('Signed. Signature (first 20 chars): ' + lastSignature.slice(0, 22) + '…\nApprove it in the extension window first — this only appears after you approve.');
    tick('signed', true);
    document.getElementById('verify-btn').disabled = false;
  } catch (e) { show('Sign failed / rejected: ' + e.message); }
});

document.getElementById('verify-btn').addEventListener('click', async () => {
  if (!lastSignature || !window.ethers) { show('Sign first, and make sure ethers loaded.'); return; }
  try {
    const recovered = window.ethers.verifyMessage(lastMessage, lastSignature);
    const ok = recovered.toLowerCase() === connectedAddress.toLowerCase();
    show('Recovered address: ' + recovered + '\nMatches connected wallet: ' + ok);
    tick('verified', ok);
  } catch (e) { show('Verify failed: ' + e.message); }
});

document.getElementById('send-gate').addEventListener('change', (e) => {
  document.getElementById('send-btn').disabled = !e.target.checked;
});
document.getElementById('send-btn').addEventListener('click', async () => {
  if (!connectedAddress) { document.getElementById('send-result').textContent = 'Connect first.'; return; }
  try {
    const cid = parseInt(await window.ethereum.request({ method: 'eth_chainId' }), 16);
    if (!TESTNETS.includes(cid)) {
      document.getElementById('send-result').textContent = 'Refused: the wallet is on chain ' + cid + ', which is not a testnet. Switch to Sepolia in the extension popup first.';
      return;
    }
    const hash = await window.ethereum.request({ method: 'eth_sendTransaction', params: [{ from: connectedAddress, to: connectedAddress, value: '0x0' }] });
    document.getElementById('send-result').textContent = 'Transaction sent (testnet). Hash: ' + hash;
  } catch (e) { document.getElementById('send-result').textContent = 'Send failed / rejected: ' + e.message; }
});

providerPresent();
