import React, { useState } from "react";
import { wheelPrizes } from "../core/wheel";
import { Chart } from "./Chart";
import { pairedRows, summarize, timeLabel, type Batch, type TrialView } from "./model";

function exportCSV(batch: Batch, rows: TrialView[]) {
  const lines = ["种子,落点百分比,游戏秒,钱包枚数,累计投币,累计积分,首次连续断币30秒时刻"];
  for (const row of rows) for (const r of row.readings) lines.push([row.seed, row.aim, r.seconds, r.wallet, r.drops, r.score, row.dryAt ?? ""].join(","));
  const url = URL.createObjectURL(new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = batch.id + ".csv"; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function Results({ batch, other }: { batch: Batch; other: Batch | null }) {
  const [aim, setAim] = useState("all"), [selection, setSelection] = useState("");
  const accept = (r: TrialView) => aim === "all" || r.aim === +aim;
  const rows = batch.rows.filter(accept);
  const matched = pairedRows(batch, other).filter(p => accept(p.left));
  const stats = summarize(rows);
  const id = (r: TrialView) => r.seed + "/" + r.aim;
  const trial = rows.find(r => id(r) === selection) ?? rows[0];
  const success = rows.length ? Math.round(100 * stats.positive / rows.length) + "%" : "—";
  return <>
    <div className="results-head"><div><h2>批次结果</h2><p>{batch.name} · {batch.completed} / {batch.total} 局完成 · 每局 {timeLabel(batch.plan.seconds)}</p></div>
      <label className="inline">查看落点<select value={aim} onChange={e => setAim(e.target.value)}><option value="all">全部落点</option>{batch.plan.aims.map(a => <option key={a} value={a}>{a}%</option>)}</select></label></div>
    <div className="readouts">
      <div><span>期末钱包有币</span><strong>{success}</strong><small>{stats.positive} / {rows.length} 局</small></div>
      <div><span>首次断币中位时间</span><strong className="time">{rows.length ? (Number.isFinite(stats.dry) ? timeLabel(stats.dry) : "未达到") : "—"}</strong><small>连续 30 秒无币可投</small></div>
      <div><span>期末余额 P90</span><strong>{stats.p90 ?? "—"}<em> 枚</em></strong><small>按本组钱包余额排序</small></div>
    </div>
    {other && !matched.length && <p className="notice">两组需要相同的观察时长、种子和落点才能配对。下图显示所选批次。</p>}
    <Chart rows={matched.length ? matched.map(p => p.left) : rows} comparison={matched.map(p => p.right)}/>
    <div className="ledger">
      <div className="section-title"><h2>单局账本</h2><button className="quiet" disabled={!rows.length} onClick={() => exportCSV(batch,rows)}>导出 {rows.length} 局 CSV</button></div>
      {trial ? <>
        <div className="ledger-controls"><label className="inline">选一局<select value={id(trial)} onChange={e => setSelection(e.target.value)}>{rows.map(r => <option key={id(r)} value={id(r)}>种子 {r.seed} · 落点 {r.aim}%</option>)}</select></label>
        <a href={trial.raw} download>下载原始{trial.raw.endsWith("jsonl") ? "批次 JSONL" : "单局 JSON"}</a></div>
        <p className="ledger-note">全局落袋 <b>{trial.returned} 枚</b> · 首次断币 <b>{trial.dryAt === null ? "观察期内未出现" : timeLabel(trial.dryAt)}</b></p>
        {trial.awards && <details><summary>分槽、转盘和造塔记录</summary><ul>
          <li>七个分槽从左到右命中 {trial.awards.slots.join(" / ")} 次。</li>
          <li>转盘发到推台 {trial.awards.prizes.reduce((sum, n, i) => sum + n * wheelPrizes[i], 0)} 枚。按 {wheelPrizes.join("、")} 枚奖档，依次发放 {trial.awards.prizes.join(" / ")} 次。</li>
          <li>积分触发造塔 {trial.awards.towers} 次。</li>
        </ul></details>}
        <div className="table-scroll"><table><thead><tr><th>游戏时间</th><th>钱包 / 枚</th><th>期间落袋 / 枚</th><th>累计投币</th><th>累计积分</th></tr></thead><tbody>
        {trial.readings.map((r, i) => { const previous = trial.readings[i-1] ?? r;
          return <tr key={r.seconds}><td>{timeLabel(r.seconds)}</td><td className="amount">{r.wallet}</td><td>{r.wallet - previous.wallet + r.drops - previous.drops}</td><td>{r.drops}</td><td>{r.score}</td></tr>; })}
        </tbody></table></div></> : <p className="empty">还没有完成的局。</p>}
    </div>
  </>;
}
