// One label photo, read on the phone. The camera's temporary copy is deleted as soon as it has been read, also when
// reading fails. The photo and its text are never uploaded, kept or logged.
import { File } from 'expo-file-system';
import type { LabelPass } from '@caltracker/shared';
import { labelReader } from './label-reader-native';

/** The languages each tested country's labels were read with (the accuracy test's own settings); English elsewhere. */
const LANGUAGES: Record<string, readonly string[]> = { IN: ['en-US', 'hi-IN'], BR: ['pt-BR', 'en-US'], TR: ['tr-TR', 'en-US'] };
export const labelLanguages = (region: string | null): string[] => [...(LANGUAGES[region ?? ''] ?? ['en-US'])];

function deleteFile(uri: string): void {
  const f = new File(uri);
  if (f.exists) f.delete();
}

type Deps = { read: (uri: string, languages: readonly string[]) => Promise<LabelPass[]>; drop: (uri: string) => void };

/** Every reading of the photo at `uri` (for readLabel). Throws a LabelReaderProblem code when it could not be read. */
export async function readLabelPhoto(uri: string, region: string | null, deps: Deps = { read: (u, l) => labelReader.read(u, l), drop: deleteFile }): Promise<LabelPass[]> {
  try {
    return await deps.read(uri, labelLanguages(region));
  } finally {
    try {
      deps.drop(uri);
    } catch {
      // Already gone, or the system's to clear: the camera writes to the cache folder, which iOS empties by itself.
    }
  }
}
