import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/ui', () => ({ Button: 'Button' }));
vi.mock('react-native', () => ({ ActivityIndicator: 'ActivityIndicator', StyleSheet: { create: (x: unknown) => x }, Text: 'Text', View: 'View' }));

const { SaveImageButton, SaveImageLabel } = await import('./save-image-button');

type El = { type: unknown; props: { title?: string; busy?: boolean; testID?: string; onPress?: () => void } };

describe('SaveImageButton', () => {
  it('says Save image when idle and saves on tap', () => {
    const onSave = vi.fn();
    const el = SaveImageButton({ saving: false, onSave, testID: 'x' }) as unknown as El;
    expect(el.props.title).toBe('Save image');
    expect(el.props.busy).toBe(false);
    el.props.onPress?.();
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('says Saving… with the busy spinner until the save has finished', () => {
    const el = SaveImageButton({ saving: true, onSave: () => undefined, testID: 'x' }) as unknown as El;
    expect(el.props.title).toBe('Saving…');
    expect(el.props.busy).toBe(true);
  });

  it('ignores extra taps while saving', () => {
    const onSave = vi.fn();
    const el = SaveImageButton({ saving: true, onSave, testID: 'x' }) as unknown as El;
    el.props.onPress?.();
    el.props.onPress?.();
    expect(onSave).not.toHaveBeenCalled();
  });
});

// The sticker reveal has its own Save image button (its own size and colours): only the words and the spinner are shared.
describe('SaveImageLabel (the reveal card)', () => {
  type Node = { type: unknown; props: { children?: unknown; color?: unknown; size?: unknown; style?: unknown; testID?: string } };
  const WORDS = { fontSize: 15 };
  const kids = (n: Node) => (Array.isArray(n.props.children) ? (n.props.children as Node[]) : [n.props.children as Node]);

  it('says Save image in the button\'s own text style when idle, with no spinner', () => {
    const el = SaveImageLabel({ saving: false, style: WORDS, color: 'ink', testID: 'r' }) as unknown as Node;
    expect(el.type).toBe('Text');
    expect(el.props.style).toBe(WORDS);
    expect(el.props.children).toBe('Save image');
  });

  it('says Saving… beside a small spinner in the same colour while saving', () => {
    const el = SaveImageLabel({ saving: true, style: WORDS, color: 'ink', testID: 'r' }) as unknown as Node;
    const [spinner, words] = kids(el);
    expect(spinner?.type).toBe('ActivityIndicator');
    expect(spinner?.props).toMatchObject({ size: 'small', color: 'ink', testID: 'r-busy' });
    expect(words?.type).toBe('Text');
    expect(words?.props.style).toBe(WORDS);
    expect(words?.props.children).toBe('Saving…');
  });
});
