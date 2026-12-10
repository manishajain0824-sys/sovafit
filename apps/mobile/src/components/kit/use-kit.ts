import { useTheme } from '@/theme/use-theme';
import { kitColors, onFeature } from './kit-style';

/** What every kit component needs: the scheme, the shared look's colours, spacing and type roles. */
export function useKit() {
  const { scheme, space, device, text } = useTheme();
  return { scheme, space, device, text, colors: kitColors(scheme), feature: onFeature(scheme), pad: device === 'tablet' ? space[6] : space[4] };
}
