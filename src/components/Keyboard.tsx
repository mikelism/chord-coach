/**
 * On-screen piano (SVG). Supports mouse, multi-touch and pen, sliding between
 * keys, and velocity from how far down the key it is pressed.
 */
import { memo, useCallback, useMemo, useRef } from 'react';
import { isBlackKey, midiPc } from '../theory/notes';

export type Fill = 'held' | 'correct' | 'wrong' | 'chord' | 'scale' | 'outside';
export type Outline = 'missing' | 'target';
export type Dot = 'chord' | 'scale' | 'root';

export interface KeyboardProps {
  low?: number;
  high?: number;
  active: readonly number[];
  fills?: Readonly<Record<number, Fill>>;
  outlines?: Readonly<Record<number, Outline>>;
  dots?: Readonly<Record<number, Dot>>;
  labels?: Readonly<Record<number, string>>;
  shortcuts?: Readonly<Record<number, string>>;
  onPress: (midi: number, velocity: number) => void;
  onRelease: (midi: number) => void;
  ariaLabel: string;
}

const WHITE_W = 24;
const WHITE_H = 132;
const BLACK_W = 14;
const BLACK_H = 82;

interface KeyGeom {
  midi: number;
  black: boolean;
  x: number;
  w: number;
  h: number;
}

const EMPTY_RECORD: Readonly<Record<number, never>> = {};

function layout(low: number, high: number): {
  whiteKeys: KeyGeom[];
  blackKeys: KeyGeom[];
  cBrackets: KeyGeom[];
  width: number;
} {
  const whiteKeys: KeyGeom[] = [];
  const blackKeys: KeyGeom[] = [];
  const cBrackets: KeyGeom[] = [];
  let whiteIndex = 0;
  for (let m = low; m <= high; m++) {
    if (isBlackKey(m)) {
      blackKeys.push({ midi: m, black: true, x: whiteIndex * WHITE_W - BLACK_W / 2, w: BLACK_W, h: BLACK_H });
    } else {
      const k: KeyGeom = { midi: m, black: false, x: whiteIndex * WHITE_W, w: WHITE_W, h: WHITE_H };
      whiteKeys.push(k);
      if (midiPc(m) === 0) cBrackets.push(k);
      whiteIndex++;
    }
  }
  return { whiteKeys, blackKeys, cBrackets, width: whiteIndex * WHITE_W };
}

interface PianoKeyProps {
  k: KeyGeom;
  fill?: Fill;
  outline?: Outline;
  dot?: Dot;
  shortcut?: string;
  label?: string;
}

const PianoKey = memo(function PianoKey({ k, fill, outline, dot, shortcut, label }: PianoKeyProps) {
  const cls = ['key', k.black ? 'key-black' : 'key-white', fill ? `fill-${fill}` : '', outline ? `outline-${outline}` : '']
    .filter(Boolean)
    .join(' ');
  const cx = k.x + k.w / 2;
  return (
    <g>
      <rect data-midi={k.midi} className={cls} x={k.x + 0.5} y={0} width={k.w - 1} height={k.h} rx={k.black ? 2.5 : 3.5} />
      {k.black && (
        <path d={`M${k.x + 2} 70V3Q${k.x + 2} 2 ${k.x + 3} 2h8`}
          fill="none" stroke="white" strokeOpacity=".16" strokeWidth=".7" pointerEvents="none" />
      )}
      {shortcut && (
        <text
          className={`shortcut ${k.black ? 'on-black' : ''} ${fill ? 'on-fill' : ''}`}
          x={cx}
          y={k.h - 8}
          textAnchor="middle"
          pointerEvents="none"
        >
          {shortcut}
        </text>
      )}
      {dot && <circle className={`dot dot-${dot}`} cx={cx} cy={k.h - (shortcut ? 24 : 12)} r={k.black ? 3.2 : 4} pointerEvents="none" />}
      {label && (
        <text
          className={`key-label ${k.black ? 'on-black' : ''} ${fill ? 'on-fill' : ''}`}
          x={cx}
          y={k.h - (shortcut ? (dot ? 34 : 25) : dot ? 24 : 10)}
          textAnchor="middle"
          pointerEvents="none"
        >
          {label}
        </text>
      )}
    </g>
  );
});

function KeyboardImpl({
  low = 36,
  high = 96,
  active,
  fills = EMPTY_RECORD,
  outlines = EMPTY_RECORD,
  dots = EMPTY_RECORD,
  labels = EMPTY_RECORD,
  shortcuts = EMPTY_RECORD,
  onPress,
  onRelease,
  ariaLabel,
}: KeyboardProps) {
  const { whiteKeys, blackKeys, cBrackets, width } = useMemo(() => layout(low, high), [low, high]);
  const pointers = useRef(new Map<number, number>());
  const svgRef = useRef<SVGSVGElement>(null);
  const activeSet = useMemo(() => new Set(active), [active]);

  const hit = useCallback((clientX: number, clientY: number): { midi: number; velocity: number } | null => {
    const el = document.elementFromPoint(clientX, clientY);
    const midiAttr = el instanceof Element ? el.getAttribute('data-midi') : null;
    if (!midiAttr) return null;
    const rect = el!.getBoundingClientRect();
    const depth = Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(1, rect.height)));
    return { midi: Number(midiAttr), velocity: Math.round(45 + depth * 80) };
  }, []);

  const handleDown = (e: React.PointerEvent) => {
    const h = hit(e.clientX, e.clientY);
    if (!h) return;
    e.preventDefault();
    svgRef.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, h.midi);
    onPress(h.midi, h.velocity);
  };

  const handleMove = (e: React.PointerEvent) => {
    const current = pointers.current.get(e.pointerId);
    if (current === undefined) return;
    const h = hit(e.clientX, e.clientY);
    if (!h || h.midi === current) return;
    onRelease(current);
    pointers.current.set(e.pointerId, h.midi);
    onPress(h.midi, h.velocity);
  };

  const handleUp = (e: React.PointerEvent) => {
    const current = pointers.current.get(e.pointerId);
    if (current === undefined) return;
    pointers.current.delete(e.pointerId);
    onRelease(current);
  };

  const renderKey = (k: KeyGeom) => (
    <PianoKey
      key={k.midi}
      k={k}
      fill={fills[k.midi] ?? (activeSet.has(k.midi) ? 'held' : undefined)}
      outline={outlines[k.midi]}
      dot={dots[k.midi]}
      shortcut={shortcuts[k.midi]}
      label={labels[k.midi]}
    />
  );

  return (
    <svg
      ref={svgRef}
      className="keyboard"
      viewBox={`0 -2 ${width} ${WHITE_H + 16}`}
      preserveAspectRatio="none"
      role="group"
      aria-label={ariaLabel}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <defs>
        <linearGradient id="ivory" x2="0" y2="1">
          <stop stopColor="#aaa79b" />
          <stop offset=".1" stopColor="#F6F1E5" />
          <stop offset=".94" stopColor="#EDE5D4" />
          <stop offset=".955" stopColor="#fff9ee" />
          <stop offset=".97" stopColor="#c8bfae" />
          <stop offset="1" stopColor="#b5ac99" />
        </linearGradient>
        <linearGradient id="ebony" x2="0" y2="1">
          <stop stopColor="#0C1211" />
          <stop offset=".06" stopColor="#1B2321" />
          <stop offset=".88" stopColor="#0C1211" />
          <stop offset=".9" stopColor="#38403e" />
          <stop offset=".94" stopColor="#1B2321" />
          <stop offset="1" stopColor="#080e0c" />
        </linearGradient>
      </defs>
      {whiteKeys.map(renderKey)}
      {blackKeys.map(renderKey)}
      {cBrackets.map((k) => (
        <text key={`c${k.midi}`} className="octave-label" x={k.x + 4} y={WHITE_H + 12} pointerEvents="none">
          C{Math.floor(k.midi / 12) - 1}
        </text>
      ))}
    </svg>
  );
}

export const Keyboard = memo(KeyboardImpl);
