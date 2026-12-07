import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RunResult } from '@lexjab/sim';
import { stickyHeight } from '../lib/sticky.ts';

// Map of one deadline-deck run (TZ-05 §12): rows = units in deck order, columns = lessons of days 0 .. deadline − 1.
// Marks: tests by button colour, introductions in their own colour. Restored from the pre-04.12 map (PR #20, #22, #28).
// Only graded cells become DOM elements ("marks"); the grid and the guides are CSS gradients.
// Width and height are set separately: `zoom` scales lesson columns only (−/+, Ctrl + wheel);
// `rowPx` is the row height in whole pixels (its own −/+). «Вмістити» fits both to the frame.
// Label fonts do not scale. Labels thin out (every 1, 2, 5, 10, … rows or days) so that they never
// overlap; a thinned-out unit label gets a tick that points at its row.

/** Column width at zoom 1, px. */
const BASE_COL = 14;
/** Row height at «100%», px. */
const BASE_ROW = 14;
const ZOOM_MIN = 0.05;
const ZOOM_MAX = 4;
const ZOOM_STEP = 1.25;
/** Row heights offered by the height −/+ buttons, px. Whole pixels keep thin rows crisp. */
const ROW_STEPS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 18, 24, 32, 48];
const ROW_MIN = ROW_STEPS[0]!;
const ROW_MAX = ROW_STEPS[ROW_STEPS.length - 1]!;
/** Width of the frame's vertical scrollbar, px (see .map-view::-webkit-scrollbar). */
const SCROLLBAR = 12;
/** Smallest distance between two labels, px. */
const LABEL_GAP = 13;
/**
 * Smallest distance between thinned-out unit labels, px. Larger than LABEL_GAP: such a label is
 * centred on its row, and the first one is pushed down to the top edge, so it needs extra room.
 */
const THIN_LABEL_GAP = 20;
/** Width of the unit column, px. */
const AXIS_W = 72;
/** Height of the header (day numbers, upright), px. */
const HEAD_H = 40;
/** Smallest distance between day labels, px: upright numbers need room for up to three digits. */
const DAY_LABEL_GAP = 26;
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
/** Strong guide every GUIDE rows or days. */
const GUIDE = 10;

type Vars = CSSProperties & Record<`--${string}`, string | number>;

/** Mark colours: "pure" — bright red / green and a blue filler; "soft" — the previous muted set. */
type Palette = 'pure' | 'soft';

/** R(deadline) as "0,947". */
const rText = (r: number) => r.toFixed(3).replace('.', ',');
const PALETTE_KEY = 'lexjab-sim/map-palette';

function loadPalette(): Palette {
  try {
    return localStorage.getItem(PALETTE_KEY) === 'soft' ? 'soft' : 'pure';
  } catch {
    return 'pure';
  }
}

const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
const clampRow = (h: number) => Math.min(ROW_MAX, Math.max(ROW_MIN, Math.round(h)));
const rowDown = (h: number) => [...ROW_STEPS].reverse().find((s) => s < h) ?? ROW_MIN;
const rowUp = (h: number) => ROW_STEPS.find((s) => s > h) ?? ROW_MAX;
const labelStep = (px: number, gap = LABEL_GAP) => STEPS.find((s) => s * px >= gap) ?? STEPS[STEPS.length - 1]!;
const pct = (z: number) => `${Math.round(z * 100)}%`;

export function RunMap({ result }: { result: RunResult }) {
  const rows = result.report.units.length;
  const lpd = result.params.values.LESSONS_PER_DAY;
  const days = result.params.values.DEADLINE_DAYS;
  const cols = days * lpd;

  const [zoom, setZoom] = useState(1);
  const [rowPx, setRowPx] = useState(BASE_ROW);
  const [palette, setPalette] = useState<Palette>(loadPalette);
  const togglePalette = () => {
    const next: Palette = palette === 'pure' ? 'soft' : 'pure';
    setPalette(next);
    try {
      localStorage.setItem(PALETTE_KEY, next);
    } catch {
      // storage unavailable: the choice lasts until reload
    }
  };
  const view = useRef<HTMLDivElement>(null);
  // Content point (in cells) that must stay under the same screen point after a zoom change.
  const anchor = useRef<{ cx: number; cy: number; ax: number; ay: number } | null>(null);

  const colPx = BASE_COL * zoom;

  /** Remembers the content under (ax, ay) — a point inside the view, px — to keep it in place after a resize. */
  const keepAnchor = (v: HTMLDivElement, ax?: number, ay?: number) => {
    const x = ax ?? (v.clientWidth - AXIS_W) / 2 + AXIS_W;
    const y = ay ?? (v.clientHeight - HEAD_H) / 2 + HEAD_H;
    anchor.current = {
      cx: (v.scrollLeft + x - AXIS_W) / colPx,
      cy: (v.scrollTop + y - HEAD_H) / rowPx,
      ax: x,
      ay: y,
    };
  };

  /** Changes the column width only; the row height stays. */
  const zoomTo = (next: number, ax?: number, ay?: number) => {
    const v = view.current;
    const z = clampZoom(next);
    if (!v || z === zoom) return;
    keepAnchor(v, ax, ay);
    setZoom(z);
  };

  /** Changes the row height only; the column width stays. */
  const rowTo = (next: number) => {
    const v = view.current;
    const h = clampRow(next);
    if (!v || h === rowPx) return;
    keepAnchor(v);
    setRowPx(h);
  };

  const section = useRef<HTMLDivElement>(null);

  /**
   * «Вмістити»: scrolls the page so that legend, tools and map sit right under the sticky bars,
   * then fits the map to the frame there: row height (whole px, at least 1) so that all units fit
   * the height, and column width so that all lessons fit the width.
   */
  const fit = () => {
    const v = view.current;
    const sec = section.current;
    if (!v || !sec) return;
    const sticky = stickyHeight();
    // Space for the frame: window below the sticky bars, minus legend and tools above the frame.
    const above = v.getBoundingClientRect().top - sec.getBoundingClientRect().top;
    const frameH = window.innerHeight - sticky - above - 2; // 2 = frame border
    const h = clampRow(Math.floor((frameH - HEAD_H) / rows));
    // Rows that still do not fit (1 px minimum) bring a vertical scrollbar, which takes width.
    const frameW = v.offsetWidth - 2 - (rows * h > frameH - HEAD_H ? SCROLLBAR : 0);
    // 0.995: keep a pixel of slack so rounding never brings the horizontal scrollbar back.
    const z = (0.995 * (frameW - AXIS_W)) / (cols * BASE_COL);
    anchor.current = null;
    setRowPx(h);
    setZoom(clampZoom(z));
    v.scrollTo(0, 0);
    window.scrollTo({ top: window.scrollY + sec.getBoundingClientRect().top - sticky, behavior: 'instant' });
  };

  useLayoutEffect(() => {
    const v = view.current;
    const a = anchor.current;
    if (!v || !a) return;
    v.scrollLeft = a.cx * colPx + AXIS_W - a.ax;
    v.scrollTop = a.cy * rowPx + HEAD_H - a.ay;
    anchor.current = null;
  }, [colPx, rowPx]);

  // Ctrl + wheel changes the column width around the cursor. Needs a non-passive listener to stop the page zoom.
  const zoomRef = useRef(zoomTo);
  zoomRef.current = zoomTo;
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = v.getBoundingClientRect();
      zoomRef.current(zoom * (e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP), e.clientX - r.left, e.clientY - r.top);
    };
    v.addEventListener('wheel', onWheel, { passive: false });
    return () => v.removeEventListener('wheel', onWheel);
  }, [zoom]);

  // Drag with the mouse to scroll, like a finger on a tablet. Touch keeps the browser's own scrolling.
  const drag = useRef<{ x: number; y: number; left: number; top: number; id: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const v = e.currentTarget;
    drag.current = { x: e.clientX, y: e.clientY, left: v.scrollLeft, top: v.scrollTop, id: e.pointerId };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const v = e.currentTarget;
    if (!dragging && Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) {
      setDragging(true);
      v.setPointerCapture(d.id);
    }
    v.scrollLeft = d.left - (e.clientX - d.x);
    v.scrollTop = d.top - (e.clientY - d.y);
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  const rDeadline = new Map(result.report.units.map((u) => [u.itemId, u.rDeadline]));

  const marks = [];
  for (const e of result.journal) {
    const c = e.day * lpd + (e.lesson - 1);
    const r = Number(e.itemId.slice(1)); // unit ids are U0, U1, … in deck order
    const what = e.type === 'intro' ? 'ознайомлення' : `«${e.button}»${e.s !== null ? `, D ${e.d}, S ${e.s}` : ''}`;
    marks.push(
      <div
        key={`${c}:${e.itemId}`}
        className={`mark ${e.type === 'intro' ? 'intro' : `m${e.button}`}`}
        style={{ '--c': c, '--r': r } as Vars}
        title={`${e.itemId}, день ${e.day}, урок ${e.lesson}: ${what}`}
      />,
    );
  }

  const dayStep = labelStep(lpd * colPx, DAY_LABEL_GAP);
  const dayLabels = [];
  for (let d = 0; d < days; d++) {
    if (d !== 0 && d % dayStep !== 0) continue;
    dayLabels.push(
      <div key={d} className="map-day" style={{ '--c': d * lpd } as Vars}>
        <span>{d}</span>
      </div>,
    );
  }

  const unitStep = rowPx >= LABEL_GAP ? 1 : labelStep(rowPx, THIN_LABEL_GAP);
  const unitLabels = [];
  for (let r = 0; r < rows; r++) {
    if (unitStep > 1 && r % unitStep !== 0) continue;
    const id = `U${r}`;
    unitLabels.push(
      <div key={id} className={`map-unit${unitStep > 1 ? ' thin' : ''}`} style={{ '--r': r } as Vars}>
        <span>{id}</span>
        {unitStep === 1 && <span className="ef">{rText(rDeadline.get(id) ?? 0)}</span>}
      </div>,
    );
    // Thinned-out labels do not cover their row: a tick at the axis edge marks the row they name.
    if (unitStep > 1) unitLabels.push(<div key={`t${id}`} className="map-tick" style={{ '--r': r } as Vars} />);
  }

  const boardVars: Vars = {
    '--cols': cols,
    '--rows': rows,
    '--col-w': `${colPx}px`,
    '--row-h': `${rowPx}px`,
    '--axis-w': `${AXIS_W}px`,
    '--head-h': `${HEAD_H}px`,
    '--day-w': `${lpd * colPx}px`,
    '--guide': GUIDE,
    // Thin cell lines only when cells are big enough to see them.
    '--grid-x': lpd * colPx >= 6 ? 'var(--grid)' : 'transparent',
    '--grid-y': rowPx >= 6 ? 'var(--grid)' : 'transparent',
  };

  return (
    <div ref={section} className={`map-section palette-${palette}`}>
      <MapLegend />
      <div className="map-tools">
        <span className="map-axis-name">Ширина</span>
        <button onClick={() => zoomTo(zoom / ZOOM_STEP)} disabled={zoom <= ZOOM_MIN} title="Вужче (Ctrl + коліщатко)">
          −
        </button>
        <span className="map-zoom">{pct(zoom)}</span>
        <button onClick={() => zoomTo(zoom * ZOOM_STEP)} disabled={zoom >= ZOOM_MAX} title="Ширше (Ctrl + коліщатко)">
          +
        </button>
        <span className="map-axis-name">Рядок</span>
        <button onClick={() => rowTo(rowDown(rowPx))} disabled={rowPx <= ROW_MIN} title="Нижчий рядок">
          −
        </button>
        <span className="map-zoom">{rowPx} px</span>
        <button onClick={() => rowTo(rowUp(rowPx))} disabled={rowPx >= ROW_MAX} title="Вищий рядок">
          +
        </button>
        <button
          onClick={() => {
            zoomTo(1);
            rowTo(BASE_ROW);
          }}
        >
          100%
        </button>
        <button onClick={fit}>Вмістити</button>
        <label className="map-palette">
          <input type="checkbox" checked={palette === 'pure'} onChange={togglePalette} /> Чисті кольори
        </label>
        <span className="muted">
          Тягни мишею, щоб рухати карту. Підписи: юніти — {unitStep === 1 ? 'усі, з R(дедлайн)' : `кожен ${unitStep}-й`}, дні —{' '}
          {dayStep === 1 ? 'усі' : `кожен ${dayStep}-й`}.
        </span>
      </div>
      <div
        ref={view}
        className={`map-view${dragging ? ' dragging' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div className="map-board" style={boardVars}>
          <div className="map-corner">
            <span>День</span>
            <span>{unitStep === 1 ? 'Юніт · R' : 'Юніт'}</span>
          </div>
          <div className="map-head">{dayLabels}</div>
          <div className="map-units">{unitLabels}</div>
          <div className="map-marks">{marks}</div>
        </div>
      </div>
    </div>
  );
}

function MapLegend() {
  return (
    <div className="legend">
      <span className="swatch m1" /> «1» Ще раз <span className="swatch m3" /> «3» Повторити <span className="swatch m5" /> «5» Добре
      <span className="swatch intro" /> ознайомлення
      <span>
        · сірі лінії — межі днів і кожен {GUIDE}-й юніт; R — R(дедлайн) юніта; підказка на риску — юніт, день, урок, кнопка, D і S
      </span>
    </div>
  );
}
