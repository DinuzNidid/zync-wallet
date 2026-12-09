# zync.muse — zync Wallet Extension v1.0.3

Team v1.0.2 merged additively onto v1.0.0. Nothing removed or blocked.

## Identity switch
- **zync compat (default):** dApps detect the wallet as OKX (`isOkxWallet`/`isOKExWallet`/`isMetaMask`, `window.okxwallet` alias; real OKX never overwritten).
- **zync Wallet native:** own identity only (`isZyncWallet`, EIP-6963 `zync Wallet`).
- Global switch in popup/settings + per-site overrides both ways (force-compat list, force-native list). Reload dApp tabs after changing.

## Merged from team v1.0.2
Non-EVM bridge (Sui/Aptos/TRON/NEAR/Bitcoin), wallet-standard Solana/Sui/Aptos, EIP-1193 disconnect, compat sub-provider shapes, TRON tronWeb, BTC getBalance + BIP-322, NEAR NEP-413, Sui/Aptos tx signing (sign only, no broadcast), extra testnets, unlock-on-demand.

## Fixes
- Iframes: `all_frames` on both inject + content bridge.
- Aptos tx sender verified = account or refused; Sui sender param verified; blind-signing warning in approval.
- Unlock popup only for connected origins on sign/send/switch (incl. mc/solana); connect still prompts.

## Install
Download `zync-wallet-extension-v1.0.3.zip`, unzip, `chrome://extensions` → Developer mode → Load unpacked → select folder. Or source: https://github.com/DinuzNidid/zync.muse/archive/refs/heads/main.zip → `zync-wallet-extension` folder (iconless manifest in repo, Chrome default icon).

Tests 141/141. Testnet-first; mainnet REAL VALUE warning + per-request approval. Never share your seed phrase.
🔬 zync + 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞
