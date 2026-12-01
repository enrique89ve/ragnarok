import { CombatAction } from '../../types/PokerCombatTypes';
import { getPokerActionDefinition } from '../decision/pokerActionCatalog';

export type BettingMatchKind = 'call' | 'check';
export type BettingCommitKind = 'bet' | 'raise';
export type BettingActionKind = BettingCommitKind | BettingMatchKind | 'fold' | 'all_in' | 'frontline';

export const BETTING_ACTION_LABEL = {
	bet: getPokerActionDefinition(CombatAction.ATTACK).pokerLabel,
	raise: getPokerActionDefinition(CombatAction.COUNTER_ATTACK).pokerLabel,
	call: getPokerActionDefinition(CombatAction.ENGAGE).pokerLabel,
	check: getPokerActionDefinition(CombatAction.DEFEND).pokerLabel,
	fold: getPokerActionDefinition(CombatAction.BRACE).pokerLabel,
	frontline: 'Frontline',
	all_in: 'All in',
} as const satisfies Record<BettingActionKind, string>;

export type BettingDisabledCause =
	| { readonly kind: 'waiting_opponent' }
	| { readonly kind: 'need_min_bet'; readonly minBet: number }
	| { readonly kind: 'not_enough_hp_to_raise' }
	| { readonly kind: 'cannot_call'; readonly toCall: number }
	| { readonly kind: 'cannot_check' }
	| { readonly kind: 'nothing_to_fold' };

export function pokerQuickBetHp(input: {
	readonly pct: number;
	readonly maxBetAmount: number;
	readonly minBet: number;
}): number {
	if (input.maxBetAmount <= 0) return 0;
	return clampPokerWagerInput(Math.floor(input.maxBetAmount * input.pct), input.minBet, input.maxBetAmount);
}

export function clampPokerWagerInput(value: number, minBet: number, maxBetAmount: number): number {
	return Math.min(maxBetAmount, Math.max(1, minBet, value));
}

export function bettingCommitKind(hasOpeningBet: boolean): BettingCommitKind {
	return hasOpeningBet ? 'raise' : 'bet';
}

export function bettingMatchKind(hasBetToCall: boolean): BettingMatchKind {
	return hasBetToCall ? 'call' : 'check';
}

export function bettingDisabledCause(input: {
	readonly isMyTurn: boolean;
	readonly kind: BettingActionKind;
	readonly allowed: boolean;
	readonly availableHP: number;
	readonly toCall: number;
	readonly minBet: number;
}): BettingDisabledCause | null {
	if (!input.isMyTurn) return { kind: 'waiting_opponent' };
	if (input.allowed) return null;
	if (input.kind === 'all_in' || input.kind === 'raise' || input.kind === 'bet') {
		if (input.availableHP < input.minBet) {
			return { kind: 'need_min_bet', minBet: input.minBet };
		}
		return { kind: 'not_enough_hp_to_raise' };
	}
	if (input.kind === 'call') {
		return { kind: 'cannot_call', toCall: input.toCall };
	}
	if (input.kind === 'check') return { kind: 'cannot_check' };
	if (input.kind === 'frontline') return { kind: 'waiting_opponent' };
	return { kind: 'nothing_to_fold' };
}

export function bettingDisabledCopy(cause: BettingDisabledCause): string {
	switch (cause.kind) {
		case 'waiting_opponent':
			return 'Waiting for the opponent.';
		case 'need_min_bet':
			return `Need ${cause.minBet} HP of stamina to bet.`;
		case 'not_enough_hp_to_raise':
			return 'Not enough HP left to raise.';
		case 'cannot_call':
			return `Cannot call ${cause.toCall} HP.`;
		case 'cannot_check':
			return 'Cannot check while a bet is open.';
		case 'nothing_to_fold':
			return 'Nothing to fold.';
	}
}

export function bettingDisabledReason(input: Parameters<typeof bettingDisabledCause>[0]): string | null {
	const cause = bettingDisabledCause(input);
	return cause ? bettingDisabledCopy(cause) : null;
}
