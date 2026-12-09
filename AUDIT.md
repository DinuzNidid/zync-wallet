# zync Wallet — audit reports (v0.3.0 → v0.3.1 → v0.3.2 → v0.3.3 → v0.3.4 → v0.3.5 → v0.3.6)

Scope: every file in the v0.3.0 package (all five uploaded zips contain the same content). Method: line-by-line review, `ethers` bundle checked against the official npm tarball, then fixes verified with Node self-tests that run the real `background.js`, `inject.js` and `content.js` against a mocked `chrome.*` API.

Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026

## Supply chain / privacy
| Check | Result |
|---|---|
| `vendor/ethers.umd.min.js` vs official `ethers@6.13.4` | **Identical** (SHA-256 `fd66c04651929c6a37806a37e8217e6b6aac07c7e816ad478f52690b7429bc61`) |
| Cloudflare beacon / analytics / tracking | **None** (only Ethereum's `parentBeaconBlockRoot` field name matches "beacon") |
| Network calls | Only the public RPCs in the chain tables. No other hosts. |
| Secrets in package | None |

## Findings and status
Severity is relative to a wallet that can hold real funds. **Fixed** = changed in v0.3.1 and covered by a test unless noted.

| # | Sev | Finding (v0.3.0) | Status |
|---|---|---|---|
| 1 | High | `eth_accounts` revealed your address to **any** site with no connection approval; sign/send did not require a connection | **Fixed** – per-origin permissions, `[]` / 4100 otherwise, popup list + revoke |
| 2 | High | `personal_sign` with non-UTF-8 data signed the *hex text*, not the bytes (wrong signature, and what was shown ≠ what was signed). Verified against ethers | **Fixed** – signs exact bytes, flags binary data |
| 3 | High | `eth_signTypedData_v4` threw for any payload containing `EIP712Domain` or unused types (i.e. most real dApps). Verified against ethers | **Fixed** – only reachable types are signed; chain-mismatch and Permit/Order warnings added |
| 4 | High | Unlock was lost after ~30 s idle: MV3 kills idle service workers, wiping the in-memory wallet. The 15-min "inactivity" alarm was really a fixed timer and was re-created on every worker start | **Fixed** – AES key in `chrome.storage.session`, real inactivity lock |
| 5 | High | Approval showed only some tx fields (not `nonce`, `maxFeePerGas`, `maxPriorityFeePerGas`, type) but signed the raw dApp object; no `to` / `value` / `data` validation; `gas` key silently dropped | **Fixed** – validate → normalise → display everything → send exactly that. Unlimited `approve`, `setApprovalForAll`, `transfer*` decoded |
| 6 | Med | Closing the approval window left the dApp hanging 5 min and leaked a pending record; unlimited approval windows could be spawned by a hostile page | **Fixed** – close = Reject, 5-min timeout, max 5 pending, stale records purged on start |
| 7 | Med | Background accepted privileged messages (`import/unlock/forget/set_chain/approval_response`) from any extension context, no sender check; `approval_response` not tied to its window | **Fixed** – extension-page senders only; response must come from the request's own window |
| 8 | Med | Origin came from `sender.tab.url` | **Fixed** – `sender.origin` (browser-supplied) |
| 9 | Med | `eth_getBalance` returned a **decimal** string (EIP-1193 requires hex) | **Fixed** – raw JSON-RPC passthrough |
| 10 | Med | No `eth_getTransactionReceipt`, `eth_getBlockByNumber`, `eth_getLogs`, fee methods etc. → dApps cannot confirm txs or price gas | **Fixed** – read-only passthrough allow-list |
| 11 | Med | No `chainChanged` / `accountsChanged` / `connect` events; errors lost their EIP-1193 `code` (dApps rely on 4001 / 4902) | **Fixed** – events via storage changes, codes propagated |
| 12 | Med | PBKDF2 210k iterations (OWASP: 600k for SHA-256); no brute-force throttle | **Fixed** – 600k for new blobs, silent upgrade on unlock, 5-try back-off |
| 13 | Med | Popup showed hard-coded non-EVM addresses as "Your public addresses" although they are not derived from the imported seed | **Mitigated** – kept (no feature removed) but now labelled as a static reference list |
| 14 | Low | `innerHTML` with request fields in the approval window | **Fixed** – `textContent` |
| 15 | Low | `import_wallet` could overwrite an existing wallet; 12-word only; no password confirmation; sloppy whitespace handling | **Fixed** |
| 16 | Low | Popup polled the RPC every 5 s and reset an open network dropdown; balance said "import a wallet" while merely locked | **Fixed** |
| 17 | Low | Runner's "send to self on Sepolia" would send on whatever chain was active (incl. mainnet) | **Fixed** – refuses unless on a testnet |
| 18 | Low | Unneeded `windows` permission; `inject.js` exposed as web-accessible resource and loaded by `<script>` tag (can fail under strict page CSP) | **Fixed** – permission removed, MAIN-world content script (**Chrome 111+**, needs a manual check) |
| 19 | Low | Version strings inconsistent (manifest 0.3.0, `background.js`/`popup.js` headers said 0.2.0) | **Fixed** – 0.3.1 everywhere |
| 20 | Info | `eth_sign` is implemented as EIP-191-prefixed `personal_sign` (safe, but not the legacy raw-hash semantics) | Kept, documented |

## Deliberately left unchanged (your call)
- `window.ethereum` takeover and `isMetaMask: true` (compat-style). Works for MetaMask-only dApps, but it overrides other installed wallets and misreports identity. A "compatibility mode" toggle would be the safer design.
- Testnet chain switches by a dApp need no approval (only mainnet does), and the active chain is global rather than per-site.
- Only built-in chains are supported; `wallet_addEthereumChain` still refuses custom RPCs (good for safety, limiting for custom networks).
- `EXPECTED_EVM` and the static addresses remain hard-coded.
- Reminder from your own popup text: a seed that was pasted into a chat should be treated as exposed. Use a fresh offline seed for anything with real value.

## Verification
- `node tests/test-background.cjs` → 30 passed, 0 failed
- `node tests/test-bridge.cjs` → 6 passed, 0 failed
- **Not verified here (no browser available):** MAIN-world injection, popup / approval rendering, live RPC. Do one pass in Chrome 111+: load unpacked → import → `http://localhost:8000/runner/` → connect, sign, verify, then the gated Sepolia send.


---

# v0.3.1 → v0.3.2 (second pass)

Scope: v0.3.1 as shipped. Method: code review plus a probe script that drives the real `background.js` through the same mocked `chrome.*` harness as the test suite. Every item below was reproduced on v0.3.1 before it was fixed, and each fix has a regression test (`tests/test-background.cjs`, section "v0.3.2 regressions"; the tests fail on v0.3.1 and pass on v0.3.2).

Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026

| # | Sev | Finding (v0.3.1) | Status |
|---|---|---|---|
| 21 | Medium | Idle auto-lock bypass: `handleProviderRequest` called `touch()` before `getWallet()` ran `idleCheck()`, so any request refreshed the timer first. `content.js` sends `eth_chainId` + `eth_accounts` on every page load in every tab, so normal browsing kept the wallet unlocked indefinitely (probe: 20 min idle + one `eth_chainId` from an unconnected site → still unlocked) | **Fixed** – idle check first; passive requests never bump activity; only approved actions, approval answers, chain changes and unlock count |
| 22 | Low | Any site, connected or not, could silently switch the global testnet (and fire `chainChanged` in every tab) | **Fixed** – `wallet_switchEthereumChain` / `wallet_addEthereumChain` require a connected site (4100) |
| 23 | Low | `eth_sendRawTransaction` was in the unauthenticated passthrough list (relay through the user's RPC) | **Fixed** – moved out of the passthrough set; requires a connected site |
| 24 | Low | Connect requests from one origin were not de-duplicated: 6 requests opened 5 windows, repeatable after each reject | **Fixed** – one pending connect per origin (-32002) |
| 25 | Info | Legacy `eth_signTypedData` (v1, `[data, address]`) was routed to v4 logic and failed with a misleading "signer mismatch" | **Fixed** – explicit 4200 message |
| 26 | Info | Popup said "12 or 24 words" but accepted 12/15/18/21/24 | **Fixed** – wording |

# v0.3.4 → v0.3.5 (audit of v0.3.4, then custom networks)

Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026

Method: the v0.3.4 zip was unpacked and its 54 + 11 tests re-run; derivation re-checked (Hardhat #0–#2, and the passphrase seed against Node's native PBKDF2 incl. non-ASCII); source read line by line. The finding below was reproduced on v0.3.4 before it was fixed. Tests: 69 background + 11 bridge, all passing.

## Audit of v0.3.4

| # | Sev | Finding (v0.3.4) | Status |
|---|---|---|---|
| 33 | Medium | In-flight TOCTOU: a send / sign request holds the wallet object from `requireWallet()`, then fetches fees (several RPC calls). If the account was switched during that window, the approval opened afterwards for the OLD account and, once approved, signed with it, although v0.3.4 documented "pending approvals are rejected on switch" (only approvals already open were). | **Fixed** – `requestApproval` refuses a request prepared for a stale account; every signing / grant path checks `stillActive(w)` after the approval; regression test reproduced the signed transaction on v0.3.4. |
| 34 | Medium | Locking (or idle auto-lock) did not cancel open approvals: reproduced on v0.3.4 — the dApp request hung and the approval window stayed open on a locked wallet until the 5-minute TTL. By code reading, an approval answered after the lock could still sign with the wallet object captured earlier (not exercised separately). | **Fixed** – `clearUnlocked()` rejects all pending approvals, plus the `stillActive` check; test added. |
| 35 | Info | Comments gave wrong feature-origin versions (idle check, raw-tx relay, unconnected chain switch, fee fill). | **Fixed** |
| – | OK | Derivation, passphrase handling (NFKD, no trimming), payload format, per-account permission migration, popup / approval ids, no storage leaks, vendored ethers hash. | Verified |

## Custom networks — design review

New feature, so a design review. Threat model: the site is hostile; the RPC may be hostile; the wallet itself must not become a network probe.

| # | Item | Design / decision |
|---|---|---|
| 36 | Who may ask | Only a connected site (4100 otherwise). At most one pending add / switch request per site; at most 10 custom networks. |
| 37 | Input validation | Strict, before any window opens or any request is sent (see README). Name / currency text rejects control and bidi characters; `decimals` must be 18; symbol 1–6 alphanumerics (1-char symbols like Sonic S are valid); chain ID hex without leading zeros, safe integer. |
| 38 | Wallet as a probe (SSRF) | `https` only; private, loopback (except an explicit local node over http / https with a visible warning), link-local, CGNAT, IPv6-literal, single-label and `.local`-style hosts refused for non-local RPCs; the URL parser normalises decimal / hex IP forms, and the normalised URL is what is shown and used. No contact at all until the user approves; the probe is one POST with `redirect: 'error'`, `credentials: 'omit'`, 10 s timeout, 4 KB cap. |
| 39 | Chain-ID spoofing | After approval the RPC must report exactly the approved chain ID, otherwise nothing is saved. A custom chain can never shadow a built-in ID (the site's RPC list is ignored for built-ins). |
| 40 | Hijack by replacement | A site cannot change the RPC of a saved custom chain: re-adding the same ID takes the switch path, which ignores the supplied details and says so. Replacing needs a removal in the popup. |
| 41 | Real value | Custom ⇒ treated as mainnet-class: banner, confirm in the popup, approval for every dApp switch, "CUSTOM NETWORK" head on send approvals. |
| 42 | Spoofing by name | The name is shown labelled "chosen by the site" next to the chain ID and RPC; the native symbol cannot contain punctuation or direction controls. A name cannot be validated against the chain, so the approval asks the user to trust the site and RPC. |
| 43 | Provider cache | Keyed by chain ID **and** RPC so a removed / re-added network never reuses an old provider. |

Security notes
- An approved custom RPC sees every address and call made on that chain, can lie about balances, gas and receipts, and can censor transactions. Signed transactions still carry the approved chain ID, so they cannot be replayed on another chain.
- RPCs must allow CORS (no new host permission is requested). A CORS-blocked RPC fails the probe and nothing is saved.
- The remaining TOCTOU window between the chain probe and saving is a few milliseconds and only affects wallet configuration, not keys.

## Still open / by design
- No manual "add network" form in the popup (networks are added by a connected site and approved); no RPC editing (remove and re-add); hard-coded `EXPECTED_EVM` and static non-EVM addresses in the popup.
- Account list shows 10 entries; higher indexes via the index field. No account names, no hardware wallets, no other derivation paths (e.g. Ledger Live) or non-EVM chains.
- The unlock throttle slows UI guessing only; offline guessing is limited by the 600k-iteration PBKDF2 cost. A seed pasted into a chat must be treated as exposed.
- Not verified without a browser: popup / approval rendering of the new sections, injection timing, live RPC and real-world CORS behaviour.

# v0.3.5 → v0.3.6 (independent audit fixes + live-check cosmetics)

Scope: the four minor items from the independent audit of v0.3.5 plus three cosmetic notes from the live Chromium check of v0.3.5 (see the audit report in the project workspace, `flop-testnet/work/audit/report.md` and `live-verify-v0.3.5.md`). Method: each fix has a regression test in `tests/test-background.cjs`; the old `eth_sendRawTransaction` test asserted the previous no-approval behaviour and was rewritten for the approval flow. Tests: 69 background + 11 bridge, 0 failed. Live-checked in real Chromium (import, unlock, connect, personal_sign, chain switch, approval rendering).

| # | Sev | Finding (v0.3.5) | Status |
|---|---|---|---|
| 44 | Low | `eth_sendRawTransaction` broadcast without an approval window (connected site only, but the user never saw what was relayed) | **Fixed** – the raw tx is decoded with `ethers.Transaction.from`, checked (chain must match the active network, signer must be the connected wallet), shown in an approval window ("Broadcast a signed transaction", PRE-SIGNED warning, decoded to/value/gas/fees/nonce/data via `describeTx`) and broadcast only after Approve. Garbage or wrong-chain blobs are refused before any window opens. |
| 45 | Low | `approval_response` accepted any extension page when `windowId == null` | **Fixed** – only the approval window that was opened may answer; if window creation returns no ID the request is rejected at once instead of waiting for the 5-minute TTL. |
| 46 | Low | `forget_wallet` left custom networks, the selected chain and the compat mode configured | **Fixed** – all three are removed (and the in-memory custom table cleared); the wallet resets to Sepolia defaults. |
| 47 | Info | Unlock throttle imposed no delay for the first 4 wrong passwords | **Fixed** – progressive delay from the first failure: 2 s, 4 s, 8 s, 16 s, 32 s, … capped at 300 s. |
| 48 | Cosmetic | "Use this index" button wrapped over three lines in the popup | **Fixed** – button sizes to its label (`white-space: nowrap`, no flex grow); the input takes the remaining space. |
| 49 | Cosmetic | Compat-mode dropdown option text truncated ("shown as MetaMas…") | **Fixed** – option labels shortened to fit; the detail (isMetaMask reporting) stays in the paragraph below. |
| 50 | Cosmetic | Approval-window footer credit wrapped onto a second line | **Fixed** – approval footer is now a single short line. |
| 51 | Cosmetic | No "built by" credit in the extension itself | **Fixed** – popup and approval footers now read "zync Wallet v0.3.6 — built by zync.muse"; README carries the same line. |

Still open from the v0.3.5 audit (by design or documented): the compat-mode first-milliseconds timing window (reload tabs after switching modes); `eth_sign` is supported by design (approval-gated); AUDIT.md history for v0.3.2→v0.3.3 and v0.3.3→v0.3.4 is still missing from this file (dropped in v0.3.5) — the full history is in the workspace audit report.


---

# v1.0.0 patch: compat auto-detect hardening

- `window.okxwallet` alias + `isOKExWallet`/`isOkxWallet` flags are now re-asserted (takeover only) on `eip6963:requestProvider`, `popstate` and `hashchange`; another installed wallet's provider is never overwritten.
- `okxwallet#initialized` is dispatched on load in takeover mode.
- zync identities unchanged: `isDwifWallet`, `isZyncWallet`, EIP-6963 `zync Wallet` / `com.zync.wallet`.
- `inject.js` header version corrected (v0.3.6 -> v1.0.0).
- Tests: 3 new cases in `tests/test-bridge.cjs` (14 passed); all suites green. Not verified in a live browser.
- Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026

## v1.0.0 patch 2: zync-native identity by default, zync compat opt-in

> Correction (v1.0.8-fixed): this section describes v1.0.0 patch 2 as shipped. **v1.0.3 flipped the default back**: since v1.0.3 the default mode is `takeover` (zync compat, `COMPAT_DEFAULT = 'takeover'` in `background.js:34`, zync's choice), and zync-native `coexist` is the opt-in. The current default is takeover — `isMetaMask: true`, `isOkxWallet`/`isOKExWallet` flags, `window.okxwallet` present — confirmed live 2026-12-09. EIP-6963 announces `com.zync.wallet`, not `com.okex.wallet` (another wallet's rdns string was only in a comment in `inject.js`; v1.0.9 removed it).

- Default mode is now `coexist` (labelled **zync-native**): zync identity only, no OKX/MetaMask flags, no `window.okxwallet`; `window.ethereum` only if free. Resolves the earlier "misreports identity" note.
- `takeover` is kept unchanged and relabelled **zync compat** (no feature removed). New per-site list (`dwif_compat_sites`, max 50 origins, http(s) only, normalized to origin, wallet-UI-only messages `add_compat_site` / `remove_compat_site`): content.js pushes `takeover` for listed origins and the saved mode elsewhere. Forgetting the wallet clears the list.
- When compat arrives after load, inject.js fires `ethereum#initialized` + `okxwallet#initialized` and re-announces over EIP-6963. dApps that read `window.okxwallet` strictly at script start on an allowlisted site may still need a reload.
- Tests: bridge 16, background 70, all suites green. Not verified in a live browser.
- Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026


## v1.0.0 patch 3: non-EVM dApp bridge (Sui, Aptos, TRON, NEAR, Bitcoin) + devnet/testnet variants

- New chains: `solana-testnet`, `tron-shasta`, `sui-devnet`, `aptos-devnet` (16 non-EVM chain ids); matching RPC hosts added to `manifest.json` `host_permissions`.
- `background.js`: `handleFamily` serves `mc:<family>:<op>` (network, accounts, connect, disconnect, switchNetwork, signMessage, sendNative). Grants are per origin and per family (`dwif_mc_origin`), default testnet/devnet, **independent of the EVM grant**; `revokePerm` and Forget wallet clear them. Passive `accounts`/`network` never open a window.
- Hardening decision: `connect` with a *different* network than the stored one needs approval (not just mainnet), so a connected site cannot silently move a user between networks.
- `inject.js`: zync-shaped providers under `window.zyncWallet.<chain>` (+ `tronLink` alias on our object only; no Phantom/UniSat/Petra/TronLink globals), Sui wallet-standard, Solana now advertises `solana:testnet`.
- Test fix: the first draft of the new tests failed because `assert.deepStrictEqual([])` compares across the `vm` realm boundary (different `Array.prototype`) and the failure cascaded; tests now check `Array.isArray` + length.
- Tests: 70 background, 18 bridge, 8 multichain, 12 auto-detect, 10 popup-UI. Not verified in a live browser.
- Still open: EIP-1193 `disconnect` event; Sui/Aptos tx signing; BIP-322; NEP-413; compat byte-exact sub-provider shapes.
- Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026

## v1.0.1 patch: compat-parity audit (inject / popup / multichain)

Question audited: does the extension auto-inject, auto-pop-up connect / approve, switch and add chains (EVM / Solana / Sui / TRON ...) like other broad-detection wallets?

| Capability | v1.0.0 | v1.0.1 |
|---|---|---|
| Auto-inject window.ethereum + EIP-6963 | yes (uuid not UUIDv4, non-base64 icon) | yes, uuid + icon spec-compliant |
| Auto-inject in iframes | no | yes (`all_frames`) |
| Solana / Sui discovery by wallet-standard apps | **broken** (`callback is not a function`) | works (real lib verified) |
| Connect / sign / send / switch / add-chain approval popups | yes | yes |
| Popup when wallet is locked | none (bare 4100) | unlock window, request resumes |
| EVM mainnet / testnet / custom chains, switch + add | yes | yes |
| Solana, Sui, Aptos, TRON, NEAR, BTC testnet/devnet/mainnet | yes | yes |

Still open (unchanged): EIP-1193 `disconnect` event; Sui/Aptos tx signing; BIP-322; NEP-413; compat byte-exact sub-provider shapes (zync-native identity is deliberate; zync compat is the default since v1.0.3, zync-native is opt-in per site — correction, v1.0.8-fixed: the original text said "zync compat is opt-in per site", which stopped being true when v1.0.3 made takeover the default); live-browser verification of the loaded extension.
- Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026

## v1.0.2 patch: disconnect event, Sui/Aptos tx signing, BIP-322, NEP-413, compat sub-provider shapes

Additive upgrade on v1.0.1 — nothing from v1.0.1 was removed, disabled or narrowed (Cavin's standing instruction: additive upgrades only). Every existing feature, chain, provider shape, flag, default and behaviour is kept; the five items below are additions alongside what exists. Two existing test assertions were updated to match the new additive behaviour (not deleted): `test-autodetect.cjs` now expects `mc:bitcoin:signMessage` to succeed with an `smp`-prefixed BIP-322 signature (it used to assert 4200), and `test-walletstandard.cjs` now expects 3 registered wallets (Solana, Sui, Aptos) instead of 2.

| # | Item | Status in v1.0.2 |
|---|---|---|
| 52 | EIP-1193 `disconnect` event | **Verified** — `content.js` emits `disconnect` (`{ code: 4900, message: 'Provider disconnected' }`) when connected accounts go to `[]` (revoke / lock / auto-lock), alongside the existing `accountsChanged []`; `inject.js` clears `selectedAddress` and re-emits it on the EVM provider and on every chain provider (Solana, Sui, Aptos, TRON, NEAR, Bitcoin). Tests: 3 new cases in `tests/test-bridge.cjs` (21 passed). |
| 53 | Sui transaction signing | **Verified** — `sui:signTransaction` (wallet-standard) + `zyncWallet.sui.signTransaction()`; intent `[0,0,0]` blake2b-256 digest, ed25519, `0x00 \|\| sig \|\| pubkey` base64; bytes returned unchanged; approval shows the tx-bytes SHA-256. Signature verified against the public key in tests. **Not done:** `signAndExecuteTransaction` — signing only, nothing is executed or broadcast. |
| 54 | Aptos transaction signing | **Verified** — `aptos:signTransaction` (wallet-standard + Petra-style `{ signature, publicKey, authenticator }`); signing message is `SHA3-256("APTOS::RawTransaction") \|\| BCS(RawTransaction)`. Correction: the brief's "no extra hash" guess was wrong — the domain prefix is required by the Aptos spec, proven by the signer-aptos known-answer test (privkey `9d61b19d…`, tx `deadbeef00010203`, signature `b63e6421…` matches exactly). Approval shows the decoded sender + sequence number when available. Signing only, no broadcast. |
| 55 | BIP-322 Bitcoin message signing | **Verified** — `zyncWallet.bitcoin.signMessage()` (UniSat-style, returns the signature string); "simple" format, `smp`-prefixed base64 witness stack, P2WPKH only. Published BIP-322 vectors check out: message hash `f0eb03b1…` for "Hello World", `toSpend` txid `b79d1967…`, and the published `smp…` signature for `bc1q9vza2e8x573nczrlzms0wvx3gsqjx7vavgkx0l` recovers the witness pubkey against our sighash. (One real bug found while verifying: the sighash preimage must use the `to_sign` version 0, not 2 — fixed.) Messages 1–4000 chars, approval-gated. |
| 56 | NEAR NEP-413 | **Verified** — `zyncWallet.near.signNep413()` and `signMessage({ message, recipient, nonce?, callbackUrl? })`; Borsh payload (`tag 2147484061`, message, 32-byte nonce, recipient, `Option<String>` callbackUrl), SHA-256, ed25519; returns `{ signature, publicKey, nonce }` (base64), random 32-byte nonce generated when not supplied. Test hand-computes the expected Borsh bytes for a fixed vector and verifies the signature. The legacy raw-ed25519 NEAR `signMessage` is kept and still used when no recipient is supplied. |
| 57 | compat sub-provider shapes | **Verified** — `window.zyncWallet.okxwallet` groups the same objects (`ethereum`, `solana`, `bitcoin`, `sui`, `aptos`, `tronLink`); Solana reports `isOkxWallet: true`; Bitcoin adds UniSat-style `getBalance` + `signPsbt`/`pushPsbt` (4200, clear message); TRON adds a `tronWeb`-shaped surface (`ready`, `defaultAddress`, `trx.sign` for messages, `trx.getBalance`, `contract()` → 4200); Aptos is now a registered wallet-standard wallet. **Deliberate deviation, flagged:** `window.okxwallet` in takeover mode is still the EVM provider itself (existing v1.0.1 behaviour, relied on by existing tests) — the compat sub-provider surface is reached through its `.<chain>` properties (same objects) and through `window.zyncWallet.okxwallet`. zync identity untouched; another installed wallet's provider is never overwritten. **Not done:** Bitcoin `signPsbt`/`pushPsbt`, TRON contract calls, TRON transaction-object signing. |

Tests: 74 background, 21 bridge, 15 multichain, 16 auto-detect, 10 popup-UI, 4 wallet-standard = 140, 0 failed.

**Live-browser verification — done 2026-12-09 on the VM by cavin.muse (headed Chromium under Xvfb, Playwright).** Chrome 131 first (too old: no WebCrypto Ed25519, so the popup could not derive multichain addresses), then Chrome 159.0.8154.6. Probe page `live-test/probe.html` + `live-test/run-live.mjs`, full result in `live-test/live-probe-2026-12-09-0255.txt`: `window.ethereum` present (`isDwifWallet`/`isZyncWallet` true, `isMetaMask` false in default coexist mode), EIP-6963 announce with valid UUIDv4 + rdns `com.zync.wallet`, wallet-standard finds Solana + Sui + Aptos (Sui/Aptos list `signTransaction`), `window.solana` present, `zyncWallet.okxwallet` groups `ethereum`/`solana`/`bitcoin`/`sui`/`aptos`/`tronLink` with `isOkxWallet: true` on Solana, `chainId 0xaa36a7` (Sepolia), service worker `chrome-extension://gnfhbdbippgkcpaphiilhoaopknncgae/background.js` running, no page errors except a favicon 404. Burner seed imported into the persistent VM profile (`vm-profile/`) via the extension's own import form; after a browser restart + unlock, the popup's derived addresses all MATCH Cavin's burner: EVM `0x6a18969EB94600138bbc70E1E3f1F38BCDa28aD8`, BTC `bc1qnw40xgm2pmqlw23zfehzfamazxx9h0k8qdf835`, Solana `CYjU7mQMZc3MnbziyfRLdvrhxpHQSvfQA6rMQu86SmRn`, TRON `THZZagYxo7vaS4z1NUVoDTBRyEDAoMzntJ`, SUI `0xff92d9c4c5447292989a0350da7d87f36f397ced580d946e590a53fdf37192e7`, NEAR `3d863dcd87048d81b0dea8093c49e1d99b155443978c2319daec2c70a72d854a`. Vault password is random, stored chmod 600 in `VAULT_PASSWORD.txt` next to the profile, never in chat or logs. Launch the installed VM browser anytime with `run-vm-browser.sh`. Still not verified live: approval-popup clicks in a real dApp flow, Sui/Aptos tx signing against a real dApp, BIP-322 verification in an external wallet, NEP-413 verification by a NEAR dApp — those need Cavin's own Chrome and a dApp. **Correction (v1.0.8-fixed):** the probe above reported `isMetaMask` false in 'default coexist mode' — that mode is not the default. Since v1.0.3 the default is `takeover`, and a separate live check on 2026-12-09 (dynamic test, v1.0.8-consolidated) confirmed `isMetaMask === true` and `isOkxWallet === true` with the default settings.
- Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026
- **v1.0.8 consolidation check (2026-12-09, 🦞 claude.ai research):** compared the v1.0.6, v1.0.7, v1.0.7_aistudio and v1.0.8 packages. All security-relevant code (background/inject/content/cosmos/multichain/substrate/approval + ethers) is byte-identical; only popup UI, styles, icons, manifest version and docs differ. ethers re-hashed = official 6.13.4. No tracking/beacon/remote-script/extra-host findings. Fixed: popup `Open dApp Runner` pointed at a missing `/runner/` in the v1.0.8 zip (restored). Not run: no live/browser test of this build; syntax and manifest-reference checks only.
