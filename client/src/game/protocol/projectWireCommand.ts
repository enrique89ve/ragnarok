import type { WireGameCommand } from '../hooks/p2pEnvelope';
import {
	assertNeverCommand,
	GAME_COMMAND_TYPES,
	type GameTargetType,
	type HeroPowerTargetType,
} from '../core/commands/gameCommandTypes';
import { coincideGameCommand } from '../../../../shared/p2p-wire/gameCommandCoincidence';
import type { FrontlineAttackMode } from '../../../../shared/p2p-wire/pokerAuxiliary';
import { P2P_TRANSPORT_ERROR } from '../p2p/p2pTransportError';

export type ProjectedWireCommand =
	| { readonly ok: true; readonly command: WireGameCommand }
	| { readonly ok: false; readonly reason: string };

export type GameplaySendFailure =
	| 'canonical_rejected'
	| 'session_key_mismatch'
	| 'transport_rejected'
	| 'send_failed';

export function classifyGameplaySendFailure(error: unknown): GameplaySendFailure {
	if (!(error instanceof Error)) return 'send_failed';
	if (error.name === P2P_TRANSPORT_ERROR) return 'transport_rejected';
	if (error.message.startsWith('[canonicalJson]')) return 'canonical_rejected';
	if (error.message.startsWith('[signedGameplayEnvelope]')) return 'session_key_mismatch';
	return 'send_failed';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
	const proto = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
}

function requiredString(record: Readonly<Record<string, unknown>>, key: string): string | null {
	const value = record[key];
	return typeof value === 'string' && value.length > 0 ? value : null;
}

function optionalString(
	record: Readonly<Record<string, unknown>>,
	key: string,
): string | undefined | null {
	if (!Object.prototype.hasOwnProperty.call(record, key)) return undefined;
	const value = record[key];
	return typeof value === 'string' ? value : null;
}

function requiredInt(record: Readonly<Record<string, unknown>>, key: string): number | null {
	const value = record[key];
	return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function optionalInt(
	record: Readonly<Record<string, unknown>>,
	key: string,
): number | undefined | null {
	if (!Object.prototype.hasOwnProperty.call(record, key)) return undefined;
	return requiredInt(record, key);
}

function requiredBool(record: Readonly<Record<string, unknown>>, key: string): boolean | null {
	const value = record[key];
	return typeof value === 'boolean' ? value : null;
}

function optionalBool(
	record: Readonly<Record<string, unknown>>,
	key: string,
): boolean | undefined | null {
	if (!Object.prototype.hasOwnProperty.call(record, key)) return undefined;
	return requiredBool(record, key);
}

function optionalEnum<T extends string>(
	record: Readonly<Record<string, unknown>>,
	key: string,
	values: readonly T[],
): T | undefined | null {
	if (!Object.prototype.hasOwnProperty.call(record, key)) return undefined;
	const value = record[key];
	if (typeof value !== 'string') return null;
	return values.find((item) => item === value) ?? null;
}

function requiredEnum<T extends string>(
	record: Readonly<Record<string, unknown>>,
	key: string,
	values: readonly T[],
): T | null {
	const value = optionalEnum(record, key, values);
	return value === undefined ? null : value;
}

const BOARD_TARGET = ['minion', 'hero'] as const;
const HERO_POWER_TARGET = ['card', 'hero'] as const;

function materializeWireCommand(
	source: WireGameCommand,
	projected: Readonly<Record<string, unknown>>,
): WireGameCommand | null {
	switch (source.type) {
		case GAME_COMMAND_TYPES.playCard: {
			const cardId = requiredString(projected, 'cardId');
			const targetId = optionalString(projected, 'targetId');
			const targetType = optionalEnum<GameTargetType>(projected, 'targetType', BOARD_TARGET);
			const insertionIndex = optionalInt(projected, 'insertionIndex');
			const payWithBlood = optionalBool(projected, 'payWithBlood');
			if (cardId === null || targetId === null || targetType === null || insertionIndex === null || payWithBlood === null) {
				return null;
			}
			return {
				type: source.type,
				cardId,
				...(targetId === undefined ? {} : { targetId }),
				...(targetType === undefined ? {} : { targetType }),
				...(insertionIndex === undefined ? {} : { insertionIndex }),
				...(payWithBlood === undefined ? {} : { payWithBlood }),
			};
		}
		case GAME_COMMAND_TYPES.attack: {
			const attackerId = requiredString(projected, 'attackerId');
			const defenderId = optionalString(projected, 'defenderId');
			if (attackerId === null || defenderId === null) return null;
			return {
				type: source.type,
				attackerId,
				...(defenderId === undefined ? {} : { defenderId }),
			};
		}
		case GAME_COMMAND_TYPES.endTurn:
			return { type: source.type };
		case GAME_COMMAND_TYPES.useHeroPower: {
			const targetId = optionalString(projected, 'targetId');
			const targetType = optionalEnum<HeroPowerTargetType>(projected, 'targetType', HERO_POWER_TARGET);
			if (targetId === null || targetType === null) return null;
			return {
				type: source.type,
				...(targetId === undefined ? {} : { targetId }),
				...(targetType === undefined ? {} : { targetType }),
			};
		}
		case GAME_COMMAND_TYPES.grantPokerHandRewards: {
			const combatId = requiredString(projected, 'combatId');
			const handIndex = requiredInt(projected, 'handIndex');
			const rewardId = requiredString(projected, 'rewardId');
			const wagerDrawPlayer = requiredInt(projected, 'wagerDrawPlayer');
			const wagerDrawOpponent = requiredInt(projected, 'wagerDrawOpponent');
			const wagerAoeDamagePlayer = requiredInt(projected, 'wagerAoeDamagePlayer');
			const wagerAoeDamageOpponent = requiredInt(projected, 'wagerAoeDamageOpponent');
			const allInShowdown = requiredBool(projected, 'allInShowdown');
			if (
				combatId === null
				|| handIndex === null
				|| rewardId === null
				|| wagerDrawPlayer === null
				|| wagerDrawOpponent === null
				|| wagerAoeDamagePlayer === null
				|| wagerAoeDamageOpponent === null
				|| allInShowdown === null
			) return null;
			return {
				type: source.type,
				combatId,
				handIndex,
				rewardId,
				wagerDrawPlayer,
				wagerDrawOpponent,
				wagerAoeDamagePlayer,
				wagerAoeDamageOpponent,
				allInShowdown,
			};
		}
		case GAME_COMMAND_TYPES.toggleMulliganCard: {
			const cardId = requiredString(projected, 'cardId');
			if (cardId === null) return null;
			return { type: source.type, cardId };
		}
		case GAME_COMMAND_TYPES.confirmMulligan:
			return { type: source.type };
		case GAME_COMMAND_TYPES.skipMulligan:
			return { type: source.type };
		case GAME_COMMAND_TYPES.selectDiscoveryOption: {
			if (projected.card === null) return { type: source.type, card: null };
			if (!isPlainObject(projected.card) || source.card === null) return null;
			return { type: source.type, card: source.card };
		}
		case GAME_COMMAND_TYPES.frontlineAttack: {
			const mode = requiredEnum<FrontlineAttackMode>(projected, 'mode', BOARD_TARGET);
			const actionId = requiredString(projected, 'actionId');
			if (mode === null || actionId === null) return null;
			return { type: source.type, mode, actionId };
		}
		case GAME_COMMAND_TYPES.norseHeroPower: {
			const norseHeroId = requiredString(projected, 'norseHeroId');
			const targetId = optionalString(projected, 'targetId');
			const targetType = optionalEnum<GameTargetType>(projected, 'targetType', BOARD_TARGET);
			const actionId = requiredString(projected, 'actionId');
			if (norseHeroId === null || targetId === null || targetType === null || actionId === null) return null;
			return {
				type: source.type,
				norseHeroId,
				actionId,
				...(targetId === undefined ? {} : { targetId }),
				...(targetType === undefined ? {} : { targetType }),
			};
		}
		case GAME_COMMAND_TYPES.weaponUpgrade: {
			const norseHeroId = requiredString(projected, 'norseHeroId');
			const actionId = requiredString(projected, 'actionId');
			if (norseHeroId === null || actionId === null) return null;
			return { type: source.type, norseHeroId, actionId };
		}
		default:
			return assertNeverCommand(source);
	}
}

/**
 * Project a cards command through the shared field table, then rebuild the
 * command union from the checked fields. The signed object and the applied
 * object are that rebuilt value.
 */
export function projectWireCommand(command: WireGameCommand): ProjectedWireCommand {
	const coincided = coincideGameCommand(command);
	if (!coincided.ok) return coincided;
	const materialized = materializeWireCommand(command, coincided.command);
	if (!materialized) return { ok: false, reason: 'command_shape' };
	return { ok: true, command: materialized };
}
