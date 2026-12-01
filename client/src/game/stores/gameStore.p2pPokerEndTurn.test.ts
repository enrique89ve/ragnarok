import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
	const mem = new Map<string, string>();
	(globalThis as { localStorage?: unknown }).localStorage = {
		getItem: (key: string) => mem.get(key) ?? null,
		setItem: (key: string, value: string) => { mem.set(key, value); },
		removeItem: (key: string) => { mem.delete(key); },
		clear: () => { mem.clear(); },
		key: () => null,
		length: 0,
	};
});

import { applyEndTurnPokerFold, useGameStore } from './gameStore';
import { useUnifiedCombatStore } from './unifiedCombatStore';
import { CombatAction, CombatPhase } from '../types/PokerCombatTypes';
import type { PetData } from '../types/PokerCombatTypes';
import { initializeGame } from '../utils/gameUtils';
import { createHash } from 'node:crypto';
import { subscribePokerHeroHpProjection } from '../combat/subscribePokerHeroHpProjection';
import { serializeGameState } from '../engine/stateSerializer';
import { commitCheckpoint } from '../p2p/committedCheckpoint';
import { readCardsCheckpointRoot } from '../p2p/p2pIntegrityPolicy';

function cardsStateHash(): string {
	return createHash('sha256').update(serializeGameState(useGameStore.getState().gameState)).digest('hex');
}

const createPet = (id: string): PetData => ({
	id,
	name: id,
	rarity: 'common',
	petClass: 'standard',
	stats: {
		maxHealth: 100,
		currentHealth: 100,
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
});

it('keeps the turn-one Cards checkpoint comparable after Poker first strike projects HP', () => {
	seedPostMulliganGameStore();
	useUnifiedCombatStore.getState().reset();
	const unsubscribe = subscribePokerHeroHpProjection();
	try {
		useUnifiedCombatStore.getState().initializePokerCombat(
			'local-piece', 'Local', createPet('local-pet'),
			'remote-piece', 'Remote', createPet('remote-pet'),
			false, undefined, undefined, 'opponent',
			{ combatId: 'p2p-opening-strike', deckSeed: 'p2p-opening-strike-deck', playerRole: 'attacker' },
		);
		const committedRoot = cardsStateHash();
		const clock = { canonicalOrder: 7, cardsRevision: 2, chessRevision: 5, pokerRevision: 0 };
		const checkpoint = commitCheckpoint({
			previous: null, commandId: 'second-confirm-mulligan', root: committedRoot, clock, domain: 'cards',
		});
		const turnNumber = useGameStore.getState().gameState.turnNumber;
		useUnifiedCombatStore.getState().completeFirstStrike();
		expect(useGameStore.getState().gameState.players.opponent.heroHealth).toBe(85);
		expect(useGameStore.getState().gameState.turnNumber).toBe(turnNumber);
		expect(cardsStateHash()).not.toBe(committedRoot);
		expect(readCardsCheckpointRoot(checkpoint, clock)).toBe(committedRoot);
		expect(readCardsCheckpointRoot(checkpoint, { ...clock, canonicalOrder: 8, pokerRevision: 1 })).toBe(committedRoot);
		expect(readCardsCheckpointRoot(checkpoint, { ...clock, canonicalOrder: 8, cardsRevision: 3 })).toBeNull();
	} finally {
		unsubscribe();
		useUnifiedCombatStore.getState().reset();
	}
});

function seedPostMulliganGameStore(): void {
	const base = initializeGame();
	useGameStore.setState({
		gameState: {
			...base,
			gamePhase: 'playing',
			mulliganCompleted: true,
			mulligan: base.mulligan
				? { ...base.mulligan, active: false, playerReady: true, opponentReady: true }
				: base.mulligan,
		},
	});
}

describe('P2P End Turn Poker bridge', () => {
	beforeEach(() => {
		seedPostMulliganGameStore();
		useUnifiedCombatStore.getState().reset();
		useUnifiedCombatStore.getState().initializePokerCombat(
			'local-piece',
			'Local',
			createPet('local-pet'),
			'remote-piece',
			'Remote',
			createPet('remote-pet'),
			true,
			undefined,
			undefined,
			undefined,
			{ combatId: 'p2p-end-turn', deckSeed: 'p2p-end-turn-deck', playerRole: 'attacker' },
		);
	});

	it('folds the remote actor through the same engine used by local End Turn', () => {
		const before = useUnifiedCombatStore.getState().pokerCombatState;
		expect(before?.phase).toBe(CombatPhase.PRE_FLOP);
		expect(before?.opponent.playerId).toBe('remote-piece');

		useUnifiedCombatStore.getState().performPokerAction('local-piece', CombatAction.COUNTER_ATTACK, 10);
		expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
			activePlayerId: 'remote-piece',
			currentBet: 20,
			opponent: { hpCommitted: 10 },
		});

		expect(applyEndTurnPokerFold('opponent')).toEqual({ status: 'applied' });
		expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
			phase: CombatPhase.RESOLUTION,
			foldWinner: 'player',
			activePlayerId: null,
		});
	});

	it('keeps the remote big blind decision open after the small blind calls', () => {
		useUnifiedCombatStore.getState().performPokerAction('local-piece', CombatAction.ENGAGE);
		const before = useUnifiedCombatStore.getState().pokerCombatState;
		expect(before?.activePlayerId).toBe('remote-piece');
		expect(applyEndTurnPokerFold('opponent')).toEqual({ status: 'not_required' });
		expect(useUnifiedCombatStore.getState().pokerCombatState).toBe(before);
	});

	it('does not pre-fold Poker when the canonical cards End Turn is rejected', () => {
		const before = useUnifiedCombatStore.getState().pokerCombatState;
		useUnifiedCombatStore.setState({
			pokerCombatState: {
				...before!,
				activePlayerId: 'local-piece',
				currentBet: 10,
				blindsPosted: true,
			},
		});
		const pokerBeforeEndTurn = useUnifiedCombatStore.getState().pokerCombatState;

		// The cards command is invalid on the opponent's turn. The Poker fold
		// must remain untouched when that canonical command does not commit.
		const invalidCardsState = initializeGame();
		invalidCardsState.players.player.mana = {
			...invalidCardsState.players.player.mana,
			current: invalidCardsState.players.player.mana.max + 1,
		};
		useGameStore.setState({ gameState: invalidCardsState });
		useGameStore.getState().endTurn();

		expect(useUnifiedCombatStore.getState().pokerCombatState).toBe(pokerBeforeEndTurn);
	});
});
