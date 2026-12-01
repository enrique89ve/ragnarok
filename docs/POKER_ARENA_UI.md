# Poker Arena UI — Canon

Single source of truth for the poker combat arena UI structure, components, state flow, and visual layers. When code diverges from this doc, code wins — but the divergence should be reconciled here in the same PR.

Scope: only the poker arena (`RagnarokCombatArena`). Chess board (`ChessPhase`) is a sibling FSM phase, not part of this canon.

---

## 0. Responsive board contract

The poker arena is a **fixed-ratio game board**, not a responsive document layout.

| Concern | Canon |
|---|---|
| Base canvas | `1920×1080` virtual board, `16:9` |
| Runtime scaler | `GameViewport.tsx` computes `scale = min(windowWidth / 1920, windowHeight / 1080)` |
| Mobile target | Landscape. Portrait is not a poker layout target; do not reflow zones into a vertical board. |
| Large screens | Preserve `16:9`; wrapper art fills letterbox/pillarbox space. Do not stretch the board. |
| Ultra-large option | `POKER_VIEWPORT_SAFE_AREA.maxScale` (1.08) caps wall-sized displays. Wrapper art fills leftover letterbox/pillarbox/windowbox. No second CSS layout. |

Presentation sizes locked in `GAME_VIEWPORT_PRESENTATION_CASES`: 844×390 landscape, 1366×768, 1920×1080, 2560×1440, 2560×1080 ultrawide, 3440×1440 ultrawide, 3840×2160.
| Coordinate system | All gameplay positions are authored inside the 1920×1080 board. Use board tokens/areas, not `vw`/`vh`, for pieces. |

**Grammar**:

```
real viewport
└── .game-viewport-wrapper        fixed inset-0, owns full-window background
    └── .game-viewport            absolute 1920×1080, JS translate + scale
        └── .ragnarok-combat-arena relative, overflow hidden
            ├── canvas layers      absolute inset-0
            └── .arena-content     absolute inset-0, grid-based board
```

**Editing rule**: moving a poker element should usually mean changing one token, grid area, or zone component. If moving a hero requires touching VFX, HUD, and card CSS at the same time, the layer contract has been broken.

---

## 1. Layered architecture (canonical contract)

Every visual element in the arena belongs to exactly **one** logical layer. Background, VFX, and modal have dedicated wrapper nodes today; game and HUD elements are still partly direct children / `data-zone` panels, but they must obey the same z-index ranges. Nothing escapes the 1920×1080 canvas.

```
.game-viewport-wrapper (real viewport; fixed, overflow hidden)
└── .game-viewport (1920×1080, transform: scale by GameViewport.tsx)
    └── .ragnarok-combat-arena (position: relative; overflow: hidden)
    │
    ├── .layer-background      z: 0–99      pointer-events: none
    │   └── art, ambient dust, torch glow, realm bg, board border
    │
    ├── .arena-content          z: 100–399   pointer-events: auto (game layer)
    │   └── zones (opp, opp-field, board, player-field, player),
    │       cards, heroes, mana bars, hole cards
    │
    ├── #arena-layer-vfx        z: 400–699   pointer-events: none
    │   ↑ portal/mount target for cinematic effects:
    │     PhaseBanner, PokerDramaVFX, FirstStrikeAnimation,
    │     screen flashes, vignettes, damage indicators
    │
    ├── HUD elements            z: 700–899   pointer-events: auto (opt-in)
    │   └── GameHUD ribbon, hourglass, BattleIntel, BettingPanel,
    │       hand-strength indicator, CombatFeedbackStack (LoR-style chips)
    │
    └── #arena-layer-modal      z: 900+      pointer-events: auto (blockers)
        ↑ portal/mount target for full-screen modals:
          MulliganScreen, ShowdownCelebration, GameOverScreen, GearPanel
```

### Hard rules

1. **No `position: fixed` in gameplay code.** Use `position: absolute` inside the appropriate layer. `fixed` escapes the canvas scale. **Exception:** opening-hand mulligan (`MulliganShellContext` viewport owner) portals to `[data-vfx-layer="game-viewport-wrapper"]` with a `fixed inset-0` LoL-style shell — full physical viewport, not the 1920 canvas.
2. **No `document.body` mounts.** All portals + imperative DOM creation target `#arena-layer-vfx`, `#arena-layer-modal`, or (opening mulligan only) `game-viewport-wrapper`.
3. **Z-index inside the reserved range.** A VFX overlay never uses `z: 800` (HUD range).
4. **`pointer-events: none` by default** on VFX + modal containers — children opt-in. Prevents accidental click-blocking.
5. **GSAP shakes target `.game-viewport-wrapper`** (no transform). Targeting `.game-viewport` overwrites the responsive scale and breaks the canvas.
6. **Width / height in %** of the layer (which is canvas-sized). Pixel sizes only for tiny visual primitives (borders, small badges).
7. **No `vw`/`vh` inside gameplay zones.** The viewport is already normalized by `GameViewport`.
8. **Mobile landscape is a scaled board.** Do not add vertical mobile variants for poker combat.
9. **VFX selectors are data contracts.** Imperative VFX code resolves targets
   through `client/src/game/combat/arenaVfxTargets.ts` and `data-vfx-target`
   / `data-hero-role` attributes. CSS class names are styling hooks, not VFX
   API.

### Mount targets (canonical)

| Effect / component | Mount target | Why |
|---|---|---|
| `PokerDramaVFX` container | `#arena-layer-vfx` | Imperative GSAP/DOM injection — needs bounded layer |
| `PhaseBanner` (portal) | `#arena-layer-vfx` | Transitions between phases, fades in centered |
| `MulliganScreen` (portal) | `#arena-layer-modal` | Blocks input until mulligan committed (in-hand / P2P). |
| `MulliganScreen` (opening hand) | `game-viewport-wrapper` | Fullscreen fixed shell; backdrop + iris on viewport plate (`GameViewport`). |
| `ShowdownCelebration` (portal) | `#arena-layer-modal` | Blocks input during resolution |
| `GameOverScreen` (portal) | `#arena-layer-modal` | Terminal modal. Mounts only when `gamePhase === 'game_over'`. |
| `CombatFeedbackStack` | `feedbackStack` HUD zone above community cards | Spell/status chips. Waits while PhaseBanner or ActionAnnouncement occupies cinema. Game log always records the same event. |
| `BettingPanel` | `[data-zone="betting-panel"]` in HUD z-range | Actions show **Bet**, **Raise**, **Call**, **Check** and **Fold** with applicable HP. The maximum preset reads **All in** when it commits the full HP stack and **Max** when Stamina limits it. Disabled buttons explain why in `title`. |
| `BattlefieldHero` | Player and opponent portrait slots | A gold outline marks the hero with the active decision. The meter shows hero HP, while the stakes display shows reserved HP. |
| `GameHUD` | `[data-vfx-target="risk-display"]` on stakes chip | Only turn/phase/stakes rail |
| Particle bursts (Pixi) | `#arena-layer-vfx` | Canvas-bounded particles. `PixiParticleCanvas` mounts only while animations are on, reduced motion is off, and the phase is not `game_over`. |

### Opening hand: local vs P2P

Authoritative split lives in `client/src/game/combat/openingHandPresentationPolicy.ts`. **Gameplay authority** (mulligan commands, poker phase, first strike, turn clock) is identical; **presentation** diverges so LoL polish does not delay P2P mounts.

| Concern | Local / single / AI | P2P / ranked (`opponent.kind === 'peer'`) |
|---|---|---|
| Arena chunk prefetch | Deferred until opening gate clears (VS + combat trigger use `prefetchPokerCombatChunkDeferred`) | Immediate (`prefetchPokerCombatChunk`) on VS and combat trigger |
| `PokerCombatPhase` shell | `OpeningHandMulliganHost` until gate off + exit iris settled + arena chunk ready, then lazy `RagnarokCombatArena` | Lazy `RagnarokCombatArena` from first `poker_combat` frame (no host / no iris handoff) |
| Mulligan deal motion | `snapEntrance` (`MULLIGAN_OPENING_SNAP`) when opening gate active | Standard `MULLIGAN_LOL` timing — no snap |
| Fullscreen backdrop | One stack in `openingHandBackdrop.css` + classes from `openingHandBackdropArt.ts` (`opening-hand-backdrop-layer`, `--vs`, `--chamber`). Apply on **VS**, mulligan hosts, and opening `GameViewport` plate/letterbox — never duplicate `background-image` elsewhere. Coordinator root stays obsidian (`data-scene`). When the seeded board surface is `aurora-ruin`, `--poker-board-surface-image` uses the same WebP as opening hand (`beginPokerBoardSurfaceSession` at VS complete). Chess mission realm lives on **`ChessPhase` `.chess-phase-scene`** only. | Same contract |
| `deferPokerPresentationShell` | Hides heavy board layers while opening gate active (host or arena) | Same gate flag; arena stays mounted for wire + timers |

**Editing rule:** any new opening-hand animation, defer, or portal that delays mounting `RagnarokCombatArena` must go through the policy helpers. Default for P2P is **do not defer mount**. See `docs/QA_OPENING_HAND_P2P.md` for the manual regression checklist.

### Feedback lanes (log + overlay)

Gameplay events write `gameLogStore` always (practice, campaign, P2P). Overlay is a separate lane so announcements never stack on the same pixel:

| Lane | Occupant | Rule |
|---|---|---|
| Cinema | `PhaseBanner`, winner hand-rank slam, Ragnarok/streak slam | One **center title** at a time (`cinemaLanePolicy.ts`). Phase VFX shake does not cut the banner short; stack waits until the title holder releases. |
| Stack | `CombatFeedbackStack` chips | One chip at a time above the flop; extras queue with `FEEDBACK_CASCADE_GAP_MS` (1.5s) between appearances. Reading dwell = enter 200ms + min 3s read + exit 160ms. |
| Floater | `HeroBattlePopup`, `DamageIndicator`, showdown HP hit | On the actor, not the center. |
| Zone | hole/community/hero motion | Lives on the card or hero that changed. |
| Log | `GameLog` dock | Persistent. If the flash is missed, the dock still has it. |

Mapping: `client/src/game/combat/vfx/pokerEventFx.ts`. `showStatus` / `NOTIFICATION` enqueue the stack, not Sonner. Sonner stays out of the poker canvas. `ActionAnnouncement` queues on the same 1.5s cascade and yields while stack/cinema presentation is busy.

### Clock / FX isolation

The poker decision clock is a gameplay contract, not a visual timeline:

- `turnDeadlineAtMs` is the source of truth; the browser interval only projects
  remaining seconds and submits the timeout action after the deadline.
- Betting, spell, card-reveal, and showdown VFX are emitted after gameplay
  commits and remain fire-and-forget. `GameEffectCoordinator` may schedule or
  cancel presentation work, but it never owns phase, turn, countdown, or action
  eligibility.
- Cinema occupancy only queues feedback-stack chips. It must never disable the
  betting controls, pause the clock, or wait for an animation `onComplete` to
  advance gameplay.
- Timer callbacks are kept outside the interval lifecycle so a render or FX
  update cannot recreate the timer loop. If the main thread is delayed, the
  next tick derives the elapsed time from the absolute deadline.

### VFX target contract

`arenaVfxTargets.ts` is the central selector registry for arena VFX. Components
that need to be animated expose a stable attribute, for example:

- `data-vfx-target="community-slot"` for each board card slot.
- `data-vfx-slot-index="0"` through `data-vfx-slot-index="4"` for ordered
  board cards.
- `data-vfx-target="risk-display"` for the HUD stakes chip (numeric feedback only).
- `data-vfx-target="stake-sink"` on the hourglass timer — travel target for Bet/Raise particles.
- `data-vfx-layer="game-viewport"` and
  `data-vfx-layer="game-viewport-wrapper"` for viewport-level effects.

Imperative animation modules may query these attributes through the helper
functions. They should not fall back to `.community-slot`, `.risk-display`,
`.pot-display`, `.game-viewport`, or broad `[class*="..."]` selectors.

### Intentional motion grammar (LoR-style)

Poker arena VFX must answer **who changed** and **who received** the effect.
Three motion kinds cover all betting, wager, and spell beats:

| Motion | Meaning | Typical anchors | Must not imitate |
|---|---|---|---|
| `stake-to-pot` | HP committed to the pot (Bet/Raise) | caster hero → `stake-sink` (hourglass); HUD `risk-display` only micro-pulse | damage to opponent, screen vignette |
| `travel-impact` | Hostile or cross-actor effect | wager card → defender hero; spell → target hero | anonymous center burst |
| `local-pulse` | Buff or passive on the owning card | same wager minion frame | fullscreen flash |

**Data contract** (`client/src/game/combat/vfx/events.ts`):

- `emitWagerActivatedFromMinion` attaches `source` (wager `card-body`) and
  `target` from `resolveWagerActivatedTarget`.
- `emitBettingAction` may include `hpCommitment` for stack copy; VFX motion
  stays `stake-to-pot` regardless of amount. The same event drives a **stake**
  damage floater (`variant: 'stake'`, gold typography) on the committing hero —
  no shake, distinct from combat damage.
- `emitSpellCast` should carry `source`/`sourceInstanceId` when cast from a
  known card frame.

**Resolver / renderer**:

- `client/src/game/combat/animations/pokerVfxCatalog.ts` — motion + palette +
  arena points (`resolveArenaEffectPoint`).
- `client/src/game/combat/animations/pokerVfxMotion.ts` — Pixi/GSAP execution.
- Card frame glow (`.is-activating` / `.is-casting`) stamps **only** the
  `sourceInstanceId` minion when provided, not every wager on the row.

Minion combat (chess phase) keeps the separate directional `combatImpact`
pipeline; do not route battlefield attacks through poker stake motion.

### Anti-patterns historically encountered

- **`#poker-drama-vfx-layer` mounted on document.body with `position: fixed; inset: 0`**: caused every "screen flash" / "slash" effect to span the entire viewport, painting through letterbox bars. *Fix*: mount in `#arena-layer-vfx`.
- **GSAP `gsap.to('.game-viewport', { x, y })`**: overwrote the inline `transform: translate(...) scale(...)` set by GameViewport.tsx for responsive scaling — first shake stripped the scale, canvas displaced permanently. *Fix*: shake `.game-viewport-wrapper` instead.
- **`body { overflow: visible; width: 100vw }`**: with `100vw` including the scrollbar gutter on Windows/Chromium, any momentary horizontal overflow triggered a document scrollbar and shifted the whole body by ~15 px. *Fix*: `overflow-x: hidden; width: 100%`.
- **`playPhaseDramaVFX` injecting `width: 100%; background: red-gradient` slash into fixed-inset container**: drew a 1920+ px red line across the entire screen on every PRE_FLOP. *Fix*: removed the slash injection; if dramatic line is wanted in the future, mount it inside `.zone-board` and constrain to board dimensions.

### 1.1 Runtime state symbols

The battlefield is the visual consumer of resolved `CardInstance` facts. It
does not infer gameplay from CSS, emoji, animation, or legacy adapter fields.
`runtimeStateContract.ts` defines the shared state ids and descriptions used by
the battlefield and `BattlefieldCardInspector`; `BattlefieldStateMark.tsx`
renders their accessible SVG markers.

| State | Canonical runtime fact | Board representation |
|---|---|---|
| Summoning sickness | `isSummoningSick`, excluding `charge` and `rush` | Distinct hourglass SVG marker; visible on either battlefield side |
| Exhausted | `canAttack === false` after `attacksPerformed > 0`, excluding other blockers | Crossed-blade SVG marker on the active player side |
| Dormant | `isDormant` + `dormantTurnsLeft` | Dedicated Dormant SVG, readable turn counter, and decorative `z` marks; the marks never carry rules |
| Submerged | `isSubmerged` + `submergeTurnsLeft` | Submerge SVG and surface counter overlay |
| Coiled | `coiledBy` | Coil SVG badge; `isCoiled` is not a runtime field |
| Einherjar | `einherjarGeneration` plus the `einherjar` keyword | Einherjar SVG and remaining-return counter; `einpieces` is not a runtime field |
| Status effects | canonical flags in `CardInstance` | Eight status badges from the same runtime state definitions |
| Evolution ready | `petEvolutionMet` | Evolution-ready SVG marker |
| Wager / Flying | authored `CardData` keywords/effects | Keyword SVG icons, not guessed status flags |

All markers expose an English semantic label through the component contract.
The label and counter remain readable when motion is reduced, and no marker is
allowed to change gameplay lifetime or eligibility.

---

## 2. Component dependency tree

```
RagnarokGameCoordinator (FSM root)
└── PokerCombatPhase (lazy, mounts when flowState.tag === 'poker_combat')
    └── RagnarokCombatArena (1516 LOC — god component, target for split)
        └── GameViewport (1920×1080 virtual canvas + JS scale)
            └── .ragnarok-combat-arena (relative, overflow hidden, full canvas)
                ├── HUD layer (absolute siblings)
                │   ├── GameHUD              (only turn/phase/initiative/stakes/to-call rail)
                │   ├── hourglass-timer      (top-center countdown)
                │   ├── HandStrengthIndicator (player's current best hand)
                │   ├── opponent-thinking-indicator
                │   ├── battle-intel toggle + panel
                │   ├── realm-indicator
                │   └── (board-ambient-dust, board-torch-glow, board-border-ornament)
                │
                ├── .arena-content (absolute inset-0, game layer)
                │   └── UnifiedCombatArena (CSS grid — zones live here)
                │       ├── .zone-opp          (opp hero + hole cards + hand-count)
                │       ├── .zone-opp-field    (opp minions)
                │       ├── .zone-board        (community cards)
                │       ├── .zone-player-field (player minions)
                │       └── .zone-player       (player hero + hand fan)
                │
                └── Overlay layer (absolute siblings, animation/modal)
                    ├── PhaseBanner               (FIRST BLOOD / FAITH / etc. slash)
                     ├── GameHUD                  (turn/phase/stakes rail)
                    ├── ActionAnnouncement        (action text reveal)
                    ├── FirstStrikeAnimation
                    ├── HeroDeathAnimation
                    ├── ShowdownCelebration
                    ├── BossPhaseFlash
                    ├── BossQuipBubble
                    ├── KingPassivePopup
                    ├── ElementBuffPopup
                    ├── ElementMatchupBanner
                    ├── DamageIndicator (×n floating)
                    ├── HeroBattlePopup (×n)
                    ├── realm-announcement
                    ├── TargetingPrompt           (spell targeting)
                    ├── HeroPowerPrompt           (hero power targeting)
                    ├── MulliganScreen            (modal)
                    ├── HeroGearPanel             (artifact/armor modal)
                    ├── GameOverScreen            (post-combat)
                    ├── TargetingOverlay          (SVG line)
                    ├── CardBurnOverlay
                    ├── AIAttackAnimationProcessor
                    ├── AnimationOverlay
                    └── PixiParticleCanvas        (realm particles; not mounted when motion is off or the duel is over)
```

**Historical cleanup completed:**
- `ArenaPokerHand.tsx`, `HeroBridge.tsx`, and `WagerEffectsHUD.tsx` were verified at zero production usages and are no longer present.
- Do not restore these files as alternate poker render paths; `RagnarokCombatArena` and its current zone components own the surface.

**Verify before delete:**
- `PotDisplay.tsx` — 1 usage (check it's not the only caller already dead)
- `PokerCombatAnimation.tsx` — 1 usage

---

## 3. Target DOM zone layout

Canvas `1920×1080`. Board-level placement is absolute, authored in `client/src/game/poker/layout/pokerViewportLayout.ts` and applied as CSS vars on `.ragnarok-combat-arena`. `poker/styles/canvas.css` consumes those vars. Tailwind may describe local flex alignment inside a zone.

```
┌─────────────────────────────────────────── 1920×1080 ──┐
│  ┌── HUD layer (absolute) ──────────────────────────┐  │
│  │ [TURN N · PHASE X · INITIATIVE · STAKES · POT]   │  │ ← GameHUD
│  └──────────────────────────────────────────────────┘  │
│                                                         │
│  ┌── .arena-content absolute inset-0 ────────────────┐  │
│  │  .unified-combat-arena  position:relative         │  │
│  │                                                   │  │
│  │     [OPP HERO] [opp hole/hand] [spell tray]       │  │
│  │     [community 0→5]   [opponent minions]          │  │
│  │                    [player minions]               │  │
│  │     [PLAYER HERO] [hand fan] [bet / turn]         │  │
│  └───────────────────────────────────────────────────┘  │
│                                                         │
│  ┌── Overlay layer (absolute, inset-0, pointer-     │  │
│  │   events-none with opt-in children) ──────────┐  │  │
│  │  PhaseBanner, modals, VFX, prompts             │  │  │
│  └────────────────────────────────────────────────┘  │  │
└─────────────────────────────────────────────────────────┘
```

**Board tracks** live in `POKER_VIEWPORT_LAYOUT.zones`. CSS reads `--poker-zone-<id>-x|y|w|h|rot`.

**Zone vocabulary**:

| Zone component | DOM class | Layout zone id | Contains |
|---|---|---|---|
| `OpponentZone` | `.zone-opp` | `opponentHero`, `opponentHand`, `opponentHeroCards` | opponent hero, boss pips, hole cards, opponent hand count |
| `MinionField role="opp"` | `.zone-opp-field` | `opponentBattlefieldCards` | opponent battlefield cards |
| `BoardZone` | `.zone-board` | `communityCards` | poker community cards / placeholders |
| `MinionField role="player"` | `.zone-player-field` | `playerBattlefieldCards` | player battlefield cards |
| `PlayerZone` | `.zone-player` | `playerHero`, `playerHand`, `playerHeroCards` | player hero, hero resources, hole cards, hand fan |

**Editable layout tokens** are in `client/src/game/poker/layout/pokerViewportLayout.ts`:

| Move this | Prefer editing |
|---|---|
| Any board/HUD zone box | `POKER_VIEWPORT_LAYOUT.zones.<id>` |
| Safe area / max scale | `POKER_VIEWPORT_LAYOUT.safeArea` |
| Community card chrome size | `combat/styles/community-cards.css` |
| Hero resource docks | `--hero-resource-dock-*` in `poker/styles/canvas.css` |

**Anchors:**
- Board-level movement: change the TS zone, not CSS fallbacks.
- In-zone alignment: Tailwind or small component classes (`flex`, `items-*`, `gap-*`).
- VFX/HUD/modal: absolute layer siblings, never a second coordinate table.
- Do not put primary gameplay zones in `position: fixed`; they must remain inside the scaled canvas.

---

## 4. State / data flow

```
useGameStore (top-level game state)
       │
       ▼
usePokerCombatAdapter (client/src/game/hooks/usePokerCombatAdapter.ts)
       │  ← adapter: projects gameState slice into poker-only shape
       ▼
useUnifiedCombatStore (composite Zustand store)
   ├── sharedCombatSlice    — turn manager, HP, common
   ├── pokerCombatSlice     — phases, betting, pot, hole/community cards
   ├── pokerSpellSlice      — poker spells (timing buckets)
   ├── chessCombatSlice     — chess (UNUSED in poker arena, shared module)
   ├── chessAnimationSlice  — chess anim (UNUSED in poker arena)
   ├── minionBattleSlice    — minion-vs-minion resolution
   └── kingAbilitySlice     — king passive
       │
       ▼
useRagnarokCombatController (1175 LOC orchestrator hook)
       │  ← derives view models, callbacks, selectors
       │  ← composes: usePokerPhases, usePokerAI, usePokerDrama,
       │              useTurnOrchestrator, useDamageAnimations,
       │              useElementalBuff, useBossPhases, useRealmAnnouncement,
       │              useCombatEvents, useCombatTimer, useHeroHealthEffects
       ▼
RagnarokCombatArena render
       │
       ▼
Inner UnifiedCombatArena render (zones)
```

**Adapter contract**: `usePokerCombatAdapter` is the trust boundary between game-level state and combat-only state. Adapter file is the only place gameStore is read in combat tree.

**State touchpoints from outside combat:**
- `useCampaignStore` (boss data, music)
- `useSettingsStore` (showDamageNumbers, audio settings)
- `useKingPassiveEventStore` (king popup queue)
- `useAudio` (combat music)

---

## 5. Phase lifecycle

```
FIRST_STRIKE (15 dmg instant, no betting)
       │
       ▼
MULLIGAN     (replace hole cards — modal overlay, blocks board)
       │
       ▼
PRE_FLOP     (First Blood — opening wager round)         ──┐
       │                                                    │
       ▼                                                    │
FAITH        (Flop — reveal 3 community cards) + wager     │ each
       │                                                    │ phase
       ▼                                                    │ swaps
FORESIGHT    (Turn — reveal 1 more) + wager                │ initiative
       │                                                    │ between
       ▼                                                    │ players
DESTINY      (River — reveal final) + wager                │
       │                                                    │
       ▼                                                  ──┘
RESOLUTION   (Showdown — compare hands, apply pot to HP)
       │
       ▼
GAME_OVER (handled by FSM, not arena)
```

**Phase machine**: `client/src/game/combat/modules/PhaseManager.ts` (pure TS, no React).

**Betting rounds**: `BETTING_ROUND_MAP` in PhaseManager maps each phase → `preflop|flop|turn|river|null`.

**Community card reveal counts**: FAITH=3, FORESIGHT=1, DESTINY=1 (total 5).

**Phase-driven UI transitions:**
| Phase change | Components that react |
|---|---|
| any → next | `PhaseBanner` (slam-in 2s), `usePokerPhases` advance |
| → FAITH/FORESIGHT/DESTINY | community card reveal animation via `PlayingCard` |
| → RESOLUTION | `ShowdownCelebration` mount, HP delta animations, `HeroDeathAnimation` if KO |
| MULLIGAN start | `MulliganScreen` modal, `.mulligan-notice` (DEPRECATE — push layout) |

---

## 6. Module layer (pure TS, no React)

| Module | Responsibility | LOC |
|---|---|---|
| `PhaseManager.ts` | phase order, betting round map, community card counts | 125 |
| `BettingEngine.ts` | blinds, bet legality, action validation | 180 |
| `HandEvaluator.ts` | 5-card hand ranking (Hawthorn algorithm) | ? |
| `SidePotManager.ts` | split-pot computation for all-in scenarios | ? |
| `SmartAI.ts` | AI decision tree (fold/check/call/bet/raise) | ? |

These are dependency-free and unit-testable. Keep them in `combat/modules/`. No UI knowledge.

---

## 7. CSS architecture

The live selectors and imports are under
[`client/src/game/combat/`](../client/src/game/combat/). Use this contract
and the component source for layout and phase checks.


**Current**: `poker/styles/poker.css` is the only arena CSS entry. Geometry is authored in `pokerViewportLayout.ts`. Visual leaves live under `combat/styles/`.

**Cascade order** (per `poker/styles/poker.css`):
1. **Base** — `tokens.css`, `canvas.css` (consumes layout vars), then `poker-core.css` (`reset.css`, `zones.css`)
2. **Visual** — `norse-atmosphere.css`, `realm-boards.css`
3. **HUD** — `game-hud.css`, `pot-display.css`, `betting-controls.css`, `timer.css`, `hand-strength.css`
4. **Cards** — `card-frame.css`, `face-down.css`, `hole-cards.css`, `community-cards.css`, `battlefield.css`
5. **VFX** — `glow-effects.css`, `elemental-glows.css`, `card-highlight.css`, `targeting-prompts.css`, `spell-screen-effects.css`
6. **Overlays** — `poker-drama.css`, `turn-banner.css`, `element-matchup-banner.css`, `hero-reactions.css`, `hero-death.css`, `game-over.css`
7. **Utility** — `combat-animations.css`, `cursors.css`, `ragnarok-art-ui.css`, `responsive.css`

**Rule of thumb (CSS vs Tailwind):**
- **Tailwind in JSX** = local structure and component syntax (`section`, `footer`, `flex`, `items-*`, `gap-*`, `pointer-events-*`, simple transforms).
- **`pokerViewportLayout.ts`** = board-level geometry: zone boxes, rail tokens, and the editable positions of heroes/cards/panels.
- **Other CSS files** = visual identity: colors, borders, shadows, animation keyframes, card art, typography, and state effects.
- No overlap. If Tailwind and CSS both own the same board-level property, prefer a named zone in `pokerViewportLayout.ts`.

**Tailwind-as-base pattern**:

```tsx
<section className="zone-board" aria-label="Community cards">
  <div className="unified-community community-cards-section zone-community">
    ...
  </div>
</section>
```

The JSX names the semantic zone and small local alignment. `pokerViewportLayout.ts` decides where `.zone-board` lives on the board.

**Known conflicts (already deduped in PR1):**
- `.unified-hand-section { flex: 1 }` → removed (Tailwind centers via parent justify)
- `.phase-banner` × 2 (norse-atmosphere + poker-drama) → kept poker-drama

**Known conflicts (PENDING dedupe):**
- `.poker-hero-container` CSS sets `flex/flex-col/items-center/gap-2`, JSX repeats same Tailwind
- `.opponent-hero-container` same dup
- `.poker-hand-container` CSS has `transform: translateY(-50px)` magic offset
- `.betting-controls-bar` CSS has `margin-left: 240px` magic offset (verify still rendered)
- `.unified-hero-section` CSS has `transform: translateY(10px)` magic
- `.unified-hand-section` CSS has `transform: translateY(10px)` magic

---

## 8. Migration plan (incremental, low-risk)

### Phase A — Cleanup uncommitted state
1. Commit current PR1 fixes
2. Audit uncommitted files (`git status`): keep, fold, or revert per file
3. Verify `pnpm run check` + `lint:css` clean

### Phase B — Stabilize the board grammar
1. Keep `GameViewport` as the only responsive scaler.
2. Keep `.arena-content` absolute and `.unified-combat-arena` as the game-layer host.
3. Move every cross-zone coordinate in `pokerViewportLayout.ts` only.
4. Add/keep `data-zone` markers for HUD controls that are visually attached to the board but not part of card flow.
5. Smoke-test landscape mobile, 16:9 desktop, ultrawide desktop, and very large desktop.

### Phase C — Kill unmanaged offsets
- Replace anonymous `translateY(...)`, `margin-left: ...`, and raw pixel nudges with named tokens.
- Keep intentional offsets, but name them by purpose (`--player-hand-y`, `--community-cards-scale`, etc.).
- Delete offsets that no rendered element consumes.

### Phase D — Dedupe CSS↔Tailwind
For each hotspot class:
- Decide single owner (CSS or Tailwind)
- Delete the other

### Phase E — Delete dead components (completed for the historical list)
- `ArenaPokerHand.tsx`, `HeroBridge.tsx`, and `WagerEffectsHUD.tsx` are already removed after the zero-usage audit.
- `PotDisplay` and `PokerCombatAnimation` remain separate verification candidates until their current callers are intentionally migrated.

### Phase F — Split `RagnarokCombatArena.css` (4443 LOC)
Move by concern into existing `combat/styles/*.css`:
- Hero card visuals → `hero-card.css` (new)
- Hero portrait → `hero-portrait.css` (new)
- Hero power button → `hero-power.css` (new)
- Betting bar legacy → either modernize or delete (verify dead)
- Battle Intel panel → `battle-intel.css` (new)
- Keep `RagnarokCombatArena.css` as only the `@import "./styles/index.css"` + viewport scaling (`GameViewport.css` already separate)

### Phase G — Split `RagnarokCombatArena.tsx` (1516 LOC)
Extract zone subcomponents:
- `<OpponentZone />`, `<BoardZone />`, `<PlayerZone />`, `<OverlayLayer />`
- Keep `RagnarokCombatArena` as the orchestration shell

### Phase H — Optional ultra-large presentation cap
- If large monitors make the board feel oversized, add `maxScale` to `GameViewport`.
- Keep the canvas `1920×1080`; only cap the transform scale.
- Do not create separate "desktop XL" coordinates unless playtesting proves a real gameplay need.

---

## 9. Open questions

- **PotDisplay vs hud-status-pot in GameHUD** — pot info is in BOTH places? Reconcile.
- **WagerInfoPanel / TurnBanner** — unmounted. `GameHUD` owns turn, phase, initiative, stakes, and to-call. Files remain until a smoke pass deletes them.
- **`.mulligan-notice` purpose** — is this a transient toast or part of mulligan modal? If toast → make absolute overlay. If part of modal → delete (MulliganScreen handles it).
- **`.attack-mode-banner` placement** — should be ribbon under HUD when active, not in board flow.
- **AnimationOverlay vs AIAttackAnimationProcessor** — both manage attack VFX. Verify single owner.

---

*Document version 2 — 2026-05-14. Responsive board grammar aligned with current grid/canvas implementation.*
