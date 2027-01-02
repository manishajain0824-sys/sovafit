import { stickerSrc } from '@/lib/sticker-src';

/** A sticker's small art, or its emoji placeholder while the art isn't made yet (see stickerSrc). */
export function StickerImg({ stickerKey, size, alt, className }: { stickerKey: string; size: number; alt: string; className?: string | undefined }) {
  const s = stickerSrc(stickerKey);
  if ('src' in s) {
    // eslint-disable-next-line @next/next/no-img-element -- small static WebP from /public, like the exercise images
    return <img src={s.src} alt={alt} width={size} height={size} loading="lazy" decoding="async" className={className} />;
  }
  return (
    <span
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
      className={className}
      style={{ display: 'inline-grid', placeItems: 'center', width: size, height: size, fontSize: size * 0.55, lineHeight: 1 }}
    >
      {s.emoji}
    </span>
  );
}
