import type { PlayerCombatState, PokerCombatState } from '../types/PokerCombatTypes';
import { combatHpFromPlayer, playerWithCombatHp } from './playerCombatHp';
import {
	commitCombatHpChannel,
	growCombatHpChannelMax,
	openCombatHpBook,
	readCombatHpChannel,
	settleCombatHpChannel,
	uncommitCombatHpChannel,
	type CombatHpBook,
	type CombatHpChannelId,
	type CombatHpChannelWrite,
} from './combatHpBook';
import { applyCombatHpDelta, type CombatHpTransition } from './combatHp';

export type PokerHpSlot = 'player' | 'opponent';

export type PokerHpWrite = {
	readonly state: PokerCombatState;
	readonly channelId: CombatHpChannelId;
	readonly transition: CombatHpTransition;
};

export type PokerHpDeltaWrite = PokerHpWrite & {
	readonly heroHealth: CombatHpTransition;
};

export function readPokerStakedHp(participant: PlayerCombatState): number {
	return participant.hpCommitted + (participant.antePaid ?? 0);
}

export function readPokerHeroHealth(participant: PlayerCombatState): number {
	const { current, max } = combatHpFromPlayer(participant);
	return Math.min(max, Math.max(0, current + readPokerStakedHp(participant) - (participant.reservedHpDamage ?? 0)));
}

export function pokerHpChannelId(
	state: PokerCombatState,
	slot: PokerHpSlot,
): CombatHpChannelId {
	return slot === 'player' ? state.player.playerId : state.opponent.playerId;
}

export function openPokerHpBook(state: PokerCombatState): CombatHpBook | null {
	if (state.player.playerId === state.opponent.playerId) return null;
	return openCombatHpBook([
		{ channelId: state.player.playerId, account: combatHpFromPlayer(state.player) },
		{ channelId: state.opponent.playerId, account: combatHpFromPlayer(state.opponent) },
	]);
}

function participantForChannel(
	state: PokerCombatState,
	channelId: CombatHpChannelId,
): PlayerCombatState | null {
	if (state.player.playerId === channelId && state.opponent.playerId !== channelId) {
		return state.player;
	}
	if (state.opponent.playerId === channelId && state.player.playerId !== channelId) {
		return state.opponent;
	}
	return null;
}

export function writePokerHpBook(
	state: PokerCombatState,
	book: CombatHpBook,
): PokerCombatState | null {
	const playerAccount = readCombatHpChannel(book, state.player.playerId);
	const opponentAccount = readCombatHpChannel(book, state.opponent.playerId);
	if (!playerAccount || !opponentAccount) return null;
	if (state.player.playerId === state.opponent.playerId) return null;
	return {
		...state,
		player: playerWithCombatHp(state.player, playerAccount),
		opponent: playerWithCombatHp(state.opponent, opponentAccount),
	};
}

function applyPokerHpWrite(
	state: PokerCombatState,
	write: CombatHpChannelWrite | null,
): PokerHpWrite | null {
	if (!write) return null;
	if (!participantForChannel(state, write.channelId)) return null;
	const next = writePokerHpBook(state, write.book);
	if (!next) return null;
	return {
		state: next,
		channelId: write.channelId,
		transition: write.transition,
	};
}

function writePokerHeroHealth(write: PokerHpWrite, health: number): PokerHpWrite {
	const slot = write.channelId === write.state.player.playerId ? 'player' : 'opponent';
	const participant = write.state[slot];
	const staked = readPokerStakedHp(participant);
	const current = Math.max(0, health - staked);
	const reservedHpDamage = Math.max(0, staked - health);
	const after = { ...write.transition.after, current };
	return {
		...write,
		state: {
			...write.state,
			[slot]: { ...playerWithCombatHp(participant, after), reservedHpDamage },
		},
		transition: { ...write.transition, after, applied: current - write.transition.before.current },
	};
}

export function applyPokerHpDelta(
	state: PokerCombatState,
	channelId: CombatHpChannelId,
	delta: number,
): PokerHpDeltaWrite | null {
	const participant = participantForChannel(state, channelId);
	if (!participant) return null;
	const account = combatHpFromPlayer(participant);
	const heroHealth = applyCombatHpDelta({
		current: readPokerHeroHealth(participant),
		max: account.max,
		committed: 0,
	}, delta);
	const write = {
		state,
		channelId,
		transition: { before: account, after: account, applied: 0 },
	};
	return { ...writePokerHeroHealth(write, heroHealth.after.current), heroHealth };
}

export function commitPokerHp(
	state: PokerCombatState,
	channelId: CombatHpChannelId,
	amount: number,
): PokerHpWrite | null {
	const book = openPokerHpBook(state);
	if (!book) return null;
	const write = applyPokerHpWrite(state, commitCombatHpChannel(book, channelId, amount));
	if (!write || write.transition.applied >= 0 || write.transition.after.current !== 0) return write;
	const slot = channelId === state.player.playerId ? 'player' : 'opponent';
	return { ...write, state: { ...write.state, [slot]: { ...write.state[slot], wentAllIn: true } } };
}

export function uncommitPokerHp(
	state: PokerCombatState,
	channelId: CombatHpChannelId,
	amount: number,
): PokerHpWrite | null {
	const participant = participantForChannel(state, channelId);
	if (!participant) return null;
	const book = openPokerHpBook(state);
	if (!book) return null;
	const write = applyPokerHpWrite(state, uncommitCombatHpChannel(book, channelId, amount));
	return write && writePokerHeroHealth(write, readPokerHeroHealth(participant));
}

export function settlePokerHp(
	state: PokerCombatState,
	channelId: CombatHpChannelId,
	current: number,
): PokerHpWrite | null {
	const book = openPokerHpBook(state);
	if (!book) return null;
	const write = applyPokerHpWrite(state, settleCombatHpChannel(book, channelId, current));
	if (!write) return null;
	const slot = channelId === state.player.playerId ? 'player' : 'opponent';
	return {
		...write,
		state: {
			...write.state,
			[slot]: { ...write.state[slot], antePaid: 0, reservedHpDamage: 0 },
		},
	};
}

export function growPokerHpMax(
	state: PokerCombatState,
	channelId: CombatHpChannelId,
	amount: number,
): PokerHpWrite | null {
	const participant = participantForChannel(state, channelId);
	if (!participant) return null;
	const book = openPokerHpBook(state);
	if (!book) return null;
	const write = applyPokerHpWrite(state, growCombatHpChannelMax(book, channelId, amount));
	if (!write) return null;
	const growth = write.transition.after.max - write.transition.before.max;
	return writePokerHeroHealth(write, readPokerHeroHealth(participant) + growth);
}

export function applyPokerHpDeltaOnSlot(
	state: PokerCombatState,
	slot: PokerHpSlot,
	delta: number,
): PokerHpDeltaWrite | null {
	return applyPokerHpDelta(state, pokerHpChannelId(state, slot), delta);
}

export function applyPokerHeroDamage(
	state: PokerCombatState,
	slot: PokerHpSlot,
	damage: number,
	armorRule: 'absorb' | 'bypass' = 'absorb',
): (PokerHpDeltaWrite & { readonly absorbed: number }) | null {
	const defender = state[slot];
	const absorbed = armorRule === 'absorb' ? Math.min(defender.heroArmor, Math.max(0, damage)) : 0;
	const write = applyPokerHpDeltaOnSlot(state, slot, absorbed - damage);
	if (!write) return null;
	return {
		...write,
		absorbed,
		state: {
			...write.state,
			[slot]: { ...write.state[slot], heroArmor: defender.heroArmor - absorbed },
		},
	};
}

export function isOpponentHpChannel(
	state: PokerCombatState,
	channelId: CombatHpChannelId,
): boolean {
	return state.opponent.playerId === channelId && state.player.playerId !== channelId;
}

export function settleResolvedPokerHp(
	state: PokerCombatState,
	playerCurrent: number,
	opponentCurrent: number,
): PokerCombatState {
	const playerWrite = settlePokerHp(state, state.player.playerId, playerCurrent);
	const mid = playerWrite?.state ?? state;
	const opponentWrite = settlePokerHp(mid, mid.opponent.playerId, opponentCurrent);
	return opponentWrite?.state ?? mid;
}
