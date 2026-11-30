import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildRagnarokBundleProfile, RAGNAROK_RUNTIME_CONFIGS } from '../shared/runtimeConfig';
import { verifyStaticRuntime } from './static';

const mode = 'alfa-testnet';
const sourceCommit = '7c243ca1f754efd66c474d31f838d576d9204400';
const runtime = { ...RAGNAROK_RUNTIME_CONFIGS.testnet, resetEpoch: 'alfa-testnet-release-one' };

afterEach(() => vi.restoreAllMocks());

describe('Docker browser profile verification', () => {
	it('accepts the compiled profile that matches the running server', () => {
		vi.spyOn(fs, 'readFileSync').mockReturnValueOnce(JSON.stringify({
			sourceCommit,
			resetEpoch: runtime.resetEpoch,
			runtimeProfile: buildRagnarokBundleProfile(runtime, mode),
		}));

		expect(() => verifyStaticRuntime(runtime, mode)).not.toThrow();
	});

	it('rejects a previous browser build after the server epoch changes', () => {
		vi.spyOn(fs, 'readFileSync').mockReturnValueOnce(JSON.stringify({
			sourceCommit,
			resetEpoch: runtime.resetEpoch,
			runtimeProfile: buildRagnarokBundleProfile(runtime, mode),
		}));
		const changedRuntime = { ...runtime, resetEpoch: 'alfa-testnet-release-two' };

		expect(() => verifyStaticRuntime(changedRuntime, mode))
			.toThrow('Built browser runtime profile does not match server: fingerprint, resetEpoch');
	});
	it('rejects a manifest with only a generated build identifier', () => {
		vi.spyOn(fs, 'readFileSync').mockReturnValueOnce(JSON.stringify({
			buildHash: 'mwvmiquz',
			resetEpoch: runtime.resetEpoch,
			runtimeProfile: buildRagnarokBundleProfile(runtime, mode),
		}));

		expect(() => verifyStaticRuntime(runtime, mode)).toThrow('sourceCommit');
	});
});
