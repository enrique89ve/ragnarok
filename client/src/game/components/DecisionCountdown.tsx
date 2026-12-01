import './DecisionCountdown.css';

interface DecisionCountdownProps {
	readonly secondsRemaining: number;
	readonly className?: string;
}

export function DecisionCountdown({ secondsRemaining, className = '' }: DecisionCountdownProps) {
	return (
		<div
			className={`decision-countdown ${className}`.trim()}
			role="timer"
			aria-label={`${secondsRemaining} seconds remaining`}
		>
			<span>{secondsRemaining}</span>
			<small>SEC</small>
		</div>
	);
}
