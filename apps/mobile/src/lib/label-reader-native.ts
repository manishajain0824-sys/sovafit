// The nutrition label reader's native side: modules/label-reader (Apple Vision, on the phone). Safe anywhere: in
// tests, on Android (no reader yet) or on a build without the module, `available` is false and nothing is read.
// The photo is only read where it is: this file never copies, keeps, logs or uploads it.
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import type { LabelPass } from '@caltracker/shared';
import { labelPassesFromJson } from './label-reading';

type LabelReaderNative = {
  languages(asked: string[]): string[];
  read(uri: string, languages: string[]): Promise<string>;
};

const native: LabelReaderNative | null = Platform.OS === 'ios' ? requireOptionalNativeModule<LabelReaderNative>('LabelReader') : null;

/** Why a photo was not read. The message is a code, never shown as it is and never the photo's text. */
export type LabelReaderProblem = 'label_reader_missing' | 'label_not_a_file' | 'label_language_unknown' | 'label_read_failed';
const problem = (code: LabelReaderProblem): Error => new Error(code);

function languages(asked: readonly string[]): string[] {
  try {
    return native?.languages([...asked]) ?? [];
  } catch {
    return [];
  }
}

export const labelReader = {
  /** This build has the reader. */
  available: native !== null,
  /** The languages this phone can read, of the ones asked for (older phones know fewer). */
  languages,
  /**
   * Reads a label photo: every reading ("pass") of it, ready for parseLabel. `uri` must be a file inside the app
   * (the camera's temporary copy), which the caller deletes afterwards.
   */
  async read(uri: string, asked: readonly string[]): Promise<LabelPass[]> {
    if (!native) throw problem('label_reader_missing');
    if (!uri.startsWith('file://')) throw problem('label_not_a_file');
    const known = languages(asked);
    if (known.length === 0) throw problem('label_language_unknown');
    let raw: string;
    try {
      raw = await native.read(uri, known);
    } catch {
      throw problem('label_read_failed');
    }
    return labelPassesFromJson(raw);
  },
};
