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
  /** bracket under the keys covered by the computer keyboard */
  computerRange?: [number, number];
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

function layout(low: number, high: number): { keys: KeyGeom[]; width: number } {
  const keys: KeyGeom[] = [];
  let whiteIndex = 0;
  for (let m = low; m <= high; m++) {
    if (isBlackKey(m)) {
      keys.push({ midi: m, black: true, x: whiteIndex * WHITE_W - BLACK_W / 2, w: BLACK_W, h: BLACK_H });
    } else {
      keys.push({ midi: m, black: false, x: whiteIndex * WHITE_W, w: WHITE_W, h: WHITE_H });
      whiteIndex++;
    }
  }
  return { keys, width: whiteIndex * WHITE_W };
}

function KeyboardImpl({
  low = 36,
  high = 96,
  active,
  fills = {},
  outlines = {},
  dots = {},
  labels = {},
  computerRange,
  onPress,
  onRelease,
  ariaLabel,
}: KeyboardProps) {
  const { keys, width } = useMemo(() => layout(low, high), [low, high]);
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

  const renderKey = (k: KeyGeom) => {
    const fill = fills[k.midi] ?? (activeSet.has(k.midi) ? 'held' : undefined);
    const outline = outlines[k.midi];
    const dot = dots[k.midi];
    const label = labels[k.midi];
    const cls = ['key', k.black ? 'key-black' : 'key-white', fill ? `fill-${fill}` : '', outline ? `outline-${outline}` : '']
      .filter(Boolean)
      .join(' ');
    const cx = k.x + k.w / 2;
    return (
      <g key={k.midi}>
        <rect data-midi={k.midi} className={cls} x={k.x + 0.5} y={0} width={k.w - 1} height={k.h} rx={k.black ? 2.5 : 3.5} />
        {dot && <circle className={`dot dot-${dot}`} cx={cx} cy={k.h - (k.black ? 12 : 16)} r={k.black ? 3.2 : 4} pointerEvents="none" />}
        {label && (
          <text
            className={`key-label ${k.black ? 'on-black' : ''} ${fill ? 'on-fill' : ''}`}
            x={cx}
            y={k.h - (k.black ? 24 : dot ? 28 : 10)}
            textAnchor="middle"
            pointerEvents="none"
          >
            {label}
          </text>
        )}
      </g>
    );
  };

  const cBrackets = keys.filter((k) => midiPc(k.midi) === 0);
  const rangeGeom = computerRange
    ? keys.filter((k) => !k.black && k.midi >= computerRange[0] && k.midi <= computerRange[1])
    : [];

  return (
    <svg
      ref={svgRef}
      className="keyboard"
      viewBox={`0 -2 ${width} ${WHITE_H + 16}`}
      preserveAspectRatio="xMidYMin meet"
      role="group"
      aria-label={ariaLabel}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      {keys.filter((k) => !k.black).map(renderKey)}
      {keys.filter((k) => k.black).map(renderKey)}
      {cBrackets.map((k) => (
        <text key={`c${k.midi}`} className="octave-label" x={k.x + 4} y={WHITE_H + 12} pointerEvents="none">
          C{Math.floor(k.midi / 12) - 1}
        </text>
      ))}
      {rangeGeom.length > 0 && (
        <rect
          className="computer-range"
          x={rangeGeom[0].x + 2}
          y={WHITE_H + 2}
          width={rangeGeom[rangeGeom.length - 1].x + WHITE_W - rangeGeom[0].x - 4}
          height={3}
          rx={1.5}
          pointerEvents="none"
        />
      )}
    </svg>
  );
}

export const Keyboard = memo(KeyboardImpl);
