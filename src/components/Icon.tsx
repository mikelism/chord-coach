const paths = {
  voicings: 'M4 7h4v13H4z M10 3h4v17h-4z M16 9h4v11h-4z',
  circle: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M12 2v6 M12 16v6 M2 12h6 M16 12h6',
  progressions: 'M3 16h4v4H3z M10 10h4v4h-4z M17 4h4v4h-4z',
  borrowed: 'M14 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0 M22 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0',
  solo: 'M3 11v2 M7 6v12 M12 2v20 M17 8v8 M21 10v4',
  computer: 'M2 5h20v14H2z M6 9h.1 M10 9h.1 M14 9h.1 M18 9h.1 M6 12h.1 M10 12h.1 M14 12h.1 M18 12h.1 M8 15h8',
  midi: 'M2 4h20v16H2z M7 4v16 M12 4v16 M17 4v16 M6 5v7h2V5 M16 5v7h2V5',
  stop: 'M5 5h14v14H5z',
  volume: 'M3 9h4l5-4v14l-5-4H3z M16 9a5 5 0 0 1 0 6 M19 6a9 9 0 0 1 0 12',
  reset: 'M4 10a8 8 0 1 1 1 7 M4 4v6h6',
  stats: 'M4 20v-6 M10 20V4 M16 20V8 M22 20v-9',
  play: 'M6 4l13 8-13 8z',
  skip: 'M4 5l11 7-11 7z M19 5v14',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4 M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M17 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} fill={name === 'play' || name === 'stop' ? 'currentColor' : 'none'} />
    </svg>
  );
}
