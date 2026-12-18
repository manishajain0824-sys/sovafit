import { formatRelativeInstantDay } from '../dates/format';
import { parseYoutubeUrl } from '../exercises/youtube';

/** "Today", "Yesterday", "Mon 2 Nov", or "Wed 31 Dec 2025" for an earlier year, as days go in `timeZone`. */
export function dayLabel(iso: string, nowIso: string, timeZone: string): string {
  return formatRelativeInstantDay(iso, nowIso, timeZone);
}

/** Distinct YouTube video ids linked in a message, in order of appearance. */
export function messageYoutubeIds(body: string): string[] {
  const ids: string[] = [];
  for (const token of body.split(/\s+/)) {
    let from = 0;
    let to = token.length;
    while (from < to && '(<['.includes(token.charAt(from))) from++;
    while (to > from && ')>].,;!?'.includes(token.charAt(to - 1))) to--;
    const cleaned = token.slice(from, to);
    const id = parseYoutubeUrl(cleaned)?.videoId;
    if (id !== undefined && !ids.includes(id)) ids.push(id);
  }
  return ids;
}
