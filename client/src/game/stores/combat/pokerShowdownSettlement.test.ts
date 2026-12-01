import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
	const storage = new Map<string, string>();
	(globalThis as { localStorage?: unknown }).localStorage = {
		getItem: (key: string) => storage.get(key) ?? null,
		setItem: (key: string, value: string) => storage.set(key, value),
		removeItem: (key: string) => storage.delete(key),
	};
});

import {
	CombatAction,
	CombatPhase,
	createPokerDeck,
	type PetData,
	type PokerCard,
} from '../../types/PokerCombatTypes';
import { useUnifiedCombatStore } from '../unifiedCombatStore';
import { useGameStore } from '../gameStore';
import { subscribePokerHeroHpProjection } from '../../combat/subscribePokerHeroHpProjection';
import { createCardInstance } from '../../utils/cards/cardUtils';
import { armorPieceFromCard } from '../../utils/armorGearUtils';
import norseArmorCards from '../../data/cardRegistry/sets/norse/armorCards';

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

const deck = createPokerDeck();

function card(suit: PokerCard['suit'], value: PokerCard['value']): PokerCard {
	const result = deck.find(candidate => candidate.suit === suit && candidate.value === value);
	if (!result) throw new Error(`Card ${value} of ${suit} not in deck`);
	return result;
}

function arrangeRiver(playerHealth = 80): void {
	useUnifiedCombatStore.getState().initializePokerCombat(
		'player-piece', 'Player', createPet('player-pet', playerHealth),
		'opponent-piece', 'Opponent', createPet('opponent-pet'),
		true, undefined, undefined, undefined,
		{ combatId: '24-hp-showdown', deckSeed: 'showdown-test', playerRole: 'attacker' },
	);
	const combat = useUnifiedCombatStore.getState().pokerCombatState;
	if (!combat) throw new Error('Expected an initialized combat');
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
				antePaid: 0,
				pet: createPet('player-pet', playerHealth),
				holeCards: [card('spades', 'A'), card('hearts', 'A')],
			},
			opponent: {
				...combat.opponent,
				hpCommitted: 0,
				antePaid: 0,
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
}

function arrangeRiverShowdown(): void {
	arrangeRiver();
	const state = useUnifiedCombatStore.getState();
	state.performPokerAction('player-piece', CombatAction.ATTACK, 24);
	state.performPokerAction('opponent-piece', CombatAction.ENGAGE);
	expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
		pot: 48,
		player: { hpCommitted: 24, pet: { stats: { currentHealth: 56 } } },
		opponent: { hpCommitted: 24, pet: { stats: { currentHealth: 76 } } },
	});
	state.maybeCloseBettingRound();
}

describe('poker showdown settlement', () => {
	const originalCards = useGameStore.getState().gameState;

	beforeEach(() => {
		useUnifiedCombatStore.getState().reset();
		useGameStore.setState({
			gameState: {
				...originalCards,
				gamePhase: 'playing',
				mulligan: undefined,
				mulliganCompleted: true,
			},
		});
	});

	afterEach(() => {
		useUnifiedCombatStore.getState().reset();
		useGameStore.setState({ gameState: originalCards });
		vi.unstubAllGlobals();
	});

	it.each([
		{ armor: 0, berserker: false, damage: 7, remainingArmor: 0 },
		{ armor: 5, berserker: false, damage: 2, remainingArmor: 0 },
		{ armor: 10, berserker: false, damage: 0, remainingArmor: 3 },
		{ armor: 10, berserker: true, damage: 3, remainingArmor: 6 },
	])('retains Frontline HP damage after the all-in refund (armor $armor, Berserker $berserker)', ({
		armor, berserker, damage, remainingArmor,
	}) => {
		arrangeRiver(24);
		const cards = useGameStore.getState().gameState;
		const minion = createCardInstance({
			id: 1, name: 'Frontline Monster', type: 'minion', manaCost: 1,
			attack: 7, health: 3, rarity: 'common', class: 'neutral', description: '',
		}, 'frontline-monster');
		const armorGear = berserker ? Object.fromEntries(norseArmorCards
			.filter(card => card.setId === 'berserker')
			.map(card => [card.armorSlot, armorPieceFromCard(card)])) : undefined;
		useGameStore.setState({ gameState: {
			...cards,
			players: {
				player: { ...cards.players.player, heroArmor: 0, battlefield: [] },
				opponent: {
					...cards.players.opponent, armorGear,
					battlefield: [{ ...minion, isSummoningSick: false, canAttack: true }],
				},
			},
		} });
		const unsubscribe = subscribePokerHeroHpProjection();
		try {
			const poker = useUnifiedCombatStore.getState();
			poker.addPlayerArmor(armor);
			poker.performPokerAction('player-piece', CombatAction.ATTACK, 24);
			expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
				activePlayerId: 'opponent-piece',
				player: { hpCommitted: 24, pet: { stats: { currentHealth: 0 } } },
			});
			expect(useGameStore.getState().gameState.players.player.heroHealth).toBe(24);
			const frontline = useGameStore.getState().applyOpponentCommand({
				type: 'frontline_attack', mode: 'hero', actionId: 'monster-before-call',
			});
			expect(frontline.status).toBe('applied');
			expect(useGameStore.getState().gameState.players.player).toMatchObject({
				heroHealth: 24 - damage, heroArmor: remainingArmor,
			});
			expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
				activePlayerId: 'opponent-piece',
				player: { hpCommitted: 24, heroArmor: remainingArmor, pet: { stats: { currentHealth: 0 } } },
			});
			poker.performPokerAction('opponent-piece', CombatAction.ENGAGE);
			poker.maybeCloseBettingRound();
			expect(poker.resolvePokerCombat()).toMatchObject({
				winner: 'player', playerDamage: 0, opponentDamage: 24,
				playerFinalHealth: 24 - damage, opponentFinalHealth: 76,
			});
			expect(useGameStore.getState().gameState.players.player.heroHealth).toBe(24 - damage);
		} finally {
			unsubscribe();
		}
	});

	it('absorbs ordinary power damage and preserves armor for explicit bypass', () => {
		arrangeRiver(24);
		const poker = useUnifiedCombatStore.getState();
		poker.addPlayerArmor(5);
		poker.applyDirectDamage('player', 3, 'Power');
		poker.applyDirectDamage('player', 4, 'Explicit bypass', 'bypass');
		expect(useUnifiedCombatStore.getState().pokerCombatState?.player).toMatchObject({
			heroArmor: 2, pet: { stats: { currentHealth: 20 } },
		});
		poker.applyDirectDamage('player', 5, 'Weapon');
		expect(useUnifiedCombatStore.getState().pokerCombatState?.player).toMatchObject({
			heroArmor: 0, pet: { stats: { currentHealth: 17 } },
		});
	});

	it('uses armor against Burning Stakes when entering the next street', () => {
		arrangeRiver();
		const poker = useUnifiedCombatStore.getState();
		const combat = poker.pokerCombatState;
		if (!combat) throw new Error('Expected an active hand');
		useUnifiedCombatStore.setState({ pokerCombatState: { ...combat, phase: CombatPhase.FAITH } });
		poker.addOpponentArmor(1);
		vi.stubGlobal('__ragnarokGameStore', { getState: () => ({ gameState: { players: {
			player: { battlefield: [{ instanceId: 'burning-stakes', card: {
				wagerEffect: { type: 'betting_round_damage', value: 1 },
			} }] },
			opponent: { battlefield: [] },
		} } }) });
		poker.performPokerAction('player-piece', CombatAction.DEFEND);
		poker.performPokerAction('opponent-piece', CombatAction.DEFEND);
		poker.maybeCloseBettingRound();
		expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
			phase: CombatPhase.FORESIGHT,
			opponent: { heroArmor: 0, pet: { stats: { currentHealth: 100 } } },
		});
	});

	it.each(['hero-hel', 'hero-hades'])('charges the printed self-damage once for %s', heroId => {
		arrangeRiver(24);
		const poker = useUnifiedCombatStore.getState();
		poker.addPlayerArmor(5);
		const cards = useGameStore.getState().gameState;
		const player = cards.players.player;
		useGameStore.setState({ gameState: {
			...cards,
			players: {
				...cards.players,
				player: { ...player, mana: { ...player.mana, current: 2, max: 2 } },
			},
		} });
		const unsubscribe = subscribePokerHeroHpProjection();
		try {
			const result = useGameStore.getState().performNorseHeroPower(heroId, undefined, undefined, 'self-damage-once');
			expect(result.status).toBe('applied');
			expect(useUnifiedCombatStore.getState().pokerCombatState?.player).toMatchObject({
				heroArmor: 5, pet: { stats: { currentHealth: 22 } },
			});
		} finally {
			unsubscribe();
		}
	});

	it('applies Blood Gambler after a short call refunds part of a shove', () => {
		arrangeRiver(24);
		const poker = useUnifiedCombatStore.getState();
		const combat = poker.pokerCombatState;
		if (!combat) throw new Error('Expected an active hand');
		useUnifiedCombatStore.setState({ pokerCombatState: {
			...combat,
			opponent: { ...combat.opponent, pet: createPet('opponent-pet', 12) },
		} });
		vi.stubGlobal('__ragnarokGameStore', { getState: () => ({ gameState: { players: {
			player: { battlefield: [{ instanceId: 'gambler', card: {
				wagerEffect: { type: 'all_in_bonus_with_cost', bonusDamage: 10, selfDamage: 5 },
			} }] },
			opponent: { battlefield: [] },
		} } }) });
		poker.performPokerAction('player-piece', CombatAction.ATTACK, 24);
		poker.performPokerAction('opponent-piece', CombatAction.ENGAGE);
		poker.maybeCloseBettingRound();
		expect(useUnifiedCombatStore.getState().pokerCombatState?.player).toMatchObject({
			hpCommitted: 12, wentAllIn: true, pet: { stats: { currentHealth: 12 } },
		});
		expect(poker.resolvePokerCombat()).toMatchObject({ playerFinalHealth: 19, opponentDamage: 12 });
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

	it('releases both wagers when both players play the board and tie', () => {
		arrangeRiverShowdown();
		const poker = useUnifiedCombatStore.getState();
		const combat = poker.pokerCombatState;
		if (!combat) throw new Error('Expected a showdown');
		useUnifiedCombatStore.setState({
			pokerCombatState: {
				...combat,
				communityCards: {
					faith: [card('diamonds', '5'), card('clubs', '6'), card('hearts', '7')],
					foresight: card('diamonds', '8'),
					destiny: card('clubs', '9'),
				},
			},
		});
		expect(poker.resolvePokerCombat()).toMatchObject({
			winner: 'draw', playerDamage: 0, opponentDamage: 0,
			playerFinalHealth: 80, opponentFinalHealth: 100,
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
