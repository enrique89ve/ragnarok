export const P2P_TRANSPORT_ERROR = 'P2pTransportError';

export function p2pTransportError(message: string): Error {
	const error = new Error(message);
	error.name = P2P_TRANSPORT_ERROR;
	return error;
}
