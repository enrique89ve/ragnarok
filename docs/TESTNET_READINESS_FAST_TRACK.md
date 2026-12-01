# Alfa Testnet — preparación de salida

**Objetivo actual:** Alfa Player-Ready en F1 `local-gameplay-v1`. Revisión de
código del 30 de noviembre de 2026 sobre `7c243ca1`. La salida a testers
queda pendiente de evidencia de la versión que se vaya a servir.

[Autoridad por fase](./TESTNET_PHASES.md) ·
[Procedimiento de prueba](./TESTNET_RUNBOOK.md) ·
[Despliegue Alfa](./DOKPLOY_DEPLOYMENT.md)

## Qué está implementado

- Single, campaña y P2P comparten `RagnarokGameCoordinator` y el flujo
  ajedrez → póker → ajedrez → resultado. Los clientes resuelven el juego.
  El servidor facilita la sesión, el transporte, los checkpoints y los plazos.
- Single no paga economía de partida. Las primeras victorias elegibles de
  campaña y las misiones diarias acreditan RUNE local. El piloto Eitr de
  `norse-9` queda fuera del gate. P2P liquida RUNE, ELO, SeasonScore y
  XP/nivel de instancias elegibles mediante replay local e IndexedDB.
- Starter registra un recibo de servidor ligado a la identidad Hive en Alfa.
  Find obtiene o reutiliza la delegación Posting. Accept y el handshake
  usan la clave efímera. DUAT muestra elegibilidad; el claim de packs,
  el mercado, NFTLox writes y el ranking oficial quedan cerrados.
- El lobby War Table ofrece Quick Match y retos a contactos desde el panel
  flotante de Warband. El smoke usa Quick Match con dos perfiles compartidos.
  Si se usa el reto directo como camino adicional, registrar su propia evidencia.
- La reconexión breve en la misma pestaña conserva la sesión. La recarga
  completa termina en el bloqueo explícito de renovación de clave. La PWA
  presenta actualizaciones fuera de partidas activas.
  [Reanudación P2P](./P2P_MATCH_RESUME.md)
- Las capturas tienen una pausa visual antes del handoff. El banner de
  victoria o derrota difiere la siguiente acción de la IA local.
  [Presentación](./PRESENTATION_ORCHESTRATION.md)

## Evidencia de salida

| Gate | Evidencia requerida |
| --- | --- |
| Código del release | `pnpm run check`, `pnpm run lint`, `pnpm run lint:css`, `pnpm run test` y `pnpm run build:alfa-testnet`. |
| Identidad de la versión | Versión servida y reset epoch en `/version.json`. Huella de navegador y servidor, estado del indexador, firma P2P y política de transporte según el runbook. |
| Single | Una partida limpia desde Warband, con la transición a póker, regreso a ajedrez y resultado. |
| Campaña y daily | Una victoria jugada en `norse-1`, commit local, reintento idempotente y un claim daily persistido. |
| P2P compartido | Dos cuentas Hive en dos perfiles reales con Keychain. Find, Accept, autorización y ready bilateral; verificación de mazos, capturas, checkpoints, juego terminado y export de diagnóstico. Probar reconexión en la misma pestaña y el bloqueo esperado al recargar por separado. |
| Visual y PWA | Verificar el tablero en 1366×768, 1920×1080, ultrawide y teléfono en landscape. Revisar riesgos/HP, estados de acción, espera bilateral y retorno a ajedrez. Confirmar que el temporizador de respaldo de showdown no dispara en el camino feliz y que la PWA espera a que termine la partida. |

El tracer automatizado P2P cubre dos sesiones aisladas, autorización de
mazos, checkpoints, reintentos, transcript y liquidación F1. Las pruebas de
servidor cubren sockets y límites del contrato. La evidencia de navegador
con Keychain, del proxy externo, de la victoria jugada y del host queda por
registrar para esta revisión.
[Tracer F1](../client/src/game/p2p/p2pMultiProfileF1.integration.test.ts) ·
[Validación de tickets](./P2P_TICKET_SECURITY_VALIDATION.md) ·
[Contrato visual](./POKER_ARENA_UI.md)

### Verificación local del checkout

- `pnpm run check`, `pnpm run lint:css` y `pnpm run audit:determinism`
  pasaron.
- La suite pasó con cuatro workers y un timeout de 30 s. Pasaron
  2.601 pruebas en 373 archivos. Las pruebas incluyen los cortes históricos
  y el guard que compara la huella con el bundle empaquetado.
- Las imágenes Docker de Alfa y F2 arrancaron en contenedores aislados.
  `/version.json` coincidió con `/api/health` y la firma P2P estuvo lista.
  Ambos perfiles rechazaron el bundle anterior antes de abrir el puerto.
- `pnpm run lint` terminó con cero errores. El coordinador usa `isDevBuild()`
  y el adaptador WASM usa el tipo de opciones de `fetch`.

## Correcciones de Dokploy y P2P

- Compose usa un perfil público común para build y runtime. El servidor
  compara la huella, el modo y los valores públicos de autoridad de la
  versión compilada antes de arrancar.
- El Dockerfile acepta el carril F2 mediante el modo `testnet`. El
  verificador valida fecha y bloque configurados, exige epochs canónicos
  en Alfa/F2 y comprueba las evidencias de invitación F2 al arrancar.
- F2 rechaza anclas y resultados Hive por `officialRanking` antes de aplicar
  liquidación. El cliente omite el empaquetado externo de resultados de
  juego en F2. La liquidación local de F1 sigue activa.

- F2 aplica las capacidades de packs y mercado al replay. El corte de
  historial requiere configuración explícita. F3 usa la tabla ranked de
  mainnet a partir del bloque de activación acordado.
  [Cortes y reconstrucción](./PHASE_MIGRATION_RUNBOOK.md)

[Dokploy](./DOKPLOY_DEPLOYMENT.md) · [Matriz](./PROTOCOL_CAPABILITY_MATRIX.md)

## Hallazgos de implementación

| Prioridad | Hallazgo y trabajo verificable |
| --- | --- |
| P1 · Alta confianza | **La renovación de sesión sigue desactivada en el cliente.** La admisión de hard reload recibe `renewalAvailable: false` directamente. Mantener el bloqueo esperado en Alfa. Para habilitarlo, la ceremonia visible, el replay firmado y el checkpoint deben verificarse juntos. [Hook de reanudación](../client/src/game/p2p/useP2PMatchResume.ts#L36) |
| P2 · Alta confianza estática | **El ritmo de captura condiciona el avance local.** El coordinador lee `pendingAttackAnimation` para abrir el handoff y espera también el banner para habilitar IA. La captura ya se aplica en el reducer y el marcador tiene un respaldo de 4,5 s. Validar cancelación y movimiento reducido con el coordinador montado. [Coordinador](../client/src/game/coordinator/RagnarokGameCoordinator.tsx#L990) · [Backup](../client/src/game/stores/combat/chessAnimationSlice.ts#L31) |
| P2 · Alta confianza | **La etiqueta de ownership no acredita custodia.** La evidencia del servidor lee `RAGNAROK_NFT_OWNERSHIP_SOURCE` y usa `nftlox` por defecto fuera de local/Alfa. El verificador exige `json` para F2. Verificar la procedencia de una instancia en el smoke de mazos y mantener el valor explícito en el despliegue. [Evidencia de estado](../server/services/runtimeStateEvidence.ts#L30) · [Verificador F2](../scripts/verifyRuntimeEnv.mjs#L142) |

La persistencia JSON y el estado P2P residente en memoria son decisiones
operativas de la Alfa de una instancia. Los reinicios pueden interrumpir
partidas activas. El adaptador PostgreSQL no comparte por sí solo sesiones,
colas, salas o plazos. [Persistencia y reconciliación](./DATA_PERSISTENCE_AND_CACHE_PLAN.md)

## Después de Alfa

1. Preparar un entorno F2 aislado y verificar el build, el replay, las
   capacidades cerradas y la aprobación del operador.
   [Corte F2](./TESTNET_RUNBOOK.md#closed-beta-cutover)
2. Resolver por separado replay verificable de campaña y activación ranked
   con resultado del ganador, prueba terminal y replay. [Campaña](./CAMPAIGN_ECONOMIC_INTEGRITY.md) ·
   [Ranked](./adr/0008-winner-posted-match-result.md)
3. Validar el entorno F3 y los flujos de mercado, packs, NFTLox y economía
   canónica antes de activarlos. [Matriz](./PROTOCOL_CAPABILITY_MATRIX.md)
