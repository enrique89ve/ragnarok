import { useGameStore } from '../stores/gameStore';
import type { PokerCombatState } from '../types/PokerCombatTypes';
import { readPokerHeroHealth } from './pokerCombatHp';
import { isPokerHeroHpProjectionLocked, withPokerHeroHpProjectionLock } from './hpProjectionLock';

/**
 * Cards-layer heroHealth is a projection of the poker HP channels.
 * Never the other way around.
 */
export function projectPokerHeroHpToCards(state: PokerCombatState | null): void {
	if (!state || isPokerHeroHpProjectionLocked()) return;
	const gameState = useGameStore.getState().gameState;
	if (!gameState) return;

	const playerHp = readPokerHeroHealth(state.player);
	const opponentHp = readPokerHeroHealth(state.opponent);
	const playerMaxHp = state.player.pet.stats.maxHealth;
	const opponentMaxHp = state.opponent.pet.stats.maxHealth;
	const player = gameState.players.player;
	const opponent = gameState.players.opponent;
	if (
		(player.heroHealth ?? player.health) === playerHp
		&& player.maxHealth === playerMaxHp
		&& (player.heroArmor ?? 0) === state.player.heroArmor
		&& (opponent.heroHealth ?? opponent.health) === opponentHp
		&& opponent.maxHealth === opponentMaxHp
		&& (opponent.heroArmor ?? 0) === state.opponent.heroArmor
	) {
		return;
	}

	withPokerHeroHpProjectionLock(() => {
		useGameStore.setState({
			gameState: {
				...gameState,
				players: {
					...gameState.players,
					player: {
						...player,
						health: playerHp,
						heroHealth: playerHp,
						maxHealth: playerMaxHp,
					heroArmor: state.player.heroArmor,
					},
					opponent: {
						...opponent,
						health: opponentHp,
						heroHealth: opponentHp,
						maxHealth: opponentMaxHp,
					heroArmor: state.opponent.heroArmor,
					},
				},
			},
		});
	});
}
