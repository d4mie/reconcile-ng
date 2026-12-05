/**
 * Decorative illustration: three sources stream into one reconciliation core,
 * which splits matched records from exceptions. Pure SVG + CSS, no data.
 */
export function HeroFlow() {
  return (
    <div className="hero-flow" aria-hidden="true">
      <svg viewBox="0 0 520 420" className="flow-svg">
        <defs>
          <linearGradient id="flow-accent" x1="0" x2="1">
            <stop offset="0" stopColor="var(--accent-2)" stopOpacity="0.15" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0.9" />
          </linearGradient>
          <radialGradient id="flow-core" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="var(--accent)" stopOpacity="0.45" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g className="flow-grid">
          {Array.from({ length: 9 }, (_, i) => (
            <line key={`v${i}`} x1={20 + i * 60} y1="10" x2={20 + i * 60} y2="410" />
          ))}
          {Array.from({ length: 7 }, (_, i) => (
            <line key={`h${i}`} x1="10" y1={30 + i * 60} x2="510" y2={30 + i * 60} />
          ))}
        </g>

        {/* lanes in */}
        <path id="lane-a" className="lane" d="M168 92 C 210 92, 220 210, 280 210" />
        <path id="lane-b" className="lane" d="M168 210 L 280 210" />
        <path id="lane-c" className="lane" d="M168 328 C 210 328, 220 210, 280 210" />
        <path className="packet p1" d="M168 92 C 210 92, 220 210, 280 210" />
        <path className="packet p2" d="M168 210 L 280 210" />
        <path className="packet p3" d="M168 328 C 210 328, 220 210, 280 210" />

        {/* lanes out */}
        <path className="lane out" d="M330 210 C 380 210, 390 140, 440 140" />
        <path className="lane out warn" d="M330 210 C 380 210, 390 285, 440 285" />
        <path className="packet out p4" d="M330 210 C 380 210, 390 140, 440 140" />
        <path className="packet out warn p5" d="M330 210 C 380 210, 390 285, 440 285" />

        <circle cx="305" cy="210" r="70" fill="url(#flow-core)" className="core-glow" />
        <circle cx="305" cy="210" r="27" className="core-ring" />
        <path d="M294 210 l7 7 l14 -15" className="core-check" />
      </svg>

      <div className="flow-node n-processor">
        <span className="flow-dot" />
        <b>Processor</b>
        <i>settlement batches</i>
      </div>
      <div className="flow-node n-bank">
        <span className="flow-dot" />
        <b>Bank</b>
        <i>NIP credits</i>
      </div>
      <div className="flow-node n-ledger">
        <span className="flow-dot" />
        <b>Ledger</b>
        <i>Dr clearing · Cr revenue</i>
      </div>
      <div className="flow-out o-match">
        <span className="pill pill-pos">matched</span>
      </div>
      <div className="flow-out o-ex">
        <span className="pill pill-warn">exceptions</span>
      </div>
    </div>
  );
}
