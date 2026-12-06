/**
 * Text a test prints about a live site (the staging smoke's diagnostics) with codes, tokens, keys and query strings taken
 * out: CI logs are public. Over-redacting is fine; leaking is not.
 */
export const redact = (text: string) =>
  text
    // Query strings and fragments of any URL or path in the text (they can carry codes and tokens).
    .replace(/((?:https?:\/\/|\/)[^\s?#"'`<>]*)[?#][^\s"'`<>]*/g, '$1?<query>')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>')
    .replace(/\b(sb_[a-z]+_)[\w-]+/gi, '$1<key>')
    // Supabase refresh tokens are opaque (not JWTs): any value named like one, and long mixed letter-digit runs (GoTrue's are
    // 12–22 characters).
    .replace(/(refresh[_-]?token["']?\s*[:=]\s*["']?)[^\s"'&,}]+/gi, '$1<token>')
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{12,}\b/g, '<token>')
    .replace(/\b\d{6}\b/g, '<digits>')
    .slice(0, 300);

/** A URL without its query or fragment (they can carry tokens). */
export const bare = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return '<bad url>';
  }
};

