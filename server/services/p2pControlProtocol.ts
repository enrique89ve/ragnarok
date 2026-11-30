import {
	P2P_CONTROL_WS_PROTOCOL,
	P2P_CONTROL_WS_PROTOCOL_PREFIX,
} from '../../shared/p2p-wire/control';
import { readP2PSubprotocolHeader } from '../../shared/p2pRequestHeaders';

function readControlSubprotocol(value: string | string[] | undefined) {
	return readP2PSubprotocolHeader(value, {
		publicProtocol: P2P_CONTROL_WS_PROTOCOL,
		ticketPrefix: P2P_CONTROL_WS_PROTOCOL_PREFIX,
	});
}

export function hasP2PControlProtocol(value: string | string[] | undefined): boolean {
	const header = readControlSubprotocol(value);
	return header.ok && header.hasPublicProtocol;
}

export function readP2PControlTicketToken(value: string | string[] | undefined): string | null {
	const header = readControlSubprotocol(value);
	return header.ok ? header.ticketToken : null;
}
