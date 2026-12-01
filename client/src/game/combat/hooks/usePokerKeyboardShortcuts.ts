import { useEffect, useRef } from 'react';
import { getActionPermissions, getPokerCombatAdapterState } from '../../hooks/usePokerCombatAdapter';
import { CombatAction, CombatPhase } from '../../types/PokerCombatTypes';
import { useMatchStore } from '../../match';
import { isP2PGameplayInputLocked } from '../../p2p/p2pMatchPauseView';
import { usePeerStore } from '../../stores/peerStore';
import { clampPokerWagerInput } from '../components/bettingPanelCopy';

interface UsePokerKeyboardShortcutsParams {
	betAmount: number;
	mulliganPending: boolean;
	onAction: (action: CombatAction, hp?: number) => void;
	setCommunityCardsRevealed: (val: boolean) => void;
}

export function usePokerKeyboardShortcuts({
	betAmount,
	mulliganPending,
	onAction,
	setCommunityCardsRevealed,
}: UsePokerKeyboardShortcutsParams) {
	const betAmountRef = useRef(betAmount);
	const onActionRef = useRef(onAction);
	betAmountRef.current = betAmount;
	onActionRef.current = onAction;

	useEffect(() => {
		const handleKeyDown = (e: KeyboardEvent) => {
			if (mulliganPending || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
			if (e.target instanceof HTMLInputElement ||
				e.target instanceof HTMLTextAreaElement ||
				(e.target as HTMLElement)?.isContentEditable) return;

			const isPeerMatch = useMatchStore.getState().activeMatch?.opponent.kind === 'peer';
			if (isPeerMatch) {
				const peer = usePeerStore.getState();
				if (isP2PGameplayInputLocked({
					connectionState: peer.connectionState,
					integrityError: peer.p2pIntegrityError,
				})) return;
			}

			const currentState = getPokerCombatAdapterState().combatState;
			if (!currentState || currentState.player.isReady || currentState.phase === CombatPhase.MULLIGAN) return;

			const permissions = getActionPermissions(currentState, true);
			if (!permissions?.isMyTurnToAct) return;

			const key = e.key.toLowerCase();
			const currentBet = clampPokerWagerInput(betAmountRef.current, permissions.minBet, permissions.maxBetAmount);
			const action = (a: CombatAction, hp?: number) => {
				setCommunityCardsRevealed(true);
				onActionRef.current(a, hp);
			};

			switch (key) {
				case 'b':
					if (permissions.canBet) {
						action(CombatAction.ATTACK, currentBet);
					} else if (permissions.canRaise) {
						action(CombatAction.COUNTER_ATTACK, currentBet);
					}
					break;
				case 'c':
					if (permissions.canCall) {
						action(CombatAction.ENGAGE);
					} else if (permissions.canCheck) {
						action(CombatAction.DEFEND);
					}
					break;
				case 'f':
					if (permissions.canFold) {
						action(CombatAction.BRACE);
					}
					break;
				case 'k':
					if (permissions.canCheck) {
						action(CombatAction.DEFEND);
					}
					break;
			}
		};

		window.addEventListener('keydown', handleKeyDown);
		return () => window.removeEventListener('keydown', handleKeyDown);
	}, [mulliganPending, setCommunityCardsRevealed]);
}
