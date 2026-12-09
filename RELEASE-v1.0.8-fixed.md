# zync.muse — zync Wallet Extension v1.0.8-fixed

Fix release on top of v1.0.8-consolidated. **Additive only — nothing removed, blocked, or narrowed.** Wallet core unchanged (no security-core changes). Every fix below was found by the independent audit + dynamic VM test of 2026-12-09 (`~/workspace/zync-audit/AUDIT-REPORT.md`, `DYNAMIC-TEST-REPORT.md`); full detail in `~/workspace/zync-audit/FIX-REPORT.md`.

## Fixed

- **Version strings consistent at 1.0.8 everywhere.** `background.js` `VERSION` / `get_status.version` now returns `1.0.8` (was `1.0.4` live); `inject.js`, `content.js`, `approval.js`, `multichain.js`, `cosmos.js`, `substrate.js` headers now say 1.0.8; the popup credit line now reads the version from the manifest at runtime (`chrome.runtime.getManifest().version`, falling back to `status.version`) instead of the hard-coded `v0.3.8`. Historical feature-introduction mentions (e.g. "v1.0.3 identity switch") were deliberately left alone — they name when a feature arrived, not the current version. (`inject.js` `1.0.0` values are Wallet Standard feature versions, not the extension version — also left alone.)
- **Tests: 152/152.** Fixed the stale assertion in `tests/test-popup-ui.cjs:12` (manifest `1.0.4` → `1.0.8`), the stale `st.version === '1.0.4'` assertion in `tests/test-background.cjs:90`, and updated the two chain-count assertions that hard-code the built-in chain set (`get_networks` expected list + the 33 → 37 built-in count in `test-background.cjs`) for the four new chains below. Added `scripts/run-tests.sh` — one command runs all 7 suites + the host check.
- **Docs corrected (inside this build only).** README: identity section rewritten to describe the actual default (zync-compatible takeover: `isMetaMask: true`, `isOkxWallet`/`isOKExWallet`, `window.okxwallet` present; EIP-6963 rdns `com.zync.wallet`); `eth_sendRawTransaction` removed from both read-only passthrough lists (it is approval-gated since v0.3.6, not passthrough); "Your public addresses (shown in the popup)" retitled to "Reference dwif addresses" with the note that the current popup derives addresses from the imported seed; "no network call except public testnet RPCs" corrected to public chain RPCs/explorers (mainnet RPCs are contacted once a mainnet is selected, and were never moved out of `host_permissions` — they are listed there in every build); `multichain-wallet-extension/` folder name corrected to `zync-wallet-extension/`; mainnet list in the patch check completed to all 16 mainnets; v1.0.0 "version strings consistent" claim corrected. AUDIT.md: v1.0.0 patch 2 + live-check sections annotated — v1.0.3 flipped the default back to takeover, so "zync compat is opt-in" stopped being true. RELEASE-v1.0.6.md / v1.0.7.md: `package.json` version-bump claims corrected (no `package.json` exists). RELEASE-v1.0.8.md: the locked/empty-state fix is re-attributed to the v1.0.7 aistudio popup redesign (`popup.js` is byte-identical between aistudio and both 1.0.8 builds), not a v1.0.8 change.
- **New EVM chains (registry entries only).** GIWA Sepolia (91342, `https://sepolia-rpc.giwa.io`, ETH, `https://sepolia-explorer.giwa.io`), LitVM LiteForge (4441, `https://rpc.testnet.liteforge.zeeve.net/`, zkLTC, `https://explorer.testnet.liteforge.zeeve.net`), Morph Hoodi (2910, `https://rpc-hoodi-bgw.morph.network`, ETH, `https://explorer-hoodi.morph.network`), MegaETH Testnet (6343, `https://carrot.megaeth.com/rpc`, ETH, `https://megaeth-testnet-v2.blockscout.com`). Chain IDs + RPCs verified live via `eth_chainId` on 2026-12-09. Note: MegaETH docs still list v1 chain 6342, but both public RPCs report **6343** (testnet v2) — 6343 is the correct live value. RPC hosts added to `host_permissions` (additive); `runner/runner.js` TESTNETS list kept in sync.
- **Popup wording.** The "active address differs from the reference dwif EVM address" note now says plainly that the difference is expected for any seed other than the dwif reference seed and does not mean the import failed. The check itself is untouched.
- **Hero balance.** Zero-balance wallets now show `0` instead of `—`. Layout unchanged.
- **Build-time host check (new).** `scripts/check-hosts.cjs` + `scripts/allowed-hosts.json` (158 hosts): fails if any URL host in the first-party source is not on the allow-list. Passes on this build; verified to fail on a deliberately added unknown host. Wired into `scripts/run-tests.sh`.

## Deliberately NOT changed

- **Identity default: NOT flipped.** `COMPAT_DEFAULT` stays `'takeover'` — that is a product decision for zync/indy, not a fix. The docs now describe the actual behaviour instead.
- **Substrate/crypto code: NOT rewritten.** Hand-rolled Ristretto255/Schnorrkel/Merlin/STROBE128/keccak + blake2b/SHA3/SLIP-10 are verified by executed vector tests and live cross-prefix checks; a rewrite is too risky.
- **Permissions / content scripts / chain coverage: NOT narrowed.** Nothing removed; the four new RPC hosts were added to `host_permissions`.
- **SUI/Aptos send: DEFERRED, still `send: false` (sign-only).** The wallet signs dApp-supplied Sui/Aptos transaction bytes but has no transaction construction for them (no Sui PTB/BCS or Aptos BCS builder) — adding send would mean building that from scratch, not just a broadcast call. Documented in `FIX-REPORT.md`.

## Verified (this release)

- Full suite: **152/152, 0 failed** (`bash scripts/run-tests.sh`), including the host check.
- Live smoke test in a throwaway local VM Chromium (Playwright/Xvfb, fresh throwaway seed, testnet only, no value): popup opens, version shows 1.0.8 everywhere, GIWA/LitVM/Morph/MegaETH appear in the network list and are selectable, lock/unlock works, testnet connect + `personal_sign` still works. Full result in `~/workspace/zync-audit/FIX-REPORT.md`.

## Install

Unzip, `chrome://extensions` → Developer mode → Load unpacked → select the `zync-wallet-extension` folder. Testnet-first; never share your seed phrase.

Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026
