# zync.muse — zync Wallet Extension v1.0.8

🧹 Consolidated build: v1.0.8 UI fixes + docs + dApp runner in one package. Wallet core unchanged (no security-core changes).

## Changed
- **Locked / empty state fixed:** the account header and balance hero only render when a wallet exists *and* is unlocked; locked/empty states show just the wallet section (no stale address leaking into the hero). (Correction, v1.0.8-fixed: this fix arrived with the v1.0.7 aistudio popup redesign — `popup.js` is byte-identical between aistudio and both 1.0.8 builds — so it is not a v1.0.8 change; it was first listed here by mistake.)
- **Account header:** "Account #N ▾" with truncated address and a generated identicon; SVG lock/unlock icons replace emoji.
- **Consolidation:** the v1.0.8 zip had lost `runner/`, `AUDIT.md`, `README.md` and release notes while the popup still had an **Open dApp Runner** menu entry pointing at `/runner/` (a 404). All restored.
- **Approval window:** brand header + mobile viewport meta from the aistudio branch (same element IDs, `approval.js` unchanged).
- **Manifest:** `icons/icon32.png` now declared (file already shipped); version 1.0.8.
- **Runner:** when opened as a `chrome-extension://` page (Chrome never injects wallets there) it now says to serve it from `http://localhost:8000/runner/` instead of the generic "not detected".

## Verified (this release)
- `background.js`, `inject.js`, `content.js`, `cosmos.js`, `multichain.js`, `substrate.js`, `approval.js`, `vendor/ethers.umd.min.js` byte-identical across v1.0.6 / v1.0.7 / v1.0.7_aistudio / v1.0.8 inputs; ethers matches official 6.13.4 (SHA-256 `fd66c046…bc61`).
- No analytics, Cloudflare beacon, remote scripts or extra hosts. Nothing removed.

## Install
Unzip, `chrome://extensions` → Developer mode → Load unpacked → select the `zync-wallet-extension` folder. Testnet-first; never share your seed phrase.

Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026
