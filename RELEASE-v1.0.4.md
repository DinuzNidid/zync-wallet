# zync.muse — zync Wallet Extension v1.0.4

Additive release. Nothing removed or blocked.

## New
- **INJ native + Injective EVM:** native `injective-1`/`in888` (alias `injective-888`), eth derivation, `inj1…` = EVM address bytes; EVM 1776 mainnet / 1439 testnet.
- **Cosmos Keplr-compatible:** `window.keplr` (if free, compat identity mode; always `window.zyncWallet.keplr`), enable/getKey/signAmino/signDirect/signArbitrary/verifyArbitrary/experimentalSuggestChain/sendTx/offline signers. Chains: Injective, Cosmos Hub, Osmosis, Celestia, Neutron, Noble, Stride, Kujira, Terra + testnets.
- **Substrate polkadot.js-compatible:** `window.injectedWeb3['zync-wallet']`, proper sr25519 (Ristretto255 + Schnorrkel/Merlin, `//i` derivation, SS58 networks: Polkadot/Kusama/Westend/Paseo/Asset Hub/Acala/Astar/Moonbeam/Bifrost/Phala/Hydration/Interlay/Centrifuge/KILT/Darwinia/Manta/Vara/Aleph Zero/generic). Balance + signRaw/signPayload; native send not yet (honest sign-only).
- Approval gates + MAINNET REAL VALUE warnings on every connect/sign/broadcast; signer mismatch refused; blind-sign warnings; identity switch unchanged (zync compat default, zync-native optional).

## Install
Download `zync-wallet-extension-v1.0.4.zip`, unzip, `chrome://extensions` → Developer mode → Load unpacked → select folder. Or source: https://github.com/DinuzNidid/zync-wallet/archive/refs/heads/main.zip → `zync-wallet-main` folder (iconless manifest in repo, Chrome default icon).

Tests 152/152 (incl. 11 new cosmos-substrate vectors, Substrate cross-verified vs @polkadot oracle). Testnet-first; never share your seed phrase.
Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026
