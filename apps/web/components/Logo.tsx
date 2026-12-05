/** Two overlapping rings: two records that agree. Original mark for this project. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id="rng-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--accent-2)" />
          <stop offset="1" stopColor="var(--accent)" />
        </linearGradient>
      </defs>
      <circle cx="12.5" cy="16" r="8" fill="none" stroke="url(#rng-logo)" strokeWidth="2.6" />
      <circle cx="19.5" cy="16" r="8" fill="none" stroke="var(--text-strong)" strokeOpacity="0.88" strokeWidth="2.6" />
      <path d="M16 9.6a8 8 0 0 1 0 12.8a8 8 0 0 1 0-12.8z" fill="url(#rng-logo)" />
    </svg>
  );
}
