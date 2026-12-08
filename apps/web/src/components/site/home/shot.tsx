import s from './home.module.css';

const DIR = '/site/home';

type Size = { w: number; h: number };

/**
 * A real Sovafit screen in Light and Dark. Both are in the page and the stylesheet shows the one that matches the
 * theme; a hidden lazy picture is never downloaded. `phone`: a tighter crop for screens up to 640 px wide, where the
 * full capture's text would be too small to read.
 */
export function Screen({
  name,
  size,
  phone,
  alt,
  eager = false,
  themed = true,
  className,
}: {
  /** File name without "-dark" / "-phone" / ".webp". */
  name: string;
  size: Size;
  phone?: Size;
  alt: string;
  eager?: boolean;
  /** False for captures that exist in Light only. */
  themed?: boolean;
  className?: string | undefined;
}) {
  const one = (suffix: '' | '-dark', cls: string | undefined, load: 'eager' | 'lazy', priority: boolean) => (
    <picture className={cls}>
      {phone && (
        <source
          media="(max-width:640px)"
          srcSet={`${DIR}/${name}-phone${suffix}.webp`}
          width={phone.w}
          height={phone.h}
        />
      )}
      <img
        src={`${DIR}/${name}${suffix}.webp`}
        width={size.w}
        height={size.h}
        alt={alt}
        loading={load}
        decoding="async"
        fetchPriority={priority ? 'high' : undefined}
      />
    </picture>
  );
  return (
    <div className={className}>
      {themed ? (
        <>
          {one('', s.lt, eager ? 'eager' : 'lazy', eager)}
          {one('-dark', s.dk, 'lazy', false)}
        </>
      ) : (
        one('', undefined, eager ? 'eager' : 'lazy', eager)
      )}
    </div>
  );
}

/** A photo (public/site/home, credits in CREDITS.md). */
export function Photo({
  name,
  size,
  alt,
  eager = false,
  className,
}: {
  name: string;
  size: Size;
  alt: string;
  eager?: boolean;
  className?: string | undefined;
}) {
  return (
    <div className={`${s.photo} ${className ?? ''}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- static WebP already sized; next/image adds a Worker round trip */}
      <img
        src={`${DIR}/${name}.webp`}
        width={size.w}
        height={size.h}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={eager ? 'high' : undefined}
      />
    </div>
  );
}
