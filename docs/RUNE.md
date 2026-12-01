# RUNE — quick reference

One stop for everything RUNE. Other docs link here; this file is authoritative for caps, source keys, endpoints, and code pointers.

## Active F1 settlement

Alfa credits eligible campaign first clears, completed daily claims and P2P
settlements through IndexedDB/replay. A daily claim becomes claimed after
commit. P2P also projects local ELO, SeasonScore and eligible CardXP/levels.
Local RUNE is resettable and remains in the browser for the active account
and epoch. F1 Hive gameplay claims and RUNE spending are gated.

Hive RUNE is replay-derived, non-transferable and season-scoped. It has
independent P2P, campaign and daily per-account caps. The Hive ledger rules
below apply to enabled capabilities. [Runtime phases](./TESTNET_PHASES.md)

## Bank-ledger anti-cheat contract

RUNE is not a smart-contract token and not a client wallet balance. It is a
reader-defined ledger over irreversible Hive ops. The protocol treats Hive as
the ordered event log and `protocol-core` as the interpreter.

Hard invariants:

- **Signer owns self-directed balance changes.** For `campaign_result`,
  `daily_quest_claim`, `reward_claim`, and `rune_exchange`, the RUNE balance
  owner is `op.broadcaster`. Payload account fields are ignored or invalid.
- **P2P is multi-party authority.** A ranked `match_result` may credit the
  winner only when it references a prior dual-anchored `match_anchor`, the
  broadcaster is that winner, replay of the anchored transcript agrees, and
  (when live) a Terminal Checkpoint Receipt matches the terminal root.
  The payload `winner` field alone is not enough to choose the RUNE owner
  ([ADR 0008](./adr/0008-winner-posted-match-result.md)).
- **Amounts are computed, never supplied.** The protocol computes credit/debit
  amounts from source type, season config, account, source key, and pack quote.
- **Ledger first, balance second.** Balance changes must go through a
  `RuneLedgerEntry` with `balanceBefore`/`balanceAfter`. RUNE balances are
  **pure ledger projections** — `credits − debits` for `(account, seasonId)` —
  with no stored scalar anywhere (server Map, PG, client IDB, or UI store).
  Drift between balance and replay is impossible by construction.
- **One economic event, one idempotency key.** Replays and retries are safe
  because every source key is deterministic and consumed once.
- **Caps are protocol rules.** Per-account caps, per-source pool caps, and the
  season total-emission cap are enforced during replay. The active-balance cap
  (`credits − debits ≤ totalCap`) holds by construction and needs no separate
  check.
- **Reads are not authority.** `/api/chain/rune/*` and wallet displays are
  projections. Any disagreement with replay is a bug in the projection.

## Phase availability

| Source | F1 local gameplay | F2 Hive testnet | F3 mainnet |
|---|---|---|---|
| `p2p_ranked` | local settlement | ranked match replay rejected | canonical/official when enabled |
| `campaign_first_clear` | local IDB commit | historical V1 replay only; new verified replay pending | canonical when verification is active |
| `daily_quest_claim` | local batch commit | explicit broadcast, then awaiting replay | canonical |
| `reward_claim` (tournament) | unavailable | future explicit path | enabled by policy |
| `rune_exchange` (sink) | disabled | disabled | enabled by F3 policy |

Current Quick Match exports and settles locally. Ranked Hive replay requires
its own release gate. Campaign V1 replay only accepts the configured
historical range. [Ranked ADR](./adr/0008-winner-posted-match-result.md) ·
[Campaign integrity](./CAMPAIGN_ECONOMIC_INTEGRITY.md)

For mainnet ranked replay, `VITE_RAGNAROK_RANKED_RUNE_ACTIVATION_BLOCK`
sets the first irreversible operation block that uses the mainnet reward
table (1 RUNE per win). Earlier results and configurations without an
activation block retain the historical 2 RUNE rule. Agree on the block
before activation and rebuild projections with the matching fingerprint.

## Caps (testnet)

> **Season id is stage-derived, not a label — one knob, one trigger.**
> `seasonId` = the first 16 hex chars of
> `fnv1a(canonicalStringify({stage, seasonStart}))` via
> `deriveRuneSeasonId(config)`
> (`shared/protocol-core/runeSeasonHash.ts`). Changing `seasonStart` rotates
> the RUNE/Eitr season (players restart at 0; NFTs, packs, XP, and levels are
> NOT season-scoped and persist). `resetEpoch` and `protocolId` are storage
> and environment boundaries — they wipe or separate all state via the
> storage namespace, so they deliberately do not participate in season
> identity. The legacy `S01`/`M01` labels were removed from the economy
> tables; every source key and ledger entry embeds the current hash (e.g.
> `3fcbaa819ffd1647` for the current testnet boundary).

| Cap | Value | Scope |
|---|---|---|
| `totalCap` | 2,600,000 | Global emission |
| `p2pCap` | 2,000,000 | Global P2P pool |
| `campaignCap` | 200,000 | Global campaign pool |
| `dailyQuestCap` | 400,000 | Global daily quest pool |
| `maxP2PRunePerAccount` | 100 | P2P per-account, per season |
| `maxCampaignRunePerAccount` | 10 | Campaign per-account, per season |
| `maxDailyQuestRunePerAccount` | 20 | Daily quest per-account, per season |
| `dailyQuestRunePerSlot` | 2 | Flat reward per completed slot |
| `dailyQuestSlotsPerDay` | 3 | Slots assigned per UTC day |
| `maxRuneExchangeSpendPerOp` | 50 | Per `rune_exchange` op |
| `maxRuneScoreBonusInput` | 130 | Season Score formula clamp |

Constants live in [shared/protocol-core/runeEconomy.ts](../shared/protocol-core/runeEconomy.ts) `TESTNET_RUNE_ECONOMY`. The runtime values are the only truth — this table is a snapshot.

## Sources (credit ops)

| `sourceType` | Op | Per-clear | Source key | Notes |
|---|---|---|---|---|
| `p2p_ranked` | `match_result` (ranked) | win = 2, loss = 0 | `p2p:{seasonId}:{matchId}:{winner|loser}:{account}` | Match is consumed by prefix `p2p:{seasonId}:{matchId}:`; loser reward is 0 so only the winner writes a ledger entry |
| `campaign_first_clear` | `campaign_result` | per ordinal table `[2,2,2,2,1,1]` | `campaign:{seasonId}:{account}:{cid}:{m}` | Only first clear ever pays; replays update best stats, not RUNE |
| `daily_quest_claim` | `daily_quest_claim` | flat 2 RUNE/slot | `daily_quest:{seasonId}:{account}:{utc_day}:{slot}` | Completed locally, then claimed from an explicit wallet action; chain trusts client (no match transcript); per-day cap = 3 slots × 2 RUNE = 6 RUNE; `utc_day` is derived solely from `op.timestamp` (the Hive block timestamp) — the client does not broadcast `ymd_utc`, and claims belong to the UTC day of inclusion |
| `reward_claim` | `reward_claim` (generic) | per reward def | `reward:{seasonId}:{account}:{rewardId}` | Tournament rewards only (`first_victory`, `elo_*`, etc) — `reward_claim` campaign:* path was removed in [commit 00d48fb](../shared/protocol-core/apply.ts), `reward_claim` daily_quest:* path replaced by `daily_quest_claim` op |

## Sink (debit op)

| `sourceType` | Op | Source key | Notes |
|---|---|---|---|
| `rune_exchange` | `rune_exchange` | `pack:{seasonId}:{account}:{trxId}:{packType}:{quantity}` | Debits RUNE, delegates pack delivery to `RuneExchangeAdapter` |

## Campaign ordinal table

`runeEconomy.campaignStageRuneRewards: [2, 2, 2, 2, 1, 1]` — indexed by trailing mission ordinal:

- `*-1`..`*-4` → 2 RUNE each
- `*-5`..`*-6` → 1 RUNE each
- `*-7`+ → 0 RUNE (narrative only, progress still recorded)

Account cap is hit after roughly one full chapter's worth of paying missions (10 RUNE total). Mission count varies per chapter (norse/twilight 9, others 10) but is irrelevant economically — only the first six ordinals across all chapters pay.

## How a campaign clear becomes RUNE

Single broadcast, single apply step. No client-side claim button, no separate `reward_claim`.

```
client.publishCampaignVictoryResult(ctx, end)
  └→ hiveSync.broadcastCustomJson('rp_campaign_result', payload)
       └→ chain replay: applyCampaignResult(op, deps)
            ├ validate (registry hash, mission, prereqs, nonce, submission key)
            ├ putCampaignSubmission({ status: 'consumed' })
            ├ putCampaignProgress({ status: 'verified', merged best stats })
            └ applyCampaignFirstClearRuneCredit (only if first clear)
                 └ calculateCappedRuneCredit + putRuneLedgerEntryAndBalance
```

Validation order matters: a duplicate nonce returns `'ignored'` before any state mutates.

## How a daily quest claim becomes RUNE

One deterministic batch per slot. Goal-completion happens mid-combat, but F1
commits the local ledger before showing `claimed` or reward feedback. Match-end,
panel mount, day refresh and server reads must not open Keychain.

```
dailyQuestStore.updateProgress(type, delta)        ─ mid-combat
  └→ if (newProgress >= goal) set completed=true   (no broadcast yet)

F1 flushPendingClaims                              ─ local capability
  └→ build all deterministic slot entries
       └→ one atomic IDB commit (ledger + claim records)
            ├ idempotency by (account, season, utc_day, slot)
            └→ after commit: set claimed=true, emit "+N local RUNE" toast

F2/F3 explicit path (future for this flow)            ─ wallet invocation
  └→ broadcast claim → `awaiting-replay:<trxId>`
       └→ only replay ledger sync promotes `claimed=true`
```

Visible state machine in the quest panel:
**in_progress** (gold) → **awaiting_claim** (amber, after goal hit) → **claimed**
(emerald, after F1 atomic IDB commit or F2/F3 replay confirmation).

### Local persistence

F1 daily progress and RUNE claims are committed through the local IndexedDB
ledger adapter. A slot becomes `claimed` only after its idempotent batch commit.
There is no Keychain or broadcast in this path. The future F2 Hive path may
record `awaiting-replay:<trxId>`; replay, not acceptance, promotes the slot.

### Multi-device

The quest pick is deterministic. `pickRandomQuests` seeds a mulberry32 PRNG with `sha256("daily:{account}:{ymd_utc}")`, so the same account logged into two browsers on the same UTC day sees the **same three quests** (and the same replacement when one is rerolled). Without this, two browsers would draw uncorrelated sets and a "complete slot 0" on each device could fire two different `quest_type` claims for the same `(account, day, slot)` — chain would reject the second as duplicate but the local UI on the second device would still show a misleading "+2 RUNE" toast. Determinism keeps the local state honest.

Progress and the `rerollsUsedToday` counter are still local-only and not synced across devices: each browser counts its own completions and gets its own daily reroll. The chain remains the single source of truth for what was actually credited.

### Midnight UTC rollover

At a UTC day change, `refreshIfNeeded` never opens Keychain. A completed-but-unclaimed quest is **not held** across the rollover — claims belong to the UTC day of inclusion (the chain derives the day from the Hive block timestamp), so an unclaimed quest expires and the daily set rotates immediately. The local `ymdUtc` on each quest remains for deterministic quest selection and local identity only; it is never broadcast.

`quest_type` is a bounded canonical vocabulary validated in `protocol-core` (informational only — the chain does NOT vary reward by it). Daily quest progress lives entirely client-side (event-bus subscribed), so a verifiable per-quest-type reward would require match transcripts (deferred to Phase 2 of ADR 0004). Flat reward removes spoof incentive.

Refresh boundary is UTC (`new Date().toISOString().slice(0,10)`); the chain idempotency key uses the block-derived UTC day plus slot, so a local clock shift cannot harvest extra quests.

## How a P2P ranked win becomes RUNE

> **Future ranked flow:** the current client neither signs nor broadcasts
> `match_result`. The chain handler below is retained for later activation and
> requires [ADR 0008](./adr/0008-winner-posted-match-result.md), the
> [winner-arbiter](./P2P_WINNER_ARBITER.md) checklist, visible winner Keychain,
> and a separate release decision.

```
match_anchor (start, both players) ─ participants, session pubkeys, decks, seed
  └→ terminal phase checkpoint ─ relay may mint one Terminal Checkpoint Receipt
       └→ match_result (winner-posted) ─ winner Hive-signs; loser does not
            └→ applyRankedMatchSettlement (replay + receipt + winner === broadcaster)
                 └→ P2P RUNE credit  key: p2p:{seasonId}:{matchId}:winner:{winner}
```

Implementation: [shared/protocol-core/apply.ts](../shared/protocol-core/apply.ts) — search `'p2p_ranked'`.

## Read API

All read-only, derived from chain replay. There is no `/api/testnet/rune/*` namespace — testnet is a runtime profile.

- `GET /api/chain/player/:username/rune?seasonId=<seasonHash>` — single account summary
- `GET /api/chain/rune/state?seasonId=<seasonHash>` — global caps + emission totals
- `GET /api/chain/rune/ledger?seasonId=<seasonHash>&account=:user&sourceType=:type` — paginated entries
- `GET /api/chain/rune/balances?seasonId=<seasonHash>` — paginated per-account balance

Rate limits: 60 req/min per IP in production for `state`/`ledger`/`balances`. Refresh UI ≥30s apart.

## Where in code

| Concept | File |
|---|---|
| Constants + caps + ordinal table | [shared/protocol-core/runeEconomy.ts](../shared/protocol-core/runeEconomy.ts) |
| Apply ops + credit logic | [shared/protocol-core/apply.ts](../shared/protocol-core/apply.ts) |
| Season hash (identity) | [shared/protocol-core/runeSeasonHash.ts](../shared/protocol-core/runeSeasonHash.ts) |
| Ledger storage adapter (client) | [client/src/data/blockchain/clientStateAdapter.ts](../client/src/data/blockchain/clientStateAdapter.ts) |
| Ledger storage adapter (server) | [server/services/serverStateAdapter.ts](../server/services/serverStateAdapter.ts) |
| Client API | [client/src/data/runeAPI.ts](../client/src/data/runeAPI.ts) |
| Server routes | [server/routes/runeRoutes.ts](../server/routes/runeRoutes.ts) |
| Exchange adapter (server) | [server/services/runeExchangeAdapter.ts](../server/services/runeExchangeAdapter.ts) |

Balances are projections of `rune_ledger` (`credits − debits` per
`(account, seasonId)`); there is no stored balance state.

## Tests

- [shared/protocol-core/runeEconomy.test.ts](../shared/protocol-core/runeEconomy.test.ts) — table + cap math
- [shared/protocol-core/campaignResult.test.ts](../shared/protocol-core/campaignResult.test.ts) — 9 cases incl. account cap, broadcaster binding, P2P isolation
- [shared/protocol-core/replayTraces.test.ts](../shared/protocol-core/replayTraces.test.ts) — ranked match RUNE credit

## Non-goals

These are explicit non-goals of v1 and must not be implemented:

- RUNE transferable peer-to-peer.
- Eitr ↔ RUNE conversion.
- RUNE awarded by any op other than `match_result`, `campaign_result`, `daily_quest_claim`, or `reward_claim`.
- Per-chapter caps separate from the account-wide campaign cap.
- Client-supplied RUNE amounts (chain computes from canonical state — daily quest reward is the constant `dailyQuestRunePerSlot`, not a client-supplied number).
- A second `reward_claim campaign:*` path. Campaign credit happens inline in `applyCampaignResult` only.
- A second `reward_claim daily_quest:*` path. Daily quest credit happens in `applyDailyQuestClaim` only.
- Per-quest-type reward variance for `daily_quest_claim`. Chain cannot verify quest progress without match transcripts; varying reward by `quest_type` would let a client spoof the most-rewarding type on claim.

## See also

- [TOKEN_AXIS.md](./TOKEN_AXIS.md) — RUNE in context with NFT / Eitr / DUAT axes
- [CAMPAIGN_PROTOCOL_V1.md](./CAMPAIGN_PROTOCOL_V1.md) — full campaign-result op shape
- [Testnet phases](./TESTNET_PHASES.md) — reward authority and activation
- [RAGNAROK_PROTOCOL_V1.md](./RAGNAROK_PROTOCOL_V1.md) — wire-level op canon
- [ADR 0001](./adr/0001-eitr-v1-canonical.md) — Eitr, the sibling token (non-goals around RUNE/Eitr conversion)
- [ADR 0005](./adr/0005-rune-owner-signed-ledger-protocol.md) — RUNE owner-signed bank-ledger model
