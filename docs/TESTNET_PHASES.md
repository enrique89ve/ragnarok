# Testnet phases

Ragnarok's current release target is **Alfa Player-Ready** on F1
`local-gameplay-v1`. [Release gates and evidence](./TESTNET_READINESS_FAST_TRACK.md)

| Runtime phase | Selector | Protocol profile |
| --- | --- | --- |
| Local | Stage `local` | F1 `local-gameplay-v1` |
| QA Season 0 | Stage `testnet`, epoch `qa-s0-*` or `qa-season-0-*` | F1, with QA full-catalog deck entitlement |
| Alfa Testnet | Stage `testnet`, epoch `alfa-testnet-*` | F1, with shared Hive identity and QA full-catalog disabled |
| Generic testnet | Stage `testnet`, other testnet epoch | F1 |
| Closed Beta | Stage `testnet`, epoch `closed-beta-*` | F2 `hive-testnet-v1` |
| Mainnet | Stage `mainnet` | F3 `mainnet-v1` |

The epoch checks also accept the exact normalized prefix without a suffix.
`VITE_NETWORK_STAGE` accepts `local`, `testnet` and `mainnet`. The runtime
fingerprint includes stage, protocol profile, protocol id, reset epoch, season
start, index start block and, for F2/F3, the legacy campaign replay cutoff.
Browser and server fingerprints must agree. Use a new epoch and state file
for a phase cutover. [Runtime resolver](../shared/runtimeConfig.ts) ·
[Phase policies](../shared/protocolPhase.ts) ·
[Migration runbook](./PHASE_MIGRATION_RUNBOOK.md)

## F1 — Gameplay validation

| Surface | Active behavior |
| --- | --- |
| Single | Chess/poker against AI. No match economy. Guest access is available in local development. |
| Campaign | First-clear RUNE when the mission is eligible. The `norse-9` Eitr pilot is browser-local and outside the Alfa gate. Campaign pays zero Match XP and CardXP. |
| Daily quests | Completed quests can claim RUNE through the local ledger without Keychain. The claim is idempotent. |
| P2P | Peers apply the same intents. The server coordinates matchmaking, relay, checkpoints and deadlines. Terminal settlement uses local replay/IndexedDB, including RUNE, ELO, SeasonScore, and eligible instance CardXP and level-ups. |
| Starter and DUAT | Starter reveal is available. Shared Alfa records a server receipt against Hive identity without a second Keychain prompt. DUAT can show eligibility. Its pack claim and opening are gated. |
| Hive and economy | Hive identity and reads are available. Gameplay broadcasts, official ranking, marketplace, packs and NFTLox writes are gated. Server chain reads remain separate from the local ledger. |

Shared Quick Match follows `Find → Offer → Accept → Ready`. `Find` requests
a Posting delegation signature when no valid proof is cached. The delegated
Ed25519 session key signs `Accept`, and `session_authorize` reuses the proofs. Battle starts after bilateral authorization and readiness. Short
same-tab reconnect is supported. A full reload loses the ephemeral key and
hits the current renewal blocker. [PvP wire protocol](./PVP_WIRE_PROTOCOL.md) ·
[Reconnect contract](./P2P_MATCH_RESUME.md)

## F2 — Closed Beta Hive replay

F2 uses Hive replay and allows explicit wallet actions for enabled
capabilities. Marketplace, packs, NFTLox writes and official ranking stay
gated. New campaign settlement requires independently verified replay, and
ranked P2P requires separate activation. F1 local progress is reset at the
cutover. [Campaign integrity](./CAMPAIGN_ECONOMIC_INTEGRITY.md) ·
[Ranked design](./adr/0008-winner-posted-match-result.md)

## F3 — Mainnet

The mainnet profile enables canonical Hive settlement and the economy
capabilities. Production activation requires operational evidence and
approval. [Capability matrix](./PROTOCOL_CAPABILITY_MATRIX.md)
