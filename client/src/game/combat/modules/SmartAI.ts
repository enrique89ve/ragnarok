/**
 * SmartAI.ts
 * 
 * Intelligent AI decision-making for poker combat.
 * Uses hand strength, pot odds, and position to make strategic decisions.
 */

import {
  CombatAction,
  type PokerCombatState,
  type PokerCard,
} from '../../types/PokerCombatTypes';
import { calculateHandStrength } from './HandEvaluator';
import { getPokerActionPermissions, type ActionPermissions } from '../rules/pokerActionRules';
import { debug } from '../../config/debugConfig';
import { cryptoRng } from '../../utils/seededRng';

export interface AIDecision {
  action: CombatAction;
  betAmount: number;
  reasoning: string;
}

export interface AIConfig {
  aggressiveness: number;
  bluffFrequency: number;
  tightness: number;
}

const DEFAULT_AI_CONFIG: AIConfig = {
  aggressiveness: 0.5,
  bluffFrequency: 0.15,
  tightness: 0.6
};

/**
 * Calculate pot odds as a ratio
 */
function calculatePotOdds(toCall: number, potSize: number): number {
  if (toCall <= 0) return 1;
  return potSize / (potSize + toCall);
}

/**
 * Determine if we should bluff based on config and randomness
 */
function shouldBluff(config: AIConfig, handStrength: number): boolean {
  if (handStrength > 0.3) return false;
  return cryptoRng() < config.bluffFrequency * (1 - handStrength);
}

/**
 * Get AI's best action based on current game state
 */
export function getSmartAIAction(
  combatState: PokerCombatState,
  isPlayer: boolean = false,
  config: AIConfig = DEFAULT_AI_CONFIG
): AIDecision {
  const actor = isPlayer ? combatState.player : combatState.opponent;
  const permissions = getPokerActionPermissions(combatState, isPlayer);
  if (!permissions) {
    return { action: CombatAction.DEFEND, betAmount: 0, reasoning: 'No betting decision' };
  }
  
  const communityCards = getCommunityCards(combatState);
  const handStrength = calculateHandStrength(actor.holeCards, communityCards);
  const unmatched = permissions.toCall - permissions.callAmount;
  const potOdds = calculatePotOdds(permissions.callAmount, Math.max(0, combatState.pot - unmatched));
  
  // Use actual position from combatState (SB = early/button, BB = late/out of position)
  // In standard poker, SB acts first preflop (early position)
  const actorPosition = isPlayer ? combatState.playerPosition : combatState.opponentPosition;
  const position = actorPosition === 'small_blind' ? 'early' : 'late';
  
  debug.ai(`[SmartAI] Phase: ${combatState.phase}, Hand strength: ${(handStrength * 100).toFixed(1)}%, Pot odds: ${(potOdds * 100).toFixed(1)}%`);
  debug.ai(`[SmartAI] Position: ${actorPosition}, availableHP: ${permissions.availableHP}, toCall: ${permissions.toCall}`);

  if (permissions.hasBetToCall && permissions.canCall && permissions.callAmount === 0) {
    return {
      action: CombatAction.ENGAGE,
      betAmount: 0,
      reasoning: 'All-in call with no HP remaining'
    };
  }
  
  const adjustedStrength = handStrength + (position === 'late' ? 0.05 : 0);

  // Apply tightness: tight AI requires stronger hand to stay in.
  // At tightness=0.9 (Odin), a 0.5 hand feels like 0.43 — borderline.
  // At tightness=0.2 (Ymir), a 0.5 hand feels like 0.58 — playable.
  const tightnessAdjusted = adjustedStrength + (1 - config.tightness) * 0.12 - config.tightness * 0.08;

  if (permissions.hasBetToCall) {
    return decideWithBetToCall(tightnessAdjusted, potOdds, permissions, config);
  }
  return decideWithoutBet(tightnessAdjusted, permissions, config, actor.pet.stats.maxHealth);
}

function decideWithBetToCall(
  handStrength: number,
  potOdds: number,
  permissions: ActionPermissions,
  config: AIConfig,
): AIDecision {
  const { availableHP, canCall, canRaise, maxBetAmount, minBet } = permissions;
  const minRaiseAmount = Math.min(minBet, maxBetAmount);
  
  // Aggressiveness scales the raise threshold DOWN and bet size UP.
  // At aggressiveness=0.9 (Ymir), raise threshold drops to 0.55 and
  // bet sizing is 55% of HP. At 0.3 (Maat), threshold stays at 0.68
  // and sizing is 33%. This creates real personality differences.
  const raiseThreshold = 0.7 - config.aggressiveness * 0.18;
  const raiseSizePct = 0.25 + config.aggressiveness * 0.3;

  if (handStrength >= raiseThreshold && canRaise) {
    const raiseAmount = Math.min(
      Math.floor(availableHP * raiseSizePct),
      maxBetAmount
    );
    return {
      action: CombatAction.COUNTER_ATTACK,
      betAmount: Math.max(minRaiseAmount, raiseAmount),
      reasoning: `Strong hand (${(handStrength * 100).toFixed(0)}%), raising for value`
    };
  }
  
  if (handStrength >= potOdds * 0.8 && canCall) {
    if (shouldBluff({ ...config, bluffFrequency: 0.1 }, handStrength) && canRaise) {
      const raiseAmount = Math.min(minBet * 2, maxBetAmount);
      return {
        action: CombatAction.COUNTER_ATTACK,
        betAmount: raiseAmount,
        reasoning: 'Semi-bluff raise'
      };
    }
    
    return {
      action: CombatAction.ENGAGE,
      betAmount: 0,
      reasoning: `Pot odds favorable (${(handStrength * 100).toFixed(0)}% > ${(potOdds * 80).toFixed(0)}%), calling`
    };
  }
  
  if (handStrength < 0.2 && shouldBluff(config, handStrength) && canRaise) {
    const bluffAmount = Math.min(
      Math.floor(availableHP * 0.3),
      maxBetAmount
    );
    if (bluffAmount >= minRaiseAmount) {
      return {
        action: CombatAction.COUNTER_ATTACK,
        betAmount: bluffAmount,
        reasoning: 'Bluff raise with weak hand'
      };
    }
  }
  
  if (handStrength < potOdds * 0.5) {
    return {
      action: CombatAction.BRACE,
      betAmount: 0,
      reasoning: `Hand too weak (${(handStrength * 100).toFixed(0)}% < ${(potOdds * 50).toFixed(0)}%), folding`
    };
  }
  
  if (canCall) {
    return {
      action: CombatAction.ENGAGE,
      betAmount: 0,
      reasoning: 'Marginal hand, calling to see more cards'
    };
  }
  
  return {
    action: CombatAction.BRACE,
    betAmount: 0,
    reasoning: 'Cannot afford to call'
  };
}

function decideWithoutBet(
  handStrength: number,
  permissions: ActionPermissions,
  config: AIConfig,
  maxHealth: number,
): AIDecision {
  const { canBet, canRaise, maxBetAmount, minBet } = permissions;
  const action = canRaise ? CombatAction.COUNTER_ATTACK : CombatAction.ATTACK;
  const canCommit = canBet || canRaise;
  const minCommitment = Math.min(minBet, maxBetAmount);

  // Aggressiveness lowers the betting threshold and scales bet size.
  const betThreshold = 0.6 - config.aggressiveness * 0.15;
  const betScale = 0.10 + config.aggressiveness * 0.12;

  if (canCommit && handStrength >= betThreshold) {
    const betSize = Math.min(
      Math.floor(maxHealth * betScale * (handStrength + 0.5)),
      maxBetAmount
    );
    return {
      action,
      betAmount: Math.max(minCommitment, betSize),
      reasoning: `Strong hand (${(handStrength * 100).toFixed(0)}%), committing for value`
    };
  }
  
  if (canCommit && handStrength < 0.2 && shouldBluff(config, handStrength)) {
    const bluffSize = Math.min(
      Math.floor(maxHealth * 0.1),
      maxBetAmount
    );
    return {
      action,
      betAmount: Math.max(minCommitment, bluffSize),
      reasoning: 'Bluff with weak hand'
    };
  }
  
  if (canCommit && handStrength >= 0.35) {
    const betSize = Math.min(
      Math.floor(maxHealth * 0.08),
      maxBetAmount
    );
    return {
      action,
      betAmount: Math.max(minCommitment, betSize),
      reasoning: `Medium hand (${(handStrength * 100).toFixed(0)}%), small commitment`
    };
  }
  
  return {
    action: CombatAction.DEFEND,
    betAmount: 0,
    reasoning: 'Checking with no outstanding bet'
  };
}

function getCommunityCards(state: PokerCombatState): PokerCard[] {
  const cards: PokerCard[] = [...(state.communityCards.faith ?? [])];
  if (state.communityCards.foresight) cards.push(state.communityCards.foresight);
  if (state.communityCards.destiny) cards.push(state.communityCards.destiny);
  return cards;
}

/**
 * Create an AI config based on difficulty level
 */
export function createAIConfig(difficulty: 'easy' | 'medium' | 'hard'): AIConfig {
  switch (difficulty) {
    case 'easy':
      return {
        aggressiveness: 0.3,
        bluffFrequency: 0.05,
        tightness: 0.7
      };
    case 'hard':
      return {
        aggressiveness: 0.7,
        bluffFrequency: 0.2,
        tightness: 0.5
      };
    default:
      return DEFAULT_AI_CONFIG;
  }
}
