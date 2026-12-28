import { Platform, type TextStyle } from 'react-native';
import { fontFamilyFor } from './fonts';

/**
 * Italic text. The bundled fonts have no italic and iOS then draws them upright, so iOS uses its system font, which
 * does have weights and an italic; Android slants the bundled one.
 */
export function italicFont(weight: 500 | 800): TextStyle {
  return Platform.OS === 'ios' ? { fontFamily: 'system-ui', fontWeight: `${weight}`, fontStyle: 'italic' } : { fontFamily: fontFamilyFor('sans', weight), fontStyle: 'italic' };
}

/** The slanted serif I on the Italic button. */
export const italicLetter: TextStyle = { fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif', fontWeight: '700', fontStyle: 'italic' };
