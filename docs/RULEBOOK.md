# Ragnarok Combat Arena - Complete Rulebook

> A comprehensive guide to the Norse mythology card game combining strategic chess, poker combat, and collectible card game mechanics.

## Table of Contents

1. [Game Overview](#game-overview)
2. [Game Modes](#game-modes)
3. [Heroes & Classes](#heroes--classes)
4. [Card System](#card-system)
5. [Ragnarok Chess](#ragnarok-chess)
   - [King Divine Command System](#king-divine-command-system)
6. [Poker Combat System](#poker-combat-system)
   - [Poker Spells](#poker-spells)
7. [Keywords & Abilities](#keywords--abilities)
8. [Norse Mechanics](#norse-mechanics)
   - [Blood Price](#blood-price)
   - [Einherjar](#einherjar)
   - [Prophecy](#prophecy)
   - [Realm Shift](#realm-shift)
   - [Realm Aligned](#realm-aligned)
   - [Ragnarok Chain](#ragnarok-chain)
   - [Pet Evolution System](#pet-evolution-system)
   - [Submerge](#submerge)
   - [Coil](#coil)
9. [Status Effects](#status-effects)
10. [Element System](#element-system)
11. [Deck Building](#deck-building)
12. [Treasury & Governance](#treasury--governance)
13. [Glossary](#glossary)

---

## Game Overview

Ragnarok Combat Arena is a multi-mythology digital collectible card game featuring:

- **2,400+ collectible cards** across 5 mythological factions (Norse, Greek, Egyptian, Celtic, Eastern)
- **80+ playable heroes** across 12 classes
- **Three playable Alfa modes**, all on the same chess + poker spine: single, campaign, and P2P. There is no live "Standard Match" (cards-only, no chess) path.
- **Poker-inspired combat** with Texas Hold'em mechanics
- **Strategic deck building** with class-specific and neutral cards

### Core Concept

Players engage in strategic battles using heroes from various mythologies. Each hero has unique abilities, and combat is resolved through a hybrid poker/card battle system that rewards both skill and calculated risk.

---

## Game Modes

The live product path is chess movement plus poker combat. Single, campaign,
and P2P all use `RagnarokGameCoordinator`. Alfa Testnet requires one complete
loop of each: single, one Norse campaign mission, and two-browser P2P.
See [`TESTNET_READINESS_FAST_TRACK.md`](./TESTNET_READINESS_FAST_TRACK.md).

### Single

Local AI match (`/#/game/single`). Same spine as campaign/P2P. Pays no Match XP, RUNE, or ranking.

**Flow:**
```
Home → Warband (single) → /#/game/single → Chess → Poker on capture → Chess → Game Over
```

### Campaign Mode

Scripted single-player missions grouped into faction chapters (Norse,
Twilight, Greek, Egyptian, Celtic, Eastern). In Alfa, a victory persists
campaign progress through local replay and credits eligible first-clear RUNE
in the same settlement. Campaign pays zero Match XP and CardXP. Eligible PvP
matches feed those progression channels.
[Campaign protocol](./CAMPAIGN_PROTOCOL_V1.md)

Alfa Testnet gates **one Norse mission** end-to-end. Remaining chapters are
content, not the release gate.

Chapter mission counts are narrative — only the first six mission ordinals
across all chapters participate in the campaign economy. Per-mission RUNE:
ordinals `*-1`..`*-4` pay 2 RUNE, `*-5`..`*-6` pay 1 RUNE, and any later
ordinal is narrative-only. The per-account season cap is 10 RUNE total
from campaign first-clears; once reached, subsequent first-clears are
recorded as progress but pay 0 RUNE.

### P2P Multiplayer

Two browsers run the same spine. The relay notarizes **Phase Checkpoint**
roots at `chess ↔ poker_combat` and `* → game_over`. Alfa settles RUNE, ELO
and eligible instance progression through local replay.
[Alfa P2P contract](./adr/0007-p2p-gameplay-only-testnet.md)
Future ranked settlement is [`adr/0008-winner-posted-match-result.md`](./adr/0008-winner-posted-match-result.md).

---

## Heroes & Classes

### The 12 Classes

| Class | Primary Role | Hero Examples |
|-------|--------------|---------------|
| **Mage** | Spell damage, AoE | Odin, Zeus, Athena |
| **Warrior** | Armor, weapons | Thor, Ares, Tyr |
| **Priest** | Healing, buffs | Baldur, Apollo, Eir |
| **Rogue** | Stealth, combos | Loki, Hermes, Heimdall |
| **Paladin** | Divine shield, buffs | Freyr, Helios |
| **Hunter** | Beast synergy, direct damage | Skadi, Artemis, Ullr |
| **Druid** | Ramp, choose one | Freya, Demeter |
| **Warlock** | Self-damage, demons | Hel, Hades, Fenrir |
| **Shaman** | Overload, totems | Njord, Poseidon |
| **Berserker** | Attack buffs, outcast | Surtr, Muspel |
| **Death Knight** | Undead, corpses | Angrboda, Thanatos |
| **Necromancer** | Resurrection, death synergy | Sinmara, Persephone |

### Hero Components

Each hero has three unique abilities:

1. **Hero Power** (2 mana) - Repeatable auxiliary ability usable once per Poker turn
2. **Weapon Upgrade** (one-time) - One-time auxiliary action that equips a weapon
3. **Passive Ability** - Always-active effect

### Mythological Factions

- **Norse**: Odin, Thor, Loki, Freya, Baldur, Hel, Fenrir, and more
- **Greek**: Zeus, Athena, Hades, Poseidon, Ares, Apollo, Artemis

---

## Card System

### Card Types

| Type | Description |
|------|-------------|
| **Minion** | Creatures that can attack and be attacked. Have Attack and Health stats. |
| **Spell** | One-time effects that are cast and discarded. |
| **Weapon** | Equipment for heroes. Have Attack and Durability. |
| **Armor** | Equipment for the helm, chest, or greaves slot. Grants hero armor when equipped. |
| **Hero Card** | Replaces your hero with a new one (new hero power, armor). |

#### Berserker Armor Set

Equip Berserker Helm, Berserker Warplate, and Berserker Greaves to activate
**Penetration 3**. Once per turn, the first direct hit from one of your
minions against an enemy hero with armor sends up to 3 points of the hit
straight to health. Armor can absorb the remainder. The penetrating portion
comes out of the hit's existing damage.

| Hit | Armor before the hit | Damage to health | Armor left |
|---:|---:|---:|---:|
| 6 | 8 | 3 | 5 |
| 2 | 8 | 2 | 8 |

In Poker Combat the limit refreshes when the active decision turn changes.
Individual and frontline attacks share the same use, so a frontline attack
after a penetrating individual hit resolves with ordinary armor absorption
for the rest of that turn. Taunt still redirects or blocks attacks against
the hero. A hit redirected to a minion or landed against a hero with zero
armor leaves the use available. Spell damage, hero powers, weapon effects,
First Strike, and Poker wagers follow their own rules.

The damage cap (`maxDamagePerHit`) and uses per turn (`maxHitsPerTurn`) live in
[`BERSERKER_ARMOR_PENETRATION_LIMITS`](../shared/protocol-core/gameLimits.ts).

### Card Rarity

Canonical 4-tier rarity. The runtime enum lives in [`shared/schemas/rarity.ts`](../shared/schemas/rarity.ts); every other place that talks about caps, eitr costs or deck limits points back to this table.

| Rarity | Color | NFT Supply (per card) | Deck Limit | Eitr (Forge) | Eitr (Dissolve) |
|--------|-------|----------------------|------------|--------------|-----------------|
| Common | Gray | 2,000 | 2 copies | 40 | 5 |
| Rare | Blue | 1,000 | 2 copies | 100 | 20 |
| Epic | Purple | 500 | 2 copies | 400 | 100 |
| Mythic | Orange | 250 | 1 copy | 1,600 | 400 |
| Token | Gray (darker) | N/A (not collectible) | N/A | N/A | N/A |

Eitr (Forge) and Eitr (Dissolve) costs are canonical per [ADR 0001](adr/0001-eitr-v1-canonical.md). Eitr is replay-derived, non-transferable, and scoped to the active season. Forged cards always mint at Mortal level 0; XP must be earned in play.

`Token` is not a rarity tier — it is a marker for non-collectible combat-only cards (`collectible: false` in the registry; ID range 9000-9099 and others). Tokens are excluded from packs, supply caps and deck limits.

### Card ID Ranges

| Range | Category |
|-------|----------|
| 1000-1999 | Base Neutral Minions |
| 2000-2999 | Rare/Epic Neutrals |
| 3000-3999 | Epic Neutrals & Giants |
| 4000-4499 | Necromancer Class |
| 4300-4399 | Norse Mythic Creatures |
| 4500-4999 | Neutral Spells |
| 5000-5999 | Warrior Class |
| 6000-6999 | Mage Class |
| 7000-7999 | Hunter Class |
| 8000-8999 | Other Classes |
| 9000-9099 | Tokens (non-collectible) |
| 9100-9149 | Poker Spells |
| 9200-9249 | Pet Tokens |
| 20000-29799 | Norse Mythology Set |
| 29800-29809 | Hero Artifacts |
| 29810-29899 | Armor Gear |
| 29900-29967 | Hero Artifacts (Extended) |
| 30001-30008 | Blood Price Cards |
| 30101-30107 | Prophecy Cards |
| 30201-30206 | Einherjar Cards |
| 30301-30309 | Realm Shift Cards |
| 30401-30410 | Ragnarok Chain Cards |
| 50000-50376 | Pet Evolution Cards (38 families) |
| 31001-31008 | Neutral Mythic Tech Cards |
| 31101-31105 | Pet Synergy Cards |
| 31201-31204 | Dragon Synergy Cards |
| 31301-31305 | Norse Mechanic Synergy Cards |
| 31401-31413 | Deep Keyword Cards (Overkill, Frenzy, Inspire, Echo) |
| 31501-31512 | Berserker Expansion |
| 31601-31602 | Hunter Expansion |
| 31701-31702 | Druid Expansion |
| 31801-31806 | Rogue Combo Expansion |

---

## Ragnarok Chess

### Board Layout

The Ragnarok Chess board is a **7×5 grid**:
- Rows 0-1: Player's pieces
- Rows 2-4: Empty (strategic maneuvering space)
- Rows 5-6: Opponent's pieces

### Piece Types & Starting Positions

**Player (Rows 0-1):**
```
Row 0: Knight | Queen | King | Bishop | Rook
Row 1: Pawn  | Pawn  | Pawn | Pawn   | Pawn
```

**Opponent (Rows 5-6) - Mirrored:**
```
Row 5: Pawn  | Pawn  | Pawn | Pawn   | Pawn
Row 6: Rook  | Bishop| King | Queen  | Knight
```

### Piece Stats

| Piece | Base Health | Spell Slots | Has Spells |
|-------|-------------|-------------|------------|
| King | 100 HP | 0 | No |
| Queen | 100 HP | 33 | Yes |
| Rook | 100 HP | 30 | Yes |
| Bishop | 100 HP | 30 | Yes |
| Knight | 100 HP | 30 | Yes |
| Pawn | 100 HP | 0 | No |

### Movement Patterns

| Piece | Movement |
|-------|----------|
| **Queen** | Any direction (horizontal, vertical, diagonal), unlimited distance |
| **King** | Any direction, 1 square only |
| **Rook** | Horizontal and vertical only, unlimited distance |
| **Bishop** | Diagonal only, unlimited distance |
| **Knight** | L-shape (2+1 squares), can jump over pieces |
| **Pawn** | Forward 1 square if empty. Unmoved pawns may step 2. Captures are diagonal-forward only. |

### Combat Rules

Pieces with no deck (pawn, king) never enter poker. Source of truth:
`isChessAttackInstantKill` in `shared/p2p-wire/chess.ts`.

When a piece moves to a square occupied by an enemy piece:

1. **Pawn captures anything** (including the king): instant kill on chess (Valkyrie).
2. **Hero captures a pawn**: instant kill on chess (pawn has no deck).
3. **Hero vs hero** (knight, bishop, rook, queen): Poker Combat.
4. **King captures**: illegal. The king does not fight; mines are its weapon.
5. **Anyone captures the king**: instant kill and that side **wins**.

Pawns cannot capture forward; a pawn on the file ahead only blocks.

### Stamina System

- Each piece has Stamina = Health ÷ 10 (e.g., 100 HP = 10 Stamina)
- Moving a piece grants +1 Stamina to ALL friendly pieces
- Stamina is used for betting in Poker Combat

### Check, Checkmate & Endgame

- **Check**: King is threatened by enemy piece
- **Checkmate**: King cannot escape check = Game Over
- **Bare King vs decisive material**: If a side has only its King and the opponent still has a Queen, Rook, or Pawn, the opponent wins
- **Insufficient material draw**: King vs King, or King plus one Bishop/Knight vs lone King, is a draw
- **Stalemate draw**: If no material terminal has already applied and the side to move has no legal moves while not in check, the game is a draw
- Kings do not capture. Touching the king (legal capture) wins the match immediately. Check still warns; capturing the commander is the finish.

### Proposed Quick Match Chess Clock — Not Implemented

Ragnarok Chess does not inherit a standard chess clock unchanged. The proposed
P2P policy gives each player a six-minute Chess decision bank, adds no
increment, and caps one actionable Chess turn at 90 seconds. The clock includes
optional King mine placement, stops when a legal Chess command commits, and
pauses completely during Poker, phase checkpoints and a real reconnect.

To prevent quiet movement and stamina-farming loops, a proposed no-progress
counter ends the match in a draw after 40 plies without a pawn advance, instant
capture, hero-vs-hero Poker entry or mine trigger. This policy is documentation
only and is not active in gameplay. See
[`ADR 0013`](adr/0013-ragnarok-chess-clock-and-no-progress.md).

### King Divine Command System

Each of the 9 Primordial Norse Kings possesses a unique **Divine Command** ability - the power to place hidden landmine traps on the battlefield that drain enemy Stamina when triggered.

#### Core Mechanics

| Rule | Value |
|------|-------|
| **Uses Per Game** | 5 mines maximum |
| **Uses Per Turn** | 1 mine maximum |
| **Mine Duration** | 2 turns (expires if not triggered) |
| **STA Penalty** | 2-3 STA when enemy lands on affected tile |
| **Visibility** | Only visible to the placing player |

#### The 9 Primordial Kings

| King | Mine Shape | Description |
|------|------------|-------------|
| **Ymir** | Single Tile | Giant Reach: Place a trap on any single tile. -2 STA if triggered. |
| **Buri** | 4-Tile Line | Ice Emergence: 4-tile line trap (choose direction). -2 STA per tile landed. |
| **Surtr** | 3×3 Area | Flame Burst: 3×3 area trap centered on chosen tile. -2 STA center, -1 STA edges. |
| **Borr** | Full Rank/File | Ancestral Path: Full rank or file trap (7 tiles). -2 STA if triggered. |
| **Yggdrasil** | Cross Pattern | Root Spread: Cross-shaped trap (5 tiles). -2 STA if triggered. |
| **Auðumbla** | L-Shape | Primal Flow: L-shaped trap pattern. -2 STA if triggered. |
| **Blainn** | Diagonal Line | Shadow Forge: 4-tile diagonal line trap. -2 STA if triggered. |
| **Brimir** | Circle Pattern | Ocean Ring: Circular trap pattern around center. -2 STA if triggered. |
| **Ginnungagap** | Random Scatter | Void Whisper: Random tile scatter (unpredictable). -3 STA if triggered. |

#### Strategic Considerations

- Mines do NOT trigger on friendly pieces
- Mines are invisible to opponents until triggered
- Place mines on likely movement paths (center columns, advancement routes)
- Kings with larger patterns (Surtr, Borr) offer area denial
- Kings with precise patterns (Ymir, Blainn) offer tactical placement
- Triggered mines apply STA penalty before any combat resolution

### Victory Conditions

- Capture the enemy King (instant kill — touching the commander wins)
- Checkmate if the king has no legal step and is in check
- Eliminate all enemy pieces

---

## Poker Combat System

When major pieces collide in Ragnarok Chess, combat is resolved through a Texas Hold'em inspired system.

### First Strike

The attacking piece deals **15 damage** before poker betting begins:

- Occurs at the start of combat, before Mulligan phase
- Represents the tactical advantage of initiating combat
- Cannot be blocked or reduced by armor
- Applied to defender's HP immediately

### Combat Phases

| Phase | Poker Equivalent | Description |
|-------|------------------|-------------|
| **First Strike** | - | Attacker deals 15 damage to defender |
| **Mulligan** | - | Replace cards from hand (optional) |
| **Poker turn window** | Pre-flop onward | Play legal auxiliary cards and use auxiliary abilities before the terminal Poker action |
| **First Blood** | Pre-Flop | Opening betting round before community cards reveal |
| **Faith** | Flop | 3 community cards revealed |
| **Foresight** | Turn | 4th community card revealed |
| **Destiny** | River | 5th community card revealed |
| **Resolution** | Showdown | Compare hands, resolve damage |

### Universal Poker Turn

Campaign, VS AI and P2P give each human decision one absolute **60-second**
window. `activePlayerId` owns the window and the terminal Poker action—CHECK,
CALL, BET, RAISE or FOLD—ends it. If the deadline is reached, the engine
resolves CHECK when there is no bet to answer and FOLD when there is.

During the active window, a player may play multiple legal cards and use other
auxiliary abilities. Mana is the primary practical budget, but phase/timing,
valid targets, once-per-turn rules, battlefield capacity and the same deadline
also apply. Auxiliary actions do not pause or restart the clock, change the
`turnId`, or end the turn.

The `PRE_FLOP`, `FAITH`, `FORESIGHT` and `DESTINY` phases share the same
per-player mana, draw and progression scope for the current Poker hand.
Changing phase or active player does not refill or increase mana. Before a
minion is played, `battlefield.length >= MAX_BATTLEFIELD_SIZE` rejects the
command; `MAX_BATTLEFIELD_SIZE` is exactly **5**, so a sixth minion is never
legal.

### Hand Rankings (Norse Theme)

Showdown compares the best five-card hands using Texas Hold’em rankings. Ragnarok applies card effects separately from the HP wager, including effects that can change a hand’s rank. The showdown winner recovers their own stake. The losing stake is never multiplied.

| Rank | Norse Name | Poker Name |
|------|------------|------------|
| 1 | High Card | High Card |
| 2 | Rune Mark | One Pair |
| 3 | Dual Runes | Two Pair |
| 4 | Thor's Hammer | Three of a Kind |
| 5 | Fate's Path | Straight |
| 6 | Odin's Eye | Flush |
| 7 | Valhalla's Blessing | Full House |
| 8 | Godly Power | Four of a Kind |
| 9 | Divine Alignment | Straight Flush |
| 10 | **RAGNAROK** | Royal Flush |

### Betting Actions

| Action | Poker Equivalent | Effect | Stamina Cost |
|--------|------------------|--------|--------------|
| **Attack** | Bet | Open wagering on the street | 1 STA per 10 HP, rounded up |
| **Counter Attack** | Raise | Pay the call and add a raise increment | 1 STA per 10 HP of the increment, rounded up |
| **Engage** | Call | Match the wager, up to your remaining HP | FREE |
| **Brace** | Fold | Defensive stance, take penalty | 1 Stamina |
| **Defend** | Check | No action, maintain position | FREE (+1 Stamina gain) |

### Blinds and all-ins

- Small blind (SB): 5 HP. Big blind (BB): 10 HP. Each hero antes 1 HP.
  The default opening pot is 17 HP. The ante is at risk but does not count
  toward matching a wager. Forced stakes are capped at the hero's remaining HP.
- The SB acts first pre-flop. The BB acts first on Faith, Foresight and
  Destiny. When the SB calls the blind, the BB may check or raise.
- The minimum opening bet is the big blind. Each full raise sets the next
  minimum raise increment for that street. A hero can wager less than the
  minimum by committing their entire HP stack within the aggression rules.
- Zero available HP means the hero is all-in. An all-in wager leaves the
  opponent a Call or Fold when they still owe HP. In heads-up combat, an
  unmatched excess is refunded when the opponent calls short. The board then
  runs out to showdown when neither side has a decision left.

### HP settlement

Wagers reserve available HP during the hand. At showdown, the winner recovers
their own stake, including their ante and blinds. The loser forfeits their own
matched stake. A tie returns both stakes. Monster attacks and card effects
apply independently of wager settlement.

Hero armor is shared between the cards and poker systems. It absorbs ordinary
attacks, hostile hero powers, weapon effects and Wager damage before HP.
First Strike and the penetrating portion of a
[Berserker set hit](#berserker-armor-set) bypass armor. Health costs,
including Blood Price and the self-damage printed on a power, come directly
from HP. An all-in card effect
remembers the wager even if a later short call returns some of it. Surviving
pieces return to chess with their settled HP.

For example, if two heroes each add 24 HP on Faith and showdown follows, the
winner recovers those 24 HP and gains 0 HP from the wager. The loser forfeits
those 24 HP once, in addition to their own earlier stakes and any monster
damage they took. The pot display is the total at risk from both heroes.

On a fold, the folder forfeits their own stake and loses 1 Stamina. The winner
recovers their own stake, including any uncalled wager. Card effects may apply
their own documented modifiers.

The rules are implemented in
[`pokerActionRules.ts`](../client/src/game/combat/rules/pokerActionRules.ts)
and [`pokerCombatSlice.ts`](../client/src/game/stores/combat/pokerCombatSlice.ts).

### Poker Spells

Poker Spells are a special card type that affects the psychological and informational aspects of poker combat **without changing pot odds or damage calculations**. They add strategic depth through bluffing, information asymmetry, and variance control.

#### Casting Timing

Poker Spells are auxiliary actions inside the active player's universal Poker
turn. Their timing property determines the legal point in the hand; the
`pre_deal` timing is limited to `PRE_FLOP`. The wager rounds use the same turn
window, starting with **First Blood** and then moving into Faith / Foresight /
Destiny.

| Timing | When Effect Applies |
|--------|---------------------|
| **pre_deal** | During PRE_FLOP, before community cards |
| **on_bet** | When a betting action occurs |
| **on_fold** | When a player folds |
| **on_all_in** | When all-in is declared |
| **on_river** | During the Destiny (River) phase |

#### Spell Effects by Class

**Neutral Spells** (All Classes):

| Card | Mana | Effect |
|------|------|--------|
| **Bluff Rune** | 2 | Gain a Bluff token. Spend it to fake a raise - opponent sees increased pot but your actual commitment is unchanged |
| **Fate Peek** | 1 | Reveal 1 of opponent's hole cards for this combat |
| **Stamina Shield** | 1 | Your next fold costs 1 less STA |

**Rogue Spells** (Deception):

| Card | Mana | Effect |
|------|------|--------|
| **Hole Swap** | 2 | Swap 1 of your hole cards with 1 of opponent's (random) |
| **Echo Bet** | 2 | Your next bet action is repeated for free |
| **Shadow Fold** | 1 | If you fold, your hand stays hidden |

**Mage Spells** (Variance Control):

| Card | Mana | Effect |
|------|------|--------|
| **Run It Twice** | 3 | If all-in occurs, deal community cards twice and average hand strength |
| **River Rewrite** | 4 | After River is revealed, reroll it once |
| **Norns' Glimpse** | 2 | Peek at the next community card before it's revealed |

**Warlock Spells** (Punishment):

| Card | Mana | Effect |
|------|------|--------|
| **Fold Curse** | 3 | If opponent folds, they lose 1 additional STA |
| **Blood Bet** | 2 | Pay 1 STA: Force opponent to match your bet or fold immediately |
| **Void Stare** | 2 | Nullify opponent's next Bluff token |

**Mythic Spells** (Game Changers):

| Card | Mana | Effect |
|------|------|--------|
| **All-In Aura** | 5 | Your next all-in deals +5 bonus damage if you win the showdown |
| **Ragnarok Gambit** | 4 | Reveal all hole cards for both players. Skip remaining betting, go to showdown |
| **Destiny Override** | 5 | Choose the River card from 3 random options |

> **Source of Truth**: `client/src/game/data/pokerSpellCards.ts` - ID range 9100-9149

---

## Keywords & Abilities

### Triggered Effects

| Keyword | Semantic icon | Description |
|---------|------|-------------|
| **Battlecry** | `battlecry` SVG | Triggers when you play this card from your hand |
| **Deathrattle** | `deathrattle` SVG | Triggers when this minion dies |
| **Combo** | `combo` SVG | Bonus effect if you played another card first this turn |
| **Inspire** | `inspire` SVG | Triggers each time you use your Hero Power |
| **Frenzy** | `frenzy` SVG | Triggers the first time this survives damage |
| **Spellburst** | `spellburst` SVG | Triggers after you cast a spell (once per game) |
| **Overkill** | `overkill` SVG | Triggers when dealing excess lethal damage |
| **Outcast** | `outcast` SVG | Bonus if this is the leftmost or rightmost card in hand |

### Persistent Effects

| Keyword | Semantic icon | Description |
|---------|------|-------------|
| **Taunt** | `taunt` SVG | Enemies must attack this minion first |
| **Divine Shield** | `divine_shield` SVG | The first damage this minion takes is ignored |
| **Stealth** | `stealth` SVG | Cannot be targeted until it attacks |
| **Windfury** | `windfury` SVG | Can attack twice each turn |
| **Lifesteal** | `lifesteal` SVG | Damage dealt also heals your hero |
| **Poisonous** | `poisonous` SVG | Destroy any minion damaged by this |
| **Reborn** | `reborn` SVG | Returns to life with 1 Health |

### Action Keywords

| Keyword | Semantic icon | Description |
|---------|------|-------------|
| **Charge** | `charge` SVG | Can attack immediately |
| **Rush** | `rush` SVG | Can attack minions immediately |
| **Freeze** | `freeze` SVG | Frozen characters lose their next attack |
| **Silence** | `silence` SVG | Removes all card text and enchantments |
| **Discover** | `discover` SVG | Choose one of three cards to add to your hand |
| **Adapt** | `adapt` SVG | Choose one of three bonuses |

### Resource Keywords

| Keyword | Semantic icon | Description |
|---------|------|-------------|
| **Overload** | `overload` SVG | Locks some mana crystals next turn |
| **Spell Damage** | `spell_damage` SVG | Your spells deal extra damage |
| **Echo** | `echo` SVG | Can be played multiple times per turn |
| **Tradeable** | `tradeable` SVG | Drag to deck to spend 1 mana and draw a new card |

### Special Keywords

| Keyword | Semantic icon | Description |
|---------|------|-------------|
| **Rune** | `secret` SVG | Hidden enchantment that triggers when a specific condition is met |
| **Dormant** | `dormant` SVG + runtime counter | Starts asleep; `dormantTurnsLeft` shows when it awakens |
| **Colossal** | `colossal` SVG | Summons additional appendage minions |
| **Corrupt** | `corrupt` SVG | Upgrades in hand after playing a higher-cost card |
| **Runic Bond** | `magnetic` SVG | Attach to a friendly Automaton to combine stats and abilities |
| **Yggdrasil Golem** | `yggdrasil_golem` SVG | Summons an Yggdrasil Golem that grows stronger with each one summoned |
| **Einherjar** | `einherjar` SVG + runtime counter | When this dies, shuffle a copy into your deck with +1/+1 (max 3 returns) |
| **Blood Price** | `blood_price` SVG | Can be played by paying health instead of mana |
| **Prophecy** | `prophecy` SVG | Creates a visible countdown that triggers an effect when it reaches 0 |

---

## Norse Mechanics

Six unique mechanics inspired by Norse mythology, each adding a distinct strategic layer to gameplay.

### Blood Price

Cards with Blood Price can be played by sacrificing health instead of mana. Right-click a Blood Price card to toggle between mana and health payment.

| Rule | Detail |
|------|--------|
| **Payment** | Pay the card's `bloodPrice` value in hero health |
| **Survival** | Hero must have more health than the blood cost (cannot kill yourself) |
| **Toggle** | Right-click to switch between mana and blood payment |
| **Mana** | Blood payment skips mana cost entirely |

**Example**: *Odin's Sacrifice* (Blood Price 8) - Draw 3 cards, gain +2 Spell Damage. Pay 8 health instead of mana.

**Design Theme**: "Odin gave his eye for wisdom. Tyr gave his hand for peace. What will you sacrifice?"

### Einherjar

Einherjar minions embody the Norse warriors who fight, die, and rise again in Valhalla - stronger each time.

| Rule | Detail |
|------|--------|
| **On Death** | Shuffle a copy into your deck with +1/+1 |
| **Max Returns** | Each card can return up to 3 times |
| **Name Suffix** | Risen, Risen II, Risen III |
| **Generation Track** | Internal counter prevents infinite loops |

**Example**: *Einherjar Recruit* (1 mana, 1/1) dies, shuffles back as *Einherjar Recruit (Risen)* (1 mana, 2/2).

### Prophecy

Prophecy spells create visible countdown timers on the board. Both players can see and plan around them.

| Rule | Detail |
|------|--------|
| **Countdown** | Decrements by 1 at the end of each turn |
| **Trigger** | Effect fires automatically when countdown reaches 0 |
| **Visibility** | Both players see the prophecy and its remaining turns |
| **Owner** | The caster benefits from directional effects |

**Prophecy Cards:**

| Card | Cost | Countdown | Effect |
|------|------|-----------|--------|
| Norn's Decree | 3 | 3 turns | Destroy all minions with 3 or less Attack |
| Ragnarok Herald | 4 | 2 turns | Deal 5 damage to both heroes |
| Fimbulwinter's Grip | 3 | 3 turns | Freeze all minions |
| Twilight of the Gods | 8 | 4 turns | Destroy ALL minions and weapons |
| Idunn's Renewal | 5 | 3 turns | Heal friendly hero for 8 |
| Einherjar Summons | 6 | 3 turns | Summon a 5/5 Einherjar Champion with Taunt |
| Skadi's Storm | 4 | 2 turns | Deal 3 damage to all enemy minions |

### Realm Shift

Realm Shift spells change the active battlefield realm, applying board-wide rule changes that affect both players equally. Only one realm can be active at a time.

| Rule | Detail |
|------|--------|
| **Active Realm** | Only one realm at a time; new realm replaces old |
| **Symmetry** | Both players are affected by realm effects |
| **Persistence** | Realm stays active until replaced or cleared |
| **Clear** | Gate to Midgard removes the active realm |

**The Nine Realms:**

| Realm | Class | Cost | Effect |
|-------|-------|------|--------|
| **Niflheim** | Shaman | 3 | All minions have -2 Attack. Freeze effects last an extra turn |
| **Muspelheim** | Mage | 3 | All minions take 1 damage at end of turn |
| **Asgard** | Paladin | 4 | Your minions +1 Attack, enemy spells cost (1) more |
| **Helheim** | Necromancer | 4 | Deathrattles don't trigger. Dead minions are banished |
| **Vanaheim** | Druid | 3 | All minions restore 2 Health at start of turn |
| **Jotunheim** | Warrior | 4 | All minions +2 Attack but -1 Health |
| **Alfheim** | Neutral | 4 | All minions have Elusive (can't be targeted by spells) |
| **Svartalfheim** | Rogue | 3 | Newly played minions have Stealth |
| **Midgard** | Neutral | 2 | Remove active realm, restore minions to base stats |

### Realm Aligned

Realm Aligned cards are minions tagged with a lore-origin realm (`card.realm`). When their battlecry triggers, if the **active battlefield realm** matches their origin, they gain a power bonus. This rewards deckbuilding around a single realm and creates synergy with Realm Shift spells.

| Rule | Detail |
|------|--------|
| **Realm Tag** | Each tagged minion declares its origin (e.g. `realm: 'helheim'`). Immutable. |
| **Trigger** | Battlecry resolves on play. Reads `gameState.activeRealm.id`. |
| **Match** | If active realm id equals card's realm tag, the buff applies. |
| **No Realm Active** | If no realm is active, the battlecry is a no-op (no penalty). |
| **Mismatch** | If active realm differs, the battlecry is a no-op (no penalty). |

**Distinction from existing mechanics:**

| Concept | Layer | Mutable | Type | Source |
|---------|-------|---------|------|--------|
| `activeRealm.id` (Realm Shift) | Game state | Yes — Gate spells overwrite it | `RealmId` | `realmShiftCards.ts` |
| `card.realm` (Realm Aligned) | Card data | No — lore tag | `NineRealm` | Card definition |

**Type contract:**

The realm vocabulary lives in [`client/src/game/types/NorseTypes.ts`](../client/src/game/types/NorseTypes.ts):

- **`NineRealm`** — the canonical nine: `asgard | midgard | jotunheim | niflheim | muspelheim | helheim | alfheim | svartalfheim | vanaheim`. Used by `card.realm` (origin) and by `realm_shift` Gate spells (destination).
- **`RealmId = NineRealm | 'ginnungagap'`** — superset that includes the primordial void. Used by `RealmState.id` because the campaign's origin mission may render Ginnungagap as the active battlefield, even though no card is born there.

This asymmetry is intentional: cards declare origin from a canonical realm; the battlefield can additionally show the void.

**Example:** A minion `realm: 'asgard'` with a Realm Aligned battlecry, played while a Gate to Asgard is active, gets the bonus. Played without an active realm, or with a different active realm, the battlecry resolves as no-op.

### Ragnarok Chain

Paired minions with linked destiny mechanics. When one partner dies or triggers, the other transforms or activates. Both players can see chain links.

| Rule | Detail |
|------|--------|
| **Partner Link** | Each chain card references its partner by card ID |
| **On Both In Play** | Passive buff when both partners are on the battlefield |
| **On Partner Death** | Triggered effect when the linked partner dies |
| **Cross-Side** | Chain effects trigger regardless of which side the partner is on |

**The Five Mythological Pairs:**

| Pair | Cards | On Both In Play | On Partner Death |
|------|-------|-----------------|------------------|
| **Fenrir & Gleipnir** | 30401, 30402 | - | Fenrir: +5/+5 and Rush |
| **Skoll & Hati** | 30403, 30404 | - | Survivor: +3/+3 |
| **Huginn & Muninn** | 30405, 30406 | Both +2/+2 | Draw 2 cards |
| **Nidhogg & Ratatoskr** | 30407, 30408 | Nidhogg +3 Attack | Nidhogg: transform to 6/6 |
| **Ask & Embla** | 30409, 30410 | Both gain Divine Shield | Survivor: +2 Health, Taunt |

### Pet Evolution System

The **3-3-1 Family-Based Evolution System**: 38 Norse-themed pet families, each with 3 Stage 1 forms across different elements that evolve into 3 Stage 2 forms, converging into 1 Stage 3 master form with 3 stat/ability variants based on evolution path.

#### Elements

| Element | Archetype | Color | Weakness |
|---------|-----------|-------|----------|
| Fire | Offensive | #ff6b35 | Water |
| Water | Defensive | #4fc3f7 | Electric |
| Grass | Sustain | #66bb6a | Fire |
| Electric | Burst/Speed | #fdd835 | Grass |
| Dark | Disruptive | #9c27b0 | Light |
| Light | Support | #ffd54f | Dark |
| Neutral | Adaptive | #9e9e9e | None |

#### Evolution Stages

| Stage | Rarity | Mana Cost | Cards per Family |
|-------|--------|-----------|------------------|
| **Stage 1 (Basic)** | Common | 1-3 mana | 3 (one per element) |
| **Stage 2 (Adept)** | Rare | **0 mana** (free evolution) | 3 (one per element) |
| **Stage 3 (Master)** | Mythic | **0 mana** (free evolution) | 1 (with 3 variants) |

#### Evolution Rules

| Rule | Detail |
|------|--------|
| **Free Evolution** | Stage 2 and Stage 3 cards cost 0 mana — evolution is a reward, not a mana choice |
| **Trigger Gating** | Evolution requires meeting a condition (e.g., on_deal_damage, on_survive_turn) |
| **Transform** | Playing an evolution card replaces the pet on the battlefield |
| **Health Carry** | Damage taken by the previous form carries over (min 1 HP) |
| **Stage 3 Variants** | The Stage 3 form's stats and abilities depend on which Stage 2 path was taken |
| **Unknown Stats** | Stage 3 cards show "?" for ATK/HP until evolved — stats are determined by evolution path |
| **Hero Synergy** | +1 Health bonus when pet element matches hero element |
| **Element Advantage** | +2 bonus damage when attacking a pet weak to your element |

#### Pet Families (38 total, IDs 50000-50376)

| # | Family | Elements | Stage 3 Name | IDs |
|---|--------|----------|--------------|-----|
| 1 | Wolves | Fire / Dark / Neutral | Fenrir Reborn | 50000-50006 |
| 2 | Serpents | Fire / Water / Electric | Jormungandr's Heir | 50010-50016 |
| 3 | Ravens | Dark / Electric / Light | Odin's Emissary | 50020-50026 |
| 4 | Stags | Water / Grass / Light | Eikthyrnir | 50030-50036 |
| 5 | Bears | Fire / Grass / Neutral | Beorn the Unbroken | 50040-50046 |
| 6 | Drakes | Fire / Electric / Neutral | Nidhogg's Scion | 50050-50056 |
| 7 | Ents | Water / Grass / Neutral | Yggdrasil's Warden | 50060-50066 |
| 8 | Valkyries | Electric / Light / Neutral | Brynhildr Reborn | 50070-50076 |
| 9 | Draugr | Dark / Grass / Light | Helbound Overlord | 50080-50086 |
| 10 | Giants | Water / Dark / Neutral | Ymir's Descendant | 50090-50096 |
| 11 | Muspelheim | Fire / Dark / Electric | Surtr's Herald | 50100-50106 |
| 12 | Tideborn | Water / Electric / Neutral | Aegir's Leviathan | 50110-50116 |
| 13 | Rootkin | Grass / Light / Water | Idunn's Blessing | 50120-50126 |
| 14 | Stormkin | Electric / Fire / Dark | Hraesvelgr's Wrath | 50130-50136 |
| 15 | Hellhounds | Dark / Fire / Grass | Garmr Unchained | 50140-50146 |
| 16 | Bifrost | Light / Electric / Neutral | Heimdall's Champion | 50150-50156 |
| 17 | Freyja's Companions | Electric / Fire / Light | Freyja's Chosen | 50160-50166 |
| 18 | Celestial Horses | Light / Dark / Neutral | Celestial Stallion | 50170-50176 |
| 19 | Yggdrasil Watchers | Light / Grass / Neutral | Yggdrasil's Voice | 50180-50186 |
| 20 | Norse Sea Spirits | Water / Dark / Electric | Spirit of the Deep | 50190-50196 |
| 21 | Aesir's Beasts | Fire / Electric / Grass | Aesir's Champion | 50200-50206 |
| 22 | Primordial Beasts | Grass / Dark / Neutral | Primordial Guardian | 50210-50216 |
| 23 | Doom Heralds | Dark / Electric / Fire | Herald of Ragnarok | 50220-50226 |
| 24 | War Steeds | Neutral / Fire / Light | Steed of the Gods | 50230-50236 |
| 25 | Thor's Goats | Fire / Neutral / Light | Tanngrisnir Reborn | 50240-50246 |
| 26 | Dwarven Forgemasters | Fire / Neutral / Electric | Ivaldi's Masterwork | 50250-50256 |
| 27 | Norns | Water / Light / Dark | Norn Triumvirate | 50260-50266 |
| 28 | Trolls | Grass / Water / Neutral | Troll King | 50270-50276 |
| 29 | Ljosalfar | Light / Electric / Neutral | Alfheim's Radiance | 50280-50286 |
| 30 | Svartalfar | Dark / Fire / Grass | Svartalfheim's Shadow | 50290-50296 |
| 31 | Disir | Light / Dark / Neutral | Disir Matriarch | 50300-50306 |
| 32 | Fylgja | Fire / Water / Dark | Fylgja Ascendant | 50310-50316 |
| 33 | Huldrefolk | Dark / Grass / Neutral | Huldra Queen | 50320-50326 |
| 34 | Einherjar Warriors | Fire / Light / Neutral | Einherjar Eternal | 50330-50336 |
| 35 | Ratatoskr's Messengers | Electric / Neutral / Grass | Ratatoskr Prime | 50340-50346 |
| 36 | Naglfar's Crew | Dark / Water / Neutral | Naglfar's Admiral | 50350-50356 |
| 37 | Muspel Phoenixes | Fire / Electric / Light | Muspel Eternal | 50360-50366 |
| 38 | Ivaldi's Constructs | Fire / Electric / Neutral | Ivaldi's Masterwork | 50370-50376 |

### Submerge

**Submerge** is a delayed-emergence mechanic inspired by sea creatures lurking beneath the waves. When a minion Submerges, it becomes **untargetable and cannot attack** for a set number of turns. When it surfaces, it triggers a powerful effect.

| Rule | Detail |
|------|--------|
| **Duration** | 1-2 turns (set by the card) |
| **Untargetable** | Cannot be targeted by spells, battlecries, or attacks while submerged |
| **Board Space** | Still occupies a board slot while submerged |
| **Surface Effect** | Triggers automatically when the submerge timer expires |
| **Counter** | "Ginnungagap's Hunger" can target submerged minions (the only way to hit them) |

#### Submerge Cards

| Card | Mana | Stats | Rarity | Effect |
|------|------|-------|--------|--------|
| **Kraken of Ginnungagap** | 8 | 8/8 | Mythic | Battlecry: Submerge 2 turns. Surface: Deal 8 damage to all enemies. |
| **Kraken Spawn** | 3 | 2/3 | Rare | Battlecry: Submerge 1 turn. Surface: Gain +2/+2. |
| **Depths of the Void** | 4 | Spell | Epic | Submerge a friendly minion for 1 turn. Surface: +3/+3. |
| **Ginnungagap's Hunger** | 2 | Spell | Rare | Deal 5 damage to a Submerged minion. (Tech counter) |

### Coil

**Coil** is a persistent control mechanic inspired by the Norse lindworm (wingless serpent). When a minion Coils an enemy, that enemy's **Attack is set to 0** and it **cannot attack** as long as the Coil source is alive. Killing the Coil source frees the victim.

| Rule | Detail |
|------|--------|
| **Attack Lock** | Coiled minion's Attack is set to 0 |
| **Cannot Attack** | Coiled minion cannot attack while coiled |
| **One-to-One** | Each Coil source locks exactly one enemy |
| **Deathrattle Release** | When the Coil source dies, the coiled minion regains its original Attack |
| **Silence Counter** | Silencing the Coil source also frees the victim |

#### Coil Cards

| Card | Mana | Stats | Rarity | Effect |
|------|------|-------|--------|--------|
| **Lindworm, Wingless Terror** | 5 | 3/5 | Epic | Battlecry: Coil an enemy minion. Deathrattle: Free it. |
| **Young Lindworm** | 2 | 1/3 | Common | Battlecry: Coil an enemy with 2 or less Attack. |

---

## Status Effects

Status effects apply temporary conditions to pieces/heroes during combat.

| Effect | Semantic icon | Duration | Description |
|--------|------|----------|-------------|
| **Poisoned** | `poisoned` SVG | Ticks | Takes 3 damage at the start of its turn |
| **Burning** | `burning` SVG | Ticks | Takes 3 damage when attacking and deals increased damage |
| **Frozen** | `frozen` SVG | 1+ turns | Cannot attack while frozen |
| **Bleeding** | `bleeding` SVG | Varies | Takes additional damage when damaged |
| **Paralyzed** | `paralyzed` SVG | Varies | Has a chance to fail actions |
| **Weakened** | `weakened` SVG | Varies | Current attack is reduced |
| **Vulnerable** | `vulnerable` SVG | Varies | Takes additional damage from all sources |
| **Marked** | `marked` SVG | Varies | Can be targeted through stealth and protection |

---

## Element System

Heroes and pieces have elemental affinities that create strategic matchups.

### Element Wheel

```
Fire → Earth → Wind → Water → Fire
         
Holy ⟷ Shadow (mutual counter)
```

### Element Strengths

| Element | Strong Against | Weak Against |
|---------|----------------|--------------|
| 🔥 Fire | Earth | Water |
| 💧 Water | Fire | Wind |
| 🌪️ Wind | Water | Earth |
| 🌍 Earth | Wind | Fire |
| ✨ Holy | Shadow | Shadow |
| 🌑 Shadow | Holy | Holy |
| ⚪ Neutral | None | None |

### Elemental Advantage Bonus

When attacking with elemental advantage:
- **+2 Attack** on minions played during that combat
- **+2 Health** on the piece for that combat only
- **+20 Armor** that absorbs damage before HP

### Element Colors

| Element | Color Code |
|---------|------------|
| Fire | #ff6b35 (Orange-red) |
| Water | #4fc3f7 (Light blue) |
| Wind | #81c784 (Light green) |
| Earth | #a1887f (Brown) |
| Holy | #ffd54f (Gold) |
| Shadow | #9c27b0 (Purple) |
| Neutral | #9e9e9e (Gray) |

---

## Deck Building

### Minimum Requirements

To play Ragnarok, you only need **1 King + 4 Heroes** — that's it. Cards (minions, spells, weapons) are optional but give you a significant tactical advantage. A player with a well-built deck will have more options each turn than one playing heroes only.

### Base Edition Cards

All new players receive **45 free base cards** when they first start:
- 10 Mage cards (matched to Erik Flameheart)
- 10 Warrior cards (matched to Ragnar Ironside)
- 10 Priest cards (matched to Brynhild)
- 10 Rogue cards (matched to Sigurd)
- 5 neutral cards (universal)

Base cards are infinite supply — they are NOT NFTs and don't count toward the 2.7M collectible cap. They're slightly weaker than common-rarity cards but include a few "value gems" that keep starter decks competitive.

The 45 cards are delivered as a **single deterministic Starter Pack** claimed once per account. The pack content is fixed (no random draw) and sourced from the canonical entitlement table in `shared/schemas/starterEntitlement.ts`. After the pack opens, the new player picks an entry mode (Campaign / Single / Multiplayer) and starts playing. See [`docs/SET_AXIS.md`](SET_AXIS.md) for the category model and [`docs/RAGNAROK_PROTOCOL_V1.md`](RAGNAROK_PROTOCOL_V1.md) §15.2 for the protocol-level rejection rules that keep starter outside the on-chain pack flow.

### Deck Rules

- **6 cards** per hand (max)
- Deck size: **up to 30 cards** (can be fewer — even 0)
- Per-rarity copy limits: see Card Rarity table above (2 copies for common/rare/epic, 1 copy for mythic)
- Can include **class cards** and **neutral cards**
- Cannot include cards from other classes

### Highlander Decks

Special deck archetype with no duplicate cards:
- Enables powerful **Highlander effects** (unique one-of-a-kind rewards)
- Requires exactly 1 copy of each card
- Rewards unique deck building

### Deck Archetypes

| Archetype | Strategy |
|-----------|----------|
| **Aggro** | Fast, cheap minions. Win before turn 7. |
| **Midrange** | Balanced curve. Contest board, then finish. |
| **Control** | Removal and healing. Outlast opponent. |
| **Combo** | Build to specific card combination for massive damage. |
| **Tempo** | Efficient trades. Maximize mana each turn. |

### Army Selection (Ragnarok Chess)

For Ragnarok Chess mode, select heroes for each piece slot. You need **1 King + 4 Heroes** minimum to play. Building decks for each hero is optional but recommended:

| Slot | Options |
|------|---------|
| **King** | Choose from 9 Norse Kings (passive abilities) |
| **Queen** | Mage, Warlock, or Necromancer heroes |
| **Rook** | Warrior or Paladin heroes |
| **Bishop** | Priest or Druid heroes |
| **Knight** | Rogue or Hunter heroes |

---

## Treasury & Governance

Ragnarok uses a fully decentralized governance model built on Hive Layer 1 native multisig. No smart contracts, no centralized servers — pure blockchain authority management.

### How It Works

The game's economy is managed by two on-chain accounts:

| Account | Purpose | After Seal |
|---------|---------|------------|
| **@ragnarok-genesis** | One-time NFT creation (genesis → mint → seal) | Permanently bricked (threshold 255) |
| **@ragnarok-treasury** | Ongoing RUNE payouts, tournament rewards, development funds | Active forever, community-controlled |

### Genesis Ceremony (One-Time)

1. **Genesis broadcast**: Initialize card supply caps per the Card Rarity table above
2. **Mint batches**: Create all collectible NFT cards (~2,082 unique cards)
3. **Seal broadcast**: Permanently lock minting — no new NFTs can ever be created
4. **Authority brick**: Set all authority thresholds to 255 (unreachable) — the genesis account becomes cryptographically inert forever

Once sealed, even the original creators cannot mint new cards. The supply is permanently fixed on-chain.

### Treasury Multisig

The treasury is controlled by a **community multisig** — multiple signers must co-approve any transaction:

| Operation | Quorum Required |
|-----------|----------------|
| Transfer funds (HIVE/HBD) | **60%** of signers |
| Change authority (add/remove signers) | **80%** of signers |
| Emergency freeze | **Any single signer** |
| Unfreeze | **80%** supermajority |

### Becoming a Treasury Signer

**Top-150 Hive Witnesses** can join the treasury directly — their witness rank proves community trust.

**Non-witnesses** need 3+ vouches from existing treasury signers through the **Web of Trust (WoT)** system. This ensures only trusted community members control funds.

### Security Protections

| Protection | Detail |
|-----------|--------|
| **Spending caps** | Max $5 per transaction, $200 daily rolling cap |
| **Time delays** | Transfers >$1 delayed 1 hour; authority changes delayed 6 hours |
| **Veto window** | Any signer can cancel a delayed transaction before broadcast |
| **Anomaly detection** | Auto-freeze on suspicious patterns (burst transactions, amount spikes, unknown recipients) |
| **Self-healing** | Authority auto-corrects every 10 minutes if signers change |
| **Cooldown periods** | 7-day leave cooldown (30 days for frequent leavers) |

### Emergency Controls

- **Freeze**: Any single signer can instantly freeze all treasury operations (blocks everything)
- **Unfreeze**: Requires 80% of signers to vote (threshold locked at freeze time)
- **Veto**: Any signer can cancel a pending transaction during its delay window

### Audit Trail

Every treasury operation is logged both on-chain (immutable Hive transactions) and off-chain (signing request/response tracking). All Hive transactions are publicly visible on any block explorer.

### Treasury Page

Access the treasury management interface at `/treasury` in the game client. Signers can:
- View treasury status (balance, signer count, authority sync health)
- Join or leave the signer set
- Vouch for new signer candidates
- Sign or veto pending transactions
- Trigger emergency freeze/unfreeze

---

## Glossary

| Term | Definition |
|------|------------|
| **AoE** | Area of Effect - affects multiple targets |
| **Board** | The play area where minions are placed |
| **Buff** | Positive stat modification (+Attack, +Health) |
| **Debuff** | Negative stat modification (-Attack, -Health) |
| **Face** | Attacking the enemy hero directly |
| **Empty Deck** | When your deck runs out, you simply cannot draw more cards. There is no fatigue damage and no card burn — plan your resources wisely |
| **Full Hand** | When your hand is full, draw attempts are skipped — no cards are destroyed |
| **Hand** | Cards currently held (max 6) |
| **Hole Cards** | Your 2 private poker cards |
| **HP** | Health Points |
| **Lethal** | Enough damage to kill the opponent |
| **Mana** | Resource used to play cards |
| **Minion** | A creature card on the board |
| **OTK** | One Turn Kill - winning in a single turn |
| **Pot** | Total HP committed in poker combat |
| **Showdown** | Final hand comparison in poker combat |
| **Stamina** | Resource for poker betting (HP ÷ 10) |
| **Token** | Non-collectible minion created by effects |
| **Trade** | Attacking enemy minion with your minion |

---

## Version History

| Version | Date | Changes |
|---------|------|---------|
| 1.0 | Jan 2026 | Initial rulebook release |

---

*This rulebook is part of the Ragnarok Combat Arena open-source project.*
*For technical documentation, see CLAUDE.md*
