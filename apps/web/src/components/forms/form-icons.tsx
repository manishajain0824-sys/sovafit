import type { FormQuestionType } from '@caltracker/shared';

// Icons from the approved boards (QN1–QN8, qn.js `QI`). Decorative: every one is aria-hidden next to a text label.

function Svg({ size = 18, children, width = 2, fill = 'none' }: { size?: number; children: React.ReactNode; width?: number; fill?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** A clipboard with two ticks: Home's pinned forms (2026-12-02, option B; mockup home-card-backgrounds). */
export const ClipboardTicksIcon = ({ size = 24 }: { size?: number }) => (
  <Svg size={size} width={1.9}>
    <rect x="4.5" y="4" width="15" height="17.5" rx="2.5" />
    <path d="M9 4V3.3A1.3 1.3 0 0 1 10.3 2h3.4A1.3 1.3 0 0 1 15 3.3V4" />
    <path d="M8 10.5l2 2 4.5-4.5M8 16.5l2 2 4.5-4.5" />
  </Svg>
);

export const FormIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}>
    <rect x="5" y="3.5" width="14" height="17.5" rx="2" />
    <path d="M8.5 8.5h7M8.5 12.5h7M8.5 16.5h4" />
  </Svg>
);

export const DragIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
    {[6, 12, 18].flatMap((y) => [9, 15].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.7" />))}
  </svg>
);

export const CopyIcon = ({ size = 17 }: { size?: number }) => (
  <Svg size={size}>
    <rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2" />
    <path d="M15.5 8.5V5.5a1.5 1.5 0 0 0-1.5-1.5H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5h3" />
  </Svg>
);

export const FlagIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} width={2.4}>
    <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
  </Svg>
);

export const EyeIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);

export const PencilIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}>
    <path d="M4 20h4L19 9l-4-4L4 16z" />
  </Svg>
);

export const LockIcon = ({ size = 12 }: { size?: number }) => (
  <Svg size={size} width={2.4}>
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
  </Svg>
);

export const SubIcon = ({ size = 12 }: { size?: number }) => (
  <Svg size={size} width={2.2}>
    <path d="M6 4v8a3 3 0 0 0 3 3h10M15 11l4 4-4 4" />
  </Svg>
);

export const BellIcon = ({ size = 15 }: { size?: number }) => (
  <Svg size={size}>
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </Svg>
);

export const LinkIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </Svg>
);

export const SendIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size} width={2.2}>
    <path d="M21 3 10 14M21 3l-7 18-4-7-7-4z" />
  </Svg>
);

export const CheckIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size} width={2.6}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);

/** Questionnaire fill-in drawing (1798034734-41ec): ‹ Forms and Back, Next →, and the "…" menu button. */
export const ChevronLeftIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size} width={2.6}>
    <path d="M15 5l-7 7 7 7" />
  </Svg>
);
export const ArrowRightIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size} width={2.6}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>
);
export const DotsIcon = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
    <circle cx="5" cy="12" r="2" />
    <circle cx="12" cy="12" r="2" />
    <circle cx="19" cy="12" r="2" />
  </svg>
);

export function TypeIcon({ type, size = 13 }: { type: FormQuestionType; size?: number }) {
  switch (type) {
    case 'single':
      return (
        <Svg size={size}>
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="3.5" fill="currentColor" />
        </Svg>
      );
    case 'multi':
      return (
        <Svg size={size}>
          <rect x="4" y="4" width="16" height="16" rx="3.5" />
          <path d="M8 12.5l3 3 5-6" />
        </Svg>
      );
    case 'yesno':
      return (
        <Svg size={size}>
          <rect x="2.5" y="7" width="19" height="10" rx="5" />
          <circle cx="16.5" cy="12" r="3" />
        </Svg>
      );
    case 'rating':
      return (
        <Svg size={size} width={2.4}>
          <path d="M4 19V15M9 19V11M14 19V8M19 19V4" />
        </Svg>
      );
    case 'slider':
      return (
        <Svg size={size} width={2.2}>
          <path d="M3 12h18" />
          <circle cx="14" cy="12" r="3.2" fill="#fff" />
        </Svg>
      );
    case 'text':
      return (
        <Svg size={size} width={2.2}>
          <path d="M5 7V5h14v2M12 5v14M9 19h6" />
        </Svg>
      );
    case 'number':
      return (
        <Svg size={size}>
          <path d="M9 4 7 20M17 4l-2 16M4 9h16M3.5 15h16" />
        </Svg>
      );
  }
}
