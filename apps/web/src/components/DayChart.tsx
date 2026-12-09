import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';

// Line chart of a daily report (TZ-06 §11): x = day, one y axis, 2 px lines, end labels, crosshair + tooltip.
// Series colours are fixed slots (.series-1 … in styles.css), validated for both themes; text stays in text colours.

export interface Series {
  readonly name: string;
  /** CSS class with the series colour: 'series-1', 'series-2', … */
  readonly slot: string;
  readonly values: readonly number[];
}

const H = 200;
const M = { top: 12, right: 104, bottom: 26, left: 48 };
const fmt = new Intl.NumberFormat('uk-UA');

/** Nice ticks 0 … ≥ max: about `count` steps of 1, 2 or 5 × 10^k. */
function ticks(max: number, count: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * p >= raw) ?? 10) * p;
  const out: number[] = [];
  for (let v = 0; v < max + step; v += step) out.push(Math.round(v));
  return out;
}

function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function DayChart({ title, series, days }: { title: string; series: readonly Series[]; days: number }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const W = Math.max(width, 240);
  const pw = W - M.left - M.right;
  const ph = H - M.top - M.bottom;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const yt = ticks(max, 4);
  const top = yt[yt.length - 1] as number;
  const x = (d: number) => M.left + (days <= 1 ? 0 : (d / (days - 1)) * pw);
  const y = (v: number) => M.top + ph - (v / top) * ph;
  const xt = ticks(days - 1, Math.max(2, Math.floor(pw / 70))).filter((d) => d <= days - 1);

  const path = (vals: readonly number[]) => vals.map((v, d) => `${d === 0 ? 'M' : 'L'}${x(d).toFixed(1)},${y(v).toFixed(1)}`).join('');

  // End labels: last value of each series, pushed apart vertically so they never overlap.
  const ends = series
    .map((s) => ({ s, v: s.values[s.values.length - 1] ?? 0 }))
    .map((e) => ({ ...e, yy: y(e.v) }))
    .sort((a, b) => a.yy - b.yy);
  for (let i = 1; i < ends.length; i++) {
    const prev = ends[i - 1]!;
    const cur = ends[i]!;
    if (cur.yy - prev.yy < 14) cur.yy = prev.yy + 14;
  }

  const onMove = (e: ReactPointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const d = Math.round(((e.clientX - r.left) / r.width) * (days - 1));
    setHover(Math.min(days - 1, Math.max(0, d)));
  };

  const tipLeft = hover !== null && x(hover) > W / 2;
  return (
    <figure className="day-chart">
      <figcaption>
        <b>{title}</b>
        {series.length > 1 && (
          <span className="chart-legend">
            {series.map((s) => (
              <span key={s.name}>
                <i className={`key ${s.slot}`} /> {s.name}
              </span>
            ))}
          </span>
        )}
      </figcaption>
      <div ref={box} className="chart-box">
        <svg width={W} height={H} role="img" aria-label={title}>
          {yt.map((t) => (
            <g key={t}>
              <line className="chart-grid" x1={M.left} x2={M.left + pw} y1={y(t)} y2={y(t)} />
              <text className="chart-tick" x={M.left - 6} y={y(t)} dy="0.32em" textAnchor="end">
                {fmt.format(t)}
              </text>
            </g>
          ))}
          {xt.map((d) => (
            <text key={d} className="chart-tick" x={x(d)} y={H - 8} textAnchor="middle">
              {d}
            </text>
          ))}
          {series.map((s) => (
            <path key={s.name} className={`chart-line ${s.slot}`} d={path(s.values)} />
          ))}
          {ends.map((e) => (
            <g key={e.s.name}>
              <circle className={`chart-dot ${e.s.slot}`} cx={x(days - 1)} cy={y(e.v)} r={3} />
              <text className="chart-end" x={x(days - 1) + 8} y={e.yy} dy="0.32em">
                {fmt.format(e.v)}
                {series.length > 1 ? ` ${e.s.name}` : ''}
              </text>
            </g>
          ))}
          {hover !== null && (
            <g>
              <line className="chart-cross" x1={x(hover)} x2={x(hover)} y1={M.top} y2={M.top + ph} />
              {series.map((s) => (
                <circle key={s.name} className={`chart-dot hover ${s.slot}`} cx={x(hover)} cy={y(s.values[hover] ?? 0)} r={4} />
              ))}
            </g>
          )}
          <rect
            className="chart-hit"
            x={M.left}
            y={M.top}
            width={pw}
            height={ph}
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
        {hover !== null && (
          <div
            className="chart-tip"
            style={tipLeft ? { right: W - x(hover) + 10, top: M.top } : { left: x(hover) + 10, top: M.top }}
          >
            <div className="muted">День {hover}</div>
            {series.map((s) => (
              <div key={s.name}>
                <i className={`key ${s.slot}`} /> {s.name}: <b>{fmt.format(s.values[hover] ?? 0)}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}
