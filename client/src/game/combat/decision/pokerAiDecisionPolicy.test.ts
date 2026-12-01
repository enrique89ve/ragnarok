import { describe, expect, it } from 'vitest';
import {
	CombatAction,
	CombatPhase,
	DEFAULT_BLIND_CONFIG,
	type PetData,
	type PokerCombatState,
} from '../../types/PokerCombatTypes';
import { validatePokerActionIntent } from '../rules/pokerActionRules';
import { getSmartAIAction } from '../modules/SmartAI';
import { deriveLegalPokerAiAction } from './pokerAiDecisionPolicy';

function createPet(id: string): PetData {
	return {
		id,
		name: id,
		rarity: 'common',
		petClass: 'standard',
		stats: {
			maxHealth: 100,
			currentHealth: 90,
			maxStamina: 10,
			currentStamina: 10,
			speed: 1,
			attack: 1,
			rage: 0,
			maxRage: 0,
			level: 1,
			element: 'neutral',
		},
		abilities: [],
		spellSlots: 0,
		equippedSpells: [],
	};
}

function createPreFlopAiState(overrides: Partial<PokerCombatState> = {}): PokerCombatState {
	const state: PokerCombatState = {
		combatId: 'combat-ai-policy',
		phase: CombatPhase.PRE_FLOP,
		player: {
			playerId: 'player-piece',
			playerName: 'Player',
			pet: createPet('player-pet'),
			holeCards: [],
			hpCommitted: 10,
			preBlindHealth: 100,
			heroArmor: 0,
			statusEffects: [],
			mana: 1,
			maxMana: 9,
			isReady: true,
		},
		opponent: {
			playerId: 'opponent-piece',
			playerName: 'Opponent',
			pet: createPet('opponent-pet'),
			holeCards: [],
			hpCommitted: 10,
			preBlindHealth: 100,
			heroArmor: 0,
			statusEffects: [],
			mana: 1,
			maxMana: 9,
			isReady: false,
		},
		communityCards: { faith: [] },
		currentBet: 10,
		pot: 20,
		turnTimer: 60,
		maxTurnTime: 60,
		turnId: 'combat-ai-policy:pre_flop:opponent-piece:0',
		turnStartedAtMs: Date.now(),
		turnDeadlineAtMs: Date.now() + 60_000,
		actionHistory: [],
		minBet: 10,
		openerIsPlayer: true,
		preflopBetMade: true,
		blindConfig: DEFAULT_BLIND_CONFIG,
		playerPosition: 'small_blind',
		opponentPosition: 'big_blind',
		blindsPosted: true,
		isAllInShowdown: false,
		activePlayerId: 'opponent-piece',
		actionsThisRound: 1,
	};

	return {
		...state,
		...overrides,
	};
}

describe('deriveLegalPokerAiAction', () => {
	it('removes hpCommitment from AI call/check/fold actions before store validation', () => {
		const state = createPreFlopAiState({
			currentBet: 20,
			player: {
				...createPreFlopAiState().player,
				hpCommitted: 20,
			},
			opponent: {
				...createPreFlopAiState().opponent,
				hpCommitted: 10,
			},
		});

		const intent = deriveLegalPokerAiAction({
			combatState: state,
			aiPlayerId: 'opponent-piece',
			proposed: { action: CombatAction.ENGAGE, betAmount: 0 },
		});

		expect(intent).toMatchObject({
			action: CombatAction.ENGAGE,
			hpCommitment: undefined,
			wasAdjusted: false,
		});
		expect(validatePokerActionIntent({
			combatState: state,
			playerId: 'opponent-piece',
			action: intent.action,
			hpCommitment: intent.hpCommitment,
		}).ok).toBe(true);
	});

	it('turns an invalid no-pressure AI fold into a legal check', () => {
		const state = createPreFlopAiState();
		const rawFold = validatePokerActionIntent({
			combatState: state,
			playerId: 'opponent-piece',
			action: CombatAction.BRACE,
			hpCommitment: 0,
		});
		expect(rawFold).toMatchObject({ ok: false });

		const intent = deriveLegalPokerAiAction({
			combatState: state,
			aiPlayerId: 'opponent-piece',
			proposed: { action: CombatAction.BRACE, betAmount: 0 },
		});

		expect(intent).toMatchObject({
			action: CombatAction.DEFEND,
			wasAdjusted: true,
			proposedAction: CombatAction.BRACE,
		});
		expect(intent.hpCommitment).toBeUndefined();
		expect(validatePokerActionIntent({
			combatState: state,
			playerId: 'opponent-piece',
			action: intent.action,
			hpCommitment: intent.hpCommitment,
		}).ok).toBe(true);
	});

	it('adjusts an undersized AI raise to the minimum after the blinds are matched', () => {
		const state = createPreFlopAiState();

		const intent = deriveLegalPokerAiAction({
			combatState: state,
			aiPlayerId: 'opponent-piece',
			proposed: { action: CombatAction.COUNTER_ATTACK, betAmount: 0 },
		});

		expect(intent).toMatchObject({
			action: CombatAction.COUNTER_ATTACK,
			hpCommitment: 10,
			wasAdjusted: true,
		});
		expect(validatePokerActionIntent({
			combatState: state,
			playerId: 'opponent-piece',
			action: intent.action,
			hpCommitment: intent.hpCommitment,
		}).ok).toBe(true);
	});
});

describe('getSmartAIAction', () => {
	const config = { aggressiveness: 0.5, bluffFrequency: 0, tightness: 0.6 };
	const strongHand = [
		{ suit: 'spades', value: 'A', numericValue: 14 },
		{ suit: 'hearts', value: 'A', numericValue: 14 },
	] satisfies PokerCombatState['player']['holeCards'];

	it('checks a weak hand when there is no bet to call on Faith', () => {
		const state = createPreFlopAiState({
			phase: CombatPhase.FAITH,
			currentBet: 0,
			communityCards: {
				faith: [
					{ suit: 'clubs', value: '4', numericValue: 4 },
					{ suit: 'hearts', value: '9', numericValue: 9 },
					{ suit: 'clubs', value: 'Q', numericValue: 12 },
				],
			},
		});
		state.opponent.holeCards = [
			{ suit: 'spades', value: '2', numericValue: 2 },
			{ suit: 'hearts', value: '7', numericValue: 7 },
		];

		expect(getSmartAIAction(state, false, config).action).toBe(CombatAction.DEFEND);
	});

	it.each([5, 0])('calls with a strong hand when %i HP remains for a short all-in', remainingHp => {
		const state = createPreFlopAiState({ currentBet: 40, pot: 50 });
		state.player.hpCommitted = 40;
		state.opponent.holeCards = strongHand;
		state.opponent.pet.stats.currentHealth = remainingHp;
		state.opponent.pet.stats.currentStamina = 0;

		expect(getSmartAIAction(state, false, config).action).toBe(CombatAction.ENGAGE);
	});

	it('can raise from the big blind after the small blind calls', () => {
		const state = createPreFlopAiState();
		state.opponent.holeCards = strongHand;

		expect(getSmartAIAction(state, false, config).action).toBe(CombatAction.COUNTER_ATTACK);
	});

	it('is more willing to call the same price when more matched HP is at stake', () => {
		const state = createPreFlopAiState({ currentBet: 20, pot: 30 });
		state.player.hpCommitted = 20;
		state.opponent.pet.stats.currentStamina = 0;
		state.opponent.holeCards = [
			{ suit: 'hearts', value: '9', numericValue: 9 },
			{ suit: 'clubs', value: '5', numericValue: 5 },
		];
		expect(getSmartAIAction(state, false, config).action).toBe(CombatAction.BRACE);

		state.currentBet = 50;
		state.pot = 90;
		state.player.hpCommitted = 50;
		state.opponent.hpCommitted = 40;
		expect(getSmartAIAction(state, false, config).action).toBe(CombatAction.ENGAGE);
	});
});
