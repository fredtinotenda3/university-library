/**
 * Small chart set drawn as plain SVG/HTML: no client JavaScript, scales to any width, readable by screen readers
 * (each chart has a text label and every figure is printed; pages also keep a table of the same numbers).
 */

const fmtTick = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Round a maximum up to a tidy axis end (1, 2, 5 times a power of ten). */
export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

export function ColumnChart({
  data,
  format = fmtTick,
  ariaLabel,
  height = 200,
}: {
  data: { label: string; value: number }[];
  format?: (n: number) => string;
  ariaLabel: string;
  height?: number;
}) {
  const W = 640;
  const padL = 8;
  const padB = 28;
  const padT = 22;
  const top = niceMax(Math.max(...data.map((d) => d.value), 0));
  const plotH = height - padB - padT;
  const slot = (W - padL * 2) / Math.max(1, data.length);
  const bw = Math.min(56, slot * 0.6);
  const ticks = [0, 0.5, 1];
  return (
    <figure className="w-full">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={ariaLabel} className="h-auto w-full">
        {ticks.map((t) => {
          const y = padT + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={padL} x2={W - padL} y1={y} y2={y} className="stroke-light-400" strokeDasharray={t === 0 ? undefined : "3 4"} />
              <text x={W - padL} y={y - 4} textAnchor="end" className="fill-slate-500 text-[10px]">{format(top * t)}</text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const h = top === 0 ? 0 : (d.value / top) * plotH;
          const x = padL + slot * i + (slot - bw) / 2;
          const y = padT + plotH - h;
          return (
            <g key={d.label}>
              <rect x={x} y={y} width={bw} height={Math.max(h, d.value > 0 ? 1 : 0)} rx={4} className="fill-primary-admin" />
              <text x={x + bw / 2} y={y - 6} textAnchor="middle" className="fill-dark-400 text-[11px] font-semibold">{format(d.value)}</text>
              <text x={x + bw / 2} y={height - 8} textAnchor="middle" className="fill-slate-500 text-[11px]">{d.label}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** Horizontal bars with the exact value printed. `tone` colours by threshold when given (for rates). */
export function HBarChart({
  data,
  max = 100,
  suffix = "%",
  ariaLabel,
  goodAt,
  warnAt,
}: {
  data: { label: string; value: number | null; note?: string }[];
  max?: number;
  suffix?: string;
  ariaLabel: string;
  goodAt?: number;
  warnAt?: number;
}) {
  const colour = (v: number) => (goodAt === undefined || warnAt === undefined ? "bg-primary-admin" : v >= goodAt ? "bg-emerald-500" : v >= warnAt ? "bg-amber-500" : "bg-red-500");
  return (
    <ul className="grid gap-3" aria-label={ariaLabel}>
      {data.map((d) => (
        <li key={d.label} className="grid grid-cols-[minmax(6rem,12rem)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate font-medium text-dark-400" title={d.label}>{d.label}</span>
          <span className="h-3 w-full overflow-hidden rounded-full bg-light-400" role="img" aria-label={d.value === null ? `${d.label}: no data` : `${d.label}: ${d.value}${suffix}`}>
            {d.value !== null && <span className={`block h-3 rounded-full ${colour(d.value)}`} style={{ width: `${Math.max(0, Math.min(100, (d.value / max) * 100))}%` }} />}
          </span>
          <span className="w-24 text-right tabular-nums text-dark-400">{d.value === null ? "—" : `${d.value}${suffix}`}{d.note && <span className="block text-xs text-slate-500">{d.note}</span>}</span>
        </li>
      ))}
    </ul>
  );
}

export function LineChart({
  points,
  ariaLabel,
  suffix = "%",
  yMin = 0,
  yMax = 100,
  height = 200,
}: {
  points: { label: string; value: number }[];
  ariaLabel: string;
  suffix?: string;
  yMin?: number;
  yMax?: number;
  height?: number;
}) {
  const W = 640;
  const padL = 8;
  const padR = 36;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = height - padT - padB;
  const x = (i: number) => padL + (points.length <= 1 ? plotW / 2 : (plotW * i) / (points.length - 1));
  const y = (v: number) => padT + plotH * (1 - (Math.min(yMax, Math.max(yMin, v)) - yMin) / (yMax - yMin));
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const labelAt = new Set([0, Math.floor((points.length - 1) / 2), points.length - 1]);
  return (
    <figure className="w-full">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={ariaLabel} className="h-auto w-full">
        {[yMin, (yMin + yMax) / 2, yMax].map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className="stroke-light-400" strokeDasharray="3 4" />
            <text x={W - padR + 4} y={y(t) + 3} className="fill-slate-500 text-[10px]">{fmtTick(t)}{suffix}</text>
          </g>
        ))}
        {points.length > 1 && <path d={path} fill="none" strokeWidth={2.5} strokeLinejoin="round" className="stroke-primary-admin" />}
        {points.map((p, i) => (
          <g key={`${p.label}-${i}`}>
            <circle cx={x(i)} cy={y(p.value)} r={3.5} className="fill-primary-admin" />
            <title>{`${p.label}: ${p.value}${suffix}`}</title>
            {labelAt.has(i) && <text x={x(i)} y={height - 8} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} className="fill-slate-500 text-[11px]">{p.label}</text>}
          </g>
        ))}
      </svg>
    </figure>
  );
}

const SEG_STROKE = ["stroke-emerald-500", "stroke-amber-500", "stroke-red-500", "stroke-slate-400", "stroke-primary-admin"];
const SEG_BG = ["bg-emerald-500", "bg-amber-500", "bg-red-500", "bg-slate-400", "bg-primary-admin"];

export function Donut({
  segments,
  centre,
  ariaLabel,
  format = fmtTick,
}: {
  segments: { label: string; value: number }[];
  centre?: { top: string; bottom?: string };
  ariaLabel: string;
  format?: (n: number) => string;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const R = 52;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <figure className="flex flex-wrap items-center gap-6">
      <svg viewBox="0 0 140 140" role="img" aria-label={ariaLabel} className="size-40 shrink-0">
        <circle cx="70" cy="70" r={R} fill="none" strokeWidth="16" className="stroke-light-400" />
        {total > 0 &&
          segments.map((s, i) => {
            const len = (s.value / total) * C;
            const el = (
              <circle
                key={s.label}
                cx="70"
                cy="70"
                r={R}
                fill="none"
                strokeWidth="16"
                strokeDasharray={`${len} ${C - len}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 70 70)"
                className={SEG_STROKE[i % SEG_STROKE.length]}
              />
            );
            offset += len;
            return el;
          })}
        {centre && (
          <>
            <text x="70" y={centre.bottom ? 66 : 75} textAnchor="middle" className="fill-dark-400 text-[18px] font-bold">{centre.top}</text>
            {centre.bottom && <text x="70" y="84" textAnchor="middle" className="fill-slate-500 text-[9px]">{centre.bottom}</text>}
          </>
        )}
      </svg>
      <figcaption>
        <ul className="grid gap-2 text-sm">
          {segments.map((s, i) => (
            <li key={s.label} className="flex items-center gap-2">
              <span aria-hidden className={`size-3 rounded-sm ${SEG_BG[i % SEG_BG.length]}`} />
              <span className="text-dark-400">{s.label}</span>
              <span className="ml-2 font-semibold tabular-nums text-dark-400">{format(s.value)}</span>
              {total > 0 && <span className="text-xs text-slate-500">({Math.round((s.value / total) * 1000) / 10}%)</span>}
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
