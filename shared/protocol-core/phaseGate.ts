import {
	checkProtocolCapability,
	resolveProtocolPhasePolicy,
	type ProtocolCapability,
	type ProtocolPhaseId,
} from '../protocolPhase';
import { getRagnarokRuntimePhase, type RagnarokRuntimeConfig } from '../runtimeConfig';
import type { ProtocolAction } from './types';

export type { ProtocolCapability } from '../protocolPhase';

export type ProtocolCapabilityGateResult =
	| { readonly status: 'allowed' }
	| { readonly status: 'rejected'; readonly code: 'capability_disabled'; readonly capability: ProtocolCapability; readonly phaseId: ProtocolPhaseId };

const MARKET_ACTIONS = new Set<ProtocolAction>([
	'market_list', 'market_unlist', 'market_buy', 'market_offer', 'market_accept', 'market_reject',
]);
const PACK_ACTIONS = new Set<ProtocolAction>([
	'rune_exchange', 'pack_purchase', 'pack_commit', 'pack_reveal', 'legacy_pack_open',
	'pack_mint', 'pack_distribute', 'pack_transfer', 'pack_burn',
	'duat_airdrop_claim', 'duat_airdrop_finalize',
]);

export function protocolCapabilityForAction(action: ProtocolAction): ProtocolCapability | null {
	if (MARKET_ACTIONS.has(action)) return 'marketplace';
	if (PACK_ACTIONS.has(action)) return 'packs';
	if (action === 'match_anchor' || action === 'match_result') return 'officialRanking';
	if (action === 'burn' || action === 'forge_commit' || action === 'forge_reveal') return 'hiveBroadcast';
	if (action === 'campaign_result') return 'campaignPublish';
	return null;
}

export function checkRuntimeCapability(runtime: RagnarokRuntimeConfig, capability: ProtocolCapability): ProtocolCapabilityGateResult {
	return checkProtocolCapability(resolveProtocolPhasePolicy(getRagnarokRuntimePhase(runtime)), capability);
}

export function checkProtocolActionCapability(runtime: RagnarokRuntimeConfig, action: ProtocolAction): ProtocolCapabilityGateResult {
	const capability = protocolCapabilityForAction(action);
	return capability ? checkRuntimeCapability(runtime, capability) : { status: 'allowed' };
}

export function checkReplayActionCapability(runtime: RagnarokRuntimeConfig, action: ProtocolAction, blockNum: number): ProtocolCapabilityGateResult {
	const decision = checkProtocolActionCapability(runtime, action);
	if (decision.status === 'allowed') return decision;
	const historicalPackMarketReplay = decision.phaseId === 'hive-testnet-v1'
		&& (decision.capability === 'packs' || decision.capability === 'marketplace')
		&& Number.isSafeInteger(blockNum) && blockNum > 0
		&& blockNum <= (runtime.legacyPackMarketLastBlock ?? 0);
	return historicalPackMarketReplay ? { status: 'allowed' } : decision;
}
