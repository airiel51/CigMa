import type { QuitStage } from '../db';

interface Props {
  stage: QuitStage;
  className?: string;
}

/**
 * Handcrafted botanical stage emblem that grows subtly from a twin-leaf seedling to a full eucalyptus branch.
 */
export function BotanicalMark({ stage, className = 'w-12 h-12' }: Props) {
  const level =
    stage === 'prepare'
      ? 1
      : stage === 'quit_day'
        ? 2
        : stage === 'first_week'
          ? 3
          : stage === 'first_month'
            ? 4
            : 5;

  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      {/* Ground vessel arc */}
      <path
        d="M16 52 C24 55, 40 55, 48 52"
        stroke="var(--accent-text)"
        strokeOpacity="0.45"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Main stem — taller with each stage */}
      <path
        d={
          level === 1
            ? 'M32 52 C32 45, 32 39, 32 34'
            : level === 2
              ? 'M32 52 C32 42, 31 33, 33 25'
              : 'M32 52 C31 40, 33 26, 36 14'
        }
        stroke="var(--accent-text)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {/* Left base leaf (always visible) */}
      <path
        d="M32 42 C21 40, 17 31, 25 28 C31 27, 33 35, 32 42 Z"
        fill="var(--accent-text)"
        fillOpacity="0.24"
        stroke="var(--accent-text)"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      {/* Right seedling leaf (always visible so stage 1 clearly reads as a sprout) */}
      <path
        d="M32 40 C42 38, 46 30, 39 27 C33 26, 31 34, 32 40 Z"
        fill="var(--accent-text)"
        fillOpacity="0.18"
        stroke="var(--accent-text)"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      {level >= 2 && (
        <path
          d="M33 30 C23 27, 21 19, 28 17 C33 16, 34 24, 33 30 Z"
          fill="var(--accent-text)"
          fillOpacity="0.26"
          stroke="var(--accent-text)"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      )}
      {level >= 3 && (
        <path
          d="M34 25 C44 22, 47 15, 40 13 C35 12, 33 19, 34 25 Z"
          fill="var(--accent-text)"
          fillOpacity="0.22"
          stroke="var(--accent-text)"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      )}
      {level >= 4 && (
        <path
          d="M36 16 C31 11, 35 6, 40 8 C43 10, 40 15, 36 16 Z"
          fill="var(--accent-text)"
          fillOpacity="0.3"
          stroke="var(--accent-text)"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
      )}
      {level >= 5 && (
        <circle cx="47" cy="24" r="3.8" fill="var(--clay)" fillOpacity="0.9" />
      )}
    </svg>
  );
}
