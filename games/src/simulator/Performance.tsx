import React, { useEffect, useState } from "react";
import { api } from "./api";
import { percentile } from "./model";

interface Measurement {
  host: string; browser: string; viewport: number[]; dpr: number; windowSeconds: number;
  runs: { stage: string; throttle: number; fps: number; p95ms: number }[];
}
const dir = "/data/solo/performance/2026-12-04/";
export function Performance() {
  const [data, setData] = useState<Measurement>(null), [error, setError] = useState("");
  useEffect(() => { api<Measurement>(dir+"measurements.json").then(setData).catch(e => setError(e.message)); }, []);
  if (!data) return <p role="status">{error || "正在读取逐帧测量…"}</p>;
  const stages = [["opening","开局推币"], ["jackpot","百币奖励"], ["tower","密集币堆倒塔"]];
  return <div className="performance"><div className="section-title"><h2>同一局的三种负载</h2><span className="subtle">2026.12.04</span></div>
    <p>{data.host} · Chromium {data.browser.split(".")[0]} · {data.viewport.join(" × ")} · DPR {data.dpr}</p>
    <div className="table-scroll"><table><thead><tr><th>场景</th><th>CPU 降速</th><th>回调 FPS</th><th>P95 帧间隔</th><th>样本数</th></tr></thead><tbody>{stages.flatMap(([stage,label]) => [1,4].map(throttle => {
      const rows = data.runs.filter(r => r.stage === stage && r.throttle === throttle);
      return <tr key={stage+throttle}><td>{label}</td><td>{throttle}×</td><td className="amount">{percentile(rows.map(r => r.fps), .5)?.toFixed(1)}</td><td>{percentile(rows.map(r => r.p95ms), .5)?.toFixed(1)} ms</td><td>{rows.length}</td></tr>;
    }))}</tbody></table></div>
    <p>共 {data.runs.length} 段桌面 Chromium 手机视口测量。每段约 {data.windowSeconds} 秒，表中取各段指标的中位数。真机帧率、温升和耗电仍需在手机上测量。</p>
    <div className="file-links"><a href={dir+"measurements.json"} download>下载逐帧数据</a><a href={dir+"states.json.gz"} download>下载场景存档</a><a href={dir+"README.md"}>测量方法</a></div>
  </div>;
}
