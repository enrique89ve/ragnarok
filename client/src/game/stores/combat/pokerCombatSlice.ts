/**
 * PokerCombatSlice - Poker combat state and actions
 * 
 * Manages all poker-related gameplay including betting, hands, and resolution.
 */

import { StateCreator } from 'zustand';
import {
  PokerCombatState,
  CombatPhase as PokerCombatPhase,
  CombatAction,
  PokerCard,
  PlayerCombatState,
  EvaluatedHand,
  CombatResolution,
  PetData,
  createPokerDeck,
  shuffleDeck,
  DEFAULT_BLIND_CONFIG,
  PokerPosition,
  PokerHandRank,
  HAND_RANK_NAMES,
  ElementBuff,
  PokerCombatDeterministicOptions
} from '../../types/PokerCombatTypes';
import {
  getActivePlayerForPhase,
  validateActivePlayer,
  type ActivePlayerContext
} from './activePlayerUtils';
import { BLINDS } from '../../combat/modules/BettingEngine';
import { 
  PokerState, 
  PokerPhase, 
  CombatLogEntry,
  PokerCombatSlice,
  UnifiedCombatStore
} from './types';
import { getElementAdvantage } from '../../utils/elements';
import { growCombatHpMax } from '../../combat/combatHp';
import type { PokerActionOrigin } from '@shared/p2p-wire/combat';
import { deriveDefendStaminaAfterAction } from '@shared/protocol-core/pokerActionPolicy';
import { MAX_ARMOR, validatePokerResourceInvariants, type ResourceInvariantViolation } from '@shared/protocol-core/gameLimits';
import { getCachedHandEvaluation, clearHandCache } from '../../utils/poker/handCache';
import {
  applyPokerHpDelta,
  applyPokerHpDeltaOnSlot,
  applyPokerHeroDamage,
  commitPokerHp,
  growPokerHpMax,
  pokerHpChannelId,
  readPokerHeroHealth,
  readPokerStakedHp,
  settlePokerHp,
  settleResolvedPokerHp,
  uncommitPokerHp,
} from '../../combat/pokerCombatHp';
import { notifyHeroHpCredit, notifyOpponentHpDebit, notifyPokerHeroHpDebit } from '../../combat/notifyCombatHp';
import { compareHands } from '../../combat/modules/HandEvaluator';
import { debug } from '../../config/debugConfig';
import { applyStaminaShield, getExtraFoldPenalty } from '../../utils/poker/pokerSpellUtils';
import { cryptoRng, seededRngFromString } from '../../utils/seededRng';
import {
  createNotarizedPokerTurnClock,
  createPokerTurnClock,
	createReceivedPokerTurnClock,
	getPokerTurnRemainingSeconds,
	isTimedPokerDecisionPhase,
	POKER_TURN_CLOCK_NOTARY_OWNER_ID,
	UNIVERSAL_POKER_TURN_CLOCK_POLICY,
	type PokerTurnIdentityInput,
} from '@shared/p2p-wire/pokerTurnClock';
import { validatePokerActionIntent } from '../../combat/rules/pokerActionRules';

function grantElementHealth(pet: PetData, bonus: number): PetData {
  if (bonus <= 0) return pet;
  const grown = growCombatHpMax({
    current: pet.stats.currentHealth,
    max: pet.stats.maxHealth,
    committed: 0,
  }, bonus);
  return {
    ...pet,
    stats: {
      ...pet.stats,
      currentHealth: grown.after.current,
      maxHealth: grown.after.max,
    },
  };
}
import { isOpeningMulliganGatingPoker } from '../../utils/mulliganUtils';

function readOpeningMulliganGate(): boolean {
	const gs = (globalThis as Record<string, unknown>).__ragnarokGameStore as
		| { getState: () => { gameState?: Parameters<typeof isOpeningMulliganGatingPoker>[0] } }
		| undefined;
	return isOpeningMulliganGatingPoker(gs?.getState()?.gameState);
}
import {
	emitCommunityCardRevealed,
	emitPhaseEntered,
	emitStaminaChanged,
	emitWagerActivatedFromMinion,
	isShowdownResolvedWagerType,
	type StaminaChangeReason,
	type WagerType,
} from '../../combat/vfx/events';

function findPokerResourceViolation(state: PokerCombatState): ResourceInvariantViolation | null {
	for (const participant of [state.player, state.opponent]) {
		const violation = validatePokerResourceInvariants({
			manaCurrent: participant.mana,
			manaMax: participant.maxMana,
			armor: participant.heroArmor,
			currentHealth: participant.pet.stats.currentHealth,
			maxHealth: participant.pet.stats.maxHealth,
			currentStamina: participant.pet.stats.currentStamina,
			maxStamina: participant.pet.stats.maxStamina,
		});
		if (violation) return violation;
	}
	return null;
}

// ── v1.1: Wager Keyword Utilities ──

interface WagerEffect {
	type: WagerType;
	value?: number;
	damage?: number;
	chance?: number;
	multiplierBonus?: number;
	selfDamage?: number;
	bonusDamage?: number;
	buffAttack?: number;
	minRank?: number;
	drawCount?: number;
	ranks?: number;
}

function getTurnDurationMs(_state: Pick<PokerCombatState, 'maxTurnTime'>): number {
	return UNIVERSAL_POKER_TURN_CLOCK_POLICY.durationMs;
}

function getTurnIdentity(state: PokerCombatState): PokerTurnIdentityInput {
  return {
    combatId: state.combatId,
    phase: state.phase,
    activePlayerId: state.activePlayerId,
    actionsThisRound: state.actionsThisRound,
  };
}

function applyLocalPokerTurnClock(state: PokerCombatState, nowMs = Date.now()): PokerCombatState {
	const clock = createPokerTurnClock({
    ...getTurnIdentity(state),
    nowMs,
    durationMs: getTurnDurationMs(state),
  });
	if (!clock) {
    return {
      ...state,
      turnId: null,
      turnStartedAtMs: null,
      turnDeadlineAtMs: null,
      turnClockOwnerId: null,
      turnTimer: state.maxTurnTime,
    };
	}
	if (
		state.turnId === clock.turnId
		&& state.turnStartedAtMs !== null
		&& state.turnDeadlineAtMs !== null
	) {
		return {
			...state,
			turnTimer: getPokerTurnRemainingSeconds({ nowMs, deadlineAtMs: state.turnDeadlineAtMs }),
		};
	}
	return {
    ...state,
    turnId: clock.turnId,
    turnStartedAtMs: clock.startedAtMs,
    turnDeadlineAtMs: clock.deadlineAtMs,
    turnClockOwnerId: null,
    turnTimer: getPokerTurnRemainingSeconds({ nowMs, deadlineAtMs: clock.deadlineAtMs }),
  };
}

function getActiveWagerEffects(playerType: 'player' | 'opponent'): WagerEffect[] {
	try {
		const store = (globalThis as Record<string, any>).__ragnarokGameStore;
		const gameState = store?.getState()?.gameState;
		if (!gameState) return [];
		const bf = gameState.players?.[playerType]?.battlefield || [];
		return bf
			.map((m: any) => m.card?.wagerEffect as WagerEffect | undefined)
			.filter(Boolean) as WagerEffect[];
	} catch { return []; }
}

function hasWagerEffect(playerType: 'player' | 'opponent', effectType: string): WagerEffect | undefined {
	return getActiveWagerEffects(playerType).find(w => w.type === effectType);
}

function closeAllInBetting(state: PokerCombatState, force = false): PokerCombatState {
	const playerAllIn = state.player.pet.stats.currentHealth === 0;
	const opponentAllIn = state.opponent.pet.stats.currentHealth === 0;
	if (!force && !state.isAllInShowdown && !playerAllIn && !opponentAllIn) return state;

	const unmatched = state.player.hpCommitted - state.opponent.hpCommitted;
	if (
		state.isAllInShowdown && unmatched === 0 && state.activePlayerId === null
		&& state.player.isReady && state.opponent.isReady
	) return state;
	if (!force && !state.isAllInShowdown) {
		const responder = unmatched > 0 ? state.opponent : state.player;
		if (unmatched !== 0 && responder.pet.stats.currentHealth > 0) {
			return state.activePlayerId === responder.playerId ? state : { ...state, activePlayerId: responder.playerId };
		}
	}

	let settled = state;
	if (unmatched !== 0) {
		const overbettor = unmatched > 0 ? state.player : state.opponent;
		const refunded = uncommitPokerHp(state, overbettor.playerId, Math.abs(unmatched));
		if (refunded) {
			settled = {
				...refunded.state,
				pot: state.pot - Math.abs(unmatched),
				currentBet: Math.min(state.player.hpCommitted, state.opponent.hpCommitted),
			};
		}
	}
	return {
		...settled,
		isAllInShowdown: true,
		activePlayerId: null,
		player: { ...settled.player, isReady: true },
		opponent: { ...settled.opponent, isReady: true },
	};
}

function postPokerBlinds(state: PokerCombatState): PokerCombatState {
	if (state.phase !== PokerCombatPhase.PRE_FLOP || state.blindsPosted) return state;

	const doubled = hasWagerEffect('player', 'double_blinds_bonus_multiplier')
		|| hasWagerEffect('opponent', 'double_blinds_bonus_multiplier');
	const multiplier = doubled ? 2 : 1;
	const smallBlind = state.blindConfig.smallBlind * multiplier;
	const bigBlind = state.blindConfig.bigBlind * multiplier;
	let next = state;
	for (const side of ['player', 'opponent'] as const) {
		const playerId = state[side].playerId;
		const position = side === 'player' ? state.playerPosition : state.opponentPosition;
		const ante = applyPokerHpDelta(next, playerId, -state.blindConfig.ante);
		if (ante) {
			next = { ...ante.state, [side]: { ...ante.state[side], antePaid: -ante.transition.applied } };
		}
		next = commitPokerHp(next, playerId, position === 'small_blind' ? smallBlind : bigBlind)?.state ?? next;
	}
	const antePaid = (next.player.antePaid ?? 0) + (next.opponent.antePaid ?? 0);
	return closeAllInBetting({
		...next,
		pot: antePaid + next.player.hpCommitted + next.opponent.hpCommitted,
		currentBet: Math.max(next.player.hpCommitted, next.opponent.hpCommitted),
		minBet: bigBlind,
		blindsPosted: true,
	});
}

/** UI wager queries — components call these to check visual effects */
export function shouldRevealOpponentCards(): boolean {
	return !!hasWagerEffect('player', 'reveal_opponent_hole_cards');
}
export function shouldPeekNextCard(): boolean {
	return !!hasWagerEffect('player', 'peek_next_community_card');
}
export function shouldHideOpponentActions(): boolean {
	return !!hasWagerEffect('opponent', 'hide_bet_actions');
}

/**
 * Evaluate poker hand with caching for performance.
 * Delegates to HandEvaluator.ts via the cache utility.
 * 
 * Changed: Removed duplicate hand evaluation logic (was 140 lines).
 * Now uses centralized HandEvaluator.ts with caching layer.
 */
export const evaluatePokerHand = (holeCards: PokerCard[], communityCards: PokerCard[]): EvaluatedHand => {
  return getCachedHandEvaluation(holeCards, communityCards);
};

function createShuffledPokerDeck(seedKey?: string): PokerCard[] {
  const rng = seedKey ? seededRngFromString(seedKey) : cryptoRng;
  return shuffleDeck(createPokerDeck(), rng);
}

export function getShowdownCoinFlipRoll(input: {
  readonly combatId: string;
  readonly deterministicDeckSeed?: string;
  readonly handNumber?: number;
  readonly playerId: string;
  readonly index: number;
}): number {
  const seed = [
    input.deterministicDeckSeed ?? 'local',
    input.combatId,
    input.handNumber ?? 0,
    'showdown_coin_flip',
    input.playerId,
    input.index,
  ].join(':');
  return seededRngFromString(seed)();
}

function dealCanonicalHoleCards(
  deck: PokerCard[],
  playerRole?: PokerCombatDeterministicOptions['playerRole']
): { playerHoleCards: PokerCard[]; opponentHoleCards: PokerCard[] } {
  const firstRoleCards = [deck.pop()!, deck.pop()!];
  const secondRoleCards = [deck.pop()!, deck.pop()!];

  if (playerRole === 'defender') {
    return {
      playerHoleCards: secondRoleCards,
      opponentHoleCards: firstRoleCards,
    };
  }

  return {
    playerHoleCards: firstRoleCards,
    opponentHoleCards: secondRoleCards,
  };
}

/**
 * Compare tiebreakers between two hands.
 * Returns positive if a > b, negative if a < b, 0 if equal.
 */
function compareTieBreakers(a: number[], b: number[]): number {
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    const aVal = a[i] || 0;
    const bVal = b[i] || 0;
    if (aVal > bVal) return 1;
    if (aVal < bVal) return -1;
  }
  return 0;
}

export const createPokerCombatSlice: StateCreator<
  UnifiedCombatStore,
  [],
  [],
  PokerCombatSlice
> = (set, get) => ({
  pokerState: null,
  pokerCombatState: null,
  pokerDeck: [],
  pokerIsActive: false,
  mulliganComplete: false,
  isTransitioningHand: false,
  pokerHandsWonPlayer: 0,
  pokerHandsWonOpponent: 0,
  lastResolvedPokerHand: null,
  pokerSlotsSwapped: false,

  setPokerSlotsSwapped: (swapped) => set({ pokerSlotsSwapped: swapped }),

  initializePoker: () => {
    set({
      combatPhase: 'POKER_BETTING',
      pokerState: {
        phase: 'FAITH',
        pot: 0,
        playerHoleCards: [],
        opponentHoleCards: [],
        communityCards: [],
        playerBet: 0,
        opponentBet: 0,
        currentBetToMatch: 0,
        isPlayerTurn: true,
        lastAction: null,
      },
    });
  },

  setPokerPhase: (phase) => {
    const current = get().pokerState;
    if (current) {
      set({
        pokerState: { ...current, phase },
      });
    }
  },

  dealCommunityCards: (cards) => {
    const current = get().pokerState;
    if (current) {
      set({
        pokerState: {
          ...current,
          communityCards: [...current.communityCards, ...cards],
        },
      });
    }
  },

  placeBet: (player, amount) => {
    const current = get().pokerState;
    if (!current) return;

    // v1.1: Wager — Pot Raiser increases min bet for both players
    const potRaiser = hasWagerEffect('player', 'increase_min_bet') || hasWagerEffect('opponent', 'increase_min_bet');
    const minBetBonus = potRaiser?.value ?? 0;
    const effectiveAmount = Math.max(amount, minBetBonus);

    // v1.1: Wager — Reckless Bettor doubles blinds
    // (applied at blind-posting time, but noted here for visibility)

    const updates: Partial<PokerState> = {
      pot: current.pot + effectiveAmount,
      lastAction: `${player} bet ${effectiveAmount}`,
      isPlayerTurn: player === 'player' ? false : true,
    };

    if (player === 'player') {
      updates.playerBet = current.playerBet + effectiveAmount;
    } else {
      updates.opponentBet = current.opponentBet + effectiveAmount;
    }

    updates.currentBetToMatch = Math.max(
      updates.playerBet ?? current.playerBet,
      updates.opponentBet ?? current.opponentBet
    );

    set({ pokerState: { ...current, ...updates } });
  },

  fold: (player) => {
    const current = get().pokerState;
    if (current) {
      // v1.1: Wager — Cautious Dealer reduces fold penalty
      const cautious = hasWagerEffect(player, 'reduce_fold_penalty');
      const foldReduction = cautious?.value ?? 0;

      // v1.1: Wager — Norn's Witness heals opponent hero if you fold
      const opponent = player === 'player' ? 'opponent' : 'player';
      const nornWitness = hasWagerEffect(opponent, 'on_opponent_fold_heal');
      if (nornWitness) {
        debug.log(`[Wager] Norn's Witness: heal ${opponent} for ${nornWitness.value} on fold`);
        // Heal applied in showdown resolution
      }

      set({
        pokerState: {
          ...current,
          lastAction: `${player} folded${foldReduction > 0 ? ` (penalty -${foldReduction})` : ''}`,
        },
        combatPhase: 'RESOLUTION',
      });
    }
  },

  endPokerRound: (winnerId, damage) => {
    const tick = get()._nextLogTick();
    get().addLogEntry({
      id: `poker_end_${tick}`,
      timestamp: tick,
      type: 'poker',
      message: `${winnerId} wins poker round, deals ${damage} damage`,
    });
    set({
      pokerState: null,
      combatPhase: 'CHESS_MOVEMENT',
    });
  },

  initializePokerCombat: (
    playerId: string,
    playerName: string,
    playerPet: PetData,
    opponentId: string,
    opponentName: string,
    opponentPet: PetData,
    skipMulligan = false,
    playerKingId?: string,
    opponentKingId?: string,
    firstStrikeTarget?: 'player' | 'opponent',
    deterministic?: PokerCombatDeterministicOptions
  ) => {
    clearHandCache();
    let deck = createShuffledPokerDeck(deterministic?.deckSeed);
    
    let playerHoleCards: PokerCard[] = [];
    let opponentHoleCards: PokerCard[] = [];
    
    if (skipMulligan) {
      const dealt = dealCanonicalHoleCards(deck, deterministic?.playerRole);
      playerHoleCards = dealt.playerHoleCards;
      opponentHoleCards = dealt.opponentHoleCards;
    }
    
    const playerPosition: PokerPosition = deterministic?.playerRole === 'defender'
      ? 'big_blind'
      : 'small_blind';
    const opponentPosition: PokerPosition = playerPosition === 'small_blind'
      ? 'big_blind'
      : 'small_blind';
    const openerIsPlayer = playerPosition === 'small_blind';
    const minBet = DEFAULT_BLIND_CONFIG.bigBlind;
    
    const FIRST_STRIKE_DAMAGE = 15;
	let startingPhase = skipMulligan ? PokerCombatPhase.PRE_FLOP : PokerCombatPhase.MULLIGAN;
    if (firstStrikeTarget) {
      startingPhase = PokerCombatPhase.FIRST_STRIKE;
    }
    
    const playerElement = playerPet.stats.element;
    const opponentElement = opponentPet.stats.element;
    
    const playerAdvantage = getElementAdvantage(playerElement, opponentElement);
    const opponentAdvantage = getElementAdvantage(opponentElement, playerElement);
    
    const playerElementBuff: ElementBuff = {
      hasAdvantage: playerAdvantage.hasAdvantage,
      attackBonus: playerAdvantage.attackBonus,
      healthBonus: playerAdvantage.healthBonus,
      armorBonus: playerAdvantage.armorBonus
    };
    
    const opponentElementBuff: ElementBuff = {
      hasAdvantage: opponentAdvantage.hasAdvantage,
      attackBonus: opponentAdvantage.attackBonus,
      healthBonus: opponentAdvantage.healthBonus,
      armorBonus: opponentAdvantage.armorBonus
    };
    
    const playerPetCopy = grantElementHealth(JSON.parse(JSON.stringify(playerPet)), playerAdvantage.healthBonus);
    const opponentPetCopy = grantElementHealth(JSON.parse(JSON.stringify(opponentPet)), opponentAdvantage.healthBonus);
    
    const playerManaBoost = get().consumePendingManaBoost('player');
    const opponentManaBoost = get().consumePendingManaBoost('opponent');
    
	    // All starting phases (MULLIGAN, PRE_FLOP, FIRST_STRIKE) begin with isReady: false.
    const playerCombatState: PlayerCombatState = {
      playerId,
      playerName,
      pet: playerPetCopy,
      holeCards: playerHoleCards,
      hpCommitted: 0,
      wentAllIn: false,
      preBlindHealth: playerPetCopy.stats.currentHealth,
      heroArmor: playerAdvantage.hasAdvantage ? playerAdvantage.armorBonus : 0,
      statusEffects: [],
      mana: 1 + playerManaBoost,
      maxMana: 9,
      isReady: false,
      elementBuff: playerElementBuff
    };
    
    const opponentCombatState: PlayerCombatState = {
      playerId: opponentId,
      playerName: opponentName,
      pet: opponentPetCopy,
      holeCards: opponentHoleCards,
      hpCommitted: 0,
      wentAllIn: false,
      preBlindHealth: opponentPetCopy.stats.currentHealth,
      heroArmor: opponentAdvantage.hasAdvantage ? opponentAdvantage.armorBonus : 0,
      statusEffects: [],
      mana: 1 + opponentManaBoost,
      maxMana: 9,
      isReady: false,
      elementBuff: opponentElementBuff
    };
    
    if (playerManaBoost > 0 || opponentManaBoost > 0) {
      debug.combat('[PokerCombat] Applied mana boosts from Divine Command:', { playerManaBoost, opponentManaBoost });
    }
    
    // Use centralized utility for activePlayerId initialization
    const activePlayerCtx: ActivePlayerContext = { playerPosition, playerId, opponentId };
    const initialActivePlayerId = getActivePlayerForPhase(startingPhase, activePlayerCtx);
    validateActivePlayer(startingPhase, initialActivePlayerId, 'initializePokerCombat');
    
    const combatState: PokerCombatState = applyLocalPokerTurnClock(postPokerBlinds({
      combatId: deterministic?.combatId ?? `combat_${get()._nextLogTick()}`,
      handNumber: 0,
      phase: startingPhase,
      player: playerCombatState,
      opponent: opponentCombatState,
      communityCards: { faith: [] },
      currentBet: 0,
      pot: 0,
      turnTimer: 60,
      maxTurnTime: 60,
      turnId: null,
      turnStartedAtMs: null,
      turnDeadlineAtMs: null,
      actionHistory: [],
      minBet,
      openerIsPlayer,
      preflopBetMade: false,
      blindConfig: DEFAULT_BLIND_CONFIG,
      playerPosition,
      opponentPosition,
      blindsPosted: false,
      isAllInShowdown: false,
      activePlayerId: initialActivePlayerId,
      actionsThisRound: 0,
      firstStrike: firstStrikeTarget ? {
        damage: FIRST_STRIKE_DAMAGE,
        target: firstStrikeTarget,
        completed: false
      } : undefined,
	      spellPetPhaseStartTime: undefined,
      deterministicDeckSeed: deterministic?.deckSeed,
      deterministicPlayerRole: deterministic?.playerRole
    }));
    
    set({
      pokerCombatState: combatState,
      pokerDeck: deck,
      pokerIsActive: true,
      mulliganComplete: skipMulligan,
      isTransitioningHand: false,
      combatPhase: 'POKER_BETTING',
      pokerHandsWonPlayer: 0,
      pokerHandsWonOpponent: 0,
      lastResolvedPokerHand: null,
    });
    
    const initTick = get()._nextLogTick();
    get().addLogEntry({
      id: `poker_init_${initTick}`,
      timestamp: initTick,
      type: 'poker',
      message: `Poker combat initialized: ${playerName} vs ${opponentName}`
    });

    // Post-commit: phase drama fires for the opening phase too (legacy
    // usePokerDrama edge-detection played it on first mount).
    emitPhaseEntered({ phase: startingPhase });
  },

  completeFirstStrike: () => {
    debug.combat('[PokerCombatSlice] completeFirstStrike called');
    if (readOpeningMulliganGate()) return;
    const state = get();
    if (!state.pokerCombatState || !state.pokerCombatState.firstStrike) {
      debug.combat('[PokerCombatSlice] No firstStrike state, returning early');
      return;
    }
    if (state.pokerCombatState.firstStrike.completed) {
      debug.combat('[PokerCombatSlice] FirstStrike already completed, returning early');
      return;
    }
    
    const { damage, target } = state.pokerCombatState.firstStrike;
    const struck = applyPokerHpDeltaOnSlot(state.pokerCombatState, target, -damage);
    const struckState = struck?.state ?? state.pokerCombatState;
    const targetAfter = target === 'player' ? struckState.player : struckState.opponent;
    const floorHealth = Math.max(1, targetAfter.pet.stats.currentHealth);
    const floored = settlePokerHp(struckState, pokerHpChannelId(struckState, target), floorHealth);
    const flooredState = floored?.state ?? struckState;
    if (struck) notifyOpponentHpDebit(state.pokerCombatState, struck, 'first-strike');

    const updatedTargetState = {
      ...(target === 'player' ? flooredState.player : flooredState.opponent),
      preBlindHealth: floorHealth
    };
    
	    const nextPhase = state.mulliganComplete ? PokerCombatPhase.PRE_FLOP : PokerCombatPhase.MULLIGAN;
    debug.combat(`[PokerCombatSlice] First strike damage ${damage} applied to ${target}, transitioning to phase: ${nextPhase}`);
    
	    // Enter next phase with isReady: false.
    const playerState = target === 'player' ? updatedTargetState : state.pokerCombatState.player;
    const opponentState = target === 'opponent' ? updatedTargetState : state.pokerCombatState.opponent;
    
    // Use centralized utility for activePlayerId
    const ctx: ActivePlayerContext = {
      playerPosition: state.pokerCombatState.playerPosition,
      playerId: state.pokerCombatState.player.playerId,
      opponentId: state.pokerCombatState.opponent.playerId
    };
    const newActivePlayerId = getActivePlayerForPhase(nextPhase, ctx);
    validateActivePlayer(nextPhase, newActivePlayerId, 'completeFirstStrike');
    
    set({
      pokerCombatState: applyLocalPokerTurnClock(postPokerBlinds({
        ...state.pokerCombatState,
        phase: nextPhase,
        spellPetPhaseStartTime: undefined,
        activePlayerId: newActivePlayerId,
        actionsThisRound: 0,
        player: {
          ...playerState,
          isReady: false
        },
        opponent: {
          ...opponentState,
          isReady: false
        },
        firstStrike: {
          ...state.pokerCombatState.firstStrike,
          completed: true
        }
      }))
    });
    
    const firstStrikeTick = get()._nextLogTick();
    get().addLogEntry({
      id: `first_strike_${firstStrikeTick}`,
      timestamp: firstStrikeTick,
      type: 'attack',
      message: `First strike! ${target === 'player' ? 'Player' : 'Opponent'} takes ${damage} damage`
    });

	    // Post-commit: shake on the MULLIGAN/first poker turn transition.
    emitPhaseEntered({ phase: nextPhase });
  },

  completeMulligan: () => {
    if (readOpeningMulliganGate()) return;
    const state = get();
    if (!state.pokerCombatState || state.mulliganComplete) return;
    
    let deck = [...state.pokerDeck];
    const dealt = dealCanonicalHoleCards(deck, state.pokerCombatState.deterministicPlayerRole);
    const playerHoleCards = dealt.playerHoleCards;
    const opponentHoleCards = dealt.opponentHoleCards;
    
    // Use centralized utility for activePlayerId
    const ctx: ActivePlayerContext = {
      playerPosition: state.pokerCombatState.playerPosition,
      playerId: state.pokerCombatState.player.playerId,
      opponentId: state.pokerCombatState.opponent.playerId
    };
	    const newActivePlayerId = getActivePlayerForPhase(PokerCombatPhase.PRE_FLOP, ctx);
	    validateActivePlayer(PokerCombatPhase.PRE_FLOP, newActivePlayerId, 'completeMulligan');
    
	    // Enter the first poker turn with isReady: false.
    set({
      pokerCombatState: applyLocalPokerTurnClock(postPokerBlinds({
        ...state.pokerCombatState,
	        phase: PokerCombatPhase.PRE_FLOP,
        spellPetPhaseStartTime: undefined,
        activePlayerId: newActivePlayerId,
        actionsThisRound: 0,
        player: {
          ...state.pokerCombatState.player,
          holeCards: playerHoleCards,
          isReady: false
        },
        opponent: {
          ...state.pokerCombatState.opponent,
          holeCards: opponentHoleCards,
          isReady: false
        }
      })),
      pokerDeck: deck,
      mulliganComplete: true
    });

	    // Post-commit: shake on the first poker turn transition.
	    emitPhaseEntered({ phase: PokerCombatPhase.PRE_FLOP });
  },

  performPokerAction: (
    playerId: string,
    action: CombatAction,
    hpCommitment?: number,
    origin: PokerActionOrigin = 'player',
    nowMs?: number,
  ) => {
    if (readOpeningMulliganGate()) return;
    const state = get();
    if (!state.pokerCombatState) return;
	const beforeResourceViolation = findPokerResourceViolation(state.pokerCombatState);
	if (beforeResourceViolation) {
		debug.combat('[performPokerAction] REJECTED: resource invariant violated', beforeResourceViolation);
		return;
	}

    const validation = validatePokerActionIntent({
      combatState: state.pokerCombatState,
      playerId,
      action,
      hpCommitment,
		  nowMs: nowMs ?? Date.now(),
		  origin,
    });
    if (!validation.ok) {
      debug.combat('[performPokerAction] REJECTED:', {
        playerId,
        action,
        reason: validation.reason,
      });
      return;
    }

    let newState = { ...state.pokerCombatState, actionHistory: [...state.pokerCombatState.actionHistory] };
	let nextPokerSpellState = state.pokerSpellState;
    const permissions = validation.permissions;
    const actionHpCommitment = validation.hpCommitment ?? 0;

    if (newState.player.playerId === newState.opponent.playerId) {
      debug.combat('[performPokerAction] REJECTED: HP channels collided');
      return;
    }

    const markAction = (combat: typeof newState): typeof newState => ({
      ...combat,
      player: combat.player.playerId === playerId
        ? { ...combat.player, currentAction: action }
        : combat.player,
      opponent: combat.opponent.playerId === playerId
        ? { ...combat.opponent, currentAction: action }
        : combat.opponent,
    });
    newState = markAction(newState);

    const actingAfter = (combat: typeof newState) => (
      combat.player.playerId === playerId ? combat.player : combat.opponent
    );
    const staminaBeforeAction = actingAfter(newState).pet.stats.currentStamina;
    let foldShieldAbsorbed = 0;
    let foldCurseApplied = false;
    
    switch (action) {
      case CombatAction.ATTACK:
        if (actionHpCommitment > 0) {
          const committed = commitPokerHp(newState, playerId, actionHpCommitment);
          if (!committed) return;
          newState = committed.state;
          newState.pot += -committed.transition.applied;
          newState.currentBet = Math.max(newState.currentBet, committed.transition.after.committed);
          newState.minBet = Math.max(permissions.minBet, actionHpCommitment);
          newState.preflopBetMade = true;
          const betStaCost = Math.ceil(actionHpCommitment / 10);
          if (betStaCost > 0) {
            const actor = actingAfter(newState);
            const nextStamina = Math.max(0, actor.pet.stats.currentStamina - betStaCost);
            newState = actor.playerId === newState.player.playerId
              ? { ...newState, player: { ...actor, pet: { ...actor.pet, stats: { ...actor.pet.stats, currentStamina: nextStamina } } } }
              : { ...newState, opponent: { ...actor, pet: { ...actor.pet, stats: { ...actor.pet.stats, currentStamina: nextStamina } } } };
            debug.combat(`[STA] ${playerId} bet ${actionHpCommitment} HP: -${betStaCost} STA`);
          }
          if (!newState.blindsPosted) {
            newState.blindsPosted = true;
          }
        }
        break;

      case CombatAction.COUNTER_ATTACK:
        {
          const actualTotal = permissions.toCall + actionHpCommitment;
          const committed = commitPokerHp(newState, playerId, actualTotal);
          if (!committed) return;
          newState = committed.state;
          newState.pot += -committed.transition.applied;
          newState.currentBet = Math.max(newState.currentBet, committed.transition.after.committed);
          newState.minBet = Math.max(permissions.minBet, actionHpCommitment);
          newState.preflopBetMade = true;
          const raiseStaCost = Math.ceil(actionHpCommitment / 10);
          if (raiseStaCost > 0) {
            const actor = actingAfter(newState);
            const nextStamina = Math.max(0, actor.pet.stats.currentStamina - raiseStaCost);
            newState = actor.playerId === newState.player.playerId
              ? { ...newState, player: { ...actor, pet: { ...actor.pet, stats: { ...actor.pet.stats, currentStamina: nextStamina } } } }
              : { ...newState, opponent: { ...actor, pet: { ...actor.pet, stats: { ...actor.pet.stats, currentStamina: nextStamina } } } };
            debug.combat(`[STA] ${playerId} raised ${actualTotal} HP: -${raiseStaCost} STA`);
          }
          if (!newState.blindsPosted) {
            newState.blindsPosted = true;
          }
        }
        break;
        
      case CombatAction.ENGAGE:
        const toMatch = permissions.callAmount;
        if (toMatch > 0) {
          const committed = commitPokerHp(newState, playerId, toMatch);
          if (!committed) return;
          newState = committed.state;
          newState.pot += -committed.transition.applied;
        }
        if (!newState.blindsPosted) {
          newState.blindsPosted = true;
        }
        break;
        
      case CombatAction.BRACE:
        const folderIsPlayer = playerId === newState.player.playerId;
        const folderSide: 'player' | 'opponent' = folderIsPlayer ? 'player' : 'opponent';
        
        // Force blind posting if folding before FAITH phase (e.g. during PRE_FLOP)
        // This ensures the folder always loses at least their blind HP
        if (!newState.blindsPosted) {
          const sbBlind = newState.blindConfig?.smallBlind || BLINDS.SB;
          const bbBlind = newState.blindConfig?.bigBlind || BLINDS.BB;
          const sbChannelId = newState.playerPosition === 'small_blind'
            ? newState.player.playerId
            : newState.opponent.playerId;
          const bbChannelId = newState.playerPosition === 'big_blind'
            ? newState.player.playerId
            : newState.opponent.playerId;
          const sbPosted = commitPokerHp(newState, sbChannelId, sbBlind);
          if (sbPosted) newState = sbPosted.state;
          const bbPosted = commitPokerHp(newState, bbChannelId, bbBlind);
          if (bbPosted) newState = bbPosted.state;
          const sbAmount = sbPosted ? -sbPosted.transition.applied : 0;
          const bbAmount = bbPosted ? -bbPosted.transition.applied : 0;
          newState.pot += sbAmount + bbAmount;
          newState.currentBet = bbAmount;
          newState.blindsPosted = true;
          
          debug.combat(`[BRACE] Force-posted blinds before fold: SB=${sbAmount}, BB=${bbAmount}`);
        }
        
        // Base fold STA penalty
        let foldStaPenalty = 1;
        
        // Check fold curse from spell state (extra -1 STA)
        const spellState = nextPokerSpellState;
        if (spellState) {
          const extraCurse = getExtraFoldPenalty(spellState, folderSide);
          foldCurseApplied = extraCurse > 0;
          foldStaPenalty += extraCurse;
          
          // Apply stamina shield absorption
          const preShieldPenalty = foldStaPenalty;
          const shieldResult = applyStaminaShield(spellState, folderSide, foldStaPenalty);
          foldShieldAbsorbed = Math.max(0, preShieldPenalty - shieldResult.reducedPenalty);
          foldStaPenalty = shieldResult.reducedPenalty;
          
          // Update spell state if shield was consumed
          if (shieldResult.newState !== spellState) {
            nextPokerSpellState = shieldResult.newState;
          }
        }
        
        // Deduct STA from folder
        if (foldStaPenalty > 0) {
          const actor = actingAfter(newState);
          const nextStamina = Math.max(0, actor.pet.stats.currentStamina - foldStaPenalty);
          newState = actor.playerId === newState.player.playerId
            ? { ...newState, player: { ...actor, pet: { ...actor.pet, stats: { ...actor.pet.stats, currentStamina: nextStamina } } } }
            : { ...newState, opponent: { ...actor, pet: { ...actor.pet, stats: { ...actor.pet.stats, currentStamina: nextStamina } } } };
          debug.combat(`[STA] ${folderSide} folded: -${foldStaPenalty} STA`);
        }
        
        newState.foldWinner = folderIsPlayer ? 'opponent' : 'player';
        newState.phase = PokerCombatPhase.RESOLUTION;
        newState.player = { ...newState.player, isReady: true };
        newState.opponent = { ...newState.opponent, isReady: true };
        newState.activePlayerId = null;
        break;
        
      case CombatAction.DEFEND:
        {
          const actor = actingAfter(newState);
          const nextStamina = deriveDefendStaminaAfterAction({
            action,
            origin,
            currentStamina: actor.pet.stats.currentStamina,
            maxStamina: actor.pet.stats.maxStamina,
          });
          newState = actor.playerId === newState.player.playerId
            ? { ...newState, player: { ...actor, pet: { ...actor.pet, stats: { ...actor.pet.stats, currentStamina: nextStamina } } } }
            : { ...newState, opponent: { ...actor, pet: { ...actor.pet, stats: { ...actor.pet.stats, currentStamina: nextStamina } } } };
        }
        break;
    }

    const isPlayer = playerId === newState.player.playerId;
    newState = isPlayer
      ? { ...newState, player: { ...newState.player, isReady: true } }
      : { ...newState, opponent: { ...newState.opponent, isReady: true } };
    newState.actionsThisRound++;

    if (action === CombatAction.ATTACK || action === CombatAction.COUNTER_ATTACK) {
      newState = isPlayer
        ? { ...newState, opponent: { ...newState.opponent, isReady: false } }
        : { ...newState, player: { ...newState.player, isReady: false } };
    }
    
    newState.actionHistory.push({
      action,
      origin,
      hpCommitment: actionHpCommitment,
      timestamp: get()._nextLogTick()
    });
    
    // Calculate next active player based on action and state
    // If fold, no next player (go to resolution)
    if (action === CombatAction.BRACE) {
      newState.activePlayerId = null;
    } else if (action === CombatAction.ATTACK || action === CombatAction.COUNTER_ATTACK) {
      // Raise/bet: other player must respond
      const otherPlayerId = isPlayer ? newState.opponent.playerId : newState.player.playerId;
      newState.activePlayerId = otherPlayerId;
    } else if (action === CombatAction.DEFEND || action === CombatAction.ENGAGE) {
      // Check or call: if both players have acted this round and bets match, round is over
      const bothActed = newState.player.isReady && newState.opponent.isReady;
      const betsMatch = newState.player.hpCommitted === newState.opponent.hpCommitted;
      const playerAllIn = newState.player.pet.stats.currentHealth === 0;
      const opponentAllIn = newState.opponent.pet.stats.currentHealth === 0;
      
      if (bothActed && (betsMatch || playerAllIn || opponentAllIn)) {
        // Round complete, will advance phase
        newState.activePlayerId = null;
      } else {
        // Other player needs to act
        const otherPlayerId = isPlayer ? newState.opponent.playerId : newState.player.playerId;
        newState.activePlayerId = otherPlayerId;
      }
    }
    
    if (!newState.foldWinner) newState = closeAllInBetting(newState);

    debug.combat('[performPokerAction] Action completed:', {
      playerId,
      action,
      nextActivePlayerId: newState.activePlayerId,
      actionsThisRound: newState.actionsThisRound,
      playerReady: newState.player.isReady,
      opponentReady: newState.opponent.isReady
    });

	const afterResourceViolation = findPokerResourceViolation(newState);
	if (afterResourceViolation) {
		debug.combat('[performPokerAction] REJECTED: action produced invalid resources', afterResourceViolation);
		return;
	}

	const nextCombatState = applyLocalPokerTurnClock(newState);
	set({
		pokerCombatState: nextCombatState,
		...(nextPokerSpellState !== state.pokerSpellState ? { pokerSpellState: nextPokerSpellState } : {}),
	});

    // Post-commit: BRACE writes phase = RESOLUTION directly; every phase
    // writer emits phaseEntered so the phase shake fires for it too.
    if (newState.phase !== state.pokerCombatState.phase) {
      emitPhaseEntered({ phase: newState.phase });
    }

    // Post-commit: emit semantic stamina VFX events anchored to `.hero-stamina-rail`.
    const actorSide: 'player' | 'opponent' = isPlayer ? 'player' : 'opponent';
    const staminaAfterAction = actingAfter(newState).pet.stats.currentStamina;
    const staminaDelta = staminaAfterAction - staminaBeforeAction;
    if (foldShieldAbsorbed > 0) {
      emitStaminaChanged({
        side: actorSide,
        delta: 0,
        reason: 'shield_absorbed',
        absorbed: foldShieldAbsorbed,
      });
    }
    if (staminaDelta !== 0) {
      let reason: StaminaChangeReason;
      if (action === CombatAction.ATTACK) reason = 'bet';
      else if (action === CombatAction.COUNTER_ATTACK) reason = 'raise';
      else if (action === CombatAction.DEFEND) reason = 'defend';
      else reason = foldCurseApplied ? 'fold_curse' : 'fold';
      emitStaminaChanged({
        side: actorSide,
        delta: staminaDelta,
        reason,
      });
    }
  },

  advancePokerPhase: () => {
    if (readOpeningMulliganGate()) return;
    const state = get();
    if (!state.pokerCombatState) return;
    
    const combatState = state.pokerCombatState;
    
	    let newPhase = combatState.phase;
    let newCommunityCards = { ...combatState.communityCards };
    let deck = [...state.pokerDeck];
    
	    switch (combatState.phase) {
	      case PokerCombatPhase.MULLIGAN:
	        newPhase = PokerCombatPhase.PRE_FLOP;
	        break;
      case PokerCombatPhase.PRE_FLOP:
        newPhase = PokerCombatPhase.FAITH;
        const faithCards = [deck.pop()!, deck.pop()!, deck.pop()!];
        newCommunityCards.faith = faithCards;
        break;
      case PokerCombatPhase.FAITH:
        newPhase = PokerCombatPhase.FORESIGHT;
        const foresightCard = deck.pop()!;
        newCommunityCards.foresight = foresightCard;
        break;
      case PokerCombatPhase.FORESIGHT:
        newPhase = PokerCombatPhase.DESTINY;
        const destinyCard = deck.pop()!;
        newCommunityCards.destiny = destinyCard;
        break;
      case PokerCombatPhase.DESTINY:
        newPhase = PokerCombatPhase.RESOLUTION;
        break;
    }
    
	    // Ready state logic by phase type:
	    // - Poker decision phases: Reset to false, the active player needs to act
	    // - RESOLUTION: Set to true immediately, no actions needed
    const isResolutionPhase = newPhase === PokerCombatPhase.RESOLUTION;
    
	let phasedCombat: PokerCombatState = {
      ...combatState,
      player: {
        ...combatState.player,
        isReady: isResolutionPhase,
        currentAction: undefined,
      },
      opponent: {
        ...combatState.opponent,
        isReady: isResolutionPhase,
        currentAction: undefined,
      },
    };
    
    const roundDamage: Array<Parameters<typeof notifyPokerHeroHpDebit>[0] & { instanceId: string }> = [];
    if (isTimedPokerDecisionPhase(newPhase)) {
      const cards = (globalThis as Record<string, any>).__ragnarokGameStore?.getState()?.gameState;
      for (const source of ['player', 'opponent'] as const) {
        const target = source === 'player' ? 'opponent' : 'player';
        for (const minion of cards?.players[source]?.battlefield ?? []) {
          const wager = minion.card?.wagerEffect;
          if (wager?.type !== 'betting_round_damage') continue;
          const hit = applyPokerHeroDamage(phasedCombat, target, wager.value ?? 0);
          if (!hit) continue;
          phasedCombat = hit.state;
          roundDamage.push({
            sourceId: 'betting_round_damage',
            instanceId: minion.instanceId,
            source,
            target,
            targetHealthBefore: hit.heroHealth.before.current,
            targetHealthAfter: hit.heroHealth.after.current,
            armorAbsorbed: hit.absorbed,
          });
        }
      }
    }

    // Use centralized utility for activePlayerId
    const ctx: ActivePlayerContext = {
      playerPosition: combatState.playerPosition,
      playerId: combatState.player.playerId,
      opponentId: combatState.opponent.playerId
    };
    const newActivePlayerId = getActivePlayerForPhase(newPhase, ctx);
    validateActivePlayer(newPhase, newActivePlayerId, 'advancePokerPhase');
    
    debug.combat('[advancePokerPhase] Phase transition:', {
      from: combatState.phase,
      to: newPhase,
      activePlayerId: newActivePlayerId,
      playerPosition: combatState.playerPosition
    });
    
    const nextStreet = closeAllInBetting(postPokerBlinds({
      ...phasedCombat,
      phase: newPhase,
      communityCards: newCommunityCards,
      currentBet: 0,
      minBet: combatState.blindConfig.bigBlind,
      activePlayerId: newActivePlayerId,
      actionsThisRound: 0,
    }));
    set({ pokerDeck: deck, pokerCombatState: applyLocalPokerTurnClock(nextStreet) });
    for (const { instanceId, ...hit } of roundDamage) {
      notifyPokerHeroHpDebit(hit);
      emitWagerActivatedFromMinion('betting_round_damage', hit.source, instanceId);
    }


    const phaseTick = get()._nextLogTick();
    get().addLogEntry({
      id: `phase_${phaseTick}`,
      timestamp: phaseTick,
      type: 'poker',
      message: `Poker phase advanced to ${newPhase}`
    });

    // Post-commit: phase drama shake for every FSM transition.
    emitPhaseEntered({ phase: newPhase });

    // Post-commit visual events for the cards dealt by this transition.
    if (newPhase === PokerCombatPhase.FAITH && newCommunityCards.faith) {
      newCommunityCards.faith.forEach((card, index) => {
        emitCommunityCardRevealed({ phase: newPhase, slotIndex: index, card });
      });
    } else if (newPhase === PokerCombatPhase.FORESIGHT && newCommunityCards.foresight) {
      emitCommunityCardRevealed({ phase: newPhase, slotIndex: 3, card: newCommunityCards.foresight });
    } else if (newPhase === PokerCombatPhase.DESTINY && newCommunityCards.destiny) {
      emitCommunityCardRevealed({ phase: newPhase, slotIndex: 4, card: newCommunityCards.destiny });
    }

    // Reveal every remaining street from the same committed all-in action.
    if (nextStreet.isAllInShowdown && newPhase !== PokerCombatPhase.RESOLUTION) {
      get().advancePokerPhase();
    }
  },

  resolvePokerCombat: (): CombatResolution | null => {
    const state = get();
    const combatState = state.pokerCombatState;
    if (!state.pokerIsActive || combatState?.phase !== PokerCombatPhase.RESOLUTION) return null;

    const resolved = state.lastResolvedPokerHand;
    if (resolved?.combatId === combatState.combatId && resolved.handIndex === combatState.handNumber) {
      return resolved.resolution;
    }
    if (readOpeningMulliganGate()) return null;
    if (!combatState.foldWinner && (!combatState.player.isReady || !combatState.opponent.isReady)) return null;
    
    const playerMaxHP = combatState.player.pet.stats.maxHealth;
    const opponentMaxHP = combatState.opponent.pet.stats.maxHealth;
    const playerCurrentHP = combatState.player.pet.stats.currentHealth;
    const opponentCurrentHP = combatState.opponent.pet.stats.currentHealth;
    const playerStaked = readPokerStakedHp(combatState.player);
    const opponentStaked = readPokerStakedHp(combatState.opponent);
    const playerLiveHealth = readPokerHeroHealth(combatState.player);
    const opponentLiveHealth = readPokerHeroHealth(combatState.opponent);
    let playerFinalArmor = combatState.player.heroArmor || 0;
    let opponentFinalArmor = combatState.opponent.heroArmor || 0;
    
    if (combatState.foldWinner) {
      const winner = combatState.foldWinner;
      const loser = winner === 'player' ? 'opponent' : 'player';
      
      let playerFinalHealth = playerCurrentHP;
      let opponentFinalHealth = opponentCurrentHP;
      
      // Winner recovers their own committed HP. Loser's stays deducted.
      if (winner === 'player') playerFinalHealth = playerLiveHealth;
      else opponentFinalHealth = opponentLiveHealth;

      // Fold-specific wager effects
      try {
        const useGameStore = (globalThis as Record<string, any>).__ragnarokGameStore;
        const gameState = useGameStore?.getState()?.gameState;
        if (gameState) {
          const winnerBf = gameState.players?.[winner]?.battlefield || [];
          const loserSide = winner === 'player' ? 'opponent' : 'player';
          const loserBf = gameState.players?.[loserSide]?.battlefield || [];
          // on_opponent_fold_heal: winner's minion heals winner when opponent folds
          for (const m of winnerBf) {
            const w = (m.card as any)?.wagerEffect;
            if (w?.type === 'on_opponent_fold_heal') {
              if (winner === 'player') playerFinalHealth = Math.min(playerFinalHealth + (w.value || 0), playerMaxHP);
              else opponentFinalHealth = Math.min(opponentFinalHealth + (w.value || 0), opponentMaxHP);
              emitWagerActivatedFromMinion('on_opponent_fold_heal', winner, m.instanceId);
            }
          }
          // fold_penalty_to_healing: loser's minion converts fold HP loss into healing
          for (const m of loserBf) {
            const w = (m.card as any)?.wagerEffect;
            if (w?.type === 'fold_penalty_to_healing') {
              if (winner === 'player') opponentFinalHealth = opponentLiveHealth;
              else playerFinalHealth = playerLiveHealth;
              emitWagerActivatedFromMinion('fold_penalty_to_healing', loserSide, m.instanceId);
            }
          }
        }
      } catch { /* safe to skip */ }

      const foldPenalty = loser === 'player'
        ? playerLiveHealth - playerFinalHealth
        : opponentLiveHealth - opponentFinalHealth;
      
      const emptyHand: EvaluatedHand = {
        rank: PokerHandRank.HIGH_CARD,
        cards: [],
        highCard: { suit: 'spades', value: 'A', numericValue: 14 },
        multiplier: 1,
        displayName: 'Fold',
        tieBreakers: []
      };
      
      const resolution: CombatResolution = {
        winner,
        resolutionType: 'fold',
        playerHand: emptyHand,
        opponentHand: emptyHand,
        playerDamage: 0,
        opponentDamage: 0,
        playerFinalHealth: Math.max(0, playerFinalHealth),
        opponentFinalHealth: Math.max(0, opponentFinalHealth),
        foldPenalty,
        whoFolded: loser
      };

      const currentState = get();
      if (!currentState.pokerCombatState) return resolution;
      const settled = settleResolvedPokerHp(
        currentState.pokerCombatState,
        resolution.playerFinalHealth,
        resolution.opponentFinalHealth,
      );

      set({
        pokerCombatState: {
          ...settled,
          pot: 0,
          currentBet: 0,
          player: {
            ...settled.player,
            isReady: false,
            currentAction: undefined,
          },
          opponent: {
            ...settled.opponent,
            isReady: false,
            currentAction: undefined,
          }
        },
        pokerHandsWonPlayer: winner === 'player' ? currentState.pokerHandsWonPlayer + 1 : currentState.pokerHandsWonPlayer,
        pokerHandsWonOpponent: winner === 'opponent' ? currentState.pokerHandsWonOpponent + 1 : currentState.pokerHandsWonOpponent,
        lastResolvedPokerHand: {
          combatId: combatState.combatId,
          handIndex: combatState.handNumber,
          allInShowdown: combatState.isAllInShowdown,
          resolution,
        },
      });
      
      const foldTick = get()._nextLogTick();
      get().addLogEntry({
        id: `poker_fold_${foldTick}`,
        timestamp: foldTick,
        type: 'poker',
        message: `${loser} folded - ${winner} recovers HP (${foldPenalty} HP lost by ${loser})`
      });
      
      return resolution;
    }
    
    const communityCards: PokerCard[] = [
      ...(combatState.communityCards.faith || []),
      ...(combatState.communityCards.foresight ? [combatState.communityCards.foresight] : []),
      ...(combatState.communityCards.destiny ? [combatState.communityCards.destiny] : [])
    ];
    
    const playerHand = { ...evaluatePokerHand(combatState.player.holeCards, communityCards) };
    const opponentHand = { ...evaluatePokerHand(combatState.opponent.holeCards, communityCards) };

    // Wager: hand_rank_upgrade (Loki's Loaded Dice) — boost rank before winner determination
    try {
      const gs = (globalThis as Record<string, any>).__ragnarokGameStore?.getState()?.gameState;
      if (gs) {
        for (const m of (gs.players?.player?.battlefield || [])) {
          const w = (m.card as any)?.wagerEffect;
          if (w?.type === 'hand_rank_upgrade') playerHand.rank = Math.min(10, playerHand.rank + (w.ranks || 1));
        }
        for (const m of (gs.players?.opponent?.battlefield || [])) {
          const w = (m.card as any)?.wagerEffect;
          if (w?.type === 'hand_rank_upgrade') opponentHand.rank = Math.min(10, opponentHand.rank + (w.ranks || 1));
        }
      }
    } catch { /* safe to skip */ }

    let winner: 'player' | 'opponent' | 'draw';
    if (playerHand.rank > opponentHand.rank) {
      winner = 'player';
    } else if (opponentHand.rank > playerHand.rank) {
      winner = 'opponent';
    } else {
      const tieResult = compareTieBreakers(playerHand.tieBreakers, opponentHand.tieBreakers);
      if (tieResult > 0) {
        winner = 'player';
      } else if (tieResult < 0) {
        winner = 'opponent';
      } else {
        winner = 'draw';
      }
    }
    
    // ── v1.1: Apply Wager effects from battlefield minions ──
    let wagerBonusDamagePlayer = 0;
    let wagerBonusDamageOpponent = 0;
    let wagerSelfDamagePlayer = 0;
    let wagerSelfDamageOpponent = 0;
    let wagerDrawPlayer = 0;
    let wagerDrawOpponent = 0;
    let wagerAoeDamagePlayer = 0;
    let wagerAoeDamageOpponent = 0;
    let minionDamageMultiplier = 1;
    let playerCoinFlipIndex = 0;
    let opponentCoinFlipIndex = 0;
    try {
      const useGameStore = (globalThis as Record<string, any>).__ragnarokGameStore;
      const gameState = useGameStore?.getState()?.gameState;
      if (gameState) {
        const playerBf = gameState.players?.player?.battlefield || [];
        const opponentBf = gameState.players?.opponent?.battlefield || [];

        const applyShowdownWager = (
          wager: WagerEffect,
          side: 'player' | 'opponent',
          hand: EvaluatedHand,
          sourceInstanceId: string,
        ) => {
          const isWinner = winner === side;
          const participant = combatState[side];
          const isAllIn = participant.wentAllIn ?? (participant.hpCommitted > 0 && participant.pet.stats.currentHealth === 0);

          switch (wager.type) {
            case 'showdown_win_armor':
              if (isWinner) {
                if (side === 'player') playerFinalArmor = Math.min(MAX_ARMOR, playerFinalArmor + (wager.value ?? 0));
                else opponentFinalArmor = Math.min(MAX_ARMOR, opponentFinalArmor + (wager.value ?? 0));
              }
              break;
            case 'showdown_coin_flip':
              {
                const flipIndex = side === 'player' ? playerCoinFlipIndex++ : opponentCoinFlipIndex++;
                const roll = getShowdownCoinFlipRoll({
                  combatId: combatState.combatId,
                  deterministicDeckSeed: combatState.deterministicDeckSeed,
                  handNumber: combatState.handNumber,
                  playerId: participant.playerId,
                  index: flipIndex,
                });
                if (roll < (wager.chance ?? 0.5)) {
                  if (side === 'player') wagerBonusDamagePlayer += (wager.damage || 0);
                  else wagerBonusDamageOpponent += (wager.damage || 0);
                }
              }
              break;
            case 'showdown_win_rank_damage':
              if (isWinner) { if (side === 'player') wagerBonusDamagePlayer += hand.rank; else wagerBonusDamageOpponent += hand.rank; }
              break;
            case 'showdown_aoe_damage':
              if (side === 'player') wagerAoeDamagePlayer += (wager.value || 0); else wagerAoeDamageOpponent += (wager.value || 0);
              break;
            case 'showdown_hand_rank_draw':
              if (isWinner && hand.rank >= (wager.minRank || 0)) { if (side === 'player') wagerDrawPlayer += (wager.drawCount || 0); else wagerDrawOpponent += (wager.drawCount || 0); }
              break;
            case 'showdown_win_draw_and_damage':
              if (isWinner) {
                if (side === 'player') { wagerDrawPlayer += (wager.drawCount || 0); wagerBonusDamagePlayer += (wager.damage || 0); }
                else { wagerDrawOpponent += (wager.drawCount || 0); wagerBonusDamageOpponent += (wager.damage || 0); }
              }
              break;
            case 'double_showdown_multiplier':
              minionDamageMultiplier *= 2;
              break;
            case 'all_in_bonus_with_cost':
              if (isAllIn) {
                if (side === 'player') { wagerBonusDamagePlayer += (wager.bonusDamage || 0); wagerSelfDamagePlayer += (wager.selfDamage || 0); }
                else { wagerBonusDamageOpponent += (wager.bonusDamage || 0); wagerSelfDamageOpponent += (wager.selfDamage || 0); }
              }
              break;
            // Betting-phase/UI effects — not resolved at showdown
            case 'on_opponent_fold_heal':
            case 'fold_penalty_to_healing':
            case 'all_in_buff_minions':
            case 'reveal_opponent_hole_cards':
            case 'peek_next_community_card':
            case 'hide_bet_actions':
            case 'increase_min_bet':
            case 'reduce_fold_penalty':
            case 'double_blinds_bonus_multiplier':
            case 'betting_round_damage':
            case 'hand_rank_upgrade':
              break;
          }

          if (wager.type === 'all_in_buff_minions' && isAllIn) {
            emitWagerActivatedFromMinion(wager.type, side, sourceInstanceId);
          }
          // Family 3 (nft) wager VFX: one emit per minion that resolves at showdown.
          if (isShowdownResolvedWagerType(wager.type)) {
            emitWagerActivatedFromMinion(wager.type, side, sourceInstanceId);
          }
        };

        for (const m of playerBf) {
          const wager = (m.card as any)?.wagerEffect;
          if (wager) applyShowdownWager(wager, 'player', playerHand, m.instanceId);
        }
        for (const m of opponentBf) {
          const wager = (m.card as any)?.wagerEffect;
          if (wager) applyShowdownWager(wager, 'opponent', opponentHand, m.instanceId);
        }
      }
    } catch { /* game state unavailable during pure poker — safe to skip */ }

    // Only the loser forfeits their stake. Damage already paid from reserved
    // HP remains paid even when the held stake is returned to the winner.
    const playerDamage = winner === 'opponent' ? Math.min(playerStaked, playerLiveHealth) : 0;
    const opponentDamage = winner === 'player' ? Math.min(opponentStaked, opponentLiveHealth) : 0;
    const playerIncomingDamage = wagerBonusDamageOpponent * minionDamageMultiplier;
    const opponentIncomingDamage = wagerBonusDamagePlayer * minionDamageMultiplier;
    const playerArmorAbsorbed = Math.min(playerFinalArmor, playerIncomingDamage);
    const opponentArmorAbsorbed = Math.min(opponentFinalArmor, opponentIncomingDamage);
    playerFinalArmor -= playerArmorAbsorbed;
    opponentFinalArmor -= opponentArmorAbsorbed;
    const playerAfterWager = playerLiveHealth - playerDamage;
    const opponentAfterWager = opponentLiveHealth - opponentDamage;
    const playerAfterMinions = Math.max(0, playerAfterWager - playerIncomingDamage + playerArmorAbsorbed);
    const opponentAfterMinions = Math.max(0, opponentAfterWager - opponentIncomingDamage + opponentArmorAbsorbed);
    
    const resolution: CombatResolution = {
      winner,
      resolutionType: 'showdown',
      playerHand,
      opponentHand,
      playerDamage,
      opponentDamage,
      playerFinalHealth: Math.max(0, playerAfterMinions - wagerSelfDamagePlayer),
      opponentFinalHealth: Math.max(0, opponentAfterMinions - wagerSelfDamageOpponent),
      wagerDrawPlayer: wagerDrawPlayer || undefined,
      wagerDrawOpponent: wagerDrawOpponent || undefined,
      wagerAoeDamagePlayer: wagerAoeDamagePlayer || undefined,
      wagerAoeDamageOpponent: wagerAoeDamageOpponent || undefined,
    };

    const stateForUpdate = get();
    if (stateForUpdate.pokerCombatState) {
      const settled = settleResolvedPokerHp(
        stateForUpdate.pokerCombatState,
        resolution.playerFinalHealth,
        resolution.opponentFinalHealth,
      );
      set({
        pokerCombatState: {
          ...settled,
          winner,
          pot: 0,
          currentBet: 0,
          player: {
            ...settled.player,
            isReady: false,
            currentAction: undefined,
            heroArmor: playerFinalArmor,
          },
          opponent: {
            ...settled.opponent,
            isReady: false,
            currentAction: undefined,
            heroArmor: opponentFinalArmor,
          }
        },
		pokerHandsWonPlayer: winner === 'player' ? stateForUpdate.pokerHandsWonPlayer + 1 : stateForUpdate.pokerHandsWonPlayer,
		pokerHandsWonOpponent: winner === 'opponent' ? stateForUpdate.pokerHandsWonOpponent + 1 : stateForUpdate.pokerHandsWonOpponent,
		lastResolvedPokerHand: {
			combatId: combatState.combatId,
			handIndex: combatState.handNumber,
			allInShowdown: combatState.isAllInShowdown,
			resolution,
		},
	      });
		  for (const [target, before, after, final, armorAbsorbed] of [
			  ['player', playerAfterWager, playerAfterMinions, resolution.playerFinalHealth, playerArmorAbsorbed],
			  ['opponent', opponentAfterWager, opponentAfterMinions, resolution.opponentFinalHealth, opponentArmorAbsorbed],
		  ] as const) {
			  notifyPokerHeroHpDebit({
				  sourceId: 'showdown-minion',
				  source: target === 'player' ? 'opponent' : 'player',
				  target,
				  targetHealthBefore: before,
				  targetHealthAfter: after,
				  armorAbsorbed,
			  });
			  notifyPokerHeroHpDebit({
				  sourceId: 'showdown-self-damage',
				  source: target,
				  target,
				  targetHealthBefore: after,
				  targetHealthAfter: final,
			  });
		  }
    }
    
    const showdownTick = get()._nextLogTick();
    get().addLogEntry({
      id: `poker_showdown_${showdownTick}`,
      timestamp: showdownTick,
      type: 'poker',
      message: `Showdown: ${winner === 'draw' ? 'Draw' : winner + ' wins'} - Player: ${playerHand.displayName}, Opponent: ${opponentHand.displayName}`
    });
    
    return resolution;
  },

	  endPokerCombat: () => {
    set({
      pokerCombatState: null,
      pokerDeck: [],
      pokerIsActive: false,
      mulliganComplete: false,
	      isTransitioningHand: false,
	      lastResolvedPokerHand: null,
	      combatPhase: 'CHESS_MOVEMENT'
    });
    
    const endTick = get()._nextLogTick();
    get().addLogEntry({
      id: `poker_end_${endTick}`,
      timestamp: endTick,
      type: 'poker',
      message: 'Poker combat ended'
    });
  },

  drawPokerCards: (count: number): PokerCard[] => {
    const state = get();
    let deck = [...state.pokerDeck];
    
    if (deck.length < count) {
      const seed = state.pokerCombatState?.deterministicDeckSeed;
      const drawIndex = state.pokerCombatState?.actionHistory.length ?? 0;
      deck = createShuffledPokerDeck(seed ? `${seed}:draw:${drawIndex}` : undefined);
    }
    
    const drawnCards: PokerCard[] = [];
    for (let i = 0; i < count; i++) {
      const card = deck.pop();
      if (card) drawnCards.push(card);
    }
    
    set({ pokerDeck: deck });
    return drawnCards;
  },

  updatePokerTimer: (newTime: number) => {
    const state = get();
    if (!state.pokerCombatState) return;
    
    set({
      pokerCombatState: {
        ...state.pokerCombatState,
        turnTimer: newTime
      }
    });
  },

  syncPokerTurnClock: (input) => {
    const state = get();
    const combatState = state.pokerCombatState;
    if (!combatState) return;
    if (combatState.combatId !== input.combatId) return;
	    if (combatState.phase !== input.phase) return;
	    if (combatState.activePlayerId !== input.activePlayerId) return;
	    if (input.activePlayerId !== combatState.opponent.playerId) return;
	    if (combatState.actionsThisRound !== input.actionsThisRound) return;
	    if (!isTimedPokerDecisionPhase(input.phase)) return;
	    if (input.durationMs !== UNIVERSAL_POKER_TURN_CLOCK_POLICY.durationMs) return;
	    if (combatState.turnClockOwnerId === input.activePlayerId) return;

    const clock = createReceivedPokerTurnClock(input);
    if (!clock || clock.turnId !== input.turnId) return;

    set({
      pokerCombatState: {
        ...combatState,
        turnId: clock.turnId,
        turnStartedAtMs: clock.startedAtMs,
        turnDeadlineAtMs: clock.deadlineAtMs,
        turnClockOwnerId: input.activePlayerId,
        turnTimer: getPokerTurnRemainingSeconds({
          nowMs: input.receivedAtMs,
          deadlineAtMs: clock.deadlineAtMs,
        }),
      },
    });
  },

  applyNotarizedPokerTurnClock: (input) => {
    const state = get();
    const combatState = state.pokerCombatState;
    if (!combatState) return;
    if (combatState.combatId !== input.combatId) return;
    if (combatState.phase !== input.phase) return;
    if (combatState.activePlayerId !== input.activePlayerId) return;
    if (combatState.actionsThisRound !== input.actionsThisRound) return;
    if (!isTimedPokerDecisionPhase(input.phase)) return;

    const clock = createNotarizedPokerTurnClock(input);
    if (!clock || clock.turnId !== input.turnId) return;
    if (
      combatState.turnClockOwnerId === POKER_TURN_CLOCK_NOTARY_OWNER_ID
      && combatState.turnId === clock.turnId
    ) {
      return;
    }

    set({
      pokerCombatState: {
        ...combatState,
        turnId: clock.turnId,
        turnStartedAtMs: clock.startedAtMs,
        turnDeadlineAtMs: clock.deadlineAtMs,
        turnClockOwnerId: POKER_TURN_CLOCK_NOTARY_OWNER_ID,
        turnTimer: getPokerTurnRemainingSeconds({
          nowMs: input.receivedAtMs,
          deadlineAtMs: clock.deadlineAtMs,
        }),
      },
    });
  },

  setPlayerReady: (playerId: string) => {
    const state = get();
    if (!state.pokerCombatState) return;
    
    const newState = { ...state.pokerCombatState };
    const isPlayer = playerId === newState.player.playerId;
    
    if (isPlayer) {
      newState.player.isReady = true;
    } else {
      newState.opponent.isReady = true;
    }
    
    set({ pokerCombatState: newState });
  },

  healPlayerHero: (amount: number) => {
    const state = get();
    if (!state.pokerCombatState) return;
    const healed = applyPokerHpDeltaOnSlot(state.pokerCombatState, 'player', amount);
    if (healed) {
      notifyHeroHpCredit(healed.state, healed, 'poker-heal-player');
      set({ pokerCombatState: healed.state });
    }
  },

  healOpponentHero: (amount: number) => {
    const state = get();
    if (!state.pokerCombatState) return;
    const healed = applyPokerHpDeltaOnSlot(state.pokerCombatState, 'opponent', amount);
    if (healed) {
      notifyHeroHpCredit(healed.state, healed, 'poker-heal-opponent');
      set({ pokerCombatState: healed.state });
    }
  },

  setPlayerHeroBuffs: (buffs: { attack?: number; health?: number; armor?: number }) => {
    const state = get();
    if (!state.pokerCombatState) return;
    
    const playerPet = state.pokerCombatState.player.pet;
    const newStats = { ...playerPet.stats };
    const currentArmor = state.pokerCombatState.player.heroArmor || 0;
    
    if (buffs.attack !== undefined) {
      newStats.attack += buffs.attack;
    }

    let combat = state.pokerCombatState;
    if (buffs.health !== undefined) {
      const grown = growPokerHpMax(combat, combat.player.playerId, buffs.health);
      if (grown) {
        combat = grown.state;
      }
    }
    
    const newArmor = Math.min(MAX_ARMOR, Math.max(0, currentArmor + (buffs.armor ?? 0)));
    
    set({
      pokerCombatState: {
        ...combat,
        player: {
          ...combat.player,
          heroArmor: newArmor,
          pet: {
            ...combat.player.pet,
            stats: {
              ...combat.player.pet.stats,
              attack: newStats.attack,
            }
          }
          }
        }
      });
  },

  setOpponentHeroBuffs: (buffs: { attack?: number; health?: number; armor?: number }) => {
    const state = get();
    if (!state.pokerCombatState) return;

    const currentArmor = state.pokerCombatState.opponent.heroArmor || 0;
    let combat = state.pokerCombatState;
    if (buffs.health !== undefined) {
      const grown = growPokerHpMax(combat, combat.opponent.playerId, buffs.health);
      if (grown) {
        combat = grown.state;
      }
    }
    const newArmor = Math.min(MAX_ARMOR, Math.max(0, currentArmor + (buffs.armor ?? 0)));
    const newAttack = buffs.attack !== undefined
      ? combat.opponent.pet.stats.attack + buffs.attack
      : combat.opponent.pet.stats.attack;

    set({
      pokerCombatState: {
        ...combat,
        opponent: {
          ...combat.opponent,
          heroArmor: newArmor,
          pet: {
            ...combat.opponent.pet,
            stats: { ...combat.opponent.pet.stats, attack: newAttack },
          },
        },
      },
    });
  },

  addPlayerArmor: (amount: number) => {
    const state = get();
    if (!state.pokerCombatState) return;

    const currentArmor = state.pokerCombatState.player.heroArmor || 0;

    set({
      pokerCombatState: {
        ...state.pokerCombatState,
        player: {
          ...state.pokerCombatState.player,
          heroArmor: Math.min(MAX_ARMOR, Math.max(0, currentArmor + amount))
        }
      }
    });
  },

  /*
    Mirror of addPlayerArmor for the opponent side. Wired specifically
    for boss-phase `add_armor` effects — bosses harden mid-fight as a
    desperation move or signature mechanic. Negative values clamp at
    zero so callers can also use this to strip armor (Ragnarok-tier
    spells, divine intervention, etc.).
  */
  addOpponentArmor: (amount: number) => {
    const state = get();
    if (!state.pokerCombatState) return;
    const currentArmor = state.pokerCombatState.opponent.heroArmor || 0;
    set({
      pokerCombatState: {
        ...state.pokerCombatState,
        opponent: {
          ...state.pokerCombatState.opponent,
          heroArmor: Math.min(MAX_ARMOR, Math.max(0, currentArmor + amount)),
        },
      },
    });
  },

  markBothPlayersReady: () => {
    const state = get();
    if (!state.pokerCombatState) return;
    
    set({
      pokerCombatState: {
        ...state.pokerCombatState,
        player: {
          ...state.pokerCombatState.player,
          isReady: true
        },
        opponent: {
          ...state.pokerCombatState.opponent,
          isReady: true
        }
      }
    });
  },

  startNextHand: (resolution?: CombatResolution) => {
    const state = get();
    if (!state.pokerCombatState) {
      set({ isTransitioningHand: false });
      return;
    }

    const playerFinalHP = resolution?.playerFinalHealth ?? state.pokerCombatState.player.pet.stats.currentHealth;
    const opponentFinalHP = resolution?.opponentFinalHealth ?? state.pokerCombatState.opponent.pet.stats.currentHealth;
    const settledHand = settleResolvedPokerHp(state.pokerCombatState, playerFinalHP, opponentFinalHP);

    if (playerFinalHP <= 0 || opponentFinalHP <= 0) {
      set({ isTransitioningHand: false });
      return;
    }
    
    let newDeck = [...state.pokerDeck];
    if (newDeck.length < 15) {
      const seed = state.pokerCombatState.deterministicDeckSeed;
      newDeck = createShuffledPokerDeck(seed ? `${seed}:next-hand:${state.pokerCombatState.actionHistory.length}` : undefined);
    }
    
    const dealt = dealCanonicalHoleCards(newDeck, state.pokerCombatState.deterministicPlayerRole);
    const playerHoleCards = dealt.playerHoleCards;
    const opponentHoleCards = dealt.opponentHoleCards;
    
    const STAMINA_REGEN_PER_HAND = 1;
    const playerNewStamina = Math.min(
      state.pokerCombatState.player.pet.stats.maxStamina,
      state.pokerCombatState.player.pet.stats.currentStamina + STAMINA_REGEN_PER_HAND
    );
    const opponentNewStamina = Math.min(
      state.pokerCombatState.opponent.pet.stats.maxStamina,
      state.pokerCombatState.opponent.pet.stats.currentStamina + STAMINA_REGEN_PER_HAND
    );
    
    const newPlayerPosition: PokerPosition = state.pokerCombatState.playerPosition === 'small_blind' ? 'big_blind' : 'small_blind';
    const newOpponentPosition: PokerPosition = state.pokerCombatState.opponentPosition === 'small_blind' ? 'big_blind' : 'small_blind';
    const newOpenerIsPlayer = newPlayerPosition === 'small_blind';
    
    // Use centralized utility for activePlayerId with NEW positions
    const ctx: ActivePlayerContext = {
      playerPosition: newPlayerPosition,
      playerId: state.pokerCombatState.player.playerId,
      opponentId: state.pokerCombatState.opponent.playerId
    };
	    const newActivePlayerId = getActivePlayerForPhase(PokerCombatPhase.PRE_FLOP, ctx);
	    validateActivePlayer(PokerCombatPhase.PRE_FLOP, newActivePlayerId, 'startNextHand');
    
	    set({
	      pokerDeck: newDeck,
	      isTransitioningHand: false,
	      lastResolvedPokerHand: null,
	      pokerCombatState: applyLocalPokerTurnClock(postPokerBlinds({
        ...state.pokerCombatState,
        handNumber: state.pokerCombatState.handNumber + 1,
	        phase: PokerCombatPhase.PRE_FLOP,
	        spellPetPhaseStartTime: undefined,
        pot: 0,
        currentBet: 0,
        turnTimer: state.pokerCombatState.maxTurnTime,
        actionHistory: [],
        foldWinner: undefined,
        winner: undefined,
        preflopBetMade: false,
        blindsPosted: false,
        isAllInShowdown: false,
        communityCards: { faith: [] },
        playerPosition: newPlayerPosition,
        opponentPosition: newOpponentPosition,
        openerIsPlayer: newOpenerIsPlayer,
        activePlayerId: newActivePlayerId,
        actionsThisRound: 0,
        player: {
          ...settledHand.player,
          antePaid: 0,
          wentAllIn: false,
          holeCards: playerHoleCards,
          preBlindHealth: playerFinalHP,
          isReady: false,
          currentAction: undefined,
          pet: {
            ...settledHand.player.pet,
            stats: {
              ...settledHand.player.pet.stats,
              currentStamina: playerNewStamina
            }
          }
        },
        opponent: {
          ...settledHand.opponent,
          antePaid: 0,
          wentAllIn: false,
          holeCards: opponentHoleCards,
          preBlindHealth: opponentFinalHP,
          isReady: false,
          currentAction: undefined,
          pet: {
            ...settledHand.opponent.pet,
            stats: {
              ...settledHand.opponent.pet.stats,
              currentStamina: opponentNewStamina
            }
          }
        }
      }))
    });

	    // Post-commit: shake on the new-hand first poker turn transition.
	    emitPhaseEntered({ phase: PokerCombatPhase.PRE_FLOP });
  },

  maybeCloseBettingRound: () => {
    const combatState = get().pokerCombatState;
    if (!combatState || !isTimedPokerDecisionPhase(combatState.phase)) return;

    const heroDefeated = readPokerHeroHealth(combatState.player) === 0
      || readPokerHeroHealth(combatState.opponent) === 0;
    const settled = closeAllInBetting(combatState, heroDefeated);
    if (settled !== combatState) {
      set({ pokerCombatState: applyLocalPokerTurnClock(settled) });
    }
    const bothReady = settled.player.isReady && settled.opponent.isReady;
    const betsMatched = settled.player.hpCommitted === settled.opponent.hpCommitted;
    if (settled.isAllInShowdown || (bothReady && betsMatched)) {
      get().advancePokerPhase();
    }
  },

  applyDirectDamage: (targetPlayerId, damage, sourceDescription, armorRule = 'absorb') => {
    const state = get();
    if (!state.pokerCombatState) return;

    const struck = applyPokerHeroDamage(state.pokerCombatState, targetPlayerId, damage, armorRule);
    if (!struck) return;

    const targetIsLethal = struck.heroHealth.before.current > 0 && struck.heroHealth.after.current === 0;
    const nextState = targetIsLethal && isTimedPokerDecisionPhase(struck.state.phase)
      ? applyLocalPokerTurnClock(closeAllInBetting(struck.state, true))
      : struck.state;
    set({ pokerCombatState: nextState });

    const source = sourceDescription || 'Attack';
    if (damage < 0) {
      notifyHeroHpCredit(nextState, struck, source);
    } else {
      notifyPokerHeroHpDebit({
        sourceId: source,
        source: targetPlayerId === 'player' ? 'opponent' : 'player',
        target: targetPlayerId,
        targetHealthBefore: struck.heroHealth.before.current,
        targetHealthAfter: struck.heroHealth.after.current,
        armorAbsorbed: struck.absorbed,
      });
      const damageTick = get()._nextLogTick();
      const armorText = struck.absorbed > 0 ? ` (${struck.absorbed} absorbed by armor)` : '';
      const hpDamage = -struck.heroHealth.applied;
      const targetName = nextState[targetPlayerId].playerName;
      const message = hpDamage === 0 && struck.absorbed > 0
        ? `${targetName} blocked ${struck.absorbed} with armor`
        : `${source} dealt ${hpDamage} damage to ${targetName}${armorText}`;
      get().addLogEntry({
        id: `damage_${damageTick}`,
        timestamp: damageTick,
        type: 'damage',
        message,
      });
    }

    // Auxiliary damage is itself a committed command in P2P. Once it makes a
    // hero lethal, close the same deterministic showdown barrier used by a
    // wager action instead of waiting for a now-impossible betting response.
    if (targetIsLethal && isTimedPokerDecisionPhase(nextState.phase)) {
      get().advancePokerPhase();
    }
  },
});
