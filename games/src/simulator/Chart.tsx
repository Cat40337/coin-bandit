import React, { useEffect, useRef, useState } from "react";
import { percentile, timeLabel, type TrialView } from "./model";

type Metric = "positive" | "median";
const labels = { positive: "有币占比", median: "余额中位数" };
function series(rows: TrialView[], metric: Metric) {
  return (rows[0]?.readings ?? []).map((reading, i) => {
    const values = rows.map(r => r.readings[i].wallet);
    const value = metric === "positive" ? 100 * values.filter(w => w > 0).length / values.length : percentile(values, .5);
    return { second: reading.seconds, value };
  });
}
export function Chart({ rows, comparison }: { rows: TrialView[]; comparison: TrialView[] }) {
  const [metric, setMetric] = useState<Metric>("positive");
  const [selected, setSelected] = useState<number | null>(null);
  const frame = useRef<HTMLElement>(null);
  const [w, setWidth] = useState(760);
  const populated = Boolean(rows.length);
  useEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(275, Math.round(entry.contentRect.width))));
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [populated]);
  const a = series(rows, metric), b = series(comparison, metric);
  if (!a.length) return <p className="empty">第一局落盘后，这里会显示钱包曲线。</p>;
  const h = w < 500 ? 170 : 225, left = w < 500 ? 36 : 48, right = 18, top = 13, bottom = 26;
  const maxX = a.at(-1).second, maxY = metric === "positive" ? 100 : Math.max(4, Math.ceil(Math.max(...a.concat(b).map(p => p.value)) / 4) * 4);
  const x = (s: number) => left + s / maxX * (w - left - right);
  const y = (v: number) => top + (1 - v / maxY) * (h - top - bottom);
  const unit = metric === "positive" ? "%" : " 枚";
  const index = Math.min(selected ?? a.length - 1, a.length - 1);
  const area = a.map(p => x(p.second) + "," + y(p.value)).join(" ");
  const xTicks = a.filter((_, i) => i === a.length - 1 || (i % Math.max(1, Math.ceil((a.length - 1) / 5)) === 0 && (i === 0 || i < a.length - 1 - (a.length - 1) / 12)));
  return <section ref={frame} className="chart-section">
    <div className="section-title"><h2>钱包走势</h2><div className="segments" aria-label="曲线指标">
      {(["positive", "median"] as const).map(m => <button key={m} aria-pressed={metric === m} onClick={() => setMetric(m)}>{labels[m]}</button>)}
    </div></div>
    <div className="legend"><span className="key gold">所选批次</span>{b.length > 0 && <span className="key mint">配对参照</span>}<small>{rows.length} 局{b.length > 0 ? "配对" : "观测"}</small></div>
    <svg className="chart" viewBox={'0 0 ' + w + ' ' + h} role="img" aria-label={labels[metric] + "随游戏时间变化，使用下方滑块查看各时点"} onPointerMove={event => {
      const rect = event.currentTarget.getBoundingClientRect();
      const pos = (event.clientX - rect.left) / rect.width * w;
      setSelected(a.reduce((closest, p, i) => Math.abs(x(p.second) - pos) < Math.abs(x(a[closest].second) - pos) ? i : closest, 0));
    }}>
      <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#efbf6c" stopOpacity=".17"/><stop offset="100%" stopColor="#efbf6c" stopOpacity="0"/></linearGradient></defs>
      {[0,1,2,3,4].map(i => <g key={i}><line x1={left} y1={y(i*maxY/4)} x2={w-right} y2={y(i*maxY/4)} className="grid"/><text x={left-10} y={y(i*maxY/4)+4} textAnchor="end">{i*maxY/4}{metric === "positive" && "%"}</text></g>)}
      {xTicks.map(p => <text key={p.second} x={x(p.second)} y={h-4} textAnchor="middle">{p.second % 60 === 0 ? p.second/60 + "分" : p.second + "秒"}</text>)}
      <polygon points={left + "," + y(0) + " " + area + " " + x(maxX) + "," + y(0)} fill="url(#fill)"/>
      <polyline points={area} className="curve current"/>
      {b.length > 0 && <polyline points={b.map(p => x(p.second) + "," + y(p.value)).join(" ")} className="curve reference"/>}
      <line x1={x(a[index].second)} x2={x(a[index].second)} y1={top} y2={y(0)} className="cursor"/>
      <circle cx={x(a[index].second)} cy={y(a[index].value)} r="4" fill="#ffd37f"/>
    </svg>
    <div className="inspector"><label htmlFor="timepoint">游戏时间 <b>{timeLabel(a[index].second)}</b></label>
      <input id="timepoint" type="range" min="0" max={a.length-1} value={index} onChange={e => setSelected(+e.target.value)} aria-valuetext={timeLabel(a[index].second)}/>
      <span>本组 <strong>{+a[index].value.toFixed(1)}{unit}</strong>{b[index] && <>　参照 <b>{+b[index].value.toFixed(1)}{unit}</b></>}</span>
    </div>
  </section>;
}
