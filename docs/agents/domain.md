# Ragnarok domain context

## Release language

- **Alfa Player-Ready** is the current milestone. Prove Single, a human
  victory in `norse-1`, two-browser P2P, and local progression on the intended
  Alfa profile. [Release checks](../TESTNET_READINESS_FAST_TRACK.md)
- **Network stage** is `local`, `testnet` or `mainnet`. A testnet **reset
  epoch** selects the runtime phase and helps scope storage. A **protocol
  profile** defines the authority and capabilities. F1 is local gameplay,
  F2 is Closed Beta Hive replay, and F3 is mainnet.
  [Phase mapping](../TESTNET_PHASES.md)
- **QA full-catalog entitlement** gives deck access in QA Season 0. Real
  ownership, eligible instance XP and ranked evidence use separate authority.
  [Capability matrix](../PROTOCOL_CAPABILITY_MATRIX.md)

## Match language

- The **Playable Match Spine** is `chess → poker_combat → chess → game_over`.
  Instant kills stay in chess. `RagnarokGameCoordinator` owns the phase loop.
  Single, campaign and P2P share rules through `MatchContext`. Each mode
  supplies its opponent, flow and reward policy.
- **Single** is the local AI mode launched from a Warband at `/#/game/single`.
  **Campaign** runs scripted missions and first-clear rewards. **Quick Match**
  is the P2P matchmaking flow.
- A **Phase Checkpoint** compares two deterministic roots at a legal phase
  boundary and commits on agreement. A **Chess Transition Receipt** binds an
  individual chess command to pre/post chess-and-cards roots. The server also
  notarizes deadlines. Chess, poker and cards apply on each peer.
- A **Poker Combat Capture** stages `pendingCombat`; P2P requires bilateral
  readiness and checkpoint commitment. Attacker and defender identities are
  canonical. Viewer slots can swap. Presentation consumes applied state and
  owns pacing, motion and cleanup.

[Rules](../RULEBOOK.md) · [Layer glossary](../LAYER_GLOSSARY.md) ·
[PvP wire protocol](../PVP_WIRE_PROTOCOL.md)

## Collection and progression language

- **Starter entitlement** is universal. The **Starter Claim** ceremony records
  completion and seeds the default decks. Shared Alfa uses a server receipt
  tied to Hive identity. Card ids, deck contents and copy counts come from
  [`STARTER_ENTITLEMENT`](../../shared/schemas/starterEntitlement.ts).
- A **Deck Card Claim** is untrusted input. Deck verification resolves its
  source explicitly to `starter-entitlement`, `nft-custody` or
  `qa_full_catalog`, preserving slot order. QA and starter cards are
  ineligible for instance CardXP.
- **Local settlement** is the F1 IndexedDB/replay ledger for an account and
  reset namespace. Daily quests use their own claim path. Campaign first
  clears can earn RUNE. Eligible PvP earns Match XP and instance CardXP.
  CardXP follows the concrete instance on transfer.
- **Hive replay** derives protocol state from irreversible Hive operations.
  **NFT custody** tracks external NFT ownership. An **operational projection**
  caches or indexes data for reads. Persistent JSON, PostgreSQL and browser
  caches serve those projections. F1 progress stays local across phase
  migration.
- **Winner-posted match result** names the future ranked settlement flow.
  The winner publishes the result and replay verifies it against terminal
  evidence. Its activation has a separate release gate.

[Card distribution](../SET_AXIS.md) · [RUNE ledger](../RUNE.md) ·
[Persistence](../DATA_PERSISTENCE_AND_CACHE_PLAN.md) ·
[Ranked settlement ADR](../adr/0008-winner-posted-match-result.md)

## Using this context

Use these terms in issues, tests and implementation proposals. Consult the
relevant [ADR](../adr/) when changing an authority boundary. Local PRDs under
`.scratch/` describe specific workstreams. The protocol v2 engine workstream
uses its own phase numbering.
