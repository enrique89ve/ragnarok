import { CombatEventBus } from '../services/CombatEventBus';
import type { PokerCombatState } from '../types/PokerCombatTypes';
import type { CombatHpChannelId } from './combatHpBook';
import { isOpponentHpChannel, type PokerHpDeltaWrite, type PokerHpSlot } from './pokerCombatHp';

function heroTargetIdForChannel(state: PokerCombatState, channelId: CombatHpChannelId): string {
	if (state.player.playerId === channelId) return 'player-hero';
	if (state.opponent.playerId === channelId) return 'opponent-hero';
	return channelId;
}

export function notifyHeroHpCredit(
	state: PokerCombatState,
	write: PokerHpDeltaWrite,
	sourceId: string,
): void {
	const actualHeal = write.heroHealth.applied;
	if (actualHeal <= 0) return;
	CombatEventBus.emitHealResolved({
		sourceId,
		targetId: heroTargetIdForChannel(state, write.channelId),
		actualHeal,
		targetHealthBefore: write.heroHealth.before.current,
		targetHealthAfter: write.heroHealth.after.current,
	});
}

export function notifyOpponentHpDebit(
	state: PokerCombatState,
	write: PokerHpDeltaWrite,
	sourceId: string,
): void {
	if (!isOpponentHpChannel(state, write.channelId)) return;
	notifyPokerHeroHpDebit({
		sourceId,
		source: 'player',
		target: 'opponent',
		targetHealthBefore: write.heroHealth.before.current,
		targetHealthAfter: write.heroHealth.after.current,
	});
}

export function notifyPokerHeroHpDebit({
	sourceId,
	source,
	target,
	targetHealthBefore,
	targetHealthAfter,
	armorAbsorbed = 0,
}: {
	readonly sourceId: string;
	readonly source: PokerHpSlot;
	readonly target: PokerHpSlot;
	readonly targetHealthBefore: number;
	readonly targetHealthAfter: number;
	readonly armorAbsorbed?: number;
}): void {
	const actualDamage = targetHealthBefore - targetHealthAfter;
	if (actualDamage <= 0 && armorAbsorbed <= 0) return;
	CombatEventBus.emitDamageResolved({
		sourceId,
		sourceType: 'effect',
		targetId: `${target}-hero`,
		targetType: 'hero',
		actualDamage,
		damageSource: 'effect',
		attackerOwner: source,
		defenderOwner: target,
		targetHealthBefore,
		targetHealthAfter,
		targetDied: targetHealthAfter === 0,
		shieldConsumed: actualDamage === 0 && armorAbsorbed > 0,
	});
}

export type { CombatHpChannelId };
