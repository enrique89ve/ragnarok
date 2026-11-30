import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { normalizeHiveUsername } from '../../shared/p2pAvailability';
import { P2P_COOKIE_HEADER_MAX_BYTES, P2P_OPAQUE_TOKEN_LENGTH } from '../../shared/p2pRequestHeaders';

export const HIVE_WEB_SESSION_COOKIE = 'ragnarok-hive-session';
export const HIVE_WEB_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
// Sliding renewal must not turn a browser tab into an immortal credential.
// The absolute cap is intentionally explicit so deployments can shorten it
// without changing cookie semantics.
export const HIVE_WEB_SESSION_ABSOLUTE_TIMEOUT_MS = 24 * 60 * 60 * 1000;

type HiveWebSession = {
	readonly username: string;
	readonly createdAt: number;
	expiresAt: number;
	lastSeenAt: number;
};

const sessions = new Map<string, HiveWebSession>();

const HIVE_WEB_SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

function cookieHeaderBytes(value: string): number {
	return new TextEncoder().encode(value).byteLength;
}

function readHiveWebSessionToken(cookieHeader: string | undefined): string | null {
	if (!cookieHeader) return null;
	if (cookieHeaderBytes(cookieHeader) > P2P_COOKIE_HEADER_MAX_BYTES) return null;
	let token: string | null = null;
	for (const rawPart of cookieHeader.split(';')) {
		const part = rawPart.trim();
		const separator = part.indexOf('=');
		if (separator <= 0 || part.slice(0, separator) !== HIVE_WEB_SESSION_COOKIE) continue;
		if (token !== null) return null;
		const value = part.slice(separator + 1);
		if (value.length !== P2P_OPAQUE_TOKEN_LENGTH || !HIVE_WEB_SESSION_TOKEN_RE.test(value)) return null;
		token = value;
	}
	return token;
}

export function getHiveWebSessionUsernameFromCookie(cookieHeader: string | undefined): string | null {
	const token = readHiveWebSessionToken(cookieHeader);
	if (!token) return null;
	const now = Date.now();
	pruneExpiredSessions(now);
	const session = sessions.get(token);
	if (!session || session.expiresAt <= now || session.createdAt + HIVE_WEB_SESSION_ABSOLUTE_TIMEOUT_MS <= now) {
		if (session) sessions.delete(token);
		return null;
	}
	session.lastSeenAt = now;
	session.expiresAt = Math.min(
		now + HIVE_WEB_SESSION_TTL_MS,
		session.createdAt + HIVE_WEB_SESSION_ABSOLUTE_TIMEOUT_MS,
	);
	return session.username;
}

function pruneExpiredSessions(now: number): void {
	for (const [token, session] of sessions.entries()) {
		if (session.expiresAt <= now) sessions.delete(token);
	}
}

export function getHiveWebSessionUsername(req: Request): string | null {
	return getHiveWebSessionUsernameFromCookie(req.headers.cookie);
}

export function rotateHiveWebSession(req: Request, res: Response, username: string): void {
	clearHiveWebSession(req, res);
	issueHiveWebSession(res, username);
}

export function issueHiveWebSession(res: Response, username: string): void {
	const normalized = normalizeHiveUsername(username);
	if (!normalized) throw new Error('Cannot issue a Hive session without a username');
	const token = randomBytes(32).toString('base64url');
	const now = Date.now();
	sessions.set(token, {
		username: normalized,
		createdAt: now,
		expiresAt: now + HIVE_WEB_SESSION_TTL_MS,
		lastSeenAt: now,
	});
	res.cookie(HIVE_WEB_SESSION_COOKIE, token, {
		httpOnly: true,
		secure: process.env.NODE_ENV === 'production',
		sameSite: 'lax',
		path: '/',
		maxAge: HIVE_WEB_SESSION_TTL_MS,
	});
}

export function clearHiveWebSession(req: Request, res: Response): void {
	const token = readHiveWebSessionToken(req.headers.cookie);
	if (token) sessions.delete(token);
	res.clearCookie(HIVE_WEB_SESSION_COOKIE, {
		httpOnly: true,
		secure: process.env.NODE_ENV === 'production',
		sameSite: 'lax',
		path: '/',
	});
}

export function clearHiveWebSessionsForTests(): void {
	sessions.clear();
}
