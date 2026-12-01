import { beforeEach, describe, expect, it } from 'vitest';
import {
  CombatAction,
  CombatPhase,
  DEFAULT_BLIND_CONFIG,
  type PetData,
  type PokerCombatState,
} from '../../types/PokerCombatTypes';
import { useUnifiedCombatStore } from '../../stores/unifiedCombatStore';
import { getShowdownCoinFlipRoll } from '../../stores/combat/pokerCombatSlice';
import { computePokerCombatStateHash } from '../../p2p/pokerStateHash';
import { derivePokerTimeoutIntent, getPokerActionPermissions, validatePokerActionIntent } from './pokerActionRules';

function createPet(id: string, currentHealth = 100, currentStamina = 10): PetData {
  return {
    id,
    name: id,
    rarity: 'common',
    petClass: 'standard',
    stats: {
      maxHealth: 100,
      currentHealth,
      maxStamina: 10,
      currentStamina,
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

function createCombatState(overrides: Partial<PokerCombatState> = {}): PokerCombatState {
  const state: PokerCombatState = {
    combatId: 'combat-test',
    handNumber: 0,
    phase: CombatPhase.FAITH,
    player: {
      playerId: 'player-piece',
      playerName: 'Player',
      pet: createPet('player-pet'),
      holeCards: [],
      hpCommitted: 0,
      preBlindHealth: 100,
      heroArmor: 0,
      statusEffects: [],
      mana: 1,
      maxMana: 9,
      isReady: false,
    },
    opponent: {
      playerId: 'opponent-piece',
      playerName: 'Opponent',
      pet: createPet('opponent-pet'),
      holeCards: [],
      hpCommitted: 0,
      preBlindHealth: 100,
      heroArmor: 0,
      statusEffects: [],
      mana: 1,
      maxMana: 9,
      isReady: false,
    },
    communityCards: { faith: [] },
    currentBet: 0,
    pot: 0,
    turnTimer: 60,
    maxTurnTime: 60,
    turnId: 'combat-test:faith:player-piece:0',
    turnStartedAtMs: Date.now(),
    turnDeadlineAtMs: Date.now() + 60_000,
    actionHistory: [],
    minBet: 10,
    openerIsPlayer: true,
    preflopBetMade: false,
    blindConfig: DEFAULT_BLIND_CONFIG,
    playerPosition: 'small_blind',
    opponentPosition: 'big_blind',
    blindsPosted: true,
    isAllInShowdown: false,
    activePlayerId: 'player-piece',
    actionsThisRound: 0,
  };

  return {
    ...state,
    ...overrides,
  };
}

describe('poker action intent rules', () => {
  it('rejects stale mulligan-phase betting actions before they reach the P2P store', () => {
		const state = createCombatState({ phase: CombatPhase.MULLIGAN, activePlayerId: null });

    const result = validatePokerActionIntent({
      combatState: state,
      playerId: 'player-piece',
      action: CombatAction.ATTACK,
      hpCommitment: 10,
    });

    expect(result).toMatchObject({ ok: false, reason: 'phase_not_actionable' });
  });

  it('accepts an action strictly before the deadline and rejects it at the deadline', () => {
    const state = createCombatState();

    expect(validatePokerActionIntent({
      combatState: state,
      playerId: 'player-piece',
      action: CombatAction.DEFEND,
      nowMs: state.turnDeadlineAtMs! - 1,
    })).toMatchObject({ ok: true });

    expect(validatePokerActionIntent({
      combatState: state,
      playerId: 'player-piece',
      action: CombatAction.DEFEND,
      nowMs: state.turnDeadlineAtMs!,
    })).toMatchObject({ ok: false, reason: 'turn_expired' });
  });

	it('allows only the derived timeout action and never grants timeout stamina', () => {
		const expired = createCombatState({
			turnDeadlineAtMs: Date.now() - 1,
			player: {
				...createCombatState().player,
				pet: createPet('player-pet', 100, 4),
			},
		});

		expect(validatePokerActionIntent({
			combatState: expired,
			playerId: 'player-piece',
			action: CombatAction.DEFEND,
			origin: 'timeout',
			nowMs: Date.now(),
		})).toMatchObject({ ok: true });

		expect(validatePokerActionIntent({
			combatState: expired,
			playerId: 'player-piece',
			action: CombatAction.BRACE,
			origin: 'timeout',
			nowMs: Date.now(),
		})).toMatchObject({ ok: false, reason: 'invalid_timeout_action' });

		useUnifiedCombatStore.setState({ pokerCombatState: expired, pokerIsActive: true });
		useUnifiedCombatStore.getState().performPokerAction('player-piece', CombatAction.DEFEND, undefined, 'timeout');
		const after = useUnifiedCombatStore.getState().pokerCombatState;
		expect(after?.player.pet.stats.currentStamina).toBe(4);
		expect(after?.actionHistory.at(-1)?.origin).toBe('timeout');
	});

	it('accepts a referee-approved player action despite a skewed local wall clock', () => {
		const expiredLocally = createCombatState({
			turnDeadlineAtMs: Date.now() - 1_000,
		});
		useUnifiedCombatStore.setState({ pokerCombatState: expiredLocally, pokerIsActive: true });

		useUnifiedCombatStore.getState().performPokerAction(
			'player-piece',
			CombatAction.DEFEND,
			undefined,
			'player',
			expiredLocally.turnDeadlineAtMs! - 1,
		);

		expect(useUnifiedCombatStore.getState().pokerCombatState?.actionHistory.at(-1)?.origin).toBe('player');
	});

  it('derives deterministic timeout actions for either active peer', () => {
    expect(derivePokerTimeoutIntent(createCombatState())).toEqual({
      actorId: 'player-piece',
      action: CombatAction.DEFEND,
    });

    expect(derivePokerTimeoutIntent(createCombatState({
      activePlayerId: 'opponent-piece',
      currentBet: 20,
      opponent: {
        ...createCombatState().opponent,
        hpCommitted: 5,
      },
    }))).toEqual({
      actorId: 'opponent-piece',
      action: CombatAction.BRACE,
    });
  });

  it('rejects checks when a peer must answer an existing wager', () => {
    const state = createCombatState({
      currentBet: 20,
      player: {
        ...createCombatState().player,
        hpCommitted: 5,
      },
    });

    const result = validatePokerActionIntent({
      combatState: state,
      playerId: 'player-piece',
      action: CombatAction.DEFEND,
    });

    expect(result).toMatchObject({ ok: false, reason: 'check_not_allowed' });
  });

  it('rejects opening bets above the stamina-derived capacity', () => {
    const state = createCombatState({
      player: {
        ...createCombatState().player,
        pet: createPet('player-pet', 100, 1),
      },
    });

    const result = validatePokerActionIntent({
      combatState: state,
      playerId: 'player-piece',
      action: CombatAction.ATTACK,
      hpCommitment: 20,
    });

    expect(result).toMatchObject({ ok: false, reason: 'bet_exceeds_capacity' });
  });

  it('rejects actions while an all-in showdown is auto-advancing', () => {
    const state = createCombatState({ isAllInShowdown: true });

    const result = validatePokerActionIntent({
      combatState: state,
      playerId: 'player-piece',
      action: CombatAction.DEFEND,
    });

    expect(result).toMatchObject({ ok: false, reason: 'all_in_showdown' });
  });

  it('keeps waiting-for-opponent true after the local actor has locked their action', () => {
    const state = createCombatState({
      activePlayerId: 'opponent-piece',
      player: {
        ...createCombatState().player,
        isReady: true,
      },
      opponent: {
        ...createCombatState().opponent,
        isReady: false,
      },
    });

    const permissions = getPokerActionPermissions(state, true);

    expect(permissions?.isMyTurnToAct).toBe(false);
    expect(permissions?.waitingForOpponent).toBe(true);
  });

  it('keeps a free HP-funded call and fold open even at zero stamina', () => {
    const base = createCombatState();
    const permissions = getPokerActionPermissions(createCombatState({
      currentBet: 20,
      player: {
        ...base.player,
        hpCommitted: 5,
        pet: createPet('player-pet', 25, 0),
      },
    }), true);

    expect(permissions?.canCall).toBe(true);
    expect(permissions?.callAmount).toBe(15);
    expect(permissions?.canCheck).toBe(false);
    expect(permissions?.canRaise).toBe(false);
    expect(permissions?.canFold).toBe(true);
    expect(permissions?.availableHP).toBe(0);
  });

  it('lets a low-health actor bet only their full stack below the ordinary opening minimum', () => {
    const base = createCombatState();
    const combatState = createCombatState({
      player: { ...base.player, pet: createPet('player-pet', 7) },
    });
    const input = { combatState, playerId: base.player.playerId, action: CombatAction.ATTACK };
    expect(validatePokerActionIntent({ ...input, hpCommitment: 6 })).toMatchObject({
      ok: false, reason: 'bet_below_minimum',
    });
    expect(validatePokerActionIntent({ ...input, hpCommitment: 7 })).toMatchObject({ ok: true });
    expect(validatePokerActionIntent({ ...input, hpCommitment: 8 })).toMatchObject({
      ok: false, reason: 'bet_exceeds_capacity',
    });
  });

  it('marks a zero HP actor all-in without permitting a positive commitment', () => {
    const base = createCombatState();
    const combatState = createCombatState({
      player: { ...base.player, pet: createPet('player-pet', 0) },
    });
    expect(getPokerActionPermissions(combatState)).toMatchObject({
      isAllIn: true, maxBetAmount: 0, callAmount: 0, canBet: false, canRaise: false,
    });
    expect(validatePokerActionIntent({
      combatState, playerId: base.player.playerId, action: CombatAction.ATTACK, hpCommitment: 1,
    })).toMatchObject({ ok: false, reason: 'bet_not_allowed' });
  });
});

describe('poker combat store exploit shields', () => {
  beforeEach(() => {
    useUnifiedCombatStore.getState().reset();
  });

	it('does not mutate combat state for over-cap peer bets', () => {
    useUnifiedCombatStore.setState({
      pokerCombatState: createCombatState({
        player: {
          ...createCombatState().player,
          pet: createPet('player-pet', 100, 1),
        },
      }),
      pokerIsActive: true,
    });

    useUnifiedCombatStore.getState().performPokerAction('player-piece', CombatAction.ATTACK, 20);

    const state = useUnifiedCombatStore.getState().pokerCombatState;
    expect(state?.player.hpCommitted).toBe(0);
    expect(state?.player.pet.stats.currentHealth).toBe(100);
		expect(state?.pot).toBe(0);
	});

	it('rejects a Poker action when the participant already has impossible resources', () => {
		const invalid = createCombatState({
			player: {
				...createCombatState().player,
				heroArmor: 31,
			},
		});
		useUnifiedCombatStore.setState({ pokerCombatState: invalid, pokerIsActive: true });

		useUnifiedCombatStore.getState().performPokerAction('player-piece', CombatAction.DEFEND);

		expect(useUnifiedCombatStore.getState().pokerCombatState).toBe(invalid);
	});

  it('caps valid peer bets by stamina and records the normalized commitment', () => {
    useUnifiedCombatStore.setState({
      pokerCombatState: createCombatState({
        player: {
          ...createCombatState().player,
          pet: createPet('player-pet', 100, 1),
        },
      }),
      pokerIsActive: true,
    });

    useUnifiedCombatStore.getState().performPokerAction('player-piece', CombatAction.ATTACK, 10);

    const state = useUnifiedCombatStore.getState().pokerCombatState;
    expect(state?.player.hpCommitted).toBe(10);
    expect(state?.player.pet.stats.currentHealth).toBe(90);
    expect(state?.player.pet.stats.currentStamina).toBe(0);
    expect(state?.actionHistory.at(-1)?.hpCommitment).toBe(10);
  });

  it('treats an under-cap call as an all-in showdown and refunds unmatched overage', () => {
    useUnifiedCombatStore.setState({
      pokerCombatState: createCombatState({
        currentBet: 20,
        pot: 25,
        player: {
          ...createCombatState().player,
          pet: createPet('player-pet', 10, 0),
          hpCommitted: 5,
        },
        opponent: {
          ...createCombatState().opponent,
          pet: createPet('opponent-pet', 80, 10),
          hpCommitted: 20,
        },
      }),
      pokerIsActive: true,
    });

    useUnifiedCombatStore.getState().performPokerAction('player-piece', CombatAction.ENGAGE);

    const state = useUnifiedCombatStore.getState().pokerCombatState;
    expect(state?.player.hpCommitted).toBe(15);
    expect(state?.player.pet.stats.currentHealth).toBe(0);
    expect(state?.opponent.hpCommitted).toBe(15);
    expect(state?.opponent.pet.stats.currentHealth).toBe(85);
    expect(state?.currentBet).toBe(15);
    expect(state?.pot).toBe(30);
    expect(state?.isAllInShowdown).toBe(true);
  });

  it('opens a call or fold decision for the other player after a full-stack wager', () => {
    const base = createCombatState();
    useUnifiedCombatStore.setState({
      pokerCombatState: createCombatState({ player: { ...base.player, pet: createPet('player-pet', 24) } }),
      pokerIsActive: true,
    });
    const store = useUnifiedCombatStore.getState();
    store.performPokerAction('player-piece', CombatAction.ATTACK, 24);
    store.maybeCloseBettingRound();

    const pending = useUnifiedCombatStore.getState().pokerCombatState;
    expect(pending).toMatchObject({ phase: CombatPhase.FAITH, activePlayerId: 'opponent-piece', isAllInShowdown: false });
    expect(getPokerActionPermissions(pending, false)).toMatchObject({
      callAmount: 24, canCall: true, canFold: true, canRaise: false, canCheck: false,
    });
    store.performPokerAction('opponent-piece', CombatAction.ENGAGE);
    expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
      isAllInShowdown: true,
      player: { hpCommitted: 24 },
      opponent: { hpCommitted: 24 },
    });
  });

  it('posts blinds through normal mulligan completion and gives the big blind check or raise after a limp', () => {
    const store = useUnifiedCombatStore.getState();
    store.initializePokerCombat('player-piece', 'Player', createPet('player-pet'), 'opponent-piece', 'Opponent', createPet('opponent-pet'));
    store.completeMulligan();
    const preflop = useUnifiedCombatStore.getState().pokerCombatState;
    expect(preflop).toMatchObject({
      phase: CombatPhase.PRE_FLOP, currentBet: 10, pot: 17,
      player: { hpCommitted: 5 }, opponent: { hpCommitted: 10 },
    });
    expect(getPokerActionPermissions(preflop)).toMatchObject({ toCall: 5, canCheck: false });
    store.performPokerAction('player-piece', CombatAction.ENGAGE);
    store.maybeCloseBettingRound();
    const bigBlindOption = useUnifiedCombatStore.getState().pokerCombatState;
    expect(bigBlindOption).toMatchObject({ phase: CombatPhase.PRE_FLOP, activePlayerId: 'opponent-piece' });
    expect(getPokerActionPermissions(bigBlindOption, false)).toMatchObject({
      toCall: 0, canCheck: true, canRaise: true, canBet: false,
    });
    store.performPokerAction('opponent-piece', CombatAction.DEFEND);
    store.maybeCloseBettingRound();
    expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
      phase: CombatPhase.FAITH, activePlayerId: 'opponent-piece', currentBet: 0, minBet: 10,
    });
  });

  it('uses the last full raise as the minimum and resets it on the next street', () => {
    const store = useUnifiedCombatStore.getState();
    store.initializePokerCombat('player-piece', 'Player', createPet('player-pet'), 'opponent-piece', 'Opponent', createPet('opponent-pet'), true);
    store.performPokerAction('player-piece', CombatAction.COUNTER_ATTACK, 24);
    const pending = useUnifiedCombatStore.getState().pokerCombatState;
    expect(pending?.minBet).toBe(24);
    expect(validatePokerActionIntent({
      combatState: pending, playerId: 'opponent-piece', action: CombatAction.COUNTER_ATTACK, hpCommitment: 23,
    })).toMatchObject({ ok: false, reason: 'raise_below_minimum' });
    store.performPokerAction('opponent-piece', CombatAction.ENGAGE);
    store.maybeCloseBettingRound();
    expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({ phase: CombatPhase.FAITH, minBet: 10 });
  });

  it('charges aggression stamina only for the raise increment', () => {
    const base = createCombatState();
    useUnifiedCombatStore.setState({
      pokerCombatState: createCombatState({
        currentBet: 10,
        pot: 10,
        player: { ...base.player, pet: createPet('player-pet', 100, 1) },
        opponent: { ...base.opponent, pet: createPet('opponent-pet', 90), hpCommitted: 10, isReady: true },
      }),
      pokerIsActive: true,
    });
    useUnifiedCombatStore.getState().performPokerAction('player-piece', CombatAction.COUNTER_ATTACK, 10);
    expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
      currentBet: 20,
      player: { hpCommitted: 20, pet: { stats: { currentHealth: 80, currentStamina: 0 } } },
    });
  });

  it('ignores peer turn-clock announcements with inflated duration', () => {
    useUnifiedCombatStore.setState({
      pokerCombatState: createCombatState({
        maxTurnTime: 60,
        turnId: 'combat-test:faith:opponent-piece:0',
        turnStartedAtMs: 0,
        turnDeadlineAtMs: 60_000,
        activePlayerId: 'opponent-piece',
      }),
      pokerIsActive: true,
    });

    useUnifiedCombatStore.getState().syncPokerTurnClock({
      combatId: 'combat-test',
      turnId: 'combat-test:faith:player-piece:0',
      phase: CombatPhase.FAITH,
      activePlayerId: 'opponent-piece',
      actionsThisRound: 0,
      durationMs: 600_000,
      receivedAtMs: 1_000,
    });

    const state = useUnifiedCombatStore.getState().pokerCombatState;
    expect(state?.turnStartedAtMs).toBe(0);
    expect(state?.turnDeadlineAtMs).toBe(60_000);
  });

  it('accepts one remote clock owner and ignores duplicate re-arm attempts', () => {
    useUnifiedCombatStore.setState({
      pokerCombatState: createCombatState({
        turnId: 'combat-test:faith:opponent-piece:0',
        turnStartedAtMs: 0,
        turnDeadlineAtMs: 60_000,
        activePlayerId: 'opponent-piece',
      }),
      pokerIsActive: true,
    });

    const sync = (remainingMs: number, receivedAtMs: number) => useUnifiedCombatStore.getState().syncPokerTurnClock({
      combatId: 'combat-test',
      turnId: 'combat-test:faith:opponent-piece:0',
      phase: CombatPhase.FAITH,
      activePlayerId: 'opponent-piece',
      actionsThisRound: 0,
      durationMs: 60_000,
      remainingMs,
      receivedAtMs,
    });

    sync(25_000, 1_000);
    expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
      turnClockOwnerId: 'opponent-piece',
      turnStartedAtMs: -34_000,
      turnDeadlineAtMs: 26_000,
    });

    sync(60_000, 2_000);
    expect(useUnifiedCombatStore.getState().pokerCombatState?.turnDeadlineAtMs).toBe(26_000);
  });

  it('binds short all-in calls and reserved HP damage to the same state in mirrored P2P slots', () => {
    function playAllIn(attackerSlot: 'player' | 'opponent') {
      const poker = useUnifiedCombatStore.getState();
      poker.performPokerAction('attacker-piece', CombatAction.COUNTER_ATTACK, 9);
      poker.applyDirectDamage(attackerSlot, 3, 'Minion attack');
      const pending = useUnifiedCombatStore.getState().pokerCombatState;
      expect(pending).toMatchObject({ phase: CombatPhase.PRE_FLOP, activePlayerId: 'defender-piece', isAllInShowdown: false });
      expect(pending?.[attackerSlot]).toMatchObject({ hpCommitted: 19, reservedHpDamage: 3 });
      expect(getPokerActionPermissions(pending, attackerSlot === 'opponent')).toMatchObject({
        toCall: 9, callAmount: 5, isAllIn: true,
      });
      poker.performPokerAction('defender-piece', CombatAction.ENGAGE);
      poker.maybeCloseBettingRound();
      const settled = useUnifiedCombatStore.getState().pokerCombatState;
      poker.resolvePokerCombat();
      return { pending, settled, resolved: useUnifiedCombatStore.getState().pokerCombatState };
    }

    const store = useUnifiedCombatStore.getState();
    store.initializePokerCombat(
      'attacker-piece',
      'Attacker',
      createPet('attacker-pet', 20),
      'defender-piece',
      'Defender',
      createPet('defender-pet', 16),
      true,
      undefined,
      undefined,
      undefined,
      {
        combatId: 'combat-canon',
        deckSeed: 'deck-canon',
        playerRole: 'attacker',
      },
    );
    const attackerView = useUnifiedCombatStore.getState().pokerCombatState;
    expect(attackerView).toMatchObject({
      phase: CombatPhase.PRE_FLOP,
      activePlayerId: 'attacker-piece',
      playerPosition: 'small_blind',
      opponentPosition: 'big_blind',
      turnId: 'combat-canon:pre_flop:attacker-piece:0',
    });
    const attackerHand = playAllIn('player');

    useUnifiedCombatStore.getState().reset();
    const defenderStore = useUnifiedCombatStore.getState();
    defenderStore.initializePokerCombat(
      'defender-piece',
      'Defender',
      createPet('defender-pet', 16),
      'attacker-piece',
      'Attacker',
      createPet('attacker-pet', 20),
      true,
      undefined,
      undefined,
      undefined,
      {
        combatId: 'combat-canon',
        deckSeed: 'deck-canon',
        playerRole: 'defender',
      },
    );
    const defenderView = useUnifiedCombatStore.getState().pokerCombatState;
    expect(defenderView).toMatchObject({
      phase: CombatPhase.PRE_FLOP,
      activePlayerId: 'attacker-piece',
      playerPosition: 'big_blind',
      opponentPosition: 'small_blind',
      turnId: attackerView?.turnId,
    });
    expect(computePokerCombatStateHash(attackerView)).not.toBeNull();
    expect(computePokerCombatStateHash(defenderView)).toBe(computePokerCombatStateHash(attackerView));
    const defenderHand = playAllIn('opponent');
    expect(computePokerCombatStateHash(defenderHand.pending)).toBe(computePokerCombatStateHash(attackerHand.pending));
    expect(computePokerCombatStateHash(defenderHand.settled)).toBe(computePokerCombatStateHash(attackerHand.settled));

    const attacker = {
      playerId: 'attacker-piece', hpCommitted: 15, antePaid: 1,
      pet: { stats: { currentHealth: 1 } },
    };
    const defender = {
      playerId: 'defender-piece', hpCommitted: 15, antePaid: 1,
      pet: { stats: { currentHealth: 0 } },
    };
    expect(attackerHand.settled).toMatchObject({ phase: CombatPhase.RESOLUTION, pot: 32, player: attacker, opponent: defender });
    expect(defenderHand.settled).toMatchObject({ phase: CombatPhase.RESOLUTION, pot: 32, player: defender, opponent: attacker });
    expect(computePokerCombatStateHash(defenderHand.resolved)).toBe(computePokerCombatStateHash(attackerHand.resolved));
    expect(defenderHand.resolved?.opponent.pet.stats.currentHealth).toBe(attackerHand.resolved?.player.pet.stats.currentHealth);
    expect(defenderHand.resolved?.player.pet.stats.currentHealth).toBe(attackerHand.resolved?.opponent.pet.stats.currentHealth);
  });

  it('overwrites the local projection with a server-notarized deadline and ignores later re-arms', () => {
    useUnifiedCombatStore.setState({
      pokerCombatState: createCombatState({
        turnId: 'combat-test:faith:player-piece:0',
        turnStartedAtMs: 5_000,
        turnDeadlineAtMs: 65_000,
        activePlayerId: 'player-piece',
        turnClockOwnerId: null,
      }),
      pokerIsActive: true,
    });

    useUnifiedCombatStore.getState().applyNotarizedPokerTurnClock({
      combatId: 'combat-test',
      turnId: 'combat-test:faith:player-piece:0',
      phase: CombatPhase.FAITH,
      activePlayerId: 'player-piece',
      actionsThisRound: 0,
      remainingMsAtCommit: 50_000,
      receivedAtMs: 1_000_000,
    });

    expect(useUnifiedCombatStore.getState().pokerCombatState).toMatchObject({
      turnStartedAtMs: 990_000,
      turnDeadlineAtMs: 1_050_000,
      turnClockOwnerId: 'server-notary',
    });

    useUnifiedCombatStore.getState().applyNotarizedPokerTurnClock({
      combatId: 'combat-test',
      turnId: 'combat-test:faith:player-piece:0',
      phase: CombatPhase.FAITH,
      activePlayerId: 'player-piece',
      actionsThisRound: 0,
      remainingMsAtCommit: 60_000,
      receivedAtMs: 2_000_000,
    });
    expect(useUnifiedCombatStore.getState().pokerCombatState?.turnDeadlineAtMs).toBe(1_050_000);
  });
});

describe('elemental combat opening', () => {
  beforeEach(() => {
    useUnifiedCombatStore.getState().reset();
  });

  it('grants integer health and armor from the pet element without touching stamina', () => {
    const fire = createPet('fire-pet', 40, 7);
    fire.stats.element = 'fire';
    fire.stats.maxHealth = 40;
    const earth = createPet('earth-pet', 50, 4);
    earth.stats.element = 'earth';
    earth.stats.maxHealth = 50;

    useUnifiedCombatStore.getState().initializePokerCombat(
      'fire-piece',
      'Fire',
      fire,
      'earth-piece',
      'Earth',
      earth,
    );

    const combat = useUnifiedCombatStore.getState().pokerCombatState;
    expect(combat?.player.pet.stats.currentHealth).toBe(42);
    expect(combat?.player.pet.stats.maxHealth).toBe(42);
    expect(combat?.player.pet.stats.currentStamina).toBe(7);
    expect(combat?.player.heroArmor).toBe(20);
    expect(combat?.player.preBlindHealth).toBe(42);
    expect(combat?.opponent.pet.stats.currentHealth).toBe(50);
    expect(combat?.opponent.heroArmor).toBe(0);
    expect(combat?.opponent.pet.stats.currentStamina).toBe(4);
  });
});

describe('integer ante', () => {
  beforeEach(() => {
    useUnifiedCombatStore.getState().reset();
  });

  it('posts one ante HP from each player without raising the bet to call', () => {
    useUnifiedCombatStore.getState().initializePokerCombat(
      'player-piece',
      'Player',
      createPet('player-pet', 40, 8),
      'opponent-piece',
      'Opponent',
      createPet('opponent-pet', 40, 8),
      false,
    );

    useUnifiedCombatStore.getState().advancePokerPhase();
    const combat = useUnifiedCombatStore.getState().pokerCombatState;
    expect(DEFAULT_BLIND_CONFIG.ante).toBe(1);
    expect(combat?.currentBet).toBe(DEFAULT_BLIND_CONFIG.bigBlind);
    expect(combat?.pot).toBe(DEFAULT_BLIND_CONFIG.smallBlind + DEFAULT_BLIND_CONFIG.bigBlind + 2);
    expect(combat?.player.hpCommitted).toBe(DEFAULT_BLIND_CONFIG.smallBlind);
    expect(combat?.opponent.hpCommitted).toBe(DEFAULT_BLIND_CONFIG.bigBlind);
    expect(combat?.player.antePaid).toBe(1);
    expect(combat?.opponent.antePaid).toBe(1);
    expect(combat?.player.pet.stats.currentHealth).toBe(40 - DEFAULT_BLIND_CONFIG.smallBlind - 1);
    expect(combat?.opponent.pet.stats.currentHealth).toBe(40 - DEFAULT_BLIND_CONFIG.bigBlind - 1);
  });
});

describe('deterministic poker showdown helpers', () => {
  it('derives stable showdown coin-flip rolls from combat metadata', () => {
    const input = {
      combatId: 'combat-test',
      deterministicDeckSeed: 'deck-seed',
      side: 'player' as const,
      index: 0,
    };

    expect(getShowdownCoinFlipRoll(input)).toBe(getShowdownCoinFlipRoll(input));
    expect(getShowdownCoinFlipRoll(input)).not.toBe(getShowdownCoinFlipRoll({
      ...input,
      index: 1,
    }));
  });
});
