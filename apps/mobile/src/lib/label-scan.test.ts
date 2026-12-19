import { beforeEach, describe, expect, it, vi } from 'vitest';

const picker = vi.hoisted(() => ({ requestCameraPermissionsAsync: vi.fn(), launchCameraAsync: vi.fn(), launchImageLibraryAsync: vi.fn() }));
const ocr = vi.hoisted(() => ({ isSupported: true, extractTextFromImage: vi.fn() }));
const deleted = vi.hoisted(() => [] as string[]);
const render = vi.hoisted(() => vi.fn());

vi.mock('expo-image-picker', () => picker);
vi.mock('expo-text-extractor', () => ocr);
vi.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('expo-file-system', () => ({
  File: class {
    constructor(private uri: string) {}
    delete() {
      deleted.push(this.uri);
    }
  },
}));
vi.mock('./compress-photo', () => ({ PhotoError: class PhotoError extends Error {}, render }));

const { scanLabel } = await import('./label-scan');
const { PhotoError } = await import('./compress-photo');

const photo = { canceled: false, assets: [{ uri: 'file:///cache/picked.jpg', width: 3000, height: 4000 }] };

beforeEach(() => {
  vi.clearAllMocks();
  deleted.length = 0;
  ocr.isSupported = true;
  picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true });
  picker.launchCameraAsync.mockResolvedValue(photo);
  picker.launchImageLibraryAsync.mockResolvedValue(photo);
  render.mockResolvedValue({ uri: 'file:///cache/upright.jpg' });
  ocr.extractTextFromImage.mockResolvedValue(['Per 100g', 'Energy 375kcal', 'Protein 9.8g']);
});

describe('scanLabel', () => {
  it('reads an upright copy on the phone and deletes both copies', async () => {
    const r = await scanLabel('camera');
    expect(r?.values).toEqual({ kcal: 375, protein: 9.8 });
    expect(ocr.extractTextFromImage).toHaveBeenCalledWith('file:///cache/upright.jpg');
    expect(deleted.sort()).toEqual(['file:///cache/picked.jpg', 'file:///cache/upright.jpg']);
  });

  it('asks for the camera and explains a refusal, without opening it', async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: false });
    await expect(scanLabel('camera')).rejects.toThrow('Allow camera access for Sovafit in Settings to scan a label.');
    expect(picker.launchCameraAsync).not.toHaveBeenCalled();
  });

  it('returns null when the person cancels', async () => {
    picker.launchImageLibraryAsync.mockResolvedValue({ canceled: true, assets: null });
    expect(await scanLabel('library')).toBeNull();
    expect(ocr.extractTextFromImage).not.toHaveBeenCalled();
  });

  it('deletes the copies when reading fails, and says so plainly', async () => {
    ocr.extractTextFromImage.mockRejectedValue(new Error('vision'));
    await expect(scanLabel('library')).rejects.toBeInstanceOf(PhotoError);
    expect(deleted.sort()).toEqual(['file:///cache/picked.jpg', 'file:///cache/upright.jpg']);
  });

  it('says when the phone cannot read text', async () => {
    ocr.isSupported = false;
    await expect(scanLabel('camera')).rejects.toThrow("This phone can't read labels. Type the numbers instead.");
  });
});
