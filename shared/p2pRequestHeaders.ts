import { isP2PMatchTicketToken } from './p2pAvailability';

/** 32 random bytes, unpadded base64url. Queue tokens and Hive session cookies use this size. */
export const P2P_OPAQUE_TOKEN_LENGTH = 43;
export const P2P_PROTOCOL_HEADER_MAX_BYTES = 2200;
export const P2P_PROTOCOL_HEADER_MAX_VALUES = 2;
export const P2P_ORIGIN_HEADER_MAX_BYTES = 256;
export const P2P_HOST_HEADER_MAX_BYTES = 300;
export const P2P_FORWARDED_HOST_MAX_VALUES = 4;
export const P2P_COOKIE_HEADER_MAX_BYTES = 4096;

const P2P_QUEUE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export type P2PHeaderValueLimits = {
	readonly maxBytes: number;
	readonly maxValues: number;
};

export type P2PSubprotocolHeader = {
	readonly ok: boolean;
	readonly hasPublicProtocol: boolean;
	readonly ticketToken: string | null;
};

function utf8ByteLength(value: string): number {
	let bytes = 0;
	for (let index = 0; index < value.length; index += 1) {
		const code = value.charCodeAt(index);
		if (code < 0x80) bytes += 1;
		else if (code < 0x800) bytes += 2;
		else if (code >= 0xd800 && code <= 0xdbff) {
			bytes += 4;
			index += 1;
		} else bytes += 3;
	}
	return bytes;
}

export function isP2PQueueToken(value: unknown): value is string {
	return typeof value === 'string' && P2P_QUEUE_TOKEN_RE.test(value);
}

export function p2pQueueTokenRequestHeaders(token: string | null | undefined): { readonly 'x-p2p-queue-token'?: string } {
	return isP2PQueueToken(token) ? { 'x-p2p-queue-token': token } : {};
}

/**
 * Split a request header into trimmed values.
 * Returns null when the raw header exceeds its byte budget or carries more
 * values than the caller allows. Callers must fail closed on null: a partial
 * parse could select a credential from another battle.
 */
export function readBoundedP2PHeaderValues(
	value: string | string[] | undefined,
	limits: P2PHeaderValueLimits,
): readonly string[] | null {
	if (value === undefined) return [];
	const parts = Array.isArray(value) ? value : [value];
	let bytes = 0;
	const values: string[] = [];
	for (const part of parts) {
		if (typeof part !== 'string') return null;
		bytes += utf8ByteLength(part);
		if (bytes > limits.maxBytes) return null;
		for (const item of part.split(',')) {
			const trimmed = item.trim();
			if (!trimmed) continue;
			values.push(trimmed);
			if (values.length > limits.maxValues) return null;
		}
	}
	return values;
}

export function readP2PQueueTokenHeader(value: string | string[] | undefined): string | null {
	const values = readBoundedP2PHeaderValues(value, {
		maxBytes: P2P_OPAQUE_TOKEN_LENGTH,
		maxValues: 1,
	});
	if (!values || values.length !== 1 || !isP2PQueueToken(values[0])) return null;
	return values[0];
}

const REJECTED_SUBPROTOCOL: P2PSubprotocolHeader = {
	ok: false,
	hasPublicProtocol: false,
	ticketToken: null,
};

/**
 * Accept only the public subprotocol plus one ticket subprotocol.
 * A second ticket, an unknown value, or an oversized header is rejected whole
 * so the server never chooses which battle credential to trust.
 */
export function readP2PSubprotocolHeader(
	value: string | string[] | undefined,
	input: { readonly publicProtocol: string; readonly ticketPrefix: string },
): P2PSubprotocolHeader {
	const values = readBoundedP2PHeaderValues(value, {
		maxBytes: P2P_PROTOCOL_HEADER_MAX_BYTES,
		maxValues: P2P_PROTOCOL_HEADER_MAX_VALUES,
	});
	if (!values) return REJECTED_SUBPROTOCOL;
	let publicCount = 0;
	let ticketToken: string | null = null;
	for (const protocol of values) {
		if (protocol === input.publicProtocol) {
			publicCount += 1;
			if (publicCount > 1) return REJECTED_SUBPROTOCOL;
			continue;
		}
		if (!protocol.startsWith(input.ticketPrefix)) return REJECTED_SUBPROTOCOL;
		const token = protocol.slice(input.ticketPrefix.length);
		if (ticketToken !== null || !isP2PMatchTicketToken(token)) return REJECTED_SUBPROTOCOL;
		ticketToken = token;
	}
	return {
		ok: true,
		hasPublicProtocol: publicCount === 1,
		ticketToken,
	};
}
