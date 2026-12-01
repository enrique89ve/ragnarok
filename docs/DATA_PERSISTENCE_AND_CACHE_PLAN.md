# Persistencia, caché y reconciliación

Esta guía registra las fronteras de persistencia del checkout actual. Las
fases de trabajo de almacenamiento son independientes de F1/F2/F3, que
definen autoridad de juego y economía.
[Perfiles de protocolo](./TESTNET_PHASES.md)

## Datos y recuperación

| Datos | Autoridad y recuperación |
| --- | --- |
| Progreso Alfa, RUNE local, ELO, SeasonScore y CardXP | `replayDB` usa IndexedDB en el namespace del runtime. Las liquidaciones críticas escriben sus eventos y proyecciones con transacciones e idempotencia. La migración de fase conserva evidencia según el runbook y reinicia la economía. |
| Estado de Hive, ownership y rankings derivados | El indexador reconstruye desde operaciones irreversibles. `chainState` conserva snapshots JSON con huella, flush asíncrono, archivo temporal y recuperación explícita. Alfa usa `json-file`. |
| Recibo de Starter | `starterClaimRegistry` conserva un registro por runtime y guarda atómicamente. El cliente reconcilia su estado con el recibo de servidor en red compartida. El derecho a usar cartas Starter se deriva del catálogo. |
| Identidad, preferencias y mazos | `HiveDataLayer` persiste la identidad mínima. Las proyecciones reactivas se hidratan desde replay. Las stores registradas se reinician antes de hidratar otra cuenta. La restauración portable valida esquema y checksum. |
| Catálogo y manifiestos | Los manifiestos de Starter/Genesis, registro de campaña y snapshot DUAT son artefactos versionados. Las pruebas comprueban su correspondencia con las fuentes. `engine.wasm` usa hash de contenido en la URL. |
| Logs, transcripts y snapshots P2P | IndexedDB guarda evidencia local. Los transcripts en caché tienen política de expiración. Los snapshots sirven para recuperación dentro de los límites del contrato P2P. |

[Rutas de IndexedDB](../client/src/data/blockchain/replayDB.ts) ·
[Ciclo de vida IDB](../client/src/lib/storage/idbLifecycle.ts) ·
[Persistencia de servidor](../server/services/chainState.ts) ·
[Reglas HTTP y PWA](./DOKPLOY_DEPLOYMENT.md#verify-the-release)

## Trabajo pendiente

- **Recarga completa P2P.** Mantener el bloqueo durante Alfa. Para habilitar
  la recarga se requiere renovación visible de la clave de sesión y
  reconstrucción verificable desde el último checkpoint acordado y el log
  firmado. [Contrato de reanudación](./P2P_MATCH_RESUME.md)
- **PostgreSQL.** Existe un adaptador de estado. Su activación requiere una
  migración verificada por huella, conteos y hash de proyección, paridad de
  integración con una base real y transacciones para las mutaciones
  económicas. La coordinación de partidas y sesiones requiere su propio
  diseño para varias instancias.
- **Rotación y caché de despliegue.** Usar la misma configuración pública en
  imagen, navegador y servidor. Verificar el manifiesto y el runtime servido.
  El nuevo epoch necesita un espacio de estado aislado.
  [Hallazgos de Alfa](./TESTNET_READINESS_FAST_TRACK.md#hallazgos-de-implementación) ·
  [Procedimiento de migración](./PHASE_MIGRATION_RUNBOOK.md)
