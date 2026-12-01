# Dokploy deployment

The repository's Dokploy recipe targets Alfa Testnet F1. It serves the Vite
bundle, Express API, WebSocket control and relay, and the chain indexer worker
from one app instance. [Phase contract](./TESTNET_PHASES.md)

## Configure the app

1. Use [`docker-compose.dokploy.yml`](../docker-compose.dokploy.yml) and
   [`Dockerfile`](../Dockerfile) in a Dokploy Docker Compose app.
2. Route HTTPS and WSS to port `5000` on the same origin. Keep one app
   instance because matchmaking, Hive web sessions, room registry and the
   match referee keep process-local state. Plan shared coordination and
   routing before adding replicas.
3. Set runtime variables from [`.env.alfa-testnet.example`](../.env.alfa-testnet.example)
   in the Environment tab. Set a stable server-only
   `P2P_CHALLENGE_SIGNING_SECRET` of at least 32 characters. Optional operator
   keys and proxy settings are documented in the template and
   [environment rules](./ENV_SECURITY.md).
4. Keep the named volume mounted at `/app/data`. Back it up before changes
   to the namespace or state file. The default index path is
   `data/chain-state.alfa-testnet.json`; server Starter receipts also use
   the data directory. Local player progression is in the browser.

Dokploy Compose defaults to WebSocket relay and disables WebRTC and STUN.
The standalone image has different STUN defaults. Check the running transport
policy before diagnosing connectivity. Trust forwarded headers only with a
known proxy topology. [PvP wire protocol](./PVP_WIRE_PROTOCOL.md)

## Build and runtime configuration

Compose passes the same public profile to the Docker build and the running
container. The Dockerfile builds with `RAGNAROK_RUNTIME_MODE`, which defaults
to `alfa-testnet`. At startup the container validates the environment and
compares the server's resolved profile with the browser's
`/version.json.runtimeProfile` before starting the server or indexer.

Keep the epoch, season, starting block and state file stable on routine
redeploys. Rebuild when changing the public profile. An approved Closed
Beta cutover uses `RAGNAROK_RUNTIME_MODE=testnet`, a canonical
`closed-beta-*` epoch, and an isolated state path. Its smoke and sign-off
flags are runtime-only. [Cutover checklist](./TESTNET_RUNBOOK.md#closed-beta-cutover) ·
[Migration procedure](./PHASE_MIGRATION_RUNBOOK.md)

Docker build args carry public values. The signing secret and Hive private
keys go in runtime secrets. The admin operator key serves the explicitly
authorized Admin Panel multisig flow. NFTLox writes stay gated in F1 and F2.

## Verify the release

- Match `/version.json` and browser fingerprint to the intended source and
  to `/api/health` and `/api/admin/config`. With the stock Git-excluded
  Docker context, set `SOURCE_COMMIT` or provide `GIT_SHA` to Compose when
  the version manifest needs the source SHA.
- Verify `/api/admin/p2p/status` and the indexer status, then run the
  [shared F1 smoke](./TESTNET_RUNBOOK.md#f1-smoke). HTTP 200 from the
  container healthcheck confirms the process responds.
- Configure the proxy to bypass cache for `/`, `/index.html`, `/sw.js`,
  `/version.json` and `/manifest.json`. Fingerprinted `/assets/*` may be
  immutable. The service worker is `/sw.js`.
