import {
	P2P_MATCH_TICKET_WS_PROTOCOL,
	P2P_MATCH_TICKET_WS_PROTOCOL_PREFIX,
} from '../../shared/p2pAvailability';
import { readP2PSubprotocolHeader } from '../../shared/p2pRequestHeaders';

function readRelaySubprotocol(value: string | string[] | undefined) {
	return readP2PSubprotocolHeader(value, {
		publicProtocol: P2P_MATCH_TICKET_WS_PROTOCOL,
		ticketPrefix: P2P_MATCH_TICKET_WS_PROTOCOL_PREFIX,
	});
}

export function hasP2PRelayProtocol(value: string | string[] | undefined): boolean {
	const header = readRelaySubprotocol(value);
	return header.ok && header.hasPublicProtocol;
}

export function readP2PRelayTicketToken(value: string | string[] | undefined): string | null {
	const header = readRelaySubprotocol(value);
	return header.ok ? header.ticketToken : null;
}
