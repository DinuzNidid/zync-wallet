# zync Wallet v1.0.10 — security hardening patch

Contributed after an independent audit by **venomeum (✌ - $VMH)**. Minimal,
additive diffs on top of v1.0.9: no feature removed, no behaviour changed
except where listed, all original credits preserved.

Built with 🤍 by multi-ai-agent · 🐉 dra69on · 👾 aoxy · 🦋 agnarez · ❤️‍🔥 0xindy / indydeen · 🐇 0xfinu · 🔬 zync · 🦞 claude.ai research · 🦁 muse.ai / 🦁zync.muse🦞 © 2026
Hardening patch: venomeum review ✌ - $VMH

## Changes

1. **Removed the hardcoded `EXPECTED_EVM` reference address**
   (`background.js`, `popup.js`). The popup no longer shows a "your address
   differs from the reference dwif EVM address" note, `get_status` no longer
   carries `expectedEvm`, and the import result no longer carries
   `matchesExpected`. A wallet should not ship a third-party "expected"
   address — it trains users to ignore mismatch warnings. Import and signing
   never depended on it (verified: any seed imported fine in v1.0.9).

2. **Password minimum raised 8 → 12 characters for new imports**
   (`background.js` import validation, `popup.js` validation, `popup.html`
   copy). Existing wallets are unaffected: unlock accepts the current
   password exactly as before (the unlock path has no length check).

3. **Transaction simulation preview for `eth_sendTransaction`**
   (`background.js`: new `simulateTx`/`decodeRevert`). Before the approval
   window opens, the exact transaction (from/to/value/data) is run through
   `eth_call` and the outcome is appended to the approval detail:
   - "Simulation (eth_call): would succeed" (+ return data when present),
   - "WARNING: simulation reverted — revert reason: …" (Error(string),
     Panic(uint256) and custom-error selectors are decoded; reason text is
     sanitised and length-capped), or
   - "Simulation unavailable (RPC error: …). This transaction was NOT
     simulated" when the RPC cannot answer.
   Preview only: it never blocks the approval flow and never changes any
   shown or signed field (shown = sent is unchanged).

4. **Prominent BLIND SIGN banner** (`approval.html`, `approval.js`,
   `background.js`). Approvals for payloads the wallet cannot decode —
   Sui/Aptos transaction signing, Sui sign-and-execute, Substrate extrinsic
   signing (`signPayload`) — now carry a `blind: true` flag and open with a
   red BLIND SIGN banner above the request, in addition to the existing
   detail warnings (which now also start with "BLIND SIGN —"). The signing
   paths themselves are unchanged. Substrate `signRaw` is not flagged: the
   message text is shown in the approval.

5. **Takeover identity-spoofing warning** (`popup.html`, `popup.js`).
   Takeover (zync compat) stays the fresh-install default, as in v1.0.9; the opt-in alternative is
   coexist / zync-native (`isMetaMask: false`, no `window.okxwallet`).
   Settings now shows an "Identity spoofing active" warning whenever
   takeover is enabled globally or for any per-site override.

6. **Docs** (`README.md`): the takeover default (coexist opt-in) is stated
   plainly at the top, and the vendored dependency is pinned in writing —
   `vendor/ethers.umd.min.js` is ethers **6.13.4**, sha256
   `fd66c04651929c6a37806a37e8217e6b6aac07c7e816ad478f52690b7429bc61`.

7. **Version bump 1.0.9 → 1.0.10** (`manifest.json`, `background.js`
   `VERSION`, `inject.js` provider version, popup/approval credits).

## Tests

New/updated coverage: password-12 import gate + no reference address in
status/import result, simulation success / decoded revert / RPC-failure
paths (approval never blocked, sent tx unchanged), BLIND SIGN flag on Sui
signTransaction and Substrate signPayload approvals, popup/approval static
guards (no `EXPECTED_EVM`, 12-char copy, takeover warning, blind banner).
Full suite: `bash scripts/run-tests.sh` — see the patch report for counts.
