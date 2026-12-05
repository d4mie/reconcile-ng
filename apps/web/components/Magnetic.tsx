'use client';

import type { ButtonHTMLAttributes, PointerEvent } from 'react';

/**
 * A button that leans a few pixels toward the pointer. Only on fine pointers
 * and only when motion is allowed; keyboard and touch get a normal button.
 */
export function MagneticButton({ className = '', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  function move(e: PointerEvent<HTMLButtonElement>) {
    if (e.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width - 0.5) * 2;
    const y = ((e.clientY - r.top) / r.height - 0.5) * 2;
    e.currentTarget.style.setProperty('--mx', `${(x * 5).toFixed(1)}px`);
    e.currentTarget.style.setProperty('--my', `${(y * 4).toFixed(1)}px`);
  }
  function leave(e: PointerEvent<HTMLButtonElement>) {
    e.currentTarget.style.setProperty('--mx', '0px');
    e.currentTarget.style.setProperty('--my', '0px');
  }
  return (
    <button {...rest} className={`magnetic ${className}`} onPointerMove={move} onPointerLeave={leave}>
      {children}
    </button>
  );
}
