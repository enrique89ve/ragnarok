# Testnet runbook

The current target is [Alfa Player-Ready](./TESTNET_READINESS_FAST_TRACK.md)
on [F1](./TESTNET_PHASES.md). Use a private browser profile for guest Single,
and two real Hive accounts in separate Keychain profiles for shared P2P.

## Start a local environment

Install dependencies and compile WASM as described in the [README](../README.md).

| Environment | Env file | Command |
| --- | --- | --- |
| Guest workshop | `.env` with `VITE_NETWORK_STAGE=local` and `ENABLE_CHAIN_INDEXER=false` | `pnpm run dev:local` |
| Generic testnet or QA Season 0 | `.env.testnet` based on [the template](../.env.testnet.example) | `pnpm run dev:testnet` |
| Alfa rehearsal | `.env.alfa-testnet` based on [the Alfa template](../.env.alfa-testnet.example) | `pnpm run dev:alfa-testnet` |
| Built Alfa | Same Alfa file | `pnpm run build:alfa-testnet`, then `pnpm run start:alfa-testnet` |

The generic testnet template keeps the catalog gated. Use a dedicated
`qa-s0-*` epoch for QA full-catalog access, with its own state file. QA and
Alfa both use local settlement. For isolated rehearsals without Hive indexing,
set `ENABLE_CHAIN_INDEXER=false` and `ENABLE_INDEX_CHECKPOINT_PUBLISHER=false`
in the selected environment. Use a separate state file when running two
profiles locally.

For the shared host follow [Dokploy deployment](./DOKPLOY_DEPLOYMENT.md).
Keep credentials server-side and the P2P signing secret stable across
redeploys. [Environment and key rules](./ENV_SECURITY.md)

## Verify the active release

- Compare `/version.json` build identity and reset epoch with the intended
  image. Compare the browser runtime fingerprint with `runtime.runtimeFingerprint`
  in `/api/health` and `runtimeFingerprint` in `/api/admin/config`. Use the
  runtime evidence in a browser session export. On Alfa expect
  `stage=testnet`, `runtimePhase=alfa-testnet`, `phaseId=local-gameplay-v1`,
  `qaFullCatalogEnabled=false`, `resettable=true`, `economic=false` and
  JSON state evidence.
- Check `/api/admin/p2p/status` for `challengeSigning.source=env` and
  `challengeSigning.ready=true` on a shared host. Check
  `/api/p2p/transport-config` for the active transport plan. The Dokploy
  template defaults to WebSocket relay.
- Check `/api/chain/status` for the indexer cursor, lag and configured state
  path when indexing is enabled. Chain reads live under `/api/chain/*`,
  including player, state, ledger and balance RUNE reads. F1 browser
  settlement stays in IndexedDB. [Indexer contract](./HIVE_INDEXER_CONTRACT.md)

## F1 smoke

1. **Single.** In a clean local profile reveal Starter, create a Warband
   through `/#/warband?mode=single`, and play `/#/game/single` through
   chess, poker, chess and the terminal result. Verify one AI move per turn.
2. **Campaign and daily.** Win `norse-1`. Verify first-clear RUNE settles
   once. Complete and claim a daily quest. Confirm the claim survives
   refresh and a retry adds no credit. Check F1 claims complete without
   opening Keychain.
3. **Shared P2P.** Sign in and finish the Starter ceremony for both accounts.
   From `/#/multiplayer`, prepare valid Warbands and start Quick Match.
   In fresh sessions, record one Posting delegation prompt at `Find` per
   player. `Accept` and the remaining handshake use the delegated session
   proof. A retry may reuse a valid delegation.
4. Play a quiet move each way, an instant capture and a hero capture. Agree
   on the `chess → poker_combat` and `poker_combat → chess` checkpoints,
   then finish with `game_over`. Observe VS readiness, poker decision
   timing and the local result on both browsers. Confirm server and peer
   deck verification completes before play.
5. During a separate match exercise a short same-tab disconnect and reconnect.
   Exercise full reload separately and record the expected session-renewal
   blocker. Save the session diagnostic export with the epoch, match/session
   ids, checkpoints and any rejection code.
6. Confirm local settlement persists without duplicate credit. Check that
   the market, packs and NFTLox mutation surfaces stay gated and that P2P
   emits no Hive `match_anchor`, `match_result`, outbox or IPFS writes.
7. Check the play surface in mobile landscape and the rotate instruction in
   portrait. Review the poker board and confirm that a pending PWA update is
   presented outside active matches.

See [Alfa readiness](./TESTNET_READINESS_FAST_TRACK.md) for the build checks,
evidence record and current findings. The [PvP wire protocol](./PVP_WIRE_PROTOCOL.md)
and [resume contract](./P2P_MATCH_RESUME.md) describe the failure states.

## Closed Beta cutover

Use the [phase migration runbook](./PHASE_MIGRATION_RUNBOOK.md). In Dokploy
set `RAGNAROK_RUNTIME_MODE=testnet` and rebuild with the new public profile.
A Closed Beta build requires public configuration. A production start also
requires the recorded evidence flags. Use an isolated rehearsal to gather
the evidence before the cutover.

1. Select `stage=testnet`, a dedicated `closed-beta-*` epoch and isolated
   JSON projection. Load matching browser and server mirrors, including the
   legacy campaign cutoff if historical replay is authorized.
2. In the isolated environment, confirm `phaseId=hive-testnet-v1` and
   `qaFullCatalogEnabled=false`. Test that Starter verifies, QA-only claims
   from the prior epoch reject, and genesis cards require verified instance
   provenance. Check that F2 replay honors the agreed history boundary.
   Packs, DUAT pack claims and market writes are closed in F2. If approved
   historical pack or market replay is required, set
   `VITE_RAGNAROK_LEGACY_PACK_MARKET_LAST_BLOCK` to its last irreversible block.
   The cutoff is inclusive and only applies to replay. An unset cutoff
   closes that historical range.
3. Record two-account Hive/Keychain and two-browser P2P smoke results. Obtain
   operator approval. Reflect the actual evidence in
   `RAGNAROK_HIVE_KEYCHAIN_SMOKE=passed`, `RAGNAROK_P2P_TWO_BROWSER_SMOKE=passed`
   and `RAGNAROK_CLOSED_BETA_OPERATOR_SIGNOFF=approved`.
4. Run `pnpm run verify:runtime-env --mode testnet --scope runtime` with
   the intended environment. Verify the JSON state and ownership setting,
   signing secret readiness and `runtime.closedBetaCutover.inviteBlocked=false`
   before invites.
5. Confirm that marketplace, packs, NFTLox writes and official ranking remain
   gated. Existing F2 snapshots made before the pack and market replay
   gate have an incompatible fingerprint. Provision a separate state
   path and rebuild from the applicable history.
   [Capability matrix](./PROTOCOL_CAPABILITY_MATRIX.md)
