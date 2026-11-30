import { afterEach, describe, expect, it, vi } from 'vitest';

import {
	HIVE_WEB_SESSION_ABSOLUTE_TIMEOUT_MS,
	clearHiveWebSessionsForTests,
	getHiveWebSessionUsernameFromCookie,
	issueHiveWebSession,
} from './hiveWebSession';

describe('Hive web session lifetime', () => {
	afterEach(() => {
		vi.useRealTimers();
		clearHiveWebSessionsForTests();
	});

	it('does not allow sliding renewal past the absolute timeout', () => {
		vi.useFakeTimers();
		const response = { cookie: vi.fn() };
		issueHiveWebSession(response as never, 'alice');
		const token = response.cookie.mock.calls[0]?.[1] as string;
		expect(token).toBeTruthy();
		expect(getHiveWebSessionUsernameFromCookie(`ragnarok-hive-session=${token}`)).toBe('alice');

		vi.advanceTimersByTime(HIVE_WEB_SESSION_ABSOLUTE_TIMEOUT_MS + 1);
		expect(getHiveWebSessionUsernameFromCookie(`ragnarok-hive-session=${token}`)).toBeNull();
	});

	it('does not choose between two Hive session cookies', () => {
		const response = { cookie: vi.fn() };
		issueHiveWebSession(response as never, 'alice');
		const alice = response.cookie.mock.calls[0]?.[1] as string;
		issueHiveWebSession(response as never, 'bob');
		const bob = response.cookie.mock.calls[1]?.[1] as string;

		expect(getHiveWebSessionUsernameFromCookie(
			`ragnarok-hive-session=${alice}; ragnarok-hive-session=${bob}`,
		)).toBeNull();
	});

	it('ignores a session cookie buried in an oversized cookie header', () => {
		const response = { cookie: vi.fn() };
		issueHiveWebSession(response as never, 'alice');
		const token = response.cookie.mock.calls[0]?.[1] as string;
		const padding = `other=${'x'.repeat(4096)}`;

		expect(getHiveWebSessionUsernameFromCookie(
			`${padding}; ragnarok-hive-session=${token}`,
		)).toBeNull();
	});
});
