import { Platform } from 'react-native';

/**
 * Words that take room but are never seen. Android paints a nested 'transparent' (colour 0) as if no colour were given,
 * so the words showed (chat times printed twice); alpha 1 of 255 is the faintest colour it does apply.
 */
export const unseenInk = Platform.OS === 'android' ? '#00000001' : 'transparent';
