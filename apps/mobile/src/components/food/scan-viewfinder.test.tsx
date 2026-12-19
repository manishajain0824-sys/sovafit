import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags here.
const absoluteFill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill }, ActivityIndicator: 'ActivityIndicator', Text: 'Text', View: 'View' }));
vi.mock('expo-camera', () => ({ CameraView: 'CameraView' }));
vi.mock('@/components/food/food-type', () => ({ font: () => ({}) }));
vi.mock('@/lib/barcode-scan', () => ({ BARCODE_TYPES: ['ean13'] }));
vi.mock('@/theme/theme', () => ({ viewfinder: { fill: '#000', ink: '#fff', scrim: 'rgba(0,0,0,0.55)' } }));

const { ScanViewfinder } = await import('./scan-viewfinder');

type El = { type: unknown; props: { testID?: string; style?: Record<string, unknown>; onBarcodeScanned?: unknown; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const render = (looking: boolean) => walk(ScanViewfinder({ torch: false, looking, onScanned: () => undefined }));

describe('ScanViewfinder', () => {
  it('the camera picture fills the whole box, whatever the box does with its other children', () => {
    const [box, ...rest] = render(false);
    const camera = rest.find((e) => e.props.testID === 'scan-camera')!;
    expect(camera.type).toBe('CameraView');
    // A centring box (alignItems: center) gives a flex-only child no width: the phone then showed a black box.
    expect(box!.props.style).toMatchObject({ alignItems: 'center' });
    expect(camera.props.style).toMatchObject(absoluteFill);
    expect(camera.props.style).not.toHaveProperty('width', 0);
  });

  it('draws the frame on top of the camera, and the "Looking it up" scrim while a lookup runs (scanning paused)', () => {
    const idle = render(false);
    const camIdx = idle.findIndex((e) => e.props.testID === 'scan-camera');
    expect(idle.findIndex((e) => e.props.style?.borderWidth === 3)).toBeGreaterThan(camIdx);
    expect(idle[camIdx]!.props.onBarcodeScanned).toBeTypeOf('function');
    const busy = render(true);
    expect(busy.some((e) => e.type === 'ActivityIndicator')).toBe(true);
    expect(busy.find((e) => e.props.testID === 'scan-camera')!.props.onBarcodeScanned).toBeUndefined();
  });
});
