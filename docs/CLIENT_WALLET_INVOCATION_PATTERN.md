# Client wallet invocation

Wallet prompts start from a visible action. A click handler creates the
appropriate `ClientWalletInvocation` and hands it to the wallet-facing
adapter. Automatic retries, polling, hydration, inbound peer messages and
match-end effects must remain silent. Server adapters can verify signed
proofs. [Invocation contract](../client/src/data/wallet/clientWalletInvocation.ts)

## F1 player flow

- Shared Alfa can prompt for Hive identity login. Starter uses the
  authenticated server session to record its receipt.
- Quick Match reuses the Hive web session from login. `Find` and `Accept`
  do not open Keychain. `Accept` signs locally with Ed25519 and
  `session_authorize` reuses that proof. Same-tab reconnect stays silent.
  Full reload reports the inactive renewal path.
- Campaign and completed daily quest claims commit locally. The terminal P2P
  result settles locally. DUAT pack claims, pack opening, marketplace and
  NFTLox writes remain gated.

[Phase authority](./TESTNET_PHASES.md) · [Quick Match](./PVP_WIRE_PROTOCOL.md)

## Later wallet actions

F2 uses explicit wallet actions only where its policy permits. F3 pack,
marketplace and custody actions need their own visible invocation. The
winner-only result review, visible session renewal and manual evidence/outbox
submission each need a dedicated action before activation.
[Capabilities](./PROTOCOL_CAPABILITY_MATRIX.md) ·
[Winner-posted settlement](./adr/0008-winner-posted-match-result.md) ·
[Operator authority](./HIVE_TRANSACTION_AUTHORITY_MAP.md)
