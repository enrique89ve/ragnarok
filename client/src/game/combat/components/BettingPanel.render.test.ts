import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ActionPermissions } from '../../hooks/usePokerCombatAdapter';
import { BettingPanel } from './BettingPanel';

const BASE_PERMISSIONS: ActionPermissions = {
	isPreForesight: false,
	hasBetToCall: false,
	hasOpeningBet: false,
	isMaxWagerAllIn: true,
	toCall: 0,
	callAmount: 0,
	availableHP: 30,
	minBet: 5,
	canCheck: true,
	canBet: true,
	canCall: false,
	canRaise: false,
	canFold: false,
	maxBetAmount: 30,
	isAllIn: false,
	isMyTurnToAct: true,
	waitingForOpponent: false,
};

function renderPanel(
	overrides: Partial<ActionPermissions> = {},
	showFrontlineButton = true,
): string {
	return renderToStaticMarkup(React.createElement(BettingPanel, {
		permissions: { ...BASE_PERMISSIONS, ...overrides },
		betAmount: 12,
		onBetAmountChange: vi.fn(),
		onAction: vi.fn(),
		onAutoAttackFrontline: vi.fn(),
		showFrontlineButton,
	}));
}

function buttonMarkup(markup: string, action: string): string {
	return markup.match(new RegExp(`<button[^>]*data-poker-action="${action}"[^>]*>`))?.[0] ?? '';
}

describe('BettingPanel action comprehension contract', () => {
	it('shows Check in the action slot when there is no HP to call', () => {
		const markup = renderPanel();

		expect(markup).toContain('data-poker-action="bet"');
		expect(markup).toContain('<span class="btn-action-label">Check</span>');
		expect(buttonMarkup(markup, 'check')).not.toContain('disabled=""');
		expect(markup).toContain('>All in</button>');
		expect(markup).toContain('<span class="btn-hp">12</span>');
		expect(buttonMarkup(markup, 'bet')).toContain('aria-label="Attack (Bet) 12 HP"');
		expect(buttonMarkup(markup, 'bet')).toContain('title="Attack (Bet) 12 HP"');
		expect(buttonMarkup(markup, 'frontline')).toContain('aria-label="Frontline"');
		expect(buttonMarkup(markup, 'frontline')).toContain('title="Frontline"');
	});

	it('switches accessible action names from Bet to Raise and Check to Call', () => {
		const markup = renderPanel({
			hasBetToCall: true,
			hasOpeningBet: true,
			toCall: 7,
			callAmount: 7,
			canCheck: false,
			canBet: false,
			canCall: true,
			canRaise: true,
			canFold: true,
		});

		expect(buttonMarkup(markup, 'raise')).toContain('aria-label="Counter (Raise) 19 HP"');
		expect(buttonMarkup(markup, 'call')).toContain('aria-label="Engage (Call) 7 HP"');
		expect(markup).toContain('<span class="btn-action-label">Call</span>');
		expect(markup).not.toContain('<span class="btn-action-label">Check</span>');
		expect(markup).toContain('<span class="btn-hp">19</span>');
		expect(markup).toContain('<span class="btn-hp">7</span>');
	});

	it('shows Check and Raise together for the matched big blind', () => {
		const markup = renderPanel({ hasOpeningBet: true, canBet: false, canRaise: true });

		expect(buttonMarkup(markup, 'check')).not.toContain('disabled=""');
		expect(buttonMarkup(markup, 'raise')).not.toContain('disabled=""');
		expect(markup).toContain('<span class="btn-action-label">Check</span>');
		expect(markup).toContain('<span class="btn-action-label">Raise</span>');
	});

	it('shows only the HP that can be called and accepts a short all-in bet', () => {
		const shortCall = renderPanel({
			hasBetToCall: true, hasOpeningBet: true, toCall: 24, callAmount: 4, availableHP: 0,
			canBet: false, canCheck: false, canCall: true, maxBetAmount: 0,
		});
		const shortBet = renderPanel({ availableHP: 4, maxBetAmount: 4 });

		expect(buttonMarkup(shortCall, 'call')).toContain('aria-label="Engage (Call) 4 HP"');
		expect(buttonMarkup(shortCall, 'call')).not.toContain('disabled=""');
		expect(buttonMarkup(shortBet, 'bet')).toContain('aria-label="Attack (Bet) 4 HP"');
		expect(shortBet).toContain('min="4" max="4"');
	});

	it('labels a stamina-limited maximum without calling it an all-in', () => {
		const markup = renderPanel({ isMaxWagerAllIn: false });

		expect(markup).toContain('>Max</button>');
		expect(markup).not.toContain('>All in</button>');
	});

	it('keeps terminal actions grouped before the tactical Frontline action', () => {
		const markup = renderPanel();
		const actionIds = ['bet', 'check', 'fold', 'frontline'];

		expect(markup).toContain('data-action-category="terminal"');
		expect(markup).toContain('data-action-category="tactical"');
		expect(markup).toContain('class="poker-action-divider" aria-hidden="true"');

		let previousIndex = -1;
		for (const actionId of actionIds) {
			const actionIndex = markup.indexOf(`data-poker-action="${actionId}"`);
			expect(actionIndex).toBeGreaterThan(previousIndex);
			previousIndex = actionIndex;
		}
	});

	it('keeps Frontline visible but disabled when it is unavailable or not my turn', () => {
		const unavailableMarkup = renderPanel({}, false);
		const unavailableFrontline = buttonMarkup(unavailableMarkup, 'frontline');

		expect(unavailableFrontline).toContain('disabled=""');
		expect(unavailableFrontline).toContain('title="No frontline units are ready to attack."');

		const opponentMarkup = renderPanel({ isMyTurnToAct: false, waitingForOpponent: true });
		const opponentFrontline = buttonMarkup(opponentMarkup, 'frontline');

		expect(opponentFrontline).toContain('disabled=""');
		expect(buttonMarkup(opponentMarkup, 'fold')).toContain('disabled=""');
	});

	it('keeps disabled reasons in title while preserving accessible names', () => {
		const markup = renderPanel({
			isMyTurnToAct: false,
			waitingForOpponent: true,
		});
		const betButton = buttonMarkup(markup, 'bet');

		expect(betButton).toContain('disabled=""');
		expect(betButton).toContain('title="Waiting for the opponent."');
		expect(betButton).toContain('aria-label="Attack (Bet) 12 HP"');
	});

	it('locks fixed geometry and grayscale-without-opacity styling', () => {
		const css = readFileSync(new URL('../styles/poker-betting.css', import.meta.url), 'utf8');

		expect(css).toMatch(/\.poker-btn\s*\{[\s\S]*?inline-size:\s*117px;[\s\S]*?block-size:\s*99px;/);
		expect(css).toMatch(/\.poker-btn:disabled\s*\{[\s\S]*?opacity:\s*1;[\s\S]*?filter:\s*grayscale\(1\)/);
		expect(css).toMatch(/\.poker-action-divider\s*\{[\s\S]*?inline-size:\s*2px;/);
	});
});
