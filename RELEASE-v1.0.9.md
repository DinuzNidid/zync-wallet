# zync Wallet — Release v1.0.9

Credits: team + indydeen + Claude + Muse. Z logo is zync's, approved by zync. Install ZIP: `zync-wallet-extension-v1.0.9.zip` (official icons verified). npm package: `@dinuznidid/zync-wallet-extension@1.0.9` via GitHub Packages.

> Round 2 additions on top of v1.0.8-fixed (GIWA Sepolia / LitVM / Morph Hoodi
> built-ins, docs + test fixes from v1.0.8-fixed are carried over unchanged).
> All version strings are 1.0.9. Testnet-first; mainnet paths are code
> capability only and were verified by unit test / inspection, not by live
> mainnet transactions.

## Branding — official zync logo (new in v1.0.9)

The official zync Z logo lockup is zync's (approved by zync; supplied via indydeen) (`1000218930_1_j8jl.jpg`: lion +
lobster + microscope emblem above "ZYNC / WALLET EXTENSION", rendered as a
metallic chrome 3D mark with blue/gold accents on a dark background) and
approved by zync as the wallet logo. (An earlier black-on-white version of the
same lockup was supplied first and is NOT used — this dark metallic version
supersedes it.)

- **Extension icons** (`icons/icon16.png`, `icon32.png`, `icon48.png`,
  `icon128.png`) are derived from the emblem only (no text — unreadable
  at icon sizes). Two approaches were built and compared at 16/32/48/128px
  on light and dark backgrounds (evidence:
  `../round2-test/logo-icon-compare-A-vs-B.png`):
  - A — emblem cut out onto transparency: nearly invisible on light
    toolbars (light chrome filigree on light grey) and muddy at 16/32px.
    The emblem is openwork — mostly background showing through the metal
    strands — so a cutout is a sparse filigree, not a solid mark.
  - B — emblem on a **dark rounded tile: chosen**. Reads cleanly on light
    AND dark toolbars at every size; at 16px it is a distinct dark tile
    with blue/silver hints.
- The original lion-mascot icons are **not deleted**: they are backed up
  inside the build at `icons/original-lion/` (same four filenames).
- **Popup lock screen** now shows the full lockup (emblem + "ZYNC WALLET
  EXTENSION" text, `icons/zync-lockup.png`) as-is — the dark background
  suits the popup's dark theme, no inversion needed — replacing the lime
  pixel-matrix mark as the primary logo. The pixel-matrix CSS remains but
  is no longer used.
- **Popup header** (unlocked state) and the **approval window** header show
  the small dark-tile emblem (`icons/zync-emblem.png`), replacing the
  pixel-matrix mark there too.
- Manifest `action.default_icon` and top-level `icons` paths are unchanged
  (same filenames), so no manifest change was needed.

## Rebrand — OKX wording stripped (new in v1.0.9)

At zync's approval (indydeen), every user-visible "OKX" string is now zync Wallet phrasing:
the Settings identity dropdown ("zync compat (default) — broad dApp
detection"), the per-site override headings/buttons ("zync compat sites",
"Add compat site"), the explainer paragraph, the manifest description, the
README and release notes, and code comments. The `.okx-mark` CSS class is
renamed `.zync-mark` (and now styles the emblem image, not the pixel
matrix); the unused `--okx-lime` variable is renamed `--zync-lime`.

**Deliberately unchanged — the functional API surface.** dApps detect the
wallet by exact property names, so these stay exactly as they are or
compatibility breaks: `window.okxwallet`, `window.zyncWallet.okxwallet`,
`isOkxWallet` / `isOKExWallet` flags, the `okxwallet#initialized` event, and
the stored per-site key `dwif_compat_sites`. The rebrand is labels, docs and
comments only; the underlying compat behaviour is unchanged.

## 1. TON support — DONE

New `ton.js` (wallet v4r2, no new dependencies): Cell/BoC (tonweb-mirroring
repr, BoC with index + CRC32-C, CRC-16/XMODEM address checksums), SLIP-0010
`m/44'/607'/0'/0/i` derivation, v4r2 code BoC embedded as a hex string,
StateInit bits `[0,0,1,1,0]` (seqno 0, wallet_id 698983191 + workchain,
pubkey, empty plugins dict), toncenter JSON-RPC for mainnet + testnet.

- `window.ton` / `window.zyncWallet.ton` / `okxwallet.ton` (`inject.js`):
  `connect(network?)` (testnet default), `getAccounts`, `getNetwork`,
  `getBalance`, `signData`, `signMessage` (plain-text convenience),
  `sendTransaction`. Installed only if `window.ton` is free — never
  overwrites another wallet's TON provider. This is a zync-shaped provider,
  not the TON Connect bridge protocol (that runs over a bridge URL, not
  `window.ton`).
- `background.js`: `TON_CHAINS` (ton-testnet / ton-mainnet), `handleTon`
  (`ton:connect` / `ton:disconnect` / `ton:accounts` / `ton:network` /
  `ton:balance` / `ton:signData` / `ton:sendTransaction`), `tonTransfer`
  (seqno fetch with fallback to 0 for uninitialized wallets, signed v4r2
  external message, BoC broadcast via toncenter, returns hash + BoC +
  address + tonviewer explorer link). Per-origin grant in `dwif_mc_origin`
  under `'ton'`; every connect/signature/send approval-gated; balance
  grant-gated and read-only. Popup handlers (`mc_chains`, `mc_addresses`,
  `mc_balance`, `mc_send`, `mc_sign_message`) list TON alongside the other
  families.
- `signData`: BoC input signs the hash of the root cell; plain text is
  signed as SHA-256(text). (An earlier note claimed plain text was signed
  as raw bytes — that was wrong; the code signs SHA-256 and the docs/tests
  now say so.)
- `manifest.json` host_permissions + `scripts/allowed-hosts.json` gained
  `toncenter.com` / `testnet.toncenter.com` (fetched) and `tonviewer.com` /
  `testnet.tonviewer.com` (explorer links only, not fetched).
- Verified against tonweb 0.0.66 vectors (`tests/test-ton.cjs`, 8 tests):
  pubkey, mainnet/testnet bounceable + raw addresses, address checksum
  rejection, stateInit BoC, transfer BoC + signature byte-for-byte, hello
  cell hash + BoC, signData (BoC + plain text) signatures.

## 2. SUI send + Aptos send — DONE

- Sui (`multichain.js` `buildSuiTransferPtb` + `sendSui`): real PTB (BCS
  `SplitCoins(GasCoin, [Input(0)])` + `TransferObjects([Result(0)],
  Input(1))`, TransactionData V1 layout); largest SUI coin picked;
  dry-run (`sui_dryRunTransactionBlock`) trims the provisional 10,000,000
  MIST budget (floor 1,000,000, 1.2x margin); signed with intent
  `[0,0,0]`, executed via `sui_executeTransactionBlock`
  (`WaitForLocalExecution`, `effects.status.status === 'success'` checked).
- Aptos (`buildAptosTransferRawTx` + `sendAptos`): real BCS RawTransaction
  for `0x1::aptos_account::transfer`; sequence number + ledger chain id
  fetched; signed with the `APTOS::RawTransaction` domain hash; submitted
  as JSON; polled via `by_hash` up to 30 s.
- dApp-built execution: `executeSuiTransaction` (signs a dApp-supplied PTB
  AND executes it; blind-signing warning in the approval) and
  `submitAptosTransaction` (signs a dApp-supplied RawTransaction AND
  submits it as BCS `SignedTransaction` via POST `/transactions`,
  `Content-Type: application/x-bcs`; sender verified = your account
  first). Wallet-standard features added: `sui:signAndSendTransaction`,
  `aptos:signAndSubmitTransaction` (and `zSui.signAndSendTransaction` /
  `zAptos.signAndSubmitTransaction` on the native providers).
- `CHAINS` `send` flipped `false` → `true` for all six Sui/Aptos entries;
  `send()` dispatches to `sendSui`/`sendAptos`. No family is sign-only any
  more.
- Tests: PTB/RawTransaction byte layout + signature verification, and
  full send flows against mocked Sui RPC / Aptos API
  (`tests/test-multichain.cjs`, v1.0.9 block).

## 3. TRON transaction signing + contract() — DONE

- `signTronTransaction`: signs any TronGrid transaction object by txID
  (secp256k1, `r||s||v`); verifies the tx owner is our address when the
  raw data carries one (owner hex is the full 21-byte `41…` form, passed
  directly to `base58CheckEncode`); signing only, no broadcast.
- `broadcastTronTransaction`: broadcasts an already-signed transaction
  object via `/wallet/broadcasttransaction`.
- `triggerTronContract`: ABI-encodes with ethers
  (`Interface.encodeFunctionData`); write path via
  `/wallet/triggersmartcontract` (default feeLimit 100,000,000 sun) then
  sign + broadcast; read path via `/wallet/triggerconstantcontract` with
  `decodeFunctionResult` (BigInts stringified). Base58 TRON address
  arguments are converted to 0x hex before ABI-encoding (ethers rejects
  base58).
- `inject.js`: `tronWeb.trx.sign` now signs transaction objects (string
  form stays message signing); `trx.sendRawTransaction` broadcasts;
  `tronWeb.contract(abi, address)` returns a proxy — each ABI function
  gives `{ send(opts), call() }`. Background `handleFamily` ops:
  `signTransaction` (tron branch), `contractCall`, `contractCallRead`,
  `broadcastTransaction` — all approval-gated (read is grant-gated only).
- Tests (mocked TronGrid): fabricated-tx signature recovers to the account
  address; constant-call decode + request shape (`balanceOf(address)`,
  ABI-encoded address arg); write path (trigger + broadcast) returns the
  txid.

## 4. Bitcoin PSBT (testnet + mainnet code paths) — DONE

- `createPsbt`: builds an unsigned PSBT from confirmed UTXOs (same coin
  selection + fee estimate as `sendBitcoin`); returns base64 PSBT +
  address + fee + input count.
- `signPsbt`: adds `partial_sig` for inputs paying our P2WPKH
  scriptPubKey (BIP-143 sighash, DER + SIGHASH_ALL); SIGHASH_ALL only,
  others refused; non-ours inputs untouched; refuses a PSBT with no ours
  inputs. Signing only, no broadcast.
- `finalizePsbt`: assembles `final_script_witness`, returns tx hex +
  txid computed from the STRIPPED serialisation. P2WPKH only; Taproot /
  multisig refused, not faked.
- `pushPsbt`: sign + finalise + broadcast via the mempool API.
- Mainnet (`bc1q`, `m/84'/0'/0'/0/i`) and testnet (`tb1q`,
  `m/84'/1'/0'/0/i`) both covered in code. Mainnet paths verified by unit
  test + code inspection only — never live, no mainnet transaction sent.
- `inject.js`: `zBtc.signPsbt` / `pushPsbt` / `createPsbt` now route to
  background (`mc:bitcoin:*`) instead of throwing 4200.
- Tests (mocked mempool API): create → sign → finalise; the witness
  signature recovers to our pubkey; mainnet bc1q vs testnet tb1q
  addresses; refusal of a foreign PSBT.

## 5. Solana per-family connect prompt — DONE

`background.js` `handleSolana` `solana:connect` now requires a
Solana-specific grant recorded in `dwif_mc_origin` under `'solana'`
(`mcState()` / `mcPut()`). An EVM permission no longer silently covers
Solana; a cluster change re-prompts. The approval detail notes the
EVM-permission case ("Solana needs its own approval (once per site)"). The
EVM permission is still granted alongside (pre-existing behaviour kept so
later `eth_*` calls work). Choice recorded: per-family prompt (not
documented inheritance).

## 6. Popup live-refresh — DONE

`popup.js` gained a `chrome.storage.onChanged` listener (debounced 300 ms)
watching `dwif_chain_id`, `dwif_state_tick`, `dwif_custom_networks`,
`dwif_permissions`, `dwif_encrypted_seed`, `dwif_compat_mode`,
`dwif_mc_origin`, calling `refresh()`. The 15 s poll remains as a fallback.
A dapp adding/switching chains while the popup is open now updates the
popup's chain, network and balance live.

## 7. Identity default: takeover (zync approved, not coexist) — DONE

- `background.js` `COMPAT_DEFAULT = 'takeover'`; `content.js` `loadMode`
  fallback `'takeover'` (kept); `inject.js` initial
  `applyMode('takeover')` (kept); `popup.html`
  compat-select marks takeover as "(default)".
- The takeover/coexist/eip6963 switcher itself is unchanged; switching to
  coexist clears everything (flags + `window.okxwallet` + Keplr) and
  switching back to takeover restores it. Per-site overrides unchanged. Tests updated:
  default is takeover, coexist clears, content.js effective mode
  (`takeover` default / coexist for native-list or saved mode).

## 8. Clearer add-chain probe errors — DONE

`background.js` `probeChainId` now throws typed errors — `kind:
'unreachable'` (fetch threw: DNS/network/timeout), `'http'` (reachable,
HTTP error status, with `.status`), `'badreply'` (reachable, not a
JSON-RPC `eth_chainId` reply). `addCustomNetwork` catch maps them to three
distinct user messages; the wrong-chainId message is unchanged.

## Tests

`scripts/run-tests.sh` — **166 passed, 0 failed, host check PASS** (run
2026-12-09 on the finished copy; re-run `bash scripts/run-tests.sh` from
the extension folder). Counts: autodetect 16, background 75, bridge 21,
cosmos-substrate 11, multichain 21, popup-ui 10, ton 8, wallet-standard 4.
Host check: all hosts in source on the allow-list (incl. dinuznidid.github.io, github.com, npm.pkg.github.com)
(`scripts/allowed-hosts.json` incl. toncenter/tonviewer).

New in v1.0.9: `tests/test-ton.cjs` (8 tests — tonweb 0.0.66 vectors:
pubkey, mainnet/testnet bounceable + raw addresses, checksum rejection,
stateInit BoC, transfer BoC + signature byte-for-byte, hello cell,
signData BoC + plain-text signatures, `tonDerive` mnemonic
self-consistency); v1.0.9 blocks in `tests/test-multichain.cjs` (SUI PTB
build + send with mocked Sui RPC, Aptos RawTx build + send with mocked
Aptos API, Bitcoin PSBT create → sign → finalise incl. mainnet bc1q vs
testnet tb1q and foreign-PSBT refusal, TRON tx sign / constant-call /
write path with mocked TronGrid); updated assertions in
`tests/test-background.cjs` (version 1.0.9, compat default takeover),
`tests/test-popup-ui.cjs` (version 1.0.9),
`tests/test-autodetect.cjs` (PSBT routes to background, `tronWeb.contract()`
proxy, `createPsbt` / `signAndSendTransaction` / `signAndSubmitTransaction`
exist; `mc:tron:signTransaction` with a non-object tx is now -32602, not
4200; `mc:sui:sendNative` is now approval-gated, not 4200-unsupported),
`tests/test-bridge.cjs` (takeover default: `window.okxwallet`, flags;
takeover restores).

## Live smoke test (VM Chromium, throwaway seed, testnet only)

Driver: `../round2-test/round2-smoke-test.cjs` (raw Chromium spawn +
CDP, local forward proxy 127.0.0.1:3129, throwaway profile, public
test-vector seed abandon x11 + about, testnet only, no real funds, no
mainnet transaction). Results: `../round2-test/round2-smoke-results.json`;
screenshots `round2-popup-unlocked.png`, `round2-settings-coexist.png`,
`round2-dapp.png`.

Three full runs 2026-12-09 (13:14, 13:20, ~13:23 WIB). Best run **38/39
passed** (13:14 WIB); the other two runs **37/39 passed, 1 network-limited**.
What the runs prove live:

- Version 1.0.9 everywhere (popup credit, `get_status.version`); derived
  EVM address matches the test vector
  `0x9858EfFD232B4033E47d90003D41EC34EcaEda94`.
- Item 7 (as smoked then; default later restored to takeover, zync approved): compat default coexist (`window.ethereum` present,
  `isMetaMask`/`isOkxWallet` false, no `window.okxwallet`, no Keplr);
  takeover switch restores flags + `window.okxwallet` + Keplr; switching
  back clears them.
- Item 1: `window.ton` + `zyncWallet.ton` + `okxwallet.ton` present with
  connect/signData/sendTransaction/getBalance (+ getAccounts/getNetwork/
  disconnect/signMessage/on/off); TON connect approval-gated, address
  matches popup `mc_addresses`
  (`kQDxAUFadQXDd3EXGa3TLF_EF66gMc9h3_aZ0j0zXNoIYabT` testnet,
  `EQDxAUFadQXDd3EXGa3TLF_EF66gMc9h3_aZ0j0zXNoIYR1Z` mainnet); TON balance
  returned live once (1.693414812 TON on the testnet address — the
  abandon-vector wallet is a real funded testnet address); TON signData
  returns a 64-byte signature. TON sendTransaction was NOT exercised live
  (no testnet TON was spent; the send path is unit-tested).
- Item 5: Solana connect opens its own approval even with EVM connected
  (detail text "Solana needs its own approval (once per site)"), returns
  the address after approval.
- Item 3: TRON connect approval-gated
  (`TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH`); message sign returns a signature;
  transaction-object sign returns a signature (was 4200); `contract()`
  proxy exposes send/call (was 4200). No TRON transaction was broadcast.
- Item 4: BTC connect approval-gated (`tb1q…` testnet address);
  createPsbt reaches the UTXO fetch and fails with a real network error
  (mempool.space testnet API unreachable from this VM — see below), not
  4200; signPsbt rejects a bad PSBT with "Not a PSBT (missing psbt\xff
  magic)", not 4200. No PSBT was signed or broadcast live.
- Item 2: SUI + Aptos connects approval-gated (SUI
  `0x5e93a736d04fbb25737aa40bee40171ef79f65fae833749e3c089fe7cc2161f1`,
  Aptos `0xeb663b681209e7087d681c5d3eed12aaa8e1915e7c87794542c3f96e94b3d3bf`);
  sendNative reaches the RPC attempt and fails with a real fetch error
  (Sui public JSON-RPC is deprecated; the Aptos fullnode fetch failed from
  this VM), not 4200 / "not implemented". No SUI/APT was sent live.
- Item 8: unreachable RPC (`https://127.0.0.1:9`) gives "The RPC at
  https://127.0.0.1:9/ could not be reached from this browser (network
  error or timeout — check the URL and your connection). The network was
  not added." Wrong-chainId was demonstrated live in the 13:14 run: "The
  RPC reports chain ID 11155111, not 4660. The network was not added."
  (In the two later runs the Sepolia publicnode RPC itself was unreachable
  from the browser, so that step reported the unreachable message instead —
  environmental, not a code failure.)
- Item 6: dapp switch to GIWA Sepolia 91342 works; the popup's active
  network pill updates without reload (Sepolia → GIWA Sepolia).

Network-limited in two runs (environmental, not code): TON balance —
toncenter JSON-RPC POST times out from this VM (GET returns 405; POST
hangs 45 s via both the local forward proxy and the direct egress proxy),
though it succeeded once (1.693414812 TON above). mempool.space and
blockstream.info testnet APIs are unreachable from this VM (curl 000 after
15 s), which is why the BTC no-UTXO branch could not be observed live.

## Known limitations / decisions needed

- **No live SUI/APT/TON/BTC send was observed end-to-end.** The
  constructions + signing are unit-tested (mocked RPCs) and the live
  attempts reach the network and fail with real errors, but no testnet
  transaction was ever broadcast from this build. Before recommending
  real use, fund the test-vector wallet with a little testnet SUI/APT/TON/
  tBTC and watch one send of each land on its explorer.
- **Sui public JSON-RPC is deprecated** (`fullnode.testnet.sui.io`
  returns "Method not found. JSON-RPC on public fullnodes has been
  deprecated. Please migrate to gRPC or GraphQL endpoints"). `sendSui`
  uses `sui_dryRunTransactionBlock` / `sui_executeTransactionBlock` over
  that endpoint and will fail on it. A gRPC/GraphQL Sui client (or a
  different JSON-RPC provider) is needed before Sui send works live.
- **TON send depends on toncenter** (`toncenter.com` /
  `testnet.toncenter.com` POST), which is unreachable/hanging from this
  VM; it may work fine from a normal network, but it has not been proven
  live from here.
- **Bitcoin UTXO/broadcast depends on mempool.space**, unreachable from
  this VM; same caveat.
- **TON provider is zync-shaped, not the TON Connect bridge protocol.**
  dApps expecting TON Connect 2 over a bridge URL will not find it; the
  `ton:sendTransaction` / `ton:signData` surface covers the
  `window.ton`-style integration instead.
- **Mainnet Bitcoin paths are code capability only** (unit-tested,
  inspected, never executed live). No mainnet transaction was sent from
  this build, by design.
- **Per-family grants are now the rule** (Solana, TON, TRON, SUI, Aptos,
  BTC each need their own connect approval even after EVM connect). This
  is the safer behaviour, but dApps that assumed the old EVM-permission
  inheritance will now see a 4100 "Not authorized" until the user
  connects that family — worth a line in user-facing docs.
- **Identity default is takeover (zync approved); coexist is opt-in.** dApps that relied on zync
  presenting as MetaMask/OKX by default will now see zync only until the
  user switches to takeover in Settings. The switcher still works both
  ways.
- **Smoke-test harness notes (for the next run):** `/tmp` is a 512 MB
  tmpfs — it filled up during this round (tonweb vectors, leftover
  Chromium profiles) and Chromium then could not start its service
  worker; clean `/tmp` before running. A crashed run can leave a zombie
  Chromium holding the CDP port, and a later run will silently attach to
  the STALE browser (whose profile already has a wallet) — the driver
  now uses a per-run CDP port (`9340 + pid % 50`) and kills the spawned
  Chromium on unhandled rejection. The service restart on 2026-12-09
  killed Xvfb :97; restart it (`Xvfb :97 -screen 0 1280x800x24`) before
  running headed tests.

