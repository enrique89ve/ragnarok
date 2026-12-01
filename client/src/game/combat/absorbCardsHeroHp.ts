import type { GameState } from '../types';
import { useUnifiedCombatStore } from '../stores/unifiedCombatStore';
import { readCardsHeroHp } from './combatHeroHp';
import { notifyHeroHpCredit } from './notifyCombatHp';
import { applyPokerHpDelta, pokerHpChannelId } from './pokerCombatHp';
import { isPokerHeroHpProjectionLocked } from './hpProjectionLock';

/**
 * Apply health and armor changes from an accepted Cards command to Poker.
 */
export function absorbCardsHeroHpDelta(before: GameState, after: GameState): void {
	if (isPokerHeroHpProjectionLocked()) return;
	const combatStore = useUnifiedCombatStore.getState();
	if (!combatStore.pokerIsActive || !combatStore.pokerCombatState) return;

	let next = combatStore.pokerCombatState;
	let changed = false;
	let heroDefeated = false;
	for (const slot of ['player', 'opponent'] as const) {
		const delta = readCardsHeroHp(after.players[slot]).current
			- readCardsHeroHp(before.players[slot]).current;
		const armorBefore = before.players[slot].heroArmor ?? 0;
		const armorAfter = after.players[slot].heroArmor ?? 0;
		if (armorBefore !== armorAfter) {
			next = { ...next, [slot]: { ...next[slot], heroArmor: armorAfter } };
			changed = true;
		}
		if (delta === 0) continue;
		const write = applyPokerHpDelta(next, pokerHpChannelId(next, slot), delta);
		if (!write) continue;
		if (delta > 0) {
			notifyHeroHpCredit(write.state, write, 'cards-hero-hp-sync');
		}
		next = write.state;
		heroDefeated ||= write.heroHealth.before.current > 0 && write.heroHealth.after.current === 0;
		changed = true;
	}
	if (changed) {
		useUnifiedCombatStore.setState({ pokerCombatState: next });
		if (heroDefeated) useUnifiedCombatStore.getState().maybeCloseBettingRound();
	}
}
