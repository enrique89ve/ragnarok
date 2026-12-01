# Ragnarok repository guide

Ragnarok is a 7×5 chess and poker card game. Read the
[domain context](docs/agents/domain.md) first. The current target is
**Alfa Player-Ready** on F1 `local-gameplay-v1`.
[Release evidence and open findings](docs/TESTNET_READINESS_FAST_TRACK.md)

## Commands

Use pnpm, as pinned in `package.json` and `pnpm-lock.yaml`.

```bash
pnpm install --frozen-lockfile
pnpm run build:wasm
pnpm run dev:local
pnpm run check
pnpm run lint
pnpm run lint:css
pnpm run test
```

Use `pnpm run dev:alfa-testnet` for a local Alfa rehearsal with Hive identity,
`pnpm run dev:testnet` for generic or QA testnet, and
`pnpm run build:alfa-testnet` for the built Alfa release.
[Environment and smoke procedures](docs/TESTNET_RUNBOOK.md)

## Where to read for a change

| Area | Context |
| --- | --- |
| Game rules and match boundaries | [Rulebook](docs/RULEBOOK.md), [layer glossary](docs/LAYER_GLOSSARY.md), `client/src/game/match/` |
| Card definitions and types | `client/src/game/data/cardRegistry/`, `shared/schemas/`, [card distribution](docs/SET_AXIS.md), [elements](docs/ElementWeaknessSystem.md) |
| Runtime, authority and migration | [Phases](docs/TESTNET_PHASES.md), [capabilities](docs/PROTOCOL_CAPABILITY_MATRIX.md), [migration](docs/PHASE_MIGRATION_RUNBOOK.md), [ADR 0009](docs/adr/0009-local-settlement-and-phase-profiles.md) |
| P2P | [Wire protocol](docs/PVP_WIRE_PROTOCOL.md), [reconnect](docs/P2P_MATCH_RESUME.md), [current mode](docs/adr/0007-p2p-gameplay-only-testnet.md), [future ranked](docs/adr/0008-winner-posted-match-result.md) |
| Hive replay and economy | [Protocol](docs/RAGNAROK_PROTOCOL_V1.md), [indexer](docs/HIVE_INDEXER_CONTRACT.md), [RUNE](docs/RUNE.md), [genesis](docs/GENESIS_RUNBOOK.md) |
| UI, poker and motion | [Design](DESIGN.md), [poker arena](docs/POKER_ARENA_UI.md), [presentation](docs/PRESENTATION_ORCHESTRATION.md), [card surfaces](docs/CARD_SURFACE_RENDER.md) |

## Repository conventions

- Use the playing implementation and runtime schemas to verify behavior.
  Reconcile conflicts with the applicable documentation and ADRs.
- Combat uses the same rules for Starter and Genesis cards. Ownership, XP,
  Eitr and distribution belong to their protocol boundaries.
- Use the shared rarity enum `common | rare | epic | mythic`. Normalize
  external rarity values with `adaptRarity` at the boundary.
- Resolve art via `assetPathFor(assetId)`. Keep direct NFT art paths in
  `client/src/game/utils/art/`.
- Use tabs and omit emojis in committed code. Keep gameplay authority outside
  presentation callbacks.
- Read `DESIGN.md` for visual changes and the arena contract for poker work.
  Preserve the documented type, color, spacing, motion, geometry and
  readability rules unless the task explicitly changes them.

## Agent skills

Use `typescript-senior` for TypeScript protocol contracts, authority,
domain models and runtime validation. Get a separate review when changing the
shared client/server/replay design. Use the shared domain vocabulary and
record decisions in the relevant ADRs.

Issues and PRDs live under `.scratch/`.
[Issue tracker](docs/agents/issue-tracker.md) · [Triage labels](docs/agents/triage-labels.md)
