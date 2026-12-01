import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	CombatAction,
	CombatPhase,
	createPokerDeck,
	type PetData,
	type PokerCard,
} from '../../types/PokerCombatTypes';
import { useUnifiedCombatStore } from '../unifiedCombatStore';

function createPet(id: string, currentHealth = 100): PetData {
	return {
		id,
		name: id,
		rarity: 'common',
		petClass: 'standard',
		stats: {
			maxHealth: 100,
			currentHealth,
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

function arrangeRiverShowdown(): void {
	useUnifiedCombatStore.getState().initializePokerCombat(
		'player-piece', 'Player', createPet('player-pet', 80),
		'opponent-piece', 'Opponent', createPet('opponent-pet'),
		true, undefined, undefined, undefined,
		{ combatId: '24-hp-showdown', deckSeed: 'showdown-test', playerRole: 'attacker' },
	);
	const combat = useUnifiedCombatStore.getState().pokerCombatState;
	if (!combat) throw new Error('Expected an initialized combat');
	const deck = createPokerDeck();
	const card = (suit: PokerCard['suit'], value: PokerCard['value']): PokerCard => {
		const result = deck.find(candidate => candidate.suit === suit && candidate.value === value);
		if (!result) throw new Error(`Card ${value} of ${suit} not in deck`);
		return result;
	};
	useUnifiedCombatStore.setState({
		pokerCombatState: {
			...combat,
			phase: CombatPhase.DESTINY,
			activePlayerId: combat.player.playerId,
			currentBet: 0,
			pot: 0,
			blindsPosted: true,
			player: {
				...combat.player,
				hpCommitted: 0,
				pet: createPet('player-pet', 80),
				holeCards: [card('spades', 'A'), card('hearts', 'A')],
			},
			opponent: {
				...combat.opponent,
				hpCommitted: 0,
				pet: createPet('opponent-pet', 100),
				holeCards: [card('spades', '2'), card('hearts', '3')],
			},
			communityCards: {
				faith: [card('diamonds', 'K'), card('clubs', '7'), card('hearts', 'J')],
				foresight: card('diamonds', '4'),
				destiny: card('clubs', '9'),
			},
		},
	});
	const state = useUnifiedCombatStore.getState();
	state.performPokerAction(combat.player.playerId, CombatAction.ATTACK, 24);
	state.performPokerAction(combat.opponent.playerId, CombatAction.ENGAGE);
	expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
		pot: 48,
		player: { hpCommitted: 24, pet: { stats: { currentHealth: 56 } } },
		opponent: { hpCommitted: 24, pet: { stats: { currentHealth: 76 } } },
	});
	state.maybeCloseBettingRound();
}

describe('poker showdown settlement', () => {
	beforeEach(() => {
		useUnifiedCombatStore.getState().reset();
	});

	afterEach(() => {
		useUnifiedCombatStore.getState().reset();
		vi.unstubAllGlobals();
	});

	it('refunds the winner and charges the losing hero only the matched 24 HP', () => {
		arrangeRiverShowdown();
		const poker = useUnifiedCombatStore.getState();
		const resolution = poker.resolvePokerCombat();
		expect(resolution).toMatchObject({
			winner: 'player',
			playerDamage: 0,
			opponentDamage: 24,
			playerFinalHealth: 80,
			opponentFinalHealth: 76,
		});
		expect(poker.resolvePokerCombat()).toBe(resolution);
		expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
			pot: 0,
			player: { hpCommitted: 0, pet: { stats: { currentHealth: 80 } } },
			opponent: { hpCommitted: 0, pet: { stats: { currentHealth: 76 } } },
		});
	});

	it('applies minion damage independently and keeps the showdown wager display at 24 HP', () => {
		arrangeRiverShowdown();
		vi.stubGlobal('__ragnarokGameStore', {
			getState: () => ({
				gameState: {
					players: {
						player: { battlefield: [
							{ instanceId: 'damage', card: { wagerEffect: { type: 'showdown_win_draw_and_damage', damage: 2, drawCount: 1 } } },
							{ instanceId: 'armor', card: { wagerEffect: { type: 'showdown_win_armor', value: 5 } } },
						] },
						opponent: { battlefield: [
							{ instanceId: 'double', card: { wagerEffect: { type: 'double_showdown_multiplier' } } },
						] },
					},
				},
			}),
		});
		const poker = useUnifiedCombatStore.getState();
		expect(poker.resolvePokerCombat()).toMatchObject({
			winner: 'player',
			playerDamage: 0,
			opponentDamage: 24,
			playerFinalHealth: 80,
			opponentFinalHealth: 72,
			wagerDrawPlayer: 1,
		});
		expect(useUnifiedCombatStore.getState().pokerCombatState?.player.heroArmor).toBe(5);
	});

	it('settles the same coin-flip effect when the peers see opposite hero slots', () => {
		arrangeRiverShowdown();
		const store = useUnifiedCombatStore.getState();
		const combat = store.pokerCombatState;
		if (!combat) throw new Error('Expected a showdown');
		const battlefield = [{ instanceId: 'coin', card: { wagerEffect: { type: 'showdown_coin_flip', damage: 5, chance: 0.5 } } }];
		let playerBattlefield = battlefield;
		let opponentBattlefield: typeof battlefield = [];
		vi.stubGlobal('__ragnarokGameStore', {
			getState: () => ({ gameState: { players: {
				player: { battlefield: playerBattlefield },
				opponent: { battlefield: opponentBattlefield },
			} } }),
		});
		const attackerView = store.resolvePokerCombat();
		if (!attackerView) throw new Error('Expected a resolved hand');
		playerBattlefield = [];
		opponentBattlefield = battlefield;
		useUnifiedCombatStore.setState({
			lastResolvedPokerHand: null,
			pokerCombatState: {
				...combat,
				player: combat.opponent,
				opponent: combat.player,
				deterministicPlayerRole: 'defender',
			},
		});
		expect(store.resolvePokerCombat()).toMatchObject({
			winner: 'opponent',
			playerDamage: 24,
			opponentDamage: 0,
			playerFinalHealth: attackerView.opponentFinalHealth,
			opponentFinalHealth: attackerView.playerFinalHealth,
		});
	});
});
