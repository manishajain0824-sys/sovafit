import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/ui', () => ({ Button: 'Button' }));

const { SaveImageButton } = await import('./save-image-button');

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
