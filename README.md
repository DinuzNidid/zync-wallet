# zync Wallet — wallet extension + dApp bridge + dApp runner

A Chrome extension wallet built for zync. **v1.0.10 (security hardening patch from the venomeum review — see `RELEASE-v1.0.10.md`; on top of v1.0.9 round 2 — TON, real Sui/Aptos sends, TRON tx + contract calls, Bitcoin PSBT, Solana per-family prompt, popup live-refresh, takeover identity default). Additive, nothing removed/blocked. Testnet-first, mainnet explicit opt-in.** (Audit fixes from the independent v0.3.5 review on top of v0.3.5; see `AUDIT.md`.)

**Identity default (plainly):** out of the box the wallet is in **takeover** mode (zync approved, as in v1.0.9) — it impersonates MetaMask/OKX (`isMetaMask`, `window.okxwallet` alias) for dApp compatibility. **Coexist / zync-native** mode (`isZyncWallet`, EIP-6963 `zync Wallet` / `com.zync.wallet`, `isMetaMask: false`, no `window.okxwallet` alias) stays opt-in. Switch via the Settings identity switch or per-site override; the popup shows an identity-spoofing warning whenever takeover is active.

**Vendored dependency:** `vendor/ethers.umd.min.js` is **ethers 6.13.4**, sha256 `fd66c04651929c6a37806a37e8217e6b6aac07c7e816ad478f52690b7429bc61` — verify with `sha256sum vendor/ethers.umd.min.js` before trusting a copy.

Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy / indydeen · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026

Credits: team + indydeen + Claude + Muse. Z logo is zync's, approved by zync. Latest install ZIP: `zync-wallet-extension-v1.0.9.zip` (official icons verified). npm package: `@dinuznidid/zync-wallet-extension@1.0.9` via GitHub Packages.

## What's new in v1.0.10 (security hardening — venomeum review)

Patch contributed after an independent audit by venomeum (✌ - $VMH). Nothing removed; every existing feature and credit preserved. See `RELEASE-v1.0.10.md`.

- **Hardcoded reference address removed:** the `EXPECTED_EVM` constant and the popup "address differs from the reference dwif EVM address" note are gone. A wallet must not carry a third-party "expected" address — it only trained users to ignore mismatch warnings. Import/signing never depended on it.
- **Password minimum 8 → 12 characters** for new imports (background + popup validation/copy). Existing wallets unlock with their current password unchanged.
- **Transaction simulation preview:** before the `eth_sendTransaction` approval, the exact tx is run through `eth_call` and the outcome is shown in the approval window — would succeed, reverted (with decoded revert reason / panic / custom-error selector), or "simulation unavailable" if the RPC fails. Preview only: it never blocks approval and never changes any shown or signed field.
- **BLIND SIGN banner:** Sui/Aptos transaction signing, Sui sign-and-execute, and Substrate extrinsic signing now open the approval with a prominent red **BLIND SIGN** banner (the contents cannot be decoded), on top of the existing detail text.
- **Takeover warning:** when zync compat (takeover) identity is active globally or per-site, Settings shows an identity-spoofing warning. Default remains takeover, as in v1.0.9 (coexist opt-in).
- **Docs:** takeover identity default (coexist opt-in) and the vendored ethers 6.13.4 sha256 are now stated plainly at the top of this README.

## What's new in v1.0.9 (round 2 — nothing removed)

- **TON support (new `ton.js`, wallet v4r2):** `window.ton` / `window.zyncWallet.ton` / `okxwallet.ton` with `connect(network?)` (testnet default, `'mainnet'` for mainnet), `getAccounts` / `getNetwork` / `getBalance`, `signData` (TON Connect 2: signs the hash of the root cell of a supplied BoC; plain text is signed as SHA-256(text)), and `sendTransaction({ messages, validUntil })` (TON Connect messages: `{ address, amount }` in nanotons, optional `payload` / `stateInit` BoC, `sendMode`; `validUntil` unix seconds within the next hour). Derivation SLIP-0010 `m/44'/607'/0'/0/i`; wallet v4r2 code BoC embedded; toncenter JSON-RPC (mainnet + testnet). Every connect/signature/send opens its own approval window; balance is grant-gated and read-only. The popup's Multichain tab lists TON Testnet + TON mainnet with address, balance, send and sign. This is a zync-shaped `window.ton` provider, not the TON Connect bridge protocol (that runs over a bridge URL, not `window.ton`). Verified against tonweb 0.0.66 vectors (pubkey, addresses, stateInit BoC, transfer BoC + signature, hello cell, signData) in `tests/test-ton.cjs`.
- **Sui send + Aptos send (real send, no longer sign-only):** Sui builds a real PTB (BCS `SplitCoins(GasCoin, [Input(0)])` + `TransferObjects([Result(0)], Input(1))`), picks the largest SUI coin, dry-runs to trim the gas budget (floor 1,000,000 MIST, 1.2x margin), signs with intent `[0,0,0]` and executes via `sui_executeTransactionBlock` (`WaitForLocalExecution`, success checked). Aptos builds a real BCS `RawTransaction` for `0x1::aptos_account::transfer`, fetches the sequence number + ledger chain id, signs with the `APTOS::RawTransaction` domain hash, submits JSON and polls `by_hash` up to 30 s. Wallet-standard gains `sui:signAndSendTransaction` (signs a dApp-built PTB **and** executes it — blind-signing warning in the approval) and `aptos:signAndSubmitTransaction` (signs a dApp-built RawTransaction **and** submits it as BCS `SignedTransaction`; sender verified = your account first). `send: true` for all six Sui/Aptos chain entries. Mocked-RPC/API tests in `tests/test-multichain.cjs` verify the PTB/RawTransaction bytes, signature verification, and the send flows end to end.
- **TRON transaction signing + contract() calls:** `tronWeb.trx.sign(txObject)` signs any TronGrid transaction object (owner verified = your account when present; signing only, no broadcast), `trx.sendRawTransaction(signedTx)` broadcasts it, and `tronWeb.contract(abi, address)` returns a proxy — each ABI function gives `{ send(opts), call() }`. `send` ABI-encodes with ethers, builds via `/wallet/triggersmartcontract` (default feeLimit 100,000,000 sun), signs and broadcasts; `call` uses `/wallet/triggerconstantcontract` and decodes the result (BigInts stringified). Base58 TRON address arguments are converted to 0x hex before ABI-encoding. Mocked-TronGrid tests verify tx-signature recovery, the constant-call decode + request shape, and the write path.
- **Bitcoin PSBT (BIP-174, P2WPKH, testnet + mainnet code paths):** `createPsbt(to, amount)` builds an unsigned PSBT from confirmed UTXOs (same coin selection + fee estimate as `sendBitcoin`); `signPsbt(base64)` adds `partial_sig` for inputs paying our P2WPKH scriptPubKey (SIGHASH_ALL only, others refused; non-ours inputs untouched; refuses a PSBT with no ours inputs); `finalizePsbt` assembles `final_script_witness` and returns tx hex + txid (from the stripped serialisation); `pushPsbt` signs + finalises + broadcasts via the mempool API. Mainnet (`bc1q`, `m/84'/0'/0'/0/i`) and testnet (`tb1q`, `m/84'/1'/0'/0/i`) both covered; Taproot/multisig refused, not faked. Mainnet paths verified by unit test + code inspection only — never live. Mocked-mempool tests verify create → sign → finalise, the witness signature recovering to our pubkey, mainnet vs testnet addresses, and refusal of a foreign PSBT.
- **Solana per-family connect prompt:** `window.solana.connect()` no longer silently reuses the EVM origin permission — it now requires its own Solana grant (recorded per origin in `dwif_mc_origin` under `'solana'`); a cluster change re-prompts. The approval notes when an EVM permission already exists ("Solana needs its own approval (once per site)").
- **Popup live-refresh:** the popup now listens to `chrome.storage.onChanged` (chain, network list, permissions, compat mode, mc grants, seed state; debounced 300 ms) so chain, network and balance refresh live when a dApp adds/switches chains while the popup is open. The 15 s poll remains as a fallback.
- **Identity default: takeover (zync approved, not coexist).** Out of the box the wallet reports its own identity (`isZyncWallet`, EIP-6963 `zync Wallet` / `com.zync.wallet`) plus OKX/MetaMask compat flags and the `window.okxwallet` alias. The takeover/coexist/eip6963 switcher in Settings still works and switching to coexist clears the compat flags/alias/Keplr; switching back to takeover restores them. Per-site overrides are unchanged.
- **Clearer add-chain probe errors:** `wallet_addEthereumChain` RPC probe failures now distinguish three cases in the message shown to the user — "RPC unreachable" (fetch threw: DNS/network/timeout), "RPC reachable but returned an HTTP error" (with status), and "RPC reachable but did not return a valid eth_chainId reply" — instead of one generic probe failure. The wrong-chainId message is unchanged.
- **Branding + rebrand (see `RELEASE-v1.0.9.md`):** official dark metallic zync Z logo (zync's logo, approved by zync) (extension icons on a dark rounded tile, full lockup on the lock screen, emblem in popup/approval headers; original lion icons backed up at `icons/original-lion/`); all user-visible OKX wording stripped to zync phrasing. Functional API names (`window.okxwallet`, `isOkxWallet`/`isOKExWallet`, `dwif_compat_sites`) deliberately unchanged — dApps detect by those exact names.
- Tests: 75 background, 21 bridge, 21 multichain, 16 auto-detect, 10 popup-UI, 4 wallet-standard, 11 cosmos-substrate, 8 TON = **166, 0 failed**. Host allow-list check passes (160 hosts, incl. toncenter + tonviewer explorers).
- Built by 🦁zync.muse🦞 · 🔬 zync + 🦞 claude.ai research · 🦁 muse.ai

## What's new in v1.0.8 (consolidated build — nothing removed)

Locked/empty popup state fixed, zync-style account header + identicon, approval window brand header + mobile viewport, 32px icon declared, runner restored and clearer when opened as an extension page, docs/release notes restored. See `RELEASE-v1.0.8.md`.

## What's new in v1.0.4 (additive — nothing removed)

- **Injective native INJ + Injective EVM:** native `injective-1` / testnet `in888` (alias `injective-888`) with eth-style derivation `m/44'/60'/0'/0/i`, `inj1…` bech32 of the EVM address bytes, ethsecp256k1 amino/direct signing; EVM networks Injective EVM mainnet **1776** and testnet **1439** added to the EVM registry (33 built-in EVM networks).
- **Cosmos ecosystem — Keplr-compatible (`cosmos.js`, no new dependencies):** `window.keplr` (only if free — real Keplr never overwritten; installed in zync-compat identity mode, removed in zync-native mode; always at `window.zyncWallet.keplr/.cosmos/.injective`). `enable/disable/getKey/signAmino/signDirect/signArbitrary (ADR-036)/verifyArbitrary/experimentalSuggestChain/sendTx/getOfflineSigner(+OnlyAmino/+Auto)/getChainInfosWithoutEndpoints`. Built-in chains: Injective, Cosmos Hub, Osmosis, Celestia, Neutron, Noble, Stride, Kujira, Terra + testnets (Injective, theta, osmo-test-5, mocha-4, pion-1, pisco-1). BIP-44 coin types 118/60/330, amino canonical JSON, protobuf SignDoc direct signing, native MsgSend build/sign/broadcast, LCD balances. Suggested chains are approval-gated and treated as REAL VALUE unless a known testnet pattern; built-ins can never be overwritten.
- **Substrate ecosystem — polkadot.js-compatible (`substrate.js`, pure JS, no new dependencies):** `window.injectedWeb3['zync-wallet']` (honest name, never impersonates `polkadot-js`) with `enable(origin) → { accounts.get/subscribe, signer.signPayload/signRaw, metadata }`. Proper sr25519: Substrate BIP39 mini-secret, schnorrkel expansion (scalar/8), Ristretto255 + Merlin/STROBE128 Schnorrkel signing (context `substrate`), hard junction `//i` account derivation (index 0 = root), SS58 encode/decode incl. 2-byte prefixes. Networks: Polkadot, Kusama, Westend, Paseo, Asset Hub, Acala, Astar, Moonbeam, Bifrost, Phala, Hydration, Interlay, Centrifuge, KILT, Darwinia, Manta, Vara, Aleph Zero, generic SS58-42. Balances via `System.Account` storage; extrinsic `signPayload` (SCALE payload, blake2b-256 hash if >256 bytes, `0x01` sr25519 prefix) and `signRaw` (`<Bytes>` wrapping). Native Substrate send is **not** implemented yet (pallet/call indices vary by runtime) — address/balance/sign only, reported honestly in the popup.
- **Security:** per-origin grants (Keplr per chain, Substrate per network, mc per family); every connect/suggest/sign/broadcast opens its own approval; mainnet approvals carry MAINNET — REAL VALUE; signer/address mismatch refused before approval; blind-signing warnings for amino/direct/extrinsic payloads; unlock-on-demand extended to Keplr/Substrate (actions only for connected origins). Identity switch unchanged (zync compat default, zync-native optional); Keplr global follows it.
- **Crypto audit:** derivation/signing vectors in `tests/test-cosmos-substrate.cjs` — Cosmos/Osmosis/Terra/Injective addresses, amino/ADR-036 signature recovery, Substrate root/`//1`/`/0`/`//Alice` + pubkey cross-verified against `@polkadot/util-crypto`/keyring oracle, sr25519 sign/verify + tamper rejection, SS58 checksum/2-byte prefix, grant gating, signer-mismatch refusal, reject paths.
- Tests: 75 background, 21 bridge, 15 multichain, 16 auto-detect, 10 popup-UI, 4 wallet-standard, 11 cosmos-substrate = **152, 0 failed**.
- Built by 🦁zync.muse🦞 · 🔬 zync + 🦞 claude.ai research · 🦁 muse.ai

## What's new in v1.0.3 (additive merge — nothing removed)

- **Identity switch (popup/settings + per-site override):** choose how dApps detect the wallet — **zync compat (takeover, default — zync approved)**: `isOkxWallet`/`isOKExWallet`/`isMetaMask` flags + `window.okxwallet` alias (never overwriting another installed wallet's provider), or **zync Wallet native (coexist, opt-in)**: own identity only (`isZyncWallet`, EIP-6963 `zync Wallet`/`com.zync.wallet`). Global switch plus two per-site lists: force-OKX sites and force-native sites. zync identity is always kept in both modes.
- **Team v1.0.2 merged:** non-EVM dApp bridge (`window.zyncWallet.{sui,aptos,tron,near,bitcoin}`), wallet-standard discovery (Solana/Sui/Aptos), EIP-1193 `disconnect` (4900), compat sub-provider shapes, TRON `tronWeb`, BTC `getBalance`/BIP-322, NEAR NEP-413, Sui/Aptos tx signing (sign only), extra testnets (Solana testnet, TRON Shasta, Sui/Aptos devnet), unlock-on-demand popup.
- **Fix — iframes:** `all_frames: true` on BOTH inject and content bridge scripts.
- **Fix — Sui/Aptos blind signing:** Aptos sender decoded and verified = your account or signing is refused; Sui claimed sender verified when supplied; approval carries a blind-signing warning.
- **Fix — unlock popup gating:** sign/send/switch unlock popup only for already-connected origins (EVM permission, Solana grant, or per-family mc grant); unconnected mc/solana actions get no UI. Connect still prompts.
- Tests: 75 background, 21 bridge, 15 multichain, 16 auto-detect, 10 popup-UI, 4 wallet-standard = **141, 0 failed**. Not verified in live Chrome this pass.
- Built by 🦁zync.muse🦞 · 🔬 zync + 🦞 claude.ai research · 🦁 muse.ai

## What's new in v1.0.2 (additive upgrade — nothing from v1.0.1 removed)

- **New — EIP-1193 `disconnect` event.** When a connected site's accounts go from non-empty to `[]` (permission revoked in the popup, or the wallet locking / auto-locking), the page now gets a `disconnect` event carrying a ProviderRpcError (`code 4900, "Provider disconnected"`), alongside the existing `accountsChanged []`. The EVM provider clears `selectedAddress`; the Solana / Sui / Aptos / TRON / NEAR / Bitcoin providers clear theirs and re-emit `disconnect` to their own listeners too. `chainChanged` / `accountsChanged` / `connect` are unchanged.
- **New — Sui transaction signing.** `sui:signTransaction` (wallet-standard) and `zyncWallet.sui.signTransaction()` sign BCS `TransactionData` with intent `[0,0,0]` (blake2b-256, ed25519, signature `0x00 || sig || pubkey` base64). Approval-gated; the approval shows the tx-bytes SHA-256, chain and address. Signing only — nothing is executed or broadcast (no `signAndExecuteTransaction` yet).
- **New — Aptos transaction signing.** `aptos:signTransaction` (wallet-standard) and `zyncWallet.aptos.signTransaction()` (Petra-style, `{ signature, publicKey, authenticator }`). The signing message is `SHA3-256("APTOS::RawTransaction") || BCS(RawTransaction)` — the domain prefix is required by the Aptos spec (verified against the signer-aptos known-answer test). The approval shows the decoded sender + sequence number when available, plus the bytes hash. Signing only, no broadcast. Aptos is also newly registered as a wallet-standard wallet (Solana, Sui, Aptos are now all discoverable).
- **New — BIP-322 Bitcoin message signing.** `zyncWallet.bitcoin.signMessage()` (UniSat-style, returns the signature string) signs with the BIP-322 "simple" format for P2WPKH (`bc1q`/`tb1q`) addresses: tagged message hash, virtual `to_spend`/`to_sign` transactions, `smp`-prefixed base64 witness stack. Verified against the published BIP-322 vectors (message hash, `toSpend` txid and the `Hello World` signature for `bc1q9vza2e8x573nczrlzms0wvx3gsqjx7vavgkx0l` all match). Messages are 1–4000 chars, approval-gated, and the approval shows the exact message. `sendBitcoin` and everything else is unchanged.
- **New — NEAR NEP-413.** `zyncWallet.near.signNep413()` and `signMessage({ message, recipient, nonce?, callbackUrl? })` sign the NEP-413 Borsh payload (`tag 2147484061`, message, 32-byte nonce, recipient, optional callback URL), SHA-256, ed25519 — returning `{ signature, publicKey, nonce }` (base64), generating a random 32-byte nonce when the dApp does not supply one. The legacy raw-ed25519 NEAR `signMessage` is kept and still used when no recipient is supplied.
- **New — compat sub-provider shapes.** `window.zyncWallet.okxwallet` groups the same sub-provider objects (`ethereum`, `solana`, `bitcoin`, `sui`, `aptos`, `tronLink`); in takeover mode `window.okxwallet` is still the EVM provider itself (existing behaviour, kept), so `window.okxwallet.<chain>` resolves to the same objects. Solana's sub-provider now reports `isOkxWallet: true`; Bitcoin adds UniSat-style `getBalance` (confirmed/unconfirmed/total in sats) and `signPsbt`/`pushPsbt` which throw `4200` (not implemented yet, with a clear message); TRON adds a `tronWeb`-shaped surface (`ready`, `defaultAddress`, `trx.sign` for messages / `trx.getBalance` in sun, `contract()` → `4200`); Sui/Aptos keep their wallet-standard + native shapes. zync identity (`isDwifWallet`/`isZyncWallet`, EIP-6963 name/rdns) is untouched, and another installed wallet's provider is never overwritten.
- **Still not done (v1.0.2 note — superseded in v1.0.9, see above):** Sui `signAndExecuteTransaction`, Bitcoin `signPsbt`/`pushPsbt`, TRON contract calls and TRON transaction-object signing are all implemented in v1.0.9. Live-Chrome verification of the loaded extension: done for v1.0.8-fixed (24/24) and v1.0.9 (see `RELEASE-v1.0.9.md`).
- Tests: 74 background, 21 bridge, 15 multichain, 16 auto-detect, 10 popup-UI, 4 wallet-standard = 140, 0 failed. Not verified in a live Chrome with the extension loaded.
- Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy / indydeen · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026

## What's new in v1.0.1 (compat-parity audit patch)

- **Fixed — Solana + Sui wallets were invisible to wallet-standard apps.** `inject.js` dispatched `wallet-standard:register-wallet` with `detail = { register }`; the standard requires `detail` to be a callback `(api) => api.register(wallet)`, and `wallet-standard:app-ready` carries the app's `api`. Real apps (Solana wallet-adapter, Sui dApp Kit, Jupiter, ...) threw `callback is not a function`. Verified with the real `@wallet-standard/app@1.1.0` in Chromium: 0 wallets found before, 2 after.
- **New — unlock-on-demand popup (zync-style).** A dApp connect (`eth_requestAccounts`, `wallet_requestPermissions`, `solana:connect`, `mc:*:connect`) while the wallet is locked opens the wallet popup so you can unlock, then continues to the connect approval; the window closes itself after unlock. Sign / send / switch-chain do this too, but only for already-connected sites. Closing the window rejects with 4100 and the same site cannot reopen it for 30 s; one window at a time; 2-minute wait. Passive polls never open UI.
- **Fixed — dApps inside iframes** now get the provider (`all_frames: true` on both content scripts).
- **Fixed — EIP-6963** `uuid` is a real UUIDv4; wallet icons are base64 data URIs (wallet-standard `WalletIcon`).
- **Fixed — Solana** emits wallet-standard `change` events on connect / disconnect.
- Tests: 74 background, 18 bridge, 8 multichain, 12 auto-detect, 10 popup-UI, 4 wallet-standard. Not verified in a live Chrome with the extension loaded.
- Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤🔥 0xindy / indydeen · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026

## What's new in v1.0.0

First stable/new build release, promoting the v0.5.0 feature set to 1.0.0 — no security-core changes in this bump. (Correction, v1.0.8-fixed: the original note claimed "version strings consistent across manifest, background, popup, approval window, inject, multichain core, tests and README" — that was not true; the code headers still said 1.0.4/1.0.3/v0.3.8 while the manifest said 1.0.0+. Version strings are consistent — all `1.0.8` — only as of v1.0.8-fixed.)

- **Multichain:** 31 built-in EVM networks (16 testnets + 15 mainnets) plus custom chains; non-EVM Solana/Sui/Aptos/NEAR/Bitcoin/TRON derived from the same seed, balances for all, native sends Solana/BTC/TRON/NEAR, message signing Solana/Sui/Aptos/NEAR/TRON. Sui/Aptos send not yet; Substrate sr25519 deliberately excluded (use Nova Wallet).
- **Native-origin auto-detect (DEFAULT ON):** per-site origin memory of approved chain + account; remembered/hinted testnet restores automatically on connect, mainnet/custom only suggested inside the connect approval — popup asks to switch, never silent. Manual popup switch always wins; passive polls never switch; Settings toggle off forgets site memory.
- **zync-compatible takeover by default, zync-native on demand (corrected in v1.0.8-fixed — the original v1.0.0 text below described the opposite and was never updated when v1.0.3 flipped the default):** out of the box the wallet reports the zync-compat identity (`isOkxWallet`/`isOKExWallet`/`isMetaMask` flags, `window.okxwallet` alias, EIP-6963 `zync Wallet` / `com.zync.wallet`) and takes `window.ethereum` (takeover mode, `COMPAT_DEFAULT = 'takeover'` in `background.js`, zync's choice since v1.0.3). The popup's **zync Wallet native** mode (global, or **per site** via the native-sites list) reports only its own identity (`isZyncWallet`, EIP-6963 `zync Wallet` / `com.zync.wallet`) — no `isOkxWallet`/`isOKExWallet`/`isMetaMask` flags and no `window.okxwallet`; it takes `window.ethereum` only if no other wallet did. The zync compat alias is re-asserted on `eip6963:requestProvider` / `popstate` / `hashchange`, and `ethereum#initialized` + `okxwallet#initialized` fire when compat is applied. Solana wallet-standard + `window.solana` (devnet default, mainnet approval-gated).
- **Security core preserved:** AES-GCM + PBKDF2-600k vault, per-request approval for every sign/send, permit/unlimited warnings, testnet-first, mainnet REAL VALUE warning.
- Tests: 70 background + 18 bridge + 10 popup + 8 multichain + 12 auto-detect = 118, 0 failed. Test keys only; no real seed imported, nothing funded.

## What's new in v0.5.0

- **Multichain (`multichain.js`, no new dependencies):** EVM expanded to 31 built-in networks (16 testnets incl. Hoodi/Linea/Scroll/zkSync/Mantle/Fuji/Monad/Chiado + 15 mainnets) plus custom chains. Non-EVM derived from the same seed: Solana `m/44'/501'/i'/0'`, Sui `m/44'/784'/i'/0'/0'`, Aptos `m/44'/637'/i'/0'/0'`, NEAR `m/44'/397'/i'` (SLIP-0010 ed25519, WebCrypto signing, Chrome 137+), Bitcoin BIP-84 `m/84'/0|1'/0'/0/i` (P2WPKH bc1q/tb1q), TRON `m/44'/195'/0'/0/i`. Balances for all; native sends for Solana/BTC/TRON/NEAR (devnet/testnet + mainnet gated by REAL VALUE approval); message signing for Solana/Sui/Aptos/NEAR/TRON. Sui/Aptos send not yet (PTB/BCS — address/balance/sign only). Substrate sr25519 deliberately not included (use Nova Wallet; an ed25519 lookalike would be a fund-loss trap).
- **Native-origin auto-detect (DEFAULT ON):** per-site origin memory of approved chain + account. On connect, remembered/hinted **testnet** restores automatically; remembered/hinted **mainnet/custom** is only suggested inside the connect approval — never switched silently. Site chain hint via `eth_requestAccounts([{chainId}])`; unknown chains point to `wallet_addEthereumChain` (approval + RPC probe). Manual popup chain/account switch always wins over site memory. Passive page-load polls never switch. Toggle in Settings; turning off forgets site memory.
- **Auto-detect surfaces:** EIP-6963 (`com.zync.wallet`), zync-compat flags/`window.okxwallet` (compat mode / allowlisted sites only), Solana wallet-standard registration + `window.solana` (only if free, devnet default, mainnet approval-gated), `provider.solana` sub-provider.
- **Non-EVM dApp bridge (patch 3):** `window.zyncWallet.{sui,aptos,tron,near,bitcoin}` + Sui wallet-standard, alongside Solana (wallet-standard, `window.solana` if free). Per-origin, per-family grants with a chosen network across mainnet/testnet/devnet (Solana devnet/testnet/mainnet, TRON Nile/Shasta/mainnet, Sui + Aptos devnet/testnet/mainnet, NEAR + Bitcoin testnet/mainnet). Connect, **every network change**, message signing and native sends each open an approval window; mainnet is flagged REAL VALUE; revoke / Forget clears the grants. Not implemented: Sui/Aptos tx (BCS) signing, Bitcoin message signing (BIP-322), NEAR NEP-413, EIP-1193 `disconnect` event, byte-exact compat sub-provider shapes.
- Derivation audited against BIP-84 spec vector, BLAKE2b/SHA3-256 vectors, signature recovery checks. Tests: 70 background + 18 bridge + 10 popup + 8 multichain + 12 auto-detect, 0 failed. Test keys only; no real seed imported, nothing funded.

## What's new in v0.3.8

UI cherry-pick from the zync-wallet demo (audited 8 Dec 2026: pretty mock, unsafe core — only its UX was taken). 🔬 zync + 🦞

- **Hero balance card:** big tabular balance, TESTNET/MAINNET pill, truncated address, quick actions (Copy / Receive / Network / Lock) — all real data, existing background messages only.
- **Tabs:** Wallet / Network / Sites / Settings segmented control organizing the existing sections.
- **Network pills:** grouped testnet/mainnet/custom pill switcher (mainnet pills red, same confirm flow; dropdown kept).
- **Account cards + token row:** multi-account cards and native-balance token row presentation.
- **Styling:** demo dark-slate palette (#12151A/#191D24), rounded cards, subtle scrollbars, reduced-motion.
- **Not taken:** mock balances/hashes, demo passcode/unlock, localStorage vault, fake Solana derivation, broad host permissions, mainnet defaults. Security core untouched (AES-GCM + PBKDF2-600k, chrome.storage, approval every sign/send, permit/unlimited warnings, testnet-first).
- Tests: 69 background + 11 bridge + 10 popup-UI, 0 failed. Live Chromium check (fresh profile, public Hardhat seed): import, hero/tabs/pills render, connect + personal_sign approved in-window, signature recovered.

## What's new in v0.3.6

Fixes the four minor items from the independent audit of v0.3.5 plus three cosmetic rendering notes from the live Chromium check:

- **`eth_sendRawTransaction` now needs an approval window.** A connected site could previously relay any pre-signed transaction without you ever seeing it. The raw transaction is now decoded (recipient, value, gas, fees, nonce, data, chain), checked (chain must match the active network, signer must be the connected wallet), shown in an approval window labelled "Broadcast a signed transaction" with a PRE-SIGNED warning, and broadcast only after you Approve. Garbage or wrong-chain blobs are refused before any window opens.
- **Approval answers are strictly window-bound.** The old fallback let any extension page answer a pending approval when no window ID was recorded. Now only the approval window that was opened can answer; if window creation fails to return an ID, the request is rejected at once instead of waiting for the 5-minute timeout.
- **Forget wallet also clears custom networks, the selected chain and the compat mode.** Forgetting used to leave custom RPCs configured; the wallet now resets fully to Sepolia defaults.
- **Unlock throttle bites from the first wrong password.** The delay is now progressive from the first failure (2 s, 4 s, 8 s, 16 s, 32 s, … capped at 300 s) instead of starting only after 5 failures.
- **Cosmetic:** the "Use this index" button no longer wraps over three lines; the dApp-compatibility dropdown options are short enough to read in full; the approval-window footer is a single line.
- **Credit:** the popup footer (and the approval-window footer) now read "zync Wallet v0.3.6 — built by zync.muse".
- Tests: 69 background + 11 bridge, 0 failed (the old `eth_sendRawTransaction` test asserted the previous no-approval behaviour and was rewritten for the approval flow).

## What's new in v0.3.5

- **Custom networks (`wallet_addEthereumChain` for chains that are not built in).** Strict by design:
  - Only a **connected** site may ask. Every parameter is validated before any window opens: chain ID (hex, no leading zeros), name (1–64 chars, no control or direction-changing characters), currency symbol (1–6 letters/digits), `decimals` must be 18, RPC must be `https` (plain `http` only for a node on `localhost` / `127.0.0.1`); URLs with a user name, password or `#fragment`, private / link-local / CGNAT / IPv6-literal / single-label / `.local` hosts, and URLs over 2048 characters are refused.
  - The approval window shows the chain ID, the name *labelled as chosen by the site*, the currency, the exact RPC (odd IP forms are shown normalised) and the explorer, with a **CUSTOM NETWORK — REAL VALUE ASSUMED** banner: the wallet cannot know whether a custom chain is a testnet, so it is always treated like a mainnet.
  - The RPC is contacted **only after you approve**, once, to confirm it reports the chain ID you were shown (POST `eth_chainId`, no redirects, no cookies, bounded reply). A mismatch or an unreachable RPC saves nothing. The RPC must allow browser (CORS) requests; no new extension permission is requested.
  - A site can **never change the RPC of a saved network** and can never redefine a built-in chain (its RPC list is ignored). To change an RPC, remove the network in the popup and add it again. Switching to a saved custom network from a site needs an approval too. At most 10 custom networks.
  - Popup: new **Custom networks** section (list + Remove) and a "Custom networks" group in the network selector; picking one asks for confirmation. Removing the active network falls back to Sepolia.
- **Audit fix — in-flight requests.** A request still being prepared (fee / gas lookups can take seconds) when you switched account could open an approval for, and sign with, the previous account; locking the wallet while an approval was open did not cancel it. Now: lock cancels every pending approval, a request prepared for a stale account is refused before any window opens, and after an approval the wallet object that was shown must still be the unlocked one.
- Provider cache is keyed by chain **and** RPC. Comment fixes (feature-origin versions).

## What's new in v0.3.4

- **Optional BIP-39 passphrase** ("25th word") at import. It is stored encrypted together with the seed (never in plain text), and a passphrase gives a completely different wallet — the import form says so. Wallets imported without one are stored exactly as before.
- **Account selector** (popup → "Account", shown while unlocked): the first 10 accounts of the seed (`m/44'/60'/0'/0/i`) in a dropdown, plus any index from 0 to 2147483647. The active account survives service-worker restarts.
- **Site connections are per account.** Switching account hides the new address from every site until it is connected again for that account; switching back restores the earlier grants. Pending approvals are rejected on switch, so nothing can be answered for a different account. Connections from older versions count for the account that was active when you first switch.
- Popup note about "address differs from the reference dwif EVM address" now explains when that is expected (another account or a passphrase).
- **Downgrade note:** a wallet imported *with* a passphrase cannot be unlocked by v0.3.0 – v0.3.3 (they do not know the format); wallets without a passphrase stay readable by older versions. Keep your seed backup.

## What's new in v0.3.3

- **dApp compatibility mode** (popup → "dApp compatibility"), because the `window.ethereum` takeover overrode other wallets:
  - *(Historical note: the default is `takeover` (zync compat, zync approved); `coexist` / zync-native is the opt-in mode, global or per site.)*
  - *Takeover* (the default, zync approved): `window.ethereum` + `isMetaMask: true`, previous wallet stays in `.providers`.
  - *Coexist*: only takes `window.ethereum` if nobody else did; `isMetaMask: false`; another wallet is left in place.
  - *EIP-6963 only*: never touches `window.ethereum`; wagmi / RainbowKit / OpenSea still list the wallet by name.
  - The default is installed synchronously (so MetaMask-only dApps keep working) and the saved mode is applied a moment later; reload open dApp tabs after changing it. In *Coexist* / *EIP-6963* a dApp that reads `window.ethereum` in the first milliseconds of page load may briefly see this wallet.
- **Approval shows the real gas limit, fees and nonce.** They are fetched from the RPC *before* the window opens (gas = estimate + 20%, fee = 2 × base fee + priority tip, or `eth_gasPrice` on legacy chains) and exactly those values are sent. If the RPC cannot answer, the field says `auto` plus a WARNING (a failed gas estimate usually means the transaction will revert). Fields the dApp supplied are never overwritten.
- **One chain table.** The popup now asks `background.js` for the network list (`get_networks`), so there are no duplicate tables to drift; a test also checks `runner.js` against it.

## What's new in v0.3.2 (hardening release)

Four findings from the second audit pass (see the v0.3.2 section of [`AUDIT.md`](AUDIT.md)), each with a regression test:

- **Idle auto-lock can no longer be kept alive by web pages.** Passive requests (content scripts poll `eth_chainId` / `eth_accounts` on every page load) no longer reset the inactivity timer, and the idle check runs *before* any activity bump. Only approved signatures/sends/connections and wallet-UI actions count as activity.
- **Unconnected sites cannot switch the wallet's network** (`wallet_switchEthereumChain` / `wallet_addEthereumChain` now need a connected site → 4100).
- **`eth_sendRawTransaction` needs a connected site** (it was an unauthenticated relay through your RPC).
- **One pending connect request per site** (-32002 for duplicates), so a page cannot stack popup windows.
- Legacy `eth_signTypedData` (v1) now fails with a clear 4200 message; the popup seed wording now matches the accepted lengths (12/15/18/21/24).

## What's new in v0.3.1 (audit release)

Full findings and rationale: [`AUDIT.md`](AUDIT.md). Highlights:

- **Per-site connections.** A site sees your address only after you approve it (`eth_accounts` returns `[]` otherwise). The approval is remembered per origin and listed under **Connected sites** in the popup, where you can disconnect it. Sign / typed-data / send still open their own approval window every time.
- **What you see is what you sign.** `personal_sign` signs the exact bytes shown (binary data is flagged, not silently re-encoded); transactions are validated and normalised first, the approval shows every fee field / nonce / data, and exactly those fields are sent. Common `approve` / `transfer` / `setApprovalForAll` calls are decoded and **unlimited allowances are flagged**.
- **Bug fixes:** `eth_signTypedData_v4` no longer throws when the payload includes `EIP712Domain` or extra types; `eth_getBalance` returns hex (EIP-1193) instead of a decimal string; `wallet_switchEthereumChain` to an unknown chain returns code 4902; user rejection returns 4001 (errors keep their EIP-1193 codes across the bridge).
- **Missing methods added:** read-only RPC passthrough (`eth_getTransactionReceipt`, `eth_getBlockByNumber`, `eth_getLogs`, `eth_getCode`, `eth_feeHistory`, `eth_maxPriorityFeePerGas`, …), `personal_ecRecover`, `eth_signTypedData` / `_v3`, `wallet_revokePermissions`, `eth_coinbase`. (Correction, v1.0.8-fixed: `eth_sendRawTransaction` was listed here as passthrough — since v0.3.6 it is decoded and **approval-gated**, not passthrough; see the `eth_sendRawTransaction` note above.) The provider now emits `chainChanged` / `accountsChanged` / `connect`, and has `once` / `off` / `addListener` / `enable`.
- **Wallet no longer silently locks after ~30 s.** MV3 service workers are killed when idle, which wiped the unlocked wallet. Now only the derived AES key lives in `chrome.storage.session` (RAM only, cleared on browser exit), and the idle auto-lock is a real 15-minute inactivity timer.
- **Stronger storage crypto:** PBKDF2 600,000 iterations for new wallets; v0.3.0 wallets are upgraded transparently on the next unlock. Wrong-password throttling (5 tries, then growing back-off). Password confirmation on import; 12 **or 24**-word seeds.
- **Hardening:** wallet-UI messages accepted only from extension pages; origin taken from the browser (not the page); approval windows are capped (5), time out after 5 min, and closing the window counts as Reject; approval UI built with `textContent` (no `innerHTML`); unneeded `windows` permission dropped; `inject.js` is now a MAIN-world content script (no `web_accessible_resources`, works under strict page CSP — needs Chrome 111+).
- **Runner:** the 0-ETH send test now refuses to run unless the wallet is on a testnet.
- **Popup:** refresh is every 15 s (was 5 s) and no longer resets an open network dropdown; balance shows while locked; the non-EVM addresses are labelled as a static reference list (they are *not* derived from the seed).
- **Self-tests:** `node tests/test-background.cjs` (30 checks) and `node tests/test-bridge.cjs` (6 checks) run the real code against a mocked `chrome.*` API — no browser needed. `bash scripts/run-tests.sh` runs all 7 suites (152 checks) plus the host allow-list check (`node scripts/check-hosts.cjs`, allow-list in `scripts/allowed-hosts.json` — fails on any URL host not on the list, so a new RPC/explorer/API host can never slip in silently; add new hosts to the allow-list — and to `manifest.json` `host_permissions` if the extension fetches them — in the same change).

## Compat-mode learnings (v0.3.0)

Broad-detection wallets connect and sign on dApp browsers like this, and zync Wallet follows the same pattern:
- It injects `window.okxwallet` as the EVM provider itself, and overrides `window.ethereum` with the same provider, setting `isMetaMask: true` on it — so dApps that only look for MetaMask (OpenSea's "MetaMask" button included) detect it. In zync-native mode (the v1.0.0 default) we report only `isDwifWallet`/`isZyncWallet`; `isMetaMask: true` and `window.okxwallet` are applied only in zync compat mode (globally or for sites on the per-site list).
- It supports **EIP-6963** multi-provider discovery: announces itself on `eip6963:announceProvider` and answers `eip6963:requestProvider`. We announce `{ name: 'zync Wallet', rdns: 'com.zync.wallet' }`, so EIP-6963 dApps can list us by name.
- It exposes chain-specific sub-providers under `window.okxwallet` (`.ethereum`, `.solana`, `.bitcoin`, …). We expose `.ethereum`, `.solana`, `.sui`, `.aptos`, `.tron`/`.tronLink`, `.near` and `.bitcoin` on `window.zyncWallet` (zync-shaped; the same object is `window.okxwallet` in compat mode).
- Its content script re-injects after every navigation, so SPA route changes don't stale the provider. Ours runs at `document_start` on every navigation and re-announces on `eip6963:requestProvider`, `popstate`, and `hashchange`.
- Every connect / sign / send still requires explicit approval in the wallet UI — no auto-approve, same as ours.

Scope change (2026-12-01, dwif): not testnet only — dwif uses mainnet sometimes. The default network stays **Sepolia testnet (11155111)**. Mainnet chains are available only when dwif explicitly chooses them for a task, and every mainnet switch / sign / send shows a prominent **MAINNET — REAL VALUE** warning in the approval window and requires explicit Approve. **FLOP work stays TESTNET ONLY.**

## What it is

- **Extension** (`manifest.json`, `popup.html/js`, `background.js`, `content.js`, `inject.js`, `approval.html/js`): a Manifest V3 wallet. It injects an EIP-1193 provider as `window.ethereum` / `window.dwifWallet` into every dApp page, so dApps can connect, read balances, and ask for signatures — exactly like MetaMask and other broad-detection wallets.
- **dApp bridge** (`content.js` ↔ `background.js`): the injected page script talks to the content script only via `window.postMessage` (`DWIF_WALLET_BRIDGE`), and the content script forwards to the background service worker via `chrome.runtime` messaging. The bridge never sees a seed or private key, and never approves anything.
- **dApp runner** (`runner/index.html`, `runner/runner.js`): a local test dApp. Connect, read a Sepolia balance, sign a test message with `personal_sign`, verify it locally, and — behind a checkbox + an extension approval — send a 0-ETH testnet transaction to yourself.

## Reference dwif addresses (static reference list — NOT shown in the popup)

(Correction, v1.0.8-fixed: this section used to be titled "Your public addresses (shown in the popup)". The addresses below are the reference dwif addresses from an older popup; the current popup derives addresses from the imported seed and does not show this list. They are public addresses, not secrets.)

- EVM: `0xE3da2F9545d560873646E6C5CbD9f2cb9a5863D1` (same on every EVM chain)
- Solana: `FhUUJHuKAQ5nWuF89PmqLhQzxv2Sc9dLeFokdGuXCkbR`
- Bitcoin (native SegWit): `bc1qu5c5r6lqpe9mfk0x9e0jna5ghwcaluwpvms9hs`
- TRON: `TWcTr3p55bRmQ2PsPRjv3MNLnfve5UZwWV`
- SUI: `0x5b596a1699bf667e5ed558b0a3af9415187ded9ac4aa64d1088c11ab0ef8e06a`
- FLOP testnet: `5Ess926iyQzgwAeWDMD9BQoGYcvArufp8BU6F7KApyh6z5jk`

No seed phrase, mnemonic, or private key is in any file in this folder. The extension ships with **no wallet loaded** — you import your own seed in the popup.

## Networks — testnets by default, mainnets opt-in

### Testnets (default — Sepolia)

| Network | Chain ID | Gas |
|---|---|---|
| Sepolia | 11155111 | ETH |
| Base Sepolia | 84532 | ETH |
| Arbitrum Sepolia | 421614 | ETH |
| Optimism Sepolia | 11155420 | ETH |
| Polygon Amoy | 80002 | POL |
| BNB Testnet | 97 | BNB |
| Arc Testnet | 5042002 | USDC |
| Robinhood Testnet | 46630 | ETH |

### Mainnets (explicit opt-in only — real value)

| Network | Chain ID | Gas | RPC |
|---|---|---|---|
| Ethereum | 1 | ETH | https://ethereum-rpc.publicnode.com |
| Base | 8453 | ETH | https://mainnet.base.org |
| Arbitrum One | 42161 | ETH | https://arb1.arbitrum.io/rpc |
| Optimism | 10 | ETH | https://mainnet.optimism.io |
| Polygon | 137 | POL | https://polygon-bor-rpc.publicnode.com |
| BNB Smart Chain | 56 | BNB | https://bsc-dataseed.bnbchain.org |
| Arc | 5042 | USDC | https://rpc.mainnet.arc.io |
| Robinhood Chain | 4663 | ETH | https://rpc.mainnet.chain.robinhood.com |

Switching to a mainnet — in the popup, or via a dApp's `wallet_switchEthereumChain` / `wallet_addEthereumChain` — requires explicit confirmation and shows a **MAINNET — REAL VALUE** warning. Custom networks get the same treatment with a **CUSTOM NETWORK** banner. Every mainnet sign and send shows the same warning in the approval window, with chain, amount, gas, recipient, and the exact message / transaction, and requires explicit Approve. Nothing is auto-approved.

## Supported provider methods

Wallet: `eth_requestAccounts`, `eth_accounts`, `eth_coinbase`, `eth_chainId`, `net_version`, `wallet_getPermissions`, `wallet_requestPermissions`, `wallet_revokePermissions`, `wallet_switchEthereumChain`, `wallet_addEthereumChain`. Signing / sending (always approved per request): `personal_sign`, `eth_sign` (EIP-191 prefixed), `eth_signTypedData`, `eth_signTypedData_v3`, `eth_signTypedData_v4`, `eth_sendTransaction`. Local: `personal_ecRecover`. Read-only RPC passthrough to the selected chain: `eth_blockNumber`, `eth_getBalance`, `eth_call`, `eth_getTransactionCount`, `eth_gasPrice`, `eth_estimateGas`, `eth_getBlockByNumber`, `eth_getBlockByHash`, `eth_getTransactionByHash`, `eth_getTransactionReceipt`, `eth_getCode`, `eth_getLogs`, `eth_getStorageAt`, `eth_feeHistory`, `eth_maxPriorityFeePerGas`, `web3_clientVersion`. `eth_sendRawTransaction` is **not** passthrough: since v0.3.6 it is decoded and approval-gated (see above). Testnets work by default; mainnet switches / signs / sends require the MAINNET — REAL VALUE approval described above.

Every connect (first time per site) / sign / send opens an **approval window** showing the site origin, wallet address, chain, and the exact message or transaction details, with Approve / Reject. Nothing is auto-approved. The popup keeps a bridge log (last 20 requests: time, origin, method, approved/rejected).

## Security — how the seed is handled

1. In the popup, type your own 12- or 24-word seed + a password (8+ characters, entered twice).
2. The background service worker validates it with `ethers.Mnemonic.isValidMnemonic`, derives the wallet, and encrypts the seed with **WebCrypto AES-GCM-256, key from PBKDF2(password, random 16-byte salt, 600,000 iterations, SHA-256)** (v0.3.0 used 210,000; old wallets upgrade on next unlock). Only the ciphertext is stored in `chrome.storage.local`.
3. While unlocked, the decrypted wallet lives in the service worker's memory, and the derived AES key is kept in `chrome.storage.session` (RAM only, never written to disk) so the wallet survives service-worker restarts. Everything is cleared on Lock, on Forget, after 15 minutes without a dApp request, and when the browser closes — then you unlock again with your password.
4. It is never logged and never sent anywhere. The extension makes no network call except to public chain RPCs/explorers for balance / calls / sending an approved transaction — testnet RPCs by default, and mainnet RPCs (plus mempool.space, TRONGrid, Aptos fullnode, Solana mainnet-beta) once a mainnet is selected. (Correction, v1.0.8-fixed: the old text said "public testnet RPCs" only, which was inaccurate once mainnets are used.)

**Warning:** the seed used for the FLOP testnet wallet was pasted in chat once. Do NOT fund mainnet addresses from it with large real value. Use a fresh offline seed for any real funds. FLOP work stays TESTNET ONLY — mainnet opt-in in this extension does not change that.

## How to load it in Chrome

1. Open Chrome on a desktop (extensions cannot be loaded unpacked in Chrome on Android).
2. Go to `chrome://extensions`, turn on **Developer mode** (top right).
3. Click **Load unpacked**, pick this folder: `zync-wallet-extension/` (the folder containing `manifest.json`).
4. The extension icon appears in the toolbar. Click it to open the popup.
5. Import your 12/24-word seed + password. Check the derived EVM address matches `0xE3da2F9545d560873646E6C5CbD9f2cb9a5863D1` — if it does not, you typed a different seed.
6. Pick a testnet (Sepolia by default). The popup shows your testnet balance.

## How to test with the dApp runner

1. Serve the runner locally from this folder (Chrome extensions do not inject into `file://` pages by default):
   ```bash
   cd zync-wallet-extension
   python3 -m http.server 8000
   ```
   Then open `http://localhost:8000/runner/` in Chrome.
2. Click **1. Connect wallet** — approve the connection in the extension approval window.
3. Click **2. Read Sepolia balance** (needs Sepolia test ETH for a non-zero balance; 0 is fine for the test).
4. Click **3. Sign test message** — approve it, then **4. Verify signature locally**. The recovered address must match the connected wallet.
5. Optional: tick the send-test checkbox, then **Send 0 ETH to self on Sepolia** — approve it in the extension. This needs Sepolia test ETH for gas.

## How to test on a real Sepolia dApp

1. Load the extension as above and import / unlock the wallet.
2. Open a Sepolia dApp (for example a Sepolia faucet, a testnet DEX, or a testnet NFT mint — check it is the official site first).
3. Click its Connect Wallet button, choose the injected wallet (`zync Wallet` / `window.ethereum`). Approve the connection.
4. Any sign / send it asks for will open an approval window in the extension — read the exact message / transaction before approving.

## How to test a mainnet connect (read-only / sign-in only, no transaction)

Mainnet is for tasks dwif explicitly chooses — not the default.

1. Load the extension and unlock the wallet as above.
2. In the popup, pick a mainnet (e.g. Ethereum 1). Confirm the **MAINNET — REAL VALUE** prompt. The popup shows a red MAINNET banner while you are on mainnet.
3. Open the dApp, click Connect Wallet, choose the injected wallet, and approve the connection in the extension window — the approval shows **MAINNET — REAL VALUE** and the chain name.
4. If the dApp asks for an off-chain sign-in message, read the exact message in the approval window before approving. **Do not approve any transaction, listing, or approval unless that is the task you chose.**
5. When done, switch back to Sepolia in the popup. The red banner disappears.

To test a testnet connect instead, stay on Sepolia (the default) and follow the runner steps above — no MAINNET warning appears, and no real funds are involved.

## OpenSea

OpenSea no longer supports testnets. On 2026-12-01 a browser check found: `testnets.opensea.io` redirects to OpenSea's Help Center article "Farewell, Testnets 👋" (July 24, 2025) — "Testnets are no longer supported on OpenSea" / "With OS2 launch, we have discontinued dedicated environment for testnets." The `opensea.io` chain selector lists mainnets only, and no wallet was available in that browser. So a testnet-only OpenSea sign-in is impossible; a mainnet OpenSea connect is possible only as an explicit mainnet task (read-only / sign-in only, no transaction unless dwif chooses it), with the MAINNET — REAL VALUE approval above.

## Files

| File | Purpose |
|---|---|
| `manifest.json` | Manifest V3: popup, service worker, isolated content script + MAIN-world provider script (Chrome 111+) |
| `popup.html` / `popup.js` | Wallet UI: import/unlock/lock/forget, network selector, public addresses, bridge log |
| `background.js` | Service worker: encrypted-seed storage, signing (ethers v6), RPC, approval flow, bridge log |
| `content.js` | dApp bridge (isolated world): forwards page messages to background |
| `inject.js` | Injected EIP-1193 provider (`window.ethereum`, `window.dwifWallet`) in the page |
| `approval.html` / `approval.js` | Approval window: shows origin / chain / exact message or tx, Approve / Reject |
| `styles.css` | Shared popup / approval styling |
| `icons/icon16.png`, `icon48.png`, `icon128.png` | Extension icons, generated locally |
| `vendor/ethers.umd.min.js` | ethers v6.13.4 UMD bundle — verified byte-identical to the official npm package (`dist/ethers.umd.min.js`, SHA-256 `fd66c046…bc61`) |
| `tests/test-background.cjs`, `tests/test-bridge.cjs` | Node self-tests (see above) |
| `AUDIT.md` | Audit reports (v0.3.0 → v0.3.1 → v0.3.2 → v0.3.3 → v0.3.4) |
| `runner/index.html` / `runner/runner.js` | Local test dApp: connect, balance, sign + verify, gated 0-ETH send test |
| `README.md` | This file |

## Validation (done on the VM, 2026-12-01)

- `node --check` on every `.js` file: all pass.
- `python3 -m json.tool manifest.json`: valid JSON, Manifest V3.
- Secret scan of the whole folder: no 12-word seed phrase, no 64-hex private key, no mnemonic/private-key file — only public addresses. (The word "seed" appears only in UI text and this README.)
- Signing round-trip: a throwaway Node test with a random wallet verified ethers `signMessage` / `verifyMessage` round-trips; the dwif EVM address itself was already verified in the earlier local test (`test-sign-connect.cjs` in `~/workspace/flop-testnet/work/`), where the recovered address matched `0xE3da2F9545d560873646E6C5CbD9f2cb9a5863D1`.
- Encryption round-trip: a throwaway Node test using the same WebCrypto AES-GCM + PBKDF2 parameters as `background.js` verified encrypt → decrypt returns the original text, and a wrong password fails to decrypt.

## Validation (v0.2.0 patch, 2026-12-01)

- `node --check` on every `.js` file: all pass.
- `python3 -m json.tool manifest.json`: valid JSON, Manifest V3, version 0.2.0, name "zync Wallet".
- Secret scan of the whole folder: no 12-word seed phrase, no 64-hex private key, no mnemonic/private-key file — only public addresses. (The word "seed" appears only in UI text and this README.)
- Mainnet patch check: default chain is still Sepolia 11155111; mainnet chains (1, 8453, 42161, 10, 137, 56, 5042, 4663, 59144, 534352, 324, 5000, 43114, 100, 42220, 1776) are in the popup selector, `MAINNETS` in `background.js`, and `host_permissions` in `manifest.json` (mainnet RPCs were never moved out of `host_permissions` — they are listed there in every build); mainnet switch / sign / send all route through the approval window with `isMainnet: true` and the red MAINNET banner.

## Validation (v0.3.5, 2026-12-01)

- `node tests/test-background.cjs`: 69 passed, 0 failed (v0.3.4 had 54). `node tests/test-bridge.cjs`: 11 passed, 0 failed.
- v0.3.4 package re-verified first: its 54 + 11 tests reproduced; Hardhat vectors #0–#2 match; passphrase seed (including non-ASCII, NFKD) matches an independent PBKDF2-HMAC-SHA512 computed with Node's own `crypto`.
- The in-flight regression (account switch while a send is being prepared) was reproduced on v0.3.4 — a transaction was signed after the switch — and passes on v0.3.5.
- Static check: every element id used by `popup.js` and `approval.js` exists in the HTML. `node --check` on every `.js` file; manifest version 0.3.5; `vendor/ethers.umd.min.js` unchanged (SHA-256 `fd66c046…`).
- Not covered by Node tests: popup / approval rendering of the new sections, a live CORS check against real RPCs, MAIN-world injection timing. Manual Chrome 111+ pass: add a custom network from a test dApp (approve, reject, wrong chain ID RPC), then remove it in the popup.

## Validation (v0.3.4, 2026-12-01)

- `node tests/test-background.cjs`: 54 passed, 0 failed (v0.3.3 had 45). `node tests/test-bridge.cjs`: 11 passed, 0 failed.
- Derivation checked against the public Hardhat test vectors (accounts #0, #1, #2 of the test mnemonic) and, with a passphrase, against ethers' own `Mnemonic.fromPhrase(phrase, passphrase)`; the new tests fail on the v0.3.3 code.
- Storage leak test: neither seed words nor the passphrase appear in `chrome.storage.local` or `.session`.
- Static check: every element id used by `popup.js` exists in `popup.html`. `node --check` on every `.js` file; manifest version 0.3.4; `vendor/ethers.umd.min.js` unchanged (SHA-256 `fd66c046…bc61`).
- Still not covered by Node tests: popup rendering of the new Account section and passphrase field, live RPC, MAIN-world injection timing. Do the manual Chrome 111+ pass, and import once with and once without a passphrase on a throwaway seed.

## Validation (v0.3.3, 2026-12-01)

- `node tests/test-background.cjs`: 45 passed, 0 failed (v0.3.2 had 37). `node tests/test-bridge.cjs`: 11 passed, 0 failed (v0.3.2 had 6).
- The compatibility-mode tests cover all three modes with and without another wallet present, live switching, and ignoring malformed config messages. The gas/fee tests cover EIP-1559, legacy, dApp-supplied fields and estimate failure.
- `node --check` on every `.js` file; manifest version 0.3.3; `vendor/ethers.umd.min.js` unchanged (SHA-256 `fd66c046…bc61`).
- Still not covered by Node tests: real MAIN-world injection timing, popup / approval rendering, live RPC. Do the manual Chrome 111+ pass described above; also try each compatibility mode once with another wallet installed.

## Validation (v0.3.2, 2026-12-01)

- `node tests/test-background.cjs`: 37 passed, 0 failed (30 from v0.3.1 + 7 new regressions). `node tests/test-bridge.cjs`: 6 passed, 0 failed.
- The new regression tests were run against the v0.3.1 `background.js` and fail there (idle lock stays alive, unconnected chain switch and raw-tx relay succeed, duplicate connect windows hang), then pass on v0.3.2.
- `node --check` on every `.js` file; manifest version 0.3.2; version strings consistent. `vendor/ethers.umd.min.js` unchanged (SHA-256 `fd66c046…bc61`).
- Still not covered by Node tests: MAIN-world injection, popup / approval rendering, live RPC. Do the manual Chrome 111+ pass described above.

## Validation (v0.3.1 audit, 2026-12-01)

- `node tests/test-background.cjs`: 30 passed, 0 failed. `node tests/test-bridge.cjs`: 6 passed, 0 failed.
- `node --check` on every `.js` file; `manifest.json` valid MV3 JSON, version 0.3.1; version strings consistent across manifest, popup, approval window, runner, scripts and README.
- `vendor/ethers.umd.min.js` matches the official ethers 6.13.4 npm tarball byte-for-byte. The only "beacon" strings in it are Ethereum's `parentBeaconBlockRoot` field; no Cloudflare beacon, analytics or tracking code anywhere in the package.
- Secret scan: no seed phrase or private key in any shipped file (the test files use the public Hardhat test mnemonic only).
- **Not covered by the Node tests (needs a quick manual pass in Chrome 111+):** the MAIN-world script injection, popup rendering, approval-window flow, and a real Sepolia round-trip via the dApp runner.

## Credits

zync Wallet — built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy / indydeen · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026
