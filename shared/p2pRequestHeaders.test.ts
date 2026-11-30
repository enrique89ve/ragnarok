import { describe, expect, it } from 'vitest';

import { P2P_CONTROL_WS_PROTOCOL, P2P_CONTROL_WS_PROTOCOL_PREFIX } from './p2p-wire/control';
import {
	p2pQueueTokenRequestHeaders,
	readP2PQueueTokenHeader,
	readP2PSubprotocolHeader,
} from './p2pRequestHeaders';

const TICKET = 'battle-a.0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('P2P request header budgets', () => {
	it('sends a queue token only when it is the 43-character opaque shape', () => {
		const token = 'a'.repeat(43);
		expect(p2pQueueTokenRequestHeaders(token)).toEqual({ 'x-p2p-queue-token': token });
		expect(p2pQueueTokenRequestHeaders(`${token}extra`)).toEqual({});
		expect(p2pQueueTokenRequestHeaders(null)).toEqual({});
	});

	it('does not accept two queue tokens in one header', () => {
		const token = 'a'.repeat(43);
		expect(readP2PQueueTokenHeader([token, 'b'.repeat(43)])).toBeNull();
		expect(readP2PQueueTokenHeader(token)).toBe(token);
	});

	it('does not treat a relay ticket as a control-channel credential', () => {
		const header = readP2PSubprotocolHeader(
			`${P2P_CONTROL_WS_PROTOCOL}, ragnarok-p2p-ticket.${TICKET}`,
			{
				publicProtocol: P2P_CONTROL_WS_PROTOCOL,
				ticketPrefix: P2P_CONTROL_WS_PROTOCOL_PREFIX,
			},
		);
		expect(header.ok).toBe(false);
		expect(header.ticketToken).toBeNull();
	});
});
