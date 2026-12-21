import type { Groove } from '../audio/groove';

export function GrooveMotif({ groove }: { groove: Groove }) {
  return (
    <svg className="groove-motif" viewBox="0 0 80 28" fill="currentColor" aria-hidden="true">
      {groove === 'jazzHop' && [0, 1, 2, 3].map((beat) => (
        <g key={beat} transform={`translate(${beat * 20 + 3} 0)`}>
          <circle cy="5" r="2" />
          <circle cx="7" cy="5" r="1.25" opacity=".35" />
          <circle cx="13" cy="5" r={beat % 2 ? 2 : 1.25} />
          <circle cy="14" r={beat % 2 ? 3 : 1.25} />
          <circle cx="7" cy="14" r="1.25" opacity=".35" />
          <circle cx="13" cy="14" r="1.25" opacity=".6" />
          <circle cy="23" r={beat % 2 ? 1.25 : 3} />
          <circle cx="7" cy="23" r="1.25" opacity=".35" />
          <circle cx="13" cy="23" r={beat === 1 ? 2.5 : 1.25} />
        </g>
      ))}
      {groove === 'disco' && Array.from({ length: 16 }, (_, i) => (
        <rect key={i} x={i * 5 + 1} y={i % 4 === 0 ? 2 : i % 2 ? 20 : 12}
          width="3" height={i % 4 === 0 ? 24 : i % 2 ? 6 : 14} rx="1" />
      ))}
      {groove === 'dreamPop' && (
        <g fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M1 14Q11 -9 21 14T41 14T61 14T79 14" />
          <path d="M1 15Q11 30 21 15T41 15T61 15T79 15" opacity=".55" />
          <path d="M1 14H79" strokeDasharray="1 4" />
        </g>
      )}
    </svg>
  );
}
