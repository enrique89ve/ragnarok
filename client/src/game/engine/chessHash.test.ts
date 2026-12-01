import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ChessBoardSnapshot, ChessCommandHashPiece } from '@shared/protocol-core/chess';

// Mock the WASM interface so the test runs without engine.wasm.
// The hash function under test is policy + composition; the actual SHA-256
// is exercised end-to-end in protocolConformance + browser smoke.
vi.mock('./wasmInterface', () => {
	let ready = true;
	return {
		isWasmReady: vi.fn(() => ready),
		hashJsonString: vi.fn((s: string) => `H(${s.length})`),
		__setReady: (v: boolean) => { ready = v; },
	};
});

import { computeChessPrevStateHash } from './chessHash';
import * as wasmInterface from './wasmInterface';

const piece = (overrides: Partial<ChessCommandHashPiece> = {}): ChessCommandHashPiece => ({
	id: 'p1',
	type: 'pawn',
	owner: 'player',
	position: { row: 1, col: 1 },
	hasMoved: false,
	health: 20,
	maxHealth: 20,
	stamina: 5,
	element: 'neutral',
	...overrides,
});

const snapshot = (
	overrides: Partial<ChessBoardSnapshot<ChessCommandHashPiece>> = {},
): ChessBoardSnapshot<ChessCommandHashPiece> => ({
	pieces: [piece()],
	currentTurn: 'player',
	gameStatus: 'playing',
	moveCount: 0,
	inCheck: null,
	...overrides,
});

describe('computeChessPrevStateHash', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		(wasmInterface as unknown as { __setReady: (v: boolean) => void }).__setReady(true);
	});

	afterEach(() => {
		(wasmInterface as unknown as { __setReady: (v: boolean) => void }).__setReady(true);
	});

	it('returns "" when snapshot is null', () => {
		expect(computeChessPrevStateHash(null)).toBe('');
		expect(wasmInterface.hashJsonString).not.toHaveBeenCalled();
	});

	it('returns "" when WASM is not ready', () => {
		(wasmInterface as unknown as { __setReady: (v: boolean) => void }).__setReady(false);
		expect(computeChessPrevStateHash(snapshot())).toBe('');
		expect(wasmInterface.hashJsonString).not.toHaveBeenCalled();
	});

	it('feeds canonical bytes to hashJsonString and returns its result', () => {
		const result = computeChessPrevStateHash(snapshot());
		expect(result).toMatch(/^H\(\d+\)$/);
		expect(wasmInterface.hashJsonString).toHaveBeenCalledTimes(1);
		const passed = (wasmInterface.hashJsonString as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
		expect(() => JSON.parse(passed)).not.toThrow();
		expect(passed).toContain('"currentTurn":"player"');
	});

	it('produces the same hash twice for the same snapshot', () => {
		const a = computeChessPrevStateHash(snapshot());
		const b = computeChessPrevStateHash(snapshot());
		expect(a).toBe(b);
	});

	// TD-27c-chess regression: the sender previously read its snapshot
	// AFTER the local move applied, while the receiver read its snapshot
	// BEFORE applying. The two hashes diverged on every move and the
	// dual-validation correctly flagged the divergence. This test pins
	// the contract: capturing the same logical move at two different
	// states (pre- vs post-mutation) MUST produce different hashes — i.e.
	// the caller is responsible for capturing pre-mutation, period.
	it('produces different hashes for pre-move vs post-move snapshots', () => {
		(wasmInterface.hashJsonString as ReturnType<typeof vi.fn>)
			.mockImplementation((s: string) => `H:${s}`);
		const pre = snapshot({
			pieces: [piece({ id: 'p1', position: { row: 1, col: 1 } })],
			moveCount: 0,
		});
		const post = snapshot({
			pieces: [piece({ id: 'p1', position: { row: 2, col: 1 }, hasMoved: true })],
			moveCount: 1,
			currentTurn: 'opponent',
		});
		const preHash = computeChessPrevStateHash(pre);
		const postHash = computeChessPrevStateHash(post);
		expect(preHash).not.toBe(postHash);
	});

	it('returns "" + warns on unexpected hashJsonString throw', () => {
		(wasmInterface.hashJsonString as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
			throw new Error('boom');
		});
		expect(computeChessPrevStateHash(snapshot())).toBe('');
	});
});
