# zync.muse — zync Wallet Extension v1.0.5

Mobile responsive popup fix, thanks to @ShisAngMoeBie (issue #1, Kiwi Browser / Android).

## Fixed
- **Responsive popup:** on small screens (≤480px) the popup is now full-width `width: min(100vw, 420px)` and centered instead of a narrow fixed-width desktop column hugging the left edge. Desktop popup width unchanged.
- **Viewport meta** added to `popup.html` (`width=device-width, initial-scale=1`) so mobile browsers lay out at device width.
- **Bigger touch targets:** buttons, tabs, network pills/chips, and site rows are at least 44px tall on mobile; quick actions 56px.
- **Larger text:** 14px base on mobile, 16px inputs/selects/textareas to prevent zoom-on-focus; network pills 13px. Mainnet red styling and the MAINNET — REAL VALUE banner unchanged.
- Version bumped to 1.0.5 in `manifest.json`, `package.json`, and `popup.html`.

Network picker search/grouping from issue #1 is not in this release; the larger pill rows are the first step. Please retest on Kiwi and report back.

## Install
Download `zync-wallet-extension-v1.0.5.zip` below, unzip, `chrome://extensions` → Developer mode → Load unpacked → select folder. Testnet-first; never share your seed phrase.

Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026
