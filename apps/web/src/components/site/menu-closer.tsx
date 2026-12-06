'use client';

import { useEffect, useRef } from 'react';

/** The phone menu (a <details> just before this) closes on a tap outside it or on Escape. Renders nothing. */
export function MenuCloser() {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const menu = marker.current?.previousElementSibling;
    if (!(menu instanceof HTMLDetailsElement)) return;
    const onClick = (e: MouseEvent) => {
      if (menu.open && e.target instanceof Node && !menu.contains(e.target))
        menu.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menu.open) {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  return <span ref={marker} hidden />;
}
