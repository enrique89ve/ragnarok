import { describe, expect, it } from 'vitest';

import { createP2PQueueToken, hashP2PQueueToken, p2pQueueTokenMatches } from './p2pQueueToken';

describe('p2p queue token header shape', () => {
	it('hashes only a 43-character token', () => {
		const token = createP2PQueueToken();
		expect(token).toHaveLength(43);
		expect(p2pQueueTokenMatches(hashP2PQueueToken(token), token)).toBe(true);
		expect(p2pQueueTokenMatches(hashP2PQueueToken(token), `${token}${'x'.repeat(4096)}`)).toBe(false);
	});
});
