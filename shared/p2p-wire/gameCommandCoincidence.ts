/**
 * Parameterized projection for cards `game_command`.
 *
 * Both peers run this before a gameplay signature is created or checked.
 * The projection runs twice. The command is accepted only when the second
 * pass is identical to the first, so optional `undefined` fields cannot
 * reach the canonical signer and a later pass cannot change the bytes.
 *
 * Level 1 stays inside signature domain `ragnarok:p2p:game-command:v1`.
 * A well-formed command that already omits empty optionals keeps the same
 * canonical bytes. Identify protocol version stays unchanged.
 */

export const GAME_COMMAND_COINCIDENCE_LEVEL = 1 as const;

type StringField = {
	readonly kind: 'string';
	readonly max: number;
	readonly required: boolean;
	readonly nonEmpty: boolean;
};

type EnumField = {
	readonly kind: 'enum';
	readonly values: readonly string[];
	readonly required: boolean;
};

type IntField = {
	readonly kind: 'int';
	readonly required: boolean;
};

type BoolField = {
	readonly kind: 'bool';
	readonly required: boolean;
};

type JsonField = {
	readonly kind: 'json';
	readonly required: boolean;
};

type FieldSpec = StringField | EnumField | IntField | BoolField | JsonField;

const stringField = (max: number, required: boolean, nonEmpty: boolean): StringField => ({
	kind: 'string',
	max,
	required,
	nonEmpty,
});

const enumField = (values: readonly string[], required: boolean): EnumField => ({
	kind: 'enum',
	values,
	required,
});

const intField = (required: boolean): IntField => ({ kind: 'int', required });
const boolField = (required: boolean): BoolField => ({ kind: 'bool', required });
const jsonField = (required: boolean): JsonField => ({ kind: 'json', required });

const id64 = stringField(64, true, true);
const optionalId64 = stringField(64, false, false);
const id128 = stringField(128, true, true);
const optionalId128 = stringField(128, false, false);

/**
 * One row per wire command. Field limits match the strict game_command schema.
 * Discovery `card` stays a JSON value because the engine trusts only its id
 * and the wire object is passthrough.
 */
export const GAME_COMMAND_FIELD_SPEC: Readonly<Record<string, Readonly<Record<string, FieldSpec>>>> = {
	play_card: {
		cardId: id64,
		targetId: optionalId64,
		targetType: enumField(['minion', 'hero'], false),
		insertionIndex: intField(false),
		payWithBlood: boolField(false),
	},
	attack: {
		attackerId: id64,
		defenderId: optionalId64,
	},
	end_turn: {},
	grant_poker_hand_rewards: {
		combatId: id128,
		handIndex: intField(true),
		rewardId: id128,
		wagerDrawPlayer: intField(true),
		wagerDrawOpponent: intField(true),
		wagerAoeDamagePlayer: intField(true),
		wagerAoeDamageOpponent: intField(true),
		allInShowdown: boolField(true),
	},
	use_hero_power: {
		targetId: optionalId64,
		targetType: enumField(['card', 'hero'], false),
	},
	frontline_attack: {
		mode: enumField(['minion', 'hero'], true),
		actionId: id128,
	},
	norse_hero_power: {
		norseHeroId: id128,
		targetId: optionalId128,
		targetType: enumField(['minion', 'hero'], false),
		actionId: id128,
	},
	weapon_upgrade: {
		norseHeroId: id128,
		actionId: id128,
	},
	toggle_mulligan_card: {
		cardId: id64,
	},
	confirm_mulligan: {},
	skip_mulligan: {},
	select_discovery_option: {
		card: jsonField(true),
	},
};

export type GameCommandCoincidence =
	| { readonly ok: true; readonly command: Readonly<Record<string, unknown>> }
	| { readonly ok: false; readonly reason: string };

type FieldValue =
	| { readonly ok: true; readonly value: unknown }
	| { readonly ok: false; readonly reason: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
	const proto = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
}

function fail(reason: string): GameCommandCoincidence {
	return { ok: false, reason };
}

function canonicalJsonValue(value: unknown, path: string): FieldValue {
	if (value === null || typeof value === 'boolean' || typeof value === 'string') {
		return { ok: true, value };
	}
	if (typeof value === 'number') {
		if (!Number.isInteger(value)) return { ok: false, reason: `${path}_non_integer` };
		return { ok: true, value };
	}
	if (Array.isArray(value)) {
		const items: unknown[] = [];
		for (let index = 0; index < value.length; index += 1) {
			const item = value[index];
			if (item === undefined) return { ok: false, reason: `${path}_undefined` };
			const projected = canonicalJsonValue(item, `${path}_${index}`);
			if (!projected.ok) return projected;
			items.push(projected.value);
		}
		return { ok: true, value: items };
	}
	if (!isPlainObject(value)) return { ok: false, reason: `${path}_unsupported` };
	const out: Record<string, unknown> = {};
	for (const key of Object.keys(value)) {
		const child = value[key];
		if (child === undefined) continue;
		const projected = canonicalJsonValue(child, `${path}_${key}`);
		if (!projected.ok) return projected;
		out[key] = projected.value;
	}
	return { ok: true, value: out };
}

function projectField(field: FieldSpec, value: unknown, key: string): FieldValue {
	switch (field.kind) {
		case 'string':
			if (typeof value !== 'string' || value.length > field.max) {
				return { ok: false, reason: `invalid_${key}` };
			}
			if (field.nonEmpty && value.length === 0) return { ok: false, reason: `invalid_${key}` };
			return { ok: true, value };
		case 'enum':
			if (typeof value !== 'string' || !field.values.includes(value)) {
				return { ok: false, reason: `invalid_${key}` };
			}
			return { ok: true, value };
		case 'int':
			if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
				return { ok: false, reason: `invalid_${key}` };
			}
			return { ok: true, value };
		case 'bool':
			if (typeof value !== 'boolean') return { ok: false, reason: `invalid_${key}` };
			return { ok: true, value };
		case 'json':
			return canonicalJsonValue(value, key);
		default: {
			const unreachable: never = field;
			return { ok: false, reason: `invalid_${String(unreachable)}` };
		}
	}
}

function readSpec(commandType: string): Readonly<Record<string, FieldSpec>> | undefined {
	if (!Object.prototype.hasOwnProperty.call(GAME_COMMAND_FIELD_SPEC, commandType)) return undefined;
	return GAME_COMMAND_FIELD_SPEC[commandType];
}

function readField(
	spec: Readonly<Record<string, FieldSpec>>,
	key: string,
): FieldSpec | undefined {
	if (!Object.prototype.hasOwnProperty.call(spec, key)) return undefined;
	return spec[key];
}

function projectGameCommand(input: unknown): GameCommandCoincidence {
	if (!isPlainObject(input)) return fail('command_not_object');
	const commandType = input.type;
	if (typeof commandType !== 'string') return fail('missing_type');
	const spec = readSpec(commandType);
	if (!spec) return fail('unknown_command');

	const projected: Record<string, unknown> = { type: commandType };
	for (const key of Object.keys(input)) {
		if (key === 'type') continue;
		const field = readField(spec, key);
		if (!field) return fail(`unknown_field_${key}`);
		const value = input[key];
		if (value === undefined) {
			if (field.required) return fail(`missing_${key}`);
			continue;
		}
		const checked = projectField(field, value, key);
		if (!checked.ok) return fail(checked.reason);
		projected[key] = checked.value;
	}

	for (const key of Object.keys(spec)) {
		const field = readField(spec, key);
		if (field?.required && !Object.prototype.hasOwnProperty.call(projected, key)) {
			return fail(`missing_${key}`);
		}
	}
	return { ok: true, command: projected };
}

function stable(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
	if (!isPlainObject(value)) return JSON.stringify(value) ?? 'null';
	const keys = Object.keys(value).sort((left, right) => left.localeCompare(right, undefined));
	return `{${keys.map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
}

/**
 * Project a cards command for both the signer and the verifier.
 * The second projection is the coincidence check: it must not move a field.
 */
export function coincideGameCommand(input: unknown): GameCommandCoincidence {
	const first = projectGameCommand(input);
	if (!first.ok) return first;
	const second = projectGameCommand(first.command);
	if (!second.ok) return fail('coincidence_replay_failed');
	if (stable(first.command) !== stable(second.command)) return fail('coincidence_mismatch');
	return second;
}
