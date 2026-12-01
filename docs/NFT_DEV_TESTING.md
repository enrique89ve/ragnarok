# Card provenance and NFT testing

## F1 Alfa and QA

Use the [testnet runbook](./TESTNET_RUNBOOK.md) to start the intended profile.
Check the active epoch, account and capability flags before interpreting
a collection. Starter cards use universal entitlement. QA full-catalog
claims are available in QA Season 0. Shared Alfa uses the JSON-backed
projection for eligible instance provenance.

- Complete and repeat the Starter ceremony with the same account. Verify
  the receipt reconciles and Starter remains usable without an NFT id.
- Verify that a Genesis card requires instance evidence and that QA-only
  claims from another epoch reject.
- Check that DUAT eligibility can display while pack claim and opening remain
  gated. Use the normal deck verification flow in two-browser P2P.

[Deck verification tests](../client/src/data/blockchain/deckVerification.test.ts) ·
[Server read model](./HIVE_INDEXER_CONTRACT.md)

## Local debug options

`VITE_DATA_LAYER_MODE` and `VITE_BLOCKCHAIN_PACKAGING` are local development
overrides. Shared launch configuration derives the normal data and packaging
modes from stage. [Feature flags](../client/src/game/config/featureFlags.ts)

## External custody and minting

Use a dedicated, authorized environment when exercising external
collection, pack and mint operations. Check the active phase capability and
operator authority first. F1 and F2 keep NFTLox writes and packs gated. Use
the protocol and ceremony documents for F3 activation.
[Protocol](./RAGNAROK_PROTOCOL_V1.md) · [Genesis procedure](./GENESIS_RUNBOOK.md) ·
[NFTLox integration](./NFTLOX_INTEGRATION_SPEC.md) · [Key placement](./ENV_SECURITY.md)
