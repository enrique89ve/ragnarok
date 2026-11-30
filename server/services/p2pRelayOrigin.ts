import {
	P2P_FORWARDED_HOST_MAX_VALUES,
	P2P_HOST_HEADER_MAX_BYTES,
	P2P_ORIGIN_HEADER_MAX_BYTES,
	readBoundedP2PHeaderValues,
} from '../../shared/p2pRequestHeaders';

export type P2PRelayOriginCheckInput = {
	readonly origin: string | undefined;
	readonly host: string | string[] | undefined;
	readonly forwardedHost?: string | string[] | undefined;
	readonly allowedOrigins?: string | undefined;
	readonly trustForwardedHost?: boolean;
	readonly production?: boolean;
};

export function normalizeP2PRelayOrigin(value: string): string | null {
	try {
		const url = new URL(value);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
		return `${url.protocol}//${url.host}`.toLowerCase();
	} catch {
		return null;
	}
}

function headerBytes(value: string): number {
	return new TextEncoder().encode(value).byteLength;
}

export function isP2PRelayOriginAllowed(input: P2PRelayOriginCheckInput): boolean {
	if (input.origin && headerBytes(input.origin) > P2P_ORIGIN_HEADER_MAX_BYTES) return false;
	const hostValues = readBoundedP2PHeaderValues(input.host, {
		maxBytes: P2P_HOST_HEADER_MAX_BYTES,
		maxValues: 1,
	});
	if (!hostValues) return false;
	const forwardedHosts = input.trustForwardedHost
		? readBoundedP2PHeaderValues(input.forwardedHost, {
			maxBytes: P2P_HOST_HEADER_MAX_BYTES * P2P_FORWARDED_HOST_MAX_VALUES,
			maxValues: P2P_FORWARDED_HOST_MAX_VALUES,
		})
		: [];
	if (!forwardedHosts) return false;
	if (!input.origin) return !input.production;
	const origin = normalizeP2PRelayOrigin(input.origin);
	if (!origin) return false;

	const allowedOrigins = new Set<string>();
	for (const value of (input.allowedOrigins ?? '').split(',')) {
		const normalized = normalizeP2PRelayOrigin(value.trim());
		if (normalized) allowedOrigins.add(normalized);
	}
	if (allowedOrigins.has(origin)) return true;

	const hosts = new Set<string>();
	for (const value of hostValues) hosts.add(value.toLowerCase());
	for (const value of forwardedHosts) hosts.add(value.toLowerCase());

	const originHost = new URL(origin).host.toLowerCase();
	return hosts.has(originHost);
}
