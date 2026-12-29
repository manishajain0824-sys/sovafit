import { Icon } from '@/components/workout-builder/icons';

// Line icons for the message actions (pictures desk/coach-1..3). Drawn in currentColor, decorative: every button has
// its own name. Trash, ··· and × come from the workout builder's set; the others are drawn the same way.

function Line({ size, children }: { size: number; children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

export const CopyIcon = ({ size = 18 }: { size?: number }) => (
  <Line size={size}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 0 1 2-2h8" />
  </Line>
);
export const PencilIcon = ({ size = 18 }: { size?: number }) => (
  <Line size={size}>
    <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z" />
    <path d="M14.5 6.5l3 3" />
  </Line>
);
export const SmileIcon = ({ size = 18 }: { size?: number }) => (
  <Line size={size}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M8.5 14a4 4 0 0 0 7 0" />
    <path d="M9 9.5h.01M15 9.5h.01" />
  </Line>
);
export const TrashIcon = ({ size = 18 }: { size?: number }) => <Icon name="trash" size={size} />;
export const DotsIcon = ({ size = 18 }: { size?: number }) => <Icon name="dots" size={size} />;
export const CloseIcon = ({ size = 18 }: { size?: number }) => <Icon name="close" size={size} />;
