import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// `gameStore` transitively imports `useGame` which touches `localStorage`
// at module-load time. The default vitest env is `node`, so we install a
// synchronous stub via `vi.hoisted` (runs before any `import`).
vi.hoisted(() => {
	const mem = new Map<string, string>();
	(globalThis as { localStorage?: unknown }).localStorage = {
		getItem: (key: string) => mem.get(key) ?? null,
		setItem: (key: string, value: string) => {
			mem.set(key, value);
		},
		removeItem: (key: string) => {
			mem.delete(key);
		},
		clear: () => {
			mem.clear();
		},
		key: () => null,
		length: 0,
	};
});

import {
	disposeGameStoreSubscriptions,
	initGameStoreSubscriptions,
	useGameStore,
	selectPlayerHand,
	EMPTY_HAND,
} from './gameStore';
import { applyGameCommand, applyOpponentCommand, GAME_COMMAND_TYPES, type PokerCardTimingContext } from '../core/commands';
import { GameEventBus } from '@/core/events/GameEventBus';
import { CombatEventBus, type DamageResolvedEvent, type ImpactPhaseEvent } from '../services/CombatEventBus';
import { adaptCombatBusToVisual } from '../combat/vfx/adaptCombatBusToVisual';
import { subscribeVisualEvent } from '../combat/vfx/emitter';
import { useMatchStore } from '../match/store';
import { useAIAttackAnimationStore } from './aiAttackAnimationStore';
import type { ResolvedAttack } from '../core/commands/resolvedAttack';
import type { MatchContext } from '../match/types';
import { usePeerStore, type P2PConnectionState } from './peerStore';
import { initializeGame, initializeGameSeeded, processAITurn } from '../utils/gameUtils';
import { createSeededIdGen, createSeededRng } from '../utils/seededRng';
import type { CardData, CardInstance, GameState, HeroClass, Player } from '../types';
import { flipGameState } from '../engine/wireHash';
import { serializeGameState } from '../engine/stateSerializer';
import norseArmorCards from '../data/cardRegistry/sets/norse/armorCards';
import {
	shouldBootstrapCampaignBoard,
	syncCampaignActiveRealm,
} from '../coordinator/hooks/useCampaignGameBootstrap';
import type { ArmySelection } from '../types/ChessTypes';

const createAiMinionCard = (overrides: Partial<CardData> = {}): CardData => ({
	id: 'free-minion',
	name: 'Free Minion',
	type: 'minion',
	manaCost: 0,
	attack: 1,
	health: 1,
	rarity: 'common',
	description: '',
	class: 'neutral',
	...overrides,
});

const createAiCardInstance = (overrides: Partial<CardInstance> = {}): CardInstance => {
	const card = createAiMinionCard();
	return {
		instanceId: 'free-minion-instance',
		card,
		currentAttack: card.attack,
		currentHealth: card.health,
		canAttack: false,
		isSummoningSick: true,
		isPlayed: false,
		attacksPerformed: 0,
		...overrides,
	};
};

const createAiPlayer = (
	id: 'player' | 'opponent',
	overrides: Partial<Player> = {},
): Player => ({
	id,
	name: id === 'player' ? 'Player' : 'Opponent',
	hand: [],
	battlefield: [],
	deck: [],
	graveyard: [],
	secrets: [],
	mana: { current: 0, max: 0, overloaded: 0, pendingOverload: 0 },
	health: 30,
	maxHealth: 30,
	heroHealth: 30,
	heroArmor: 0,
	armor: 0,
	heroClass: 'hunter' as HeroClass,
	heroPower: {
		name: 'Unavailable Power',
		description: '',
		cost: 99,
		used: false,
		class: 'hunter' as HeroClass,
	},
	cardsPlayedThisTurn: 0,
	attacksPerformedThisTurn: 0,
	...overrides,
});

const createOpponentTurnState = (opponentHand: CardInstance[]): GameState => ({
	players: {
		player: createAiPlayer('player'),
		opponent: createAiPlayer('opponent', { hand: opponentHand }),
	},
	currentTurn: 'opponent',
	turnNumber: 1,
	gamePhase: 'playing',
	winner: null,
	gameLog: [],
});

const createPlayerTurnSetupState = (opponentHand: CardInstance[]): GameState => ({
	...createOpponentTurnState(opponentHand),
	currentTurn: 'player',
});

describe('selectPlayerHand', () => {
	beforeEach(() => {
		useGameStore.setState({ gameState: initializeGame() });
	});

	// Regression: zustand subscribers re-render whenever a selector returns
	// a new reference, even if the underlying state did not change. Returning
	// a fresh `[]` literal each call drives an infinite render loop in
	// `useSyncExternalStore` (Maximum update depth exceeded). Both the empty
	// and ready branches of every array/object-returning selector must hand
	// back the same reference across calls when the state has not changed.
	// Same fix shape as `useWarbandStore.selectDeckCardIds` (commit f829952).
	it('returns referentially stable empty fallback across calls when gameState is missing', () => {
		useGameStore.setState({ gameState: undefined as unknown as GameState });
		const a = selectPlayerHand(useGameStore.getState());
		const b = selectPlayerHand(useGameStore.getState());
		expect(a).toBe(b);
		expect(a).toBe(EMPTY_HAND);
	});

	it('returns referentially stable hand reference across calls when gameState is ready', () => {
		const a = selectPlayerHand(useGameStore.getState());
		const b = selectPlayerHand(useGameStore.getState());
		expect(a).toBe(b);
	});

	it('returns the actual hand array (not the empty fallback) when gameState is ready', () => {
		const hand = selectPlayerHand(useGameStore.getState());
		expect(hand).not.toBe(EMPTY_HAND);
		expect(Array.isArray(hand)).toBe(true);
	});
});

describe('processAITurn', () => {
	it('plays zero-cost minions instead of ignoring an all-free mana combo', () => {
		const freeMinion = createAiCardInstance();
		const result = processAITurn(createOpponentTurnState([freeMinion]));

		expect(result.players.opponent.hand).toHaveLength(0);
		expect(result.players.opponent.battlefield).toHaveLength(1);
		expect(result.players.opponent.battlefield[0].instanceId).toBe(freeMinion.instanceId);
	});

	it('records the shield and lethal counter from the minion trade', () => {
		const state = createOpponentTurnState([]);
		const target = createAiCardInstance({
			instanceId: 'shielded-target',
			hasDivineShield: true,
			currentAttack: 2,
			currentHealth: 2,
		});
		const attacker = createAiCardInstance({
			instanceId: 'ai-attacker',
			currentAttack: 3,
			currentHealth: 2,
			canAttack: true,
			isSummoningSick: false,
		});
		target.card = createAiMinionCard({ keywords: ['taunt'], attack: 2, health: 2 });
		state.players.player.battlefield = [target];
		state.players.opponent.battlefield = [attacker];
		const attacks: ResolvedAttack[] = [];

		const result = processAITurn(state, attacks);

		expect(result.players.player.battlefield[0].hasDivineShield).toBe(false);
		expect(result.players.player.battlefield[0].currentHealth).toBe(2);
		expect(result.players.opponent.battlefield).toEqual([]);
		expect(attacks).toEqual([expect.objectContaining({
			attackerId: attacker.instanceId,
			targetId: target.instanceId,
			damageToTarget: 3,
			healthDamageToTarget: 0,
			targetShieldConsumed: true,
			counterAttackOccurred: true,
			damageToAttacker: 2,
			attackerLethal: true,
		})]);
	});
});

describe('setupOpponentSpellPetCards', () => {
	it('plays opponent setup cards during the player-facing poker setup window', () => {
		const freeMinion = createAiCardInstance();
		useGameStore.setState({ gameState: createPlayerTurnSetupState([freeMinion]) });

		useGameStore.getState().setupOpponentSpellPetCards();

		const nextState = useGameStore.getState().gameState;
		expect(nextState.currentTurn).toBe('player');
		expect(nextState.players.opponent.hand).toHaveLength(0);
		expect(nextState.players.opponent.battlefield).toHaveLength(1);
		expect(nextState.players.opponent.battlefield[0].instanceId).toBe(freeMinion.instanceId);
	});

	it('reports a setup spell after the hand change is committed', () => {
		const spell = createAiCardInstance({
			instanceId: 'opponent-spell',
			card: {
				id: 'opponent-spell',
				name: 'Opponent Draw',
				type: 'spell',
				manaCost: 0,
				rarity: 'common',
				description: '',
				spellEffect: { type: 'draw', value: 1 },
				class: 'neutral',
			},
		});
		useGameStore.setState({ gameState: createPlayerTurnSetupState([spell]) });
		const handsWhenCast: string[][] = [];
		const unsubscribe = GameEventBus.subscribe('SPELL_CAST', () => {
			handsWhenCast.push(useGameStore.getState().gameState.players.opponent.hand.map(card => card.instanceId));
		});
		try {
			useGameStore.getState().setupOpponentSpellPetCards();

			expect(handsWhenCast).toEqual([[]]);
		} finally {
			unsubscribe();
		}
	});
});

const peerMatchContext = (): MatchContext => ({
	matchId: 'peer-match',
	matchSeed: 'peer-seed',
	opponent: {
		kind: 'peer',
		peerId: 'remote-peer',
		myRole: 'first-mover',
		opponentUsername: null,
	},
	reward: { matchXp: { kind: 'none' }, rune: { kind: 'none' }, ranking: { kind: 'none' } },
});

const aiMatchContext = (): MatchContext => ({
	matchId: 'ai-match',
	matchSeed: 'ai-seed',
	opponent: { kind: 'ai', difficulty: 'normal', deckSource: 'default' },
	reward: { matchXp: { kind: 'none' }, rune: { kind: 'none' }, ranking: { kind: 'none' } },
});

describe('match authority at local opponent automation boundaries', () => {
	beforeEach(() => {
		useMatchStore.setState({ activeMatch: null });
		usePeerStore.setState({ connectionState: 'disconnected', connection: null, isHost: false });
	});

	afterEach(() => {
		vi.useRealTimers();
		disposeGameStoreSubscriptions();
		useMatchStore.setState({ activeMatch: null });
		usePeerStore.setState({ connectionState: 'disconnected', connection: null, isHost: false });
	});

	it.each(['disconnected', 'reconnecting'] satisfies readonly P2PConnectionState[])(
		'does not set up opponent spell-pet cards for a peer match while %s',
		(connectionState) => {
			useMatchStore.setState({ activeMatch: peerMatchContext() });
			usePeerStore.setState({ connectionState, connection: null });
			useGameStore.setState({ gameState: createPlayerTurnSetupState([createAiCardInstance()]) });

			useGameStore.getState().setupOpponentSpellPetCards();

			const nextState = useGameStore.getState().gameState;
			expect(nextState.players.opponent.hand).toHaveLength(1);
			expect(nextState.players.opponent.battlefield).toHaveLength(0);
		},
	);

	it('keeps local AI behavior independent from a stale connected transport', () => {
		useMatchStore.setState({ activeMatch: aiMatchContext() });
		usePeerStore.setState({ connectionState: 'connected', connection: null });
		useGameStore.setState({ gameState: createPlayerTurnSetupState([createAiCardInstance()]) });

		useGameStore.getState().setupOpponentSpellPetCards();

		const nextState = useGameStore.getState().gameState;
		expect(nextState.players.opponent.hand).toHaveLength(0);
		expect(nextState.players.opponent.battlefield).toHaveLength(1);
	});

	it('never arms peer AI even if the match context clears before a timer could fire', () => {
		vi.useFakeTimers();
		useMatchStore.setState({ activeMatch: peerMatchContext() });
		usePeerStore.setState({ connectionState: 'disconnected', connection: null });
		useGameStore.setState({ gameState: createPlayerTurnSetupState([createAiCardInstance()]) });

		useGameStore.getState().endTurn();
		useMatchStore.getState().clearMatch();
		vi.advanceTimersByTime(4_000);

		const finalState = useGameStore.getState().gameState;
		expect(finalState.players.opponent.hand).toHaveLength(1);
		expect(finalState.players.opponent.battlefield).toHaveLength(0);
		expect(finalState.currentTurn).toBe('opponent');
	});

	it('still runs opponent AI for a local AI match', () => {
		vi.useFakeTimers();
		useMatchStore.setState({ activeMatch: aiMatchContext() });
		usePeerStore.setState({ connectionState: 'connected', connection: null });
		useGameStore.setState({ gameState: createPlayerTurnSetupState([createAiCardInstance()]) });

		useGameStore.getState().endTurn();
		vi.advanceTimersByTime(4_000);

		const finalState = useGameStore.getState().gameState;
		expect(finalState.players.opponent.hand).toHaveLength(0);
		expect(finalState.players.opponent.battlefield).toHaveLength(1);
		expect(finalState.currentTurn).toBe('player');
	});

	it('commits AI hero damage before queuing the resolved attack for presentation', () => {
		vi.useFakeTimers();
		useAIAttackAnimationStore.getState().clearAll();
		useMatchStore.setState({ activeMatch: aiMatchContext() });
		const state = createPlayerTurnSetupState([]);
		const attacker = createAiCardInstance({
			canAttack: true,
			isSummoningSick: false,
			isPlayed: true,
		});
		state.players.opponent.battlefield = [attacker];
		useGameStore.setState({ gameState: state });

		const healthWhenQueued: number[] = [];
		const unsubscribe = useAIAttackAnimationStore.subscribe(({ pendingAttacks }) => {
			if (pendingAttacks.length > 0) {
				healthWhenQueued.push(useGameStore.getState().gameState.players.player.heroHealth ?? 0);
			}
		});
		try {
			useGameStore.getState().endTurn();
			vi.advanceTimersByTime(4_000);

			expect(useGameStore.getState().gameState.players.player.heroHealth).toBe(29);
			expect(healthWhenQueued).toEqual([29]);
			expect(useAIAttackAnimationStore.getState().pendingAttacks).toEqual([
				expect.objectContaining({
					resolvedAttack: expect.objectContaining({
						attackerId: attacker.instanceId,
						attackerSide: 'opponent',
						targetType: 'hero',
						targetHealthBefore: 30,
						targetHealthAfter: 29,
						healthDamageToTarget: 1,
					}),
				}),
			]);
		} finally {
			unsubscribe();
			useAIAttackAnimationStore.getState().clearAll();
		}
	});

	it('discards a scheduled turn when the local match changes', () => {
		vi.useFakeTimers();
		useMatchStore.getState().setMatch(aiMatchContext());
		useGameStore.setState({ gameState: createPlayerTurnSetupState([createAiCardInstance()]) });

		useGameStore.getState().endTurn();
		useMatchStore.getState().setMatch({ ...aiMatchContext(), matchId: 'replacement-match' });
		vi.advanceTimersByTime(4_000);

		const finalState = useGameStore.getState().gameState;
		expect(finalState.players.opponent.hand).toHaveLength(1);
		expect(finalState.players.opponent.battlefield).toEqual([]);
		expect(finalState.currentTurn).toBe('opponent');
	});

	it('does not arm the global auto-end timer for a peer match', () => {
		vi.useFakeTimers();
		useMatchStore.setState({ activeMatch: peerMatchContext() });
		usePeerStore.setState({ connectionState: 'reconnecting', connection: null });

		// The subscription is initialized by the gameplay runtime in production;
		// this explicit call keeps the regression test independent of runtime boot.
		initGameStoreSubscriptions();
		// Trigger the subscription after it is installed so a regression that
		// arms the timer cannot pass merely because the initial state was missed.
		useGameStore.setState({ gameState: createPlayerTurnSetupState([]) });
		vi.advanceTimersByTime(4_000);

		const finalState = useGameStore.getState().gameState;
		expect(finalState.currentTurn).toBe('player');
	});
});

describe('P2P mulligan determinism', () => {
	beforeEach(() => {
		useMatchStore.setState({ activeMatch: peerMatchContext() });
	});

	afterEach(() => {
		useMatchStore.setState({ activeMatch: null });
		useGameStore.setState({ gameState: initializeGame(), matchSeed: null });
	});

	it('uses the seeded command scope for local replacement and draw identities', () => {
		const matchSeed = 'p2p-mulligan-determinism';
		const seeded = initializeGameSeeded({
			rng: createSeededRng(matchSeed),
			playerIdGen: createSeededIdGen(matchSeed, 'player'),
			opponentIdGen: createSeededIdGen(matchSeed, 'opponent'),
		});
		const playerCard = seeded.players.player.hand[0];
		const opponentCard = seeded.players.opponent.hand[0];
		if (!playerCard || !opponentCard) throw new Error('seeded mulligan fixture has no initial cards');
		const baseState = {
			...seeded,
			mulligan: {
				active: true,
				playerSelections: { [playerCard.instanceId]: true },
				opponentSelections: { [opponentCard.instanceId]: true },
				playerReady: false,
				opponentReady: true,
			},
		};

		const run = (): string => {
			useGameStore.setState({ gameState: structuredClone(baseState), matchSeed });
			useGameStore.getState().bindCardsRng(matchSeed);
			useGameStore.getState().confirmMulligan();
			const state = useGameStore.getState().gameState;
			return JSON.stringify({
				phase: state.gamePhase,
				players: state.players,
				mulligan: state.mulligan,
			});
		};

		expect(run()).toBe(run());
	});

	it('uses the canonical frame for remote mulligan ids across opposite viewers', () => {
		const matchSeed = 'p2p-mulligan-perspective-ids';
		const seeded = initializeGameSeeded({
			rng: createSeededRng(matchSeed),
			playerIdGen: createSeededIdGen(matchSeed, 'player'),
			opponentIdGen: createSeededIdGen(matchSeed, 'opponent'),
		});
		const playerCard = seeded.players.player.hand[0];
		const opponentCard = seeded.players.opponent.hand[0];
		if (!playerCard || !opponentCard) throw new Error('seeded mulligan fixture has no initial cards');
		const canonicalBeforeRemote = {
			...seeded,
			mulligan: {
				active: true,
				playerSelections: { [playerCard.instanceId]: true },
				opponentSelections: { [opponentCard.instanceId]: true },
				playerReady: true,
				opponentReady: false,
			},
		};
		const confirm = { type: GAME_COMMAND_TYPES.confirmMulligan } as const;

		useGameStore.setState({
			gameState: structuredClone(canonicalBeforeRemote),
			matchSeed,
			myCanonicalSide: 'player',
		});
		useGameStore.getState().bindCardsRng(matchSeed);
		const aResult = useGameStore.getState().applyOpponentCommand(confirm);

		useGameStore.setState({
			gameState: flipGameState(canonicalBeforeRemote),
			matchSeed,
			myCanonicalSide: 'opponent',
		});
		useGameStore.getState().bindCardsRng(matchSeed);
		useGameStore.getState().confirmMulligan();
		const bState = useGameStore.getState().gameState;

		expect(aResult.status).toBe('applied');
		expect(bState.mulligan?.active).toBe(false);
		if (aResult.status !== 'applied') return;
		expect(aResult.state).toEqual(flipGameState(bState));
	});
});

describe('applyOpponentCommand status contract', () => {
	it('returns applied for a legal remote end turn', () => {
		useGameStore.setState({ gameState: createOpponentTurnState([]) });

		const result = useGameStore.getState().applyOpponentCommand({ type: GAME_COMMAND_TYPES.endTurn });

		expect(result.status).toBe('applied');
		expect(useGameStore.getState().gameState.currentTurn).toBe('player');
	});

	it('returns rejected or ignored without a semantic state mutation', () => {
		const rejectedState = createPlayerTurnSetupState([createAiCardInstance()]);
		useGameStore.setState({ gameState: rejectedState });
		const rejected = useGameStore.getState().applyOpponentCommand({
			type: GAME_COMMAND_TYPES.playCard,
			cardId: 'free-minion-instance',
		});
		expect(rejected.status).toBe('rejected');
		expect(useGameStore.getState().gameState).toEqual(rejectedState);

		const ignoredState = createOpponentTurnState([]);
		useGameStore.setState({ gameState: ignoredState });
		const ignored = useGameStore.getState().applyOpponentCommand({
			type: GAME_COMMAND_TYPES.playCard,
			cardId: 'ghost-instance',
		});
		expect(ignored.status).toBe('ignored');
		expect(useGameStore.getState().gameState).toEqual(ignoredState);
	});
});

describe('local match identity reset', () => {
	it('clears stale P2P transport identity when starting a local game', () => {
		useGameStore.setState({
			matchSeed: 'stale-p2p-seed',
			matchId: 'stale-p2p-match',
			myCanonicalSide: 'opponent',
		});

		useGameStore.getState().initGame();

		const state = useGameStore.getState();
		expect(state.matchSeed).toBeNull();
		expect(state.matchId).toBeNull();
		expect(state.myCanonicalSide).toBe('player');
	});

	it('pays a poker reward after local single init without re-entering cryptoIdGen', () => {
		useGameStore.getState().initGame();
		expect(useGameStore.getState().matchSeed).toBeNull();
		const started = useGameStore.getState().gameState;
		useGameStore.setState({
			gameState: { ...started, mulligan: { ...started.mulligan, active: false } },
		});

		const result = useGameStore.getState().grantPokerHandRewards({
			type: GAME_COMMAND_TYPES.grantPokerHandRewards,
			combatId: 'single-combat',
			handIndex: 0,
			rewardId: 'single-reward',
			wagerDrawPlayer: 0,
			wagerDrawOpponent: 0,
			wagerAoeDamagePlayer: 0,
			wagerAoeDamageOpponent: 0,
			allInShowdown: false,
		});

		expect(result.status).toBe('applied');
		if (result.status !== 'applied') return;
		const drawn = result.state.players.player.hand.at(-1);
		expect(drawn?.instanceId).toEqual(expect.any(String));
		expect(drawn?.instanceId).not.toBe('poker-reward-card');
	});

	it('clears stale P2P seed on full game reset', () => {
		useGameStore.setState({
			matchSeed: 'stale-p2p-seed',
			matchId: 'stale-p2p-match',
			myCanonicalSide: 'opponent',
		});

		useGameStore.getState().resetGameState();

		const state = useGameStore.getState();
		expect(state.matchSeed).toBeNull();
		expect(state.matchId).toBeNull();
		expect(state.myCanonicalSide).toBeNull();
	});
});

describe('campaign active realm bootstrap', () => {
	beforeEach(() => {
		useGameStore.setState({ gameState: initializeGame() });
	});

	it('does not emit another gameState update for the same campaign realm', () => {
		let gameStateUpdates = 0;
		const unsubscribe = useGameStore.subscribe(
			(state) => state.gameState,
			() => {
				gameStateUpdates += 1;
			},
		);

		try {
			const input = {
				missionRealm: 'olympus',
				visualRealm: 'asgard' as const,
				realmDisplayName: 'Asgard',
			};

			expect(syncCampaignActiveRealm(input)).toBe(true);
			expect(useGameStore.getState().gameState.activeRealm?.id).toBe('asgard');
			expect(gameStateUpdates).toBe(1);

			expect(syncCampaignActiveRealm(input)).toBe(false);
			expect(gameStateUpdates).toBe(1);
		} finally {
			unsubscribe();
		}
	});

	it('does not sync a realm when there is no campaign mission realm', () => {
		expect(syncCampaignActiveRealm({
			missionRealm: undefined,
			visualRealm: 'asgard',
			realmDisplayName: 'Asgard',
		})).toBe(false);
	});
});

describe('campaign board bootstrap guard', () => {
	const army = {} as ArmySelection;

	it('allows exactly the first campaign board bootstrap without local armies', () => {
		expect(shouldBootstrapCampaignBoard({
			playerArmy: null,
			initialArmy: null,
			alreadyBootstrapped: false,
		})).toBe(true);

		expect(shouldBootstrapCampaignBoard({
			playerArmy: null,
			initialArmy: null,
			alreadyBootstrapped: true,
		})).toBe(false);
	});

	it('does not bootstrap campaign board over an existing army source', () => {
		expect(shouldBootstrapCampaignBoard({
			playerArmy: army,
			initialArmy: null,
			alreadyBootstrapped: false,
		})).toBe(false);

		expect(shouldBootstrapCampaignBoard({
			playerArmy: null,
			initialArmy: army,
			alreadyBootstrapped: false,
		})).toBe(false);
	});
});


describe('Berserker armor penetration', () => {
	const timing = {
		combatId: 'berserker-combat',
		phase: 'pre_flop',
		playerId: 'player',
		opponentId: 'opponent',
		activePlayerId: 'player',
		turnId: 'berserker-combat:pre_flop:player:0',
		turnDeadlineAtMs: 10_000,
	} as const;

	const berserkerCards = norseArmorCards.filter(card => card.setId === 'berserker');
	const createBerserkerState = (armor = 12) => {
		let state: GameState = {
			...createPlayerTurnSetupState([]),
			players: {
				player: createAiPlayer('player', {
					heroClass: 'warrior',
					mana: { current: 10, max: 10, overloaded: 0, pendingOverload: 0 },
					hand: berserkerCards.map(card => createAiCardInstance({ instanceId: String(card.id), card })),
					battlefield: ['first', 'second', 'third'].map(instanceId => createAiCardInstance({
						instanceId, canAttack: true, isSummoningSick: false,
						card: createAiMinionCard({ attack: 6 }),
						currentAttack: 6,
					})),
				}),
				opponent: createAiPlayer('opponent', { heroArmor: armor }),
			},
		};
		for (const card of berserkerCards) {
			const equip = applyGameCommand(state, { type: GAME_COMMAND_TYPES.playCard, cardId: String(card.id) });
			expect(equip.status).toBe('applied');
			state = equip.state;
		}
		return state;
	};

	it('caps Berserker penetration per Poker turn and rearms when that turn ID changes', () => {
		const state = createBerserkerState(20);
		const attack = (before: GameState, attackerId: string, pokerCombat: PokerCardTimingContext = timing) =>
			applyGameCommand(before, { type: GAME_COMMAND_TYPES.attack, attackerId }, { pokerCombat, nowMs: 9_999 });

		const first = attack(state, 'first');
		expect(first.status).toBe('applied');
		expect(first.state.players.opponent).toMatchObject({ heroHealth: 27, heroArmor: 17 });
		expect(first.state.players.player.berserkerPenetration).toEqual({
			turnId: timing.turnId, hitsUsed: 1,
		});
		expect(first.effects).toContainEqual(expect.objectContaining({
			type: 'damage_resolved',
			data: expect.objectContaining({ actualDamage: 3, sourceId: 'first' }),
		}));

		const second = attack(first.state, 'second');
		expect(second.status).toBe('applied');
		expect(second.state.players.opponent).toMatchObject({ heroHealth: 27, heroArmor: 11 });

		const third = attack(second.state, 'third', { ...timing, turnId: 'poker-next-turn' });
		expect(third.status).toBe('applied');
		expect(third.state.turnNumber).toBe(state.turnNumber);
		expect(third.state.players.opponent).toMatchObject({ heroHealth: 24, heroArmor: 8 });
	});

	it('shares the same Poker turn use between an individual attack and a following frontline attack', () => {
		const state = createBerserkerState(20);
		const deps = { pokerCombat: timing, nowMs: 9_999, rng: () => 0.5 };
		const first = applyGameCommand(state, { type: GAME_COMMAND_TYPES.attack, attackerId: 'first' }, deps);
		expect(first.status).toBe('applied');
		expect(first.state.players.opponent).toMatchObject({ heroHealth: 27, heroArmor: 17 });

		const frontline = applyGameCommand(first.state, {
			type: GAME_COMMAND_TYPES.frontlineAttack, mode: 'hero', actionId: 'frontline-after-penetration',
		}, deps);
		expect(frontline.status).toBe('applied');
		expect(frontline.state.players.opponent).toMatchObject({ heroHealth: 27, heroArmor: 5 });
		expect(frontline.state.players.player.berserkerPenetration).toEqual(first.state.players.player.berserkerPenetration);
	});

	it('caps Berserker penetration at the damage of a smaller hit', () => {
		const state = createBerserkerState(8);
		state.players.player.battlefield[0].currentAttack = 2;
		const result = applyGameCommand(state, { type: GAME_COMMAND_TYPES.attack, attackerId: 'first' });

		expect(result.status).toBe('applied');
		expect(result.state.players.opponent).toMatchObject({ heroHealth: 28, heroArmor: 8 });
		expect(result.state.players.player.berserkerPenetration).toMatchObject({ hitsUsed: 1 });
	});

	it('keeps one Berserker use across a frontline redirected by Taunt and both P2P views', () => {
		const state = createBerserkerState();
		state.players.opponent.battlefield = [createAiCardInstance({
			instanceId: 'taunt',
			card: createAiMinionCard({ attack: 0, health: 1, keywords: ['taunt'] }),
			currentAttack: 0,
			currentHealth: 1,
			isTaunt: true,
		})];
		const command = { type: GAME_COMMAND_TYPES.frontlineAttack, mode: 'hero', actionId: 'berserker-frontline' } as const;
		const deps = { pokerCombat: timing, nowMs: 9_999, rng: () => 0.5 };
		const local = applyGameCommand(state, command, deps);
		const remote = applyOpponentCommand(flipGameState(state), command, {
			...deps,
			pokerCombat: { ...timing, playerId: 'opponent', opponentId: 'player' },
		});
		expect(local.status).toBe('applied');
		expect(remote.status).toBe('applied');
		expect(local.state.players.opponent.battlefield).toHaveLength(0);
		expect(local.state.players.opponent).toMatchObject({ heroHealth: 27, heroArmor: 3 });
		expect(serializeGameState(local.state)).toBe(serializeGameState(flipGameState(remote.state)));
	});

	it('saves the Berserker use against an unarmored hero and requires all three pieces', () => {
		const state = createBerserkerState(0);
		const attack = (before: GameState, attackerId: string) =>
			applyGameCommand(before, { type: GAME_COMMAND_TYPES.attack, attackerId });
		const unarmored = attack(state, 'first');
		expect(unarmored.state.players.opponent).toMatchObject({ heroHealth: 24, heroArmor: 0 });
		expect(unarmored.state.players.player.berserkerPenetration).toBeUndefined();

		unarmored.state.players.opponent.heroArmor = 10;
		const armored = attack(unarmored.state, 'second');
		expect(armored.state.players.opponent).toMatchObject({ heroHealth: 21, heroArmor: 7 });

		const incomplete = createBerserkerState(10);
		incomplete.players.player.armorGear = { ...incomplete.players.player.armorGear, greaves: undefined };
		const ordinary = attack(incomplete, 'first');
		expect(ordinary.state.players.opponent).toMatchObject({ heroHealth: 30, heroArmor: 4 });
		expect(ordinary.state.players.player.berserkerPenetration).toBeUndefined();
	});

	it('commits equipped armor and Berserker usage to the serialized Cards state', () => {
		const state = createBerserkerState();
		const serialized = serializeGameState(state);
		const player = state.players.player;
		state.players.player = { ...player, armorGear: { ...player.armorGear, greaves: undefined } };
		expect(serializeGameState(state)).not.toBe(serialized);

		state.players.player = { ...player, berserkerPenetration: { turnId: 'cards:1', hitsUsed: 1 } };
		expect(serializeGameState(state)).not.toBe(serialized);
	});
});

describe('committed attacks and presentation', () => {
	const ready = (instanceId: string) => createAiCardInstance({
		instanceId, canAttack: true, isSummoningSick: false, isPlayed: true,
	});
	const prepare = () => {
		const state = createPlayerTurnSetupState([]);
		state.players.player.battlefield = [ready('wolf'), ready('bear')];
		useGameStore.setState({ gameState: state, matchSeed: null });
		return state;
	};

	it('publishes each hit after commit and accepts a second attack while its renderer is stalled', async () => {
		prepare();
		const atImpact: number[] = [];
		const atDamage: number[] = [];
		const painted: string[] = [];
		const offImpact = CombatEventBus.subscribe<ImpactPhaseEvent>('IMPACT_PHASE', () => {
			atImpact.push(useGameStore.getState().gameState.players.opponent.heroHealth);
		});
		const offDamage = CombatEventBus.subscribe<DamageResolvedEvent>('DAMAGE_RESOLVED', () => {
			atDamage.push(useGameStore.getState().gameState.players.opponent.heroHealth);
		});
		const offAdapter = adaptCombatBusToVisual();
		const offVfx = subscribeVisualEvent('combatImpact', async event => {
			painted.push(event.attackerId);
			await new Promise<void>(() => {});
		});
		try {
			expect(useGameStore.getState().attackWithCard('wolf').status).toBe('applied');
			expect(useGameStore.getState().attackWithCard('wolf').status).toBe('rejected');
			expect(useGameStore.getState().attackWithCard('bear').status).toBe('applied');
			expect(atImpact).toEqual([29, 28]);
			expect(atDamage).toEqual([29, 28]);
			expect(painted).toEqual([]);
			await Promise.resolve();
			expect(painted).toEqual(['wolf', 'bear']);
			expect(useGameStore.getState().gameState.players.opponent.heroHealth).toBe(28);
		} finally {
			offImpact(); offDamage(); offVfx(); offAdapter();
		}
	});

	it('keeps a simulated card command silent until its result is committed', () => {
		const state = prepare();
		const seen = vi.fn();
		const off = CombatEventBus.subscribe('*', seen);
		try {
			const result = applyGameCommand(state, { type: GAME_COMMAND_TYPES.attack, attackerId: 'wolf' });
			expect(result.status).toBe('applied');
			expect(seen).not.toHaveBeenCalled();
			expect(state.players.opponent.heroHealth).toBe(30);
		} finally {
			off();
		}
	});

	it('reports each actual frontline target, including forced taunt in hero mode', () => {
		const state = prepare();
		state.players.opponent.battlefield = [
			createAiCardInstance({ instanceId: 'guard', card: createAiMinionCard({ keywords: ['taunt'] }) }),
		];
		const impacts: Array<[string, string, number | undefined]> = [];
		const off = CombatEventBus.subscribe<ImpactPhaseEvent>('IMPACT_PHASE', event => {
			impacts.push([event.attackerId, event.targetId, event.resolvedAttack?.targetHealthAfter]);
		});
		try {
			expect(useGameStore.getState().frontlineAttack('hero', 'frontline-test').status).toBe('applied');
			expect(impacts).toEqual([['wolf', 'guard', 0], ['bear', 'opponent-hero', 29]]);
		} finally {
			off();
		}
	});
});
