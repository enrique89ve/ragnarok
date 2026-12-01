import type { Player } from '../types';
import type { PokerCombatState } from '../types/PokerCombatTypes';
import type { CombatHpAccount } from './combatHp';
import { readPokerHeroHealth, readPokerStakedHp, type PokerHpSlot } from './pokerCombatHp';

export function readCardsHeroHp(player: Pick<Player, 'heroHealth' | 'health' | 'maxHealth'>): CombatHpAccount {
	const current = player.heroHealth ?? player.health ?? 0;
	const max = player.maxHealth ?? current;
	return {
		current,
		max,
		committed: 0,
	};
}

export function readViewerCombatHeroHp(
	state: PokerCombatState | null | undefined,
	slot: PokerHpSlot,
): CombatHpAccount | null {
	if (!state) return null;
	const participant = state[slot];
	return {
		current: readPokerHeroHealth(participant),
		max: participant.pet.stats.maxHealth,
		committed: readPokerStakedHp(participant),
	};
}
