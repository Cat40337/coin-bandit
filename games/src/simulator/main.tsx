import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { api } from "./api";
import { Performance } from "./Performance";
import { Results } from "./Results";
import type { Batch, BatchInfo, RunParams } from "./model";
import "./style.css";

const holdout = "2026-12-04-holdout", baseline = "2026-12-04-baseline";
const initialId = new URLSearchParams(location.search).get("batch") || holdout;
function useBatch(info: BatchInfo | undefined, revision: number) {
  const [result, setResult] = useState<Batch>(null), [error, setError] = useState("");
  const id = info?.id, count = info?.completed, status = info?.status;
  useEffect(() => {
    let live = true;
    setError("");
    if (id) api<Batch>("/api/batches/" + id).then(b => { if (live) setResult(b); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [id, count, status, revision]);
  return { batch: result?.id === id ? result : null, error };
}
function RunForm({ busy, submit }: { busy: boolean; submit: (v: RunParams) => Promise<void> }) {
  const [engine,setEngine] = useState<RunParams["engine"]>("current"), [seed,setSeed] = useState(14);
  const [count,setCount] = useState(1), [seconds,setSeconds] = useState(120), [aims,setAims] = useState("50");
  const [error,setError] = useState("");
  return <form className="run-form" onSubmit={async e => {
    e.preventDefault(); setError("");
    const values = aims.replace(/，/g,",").split(",").map(s => s.trim());
    if (values.length > 10 || values.some(s => !/^\d{1,3}$/.test(s) || +s > 100)) { setError("落点支持 0～100 的整数，最多 10 个，用逗号分隔。"); return; }
    if (seed + count - 1 > 1000000) { setError("末尾种子需小于等于 1000000"); return; }
    await submit({ engine, seed, count, aims: [...new Set(values.map(Number))], seconds });
  }}>
    <h2>新建模拟</h2>
    <label>机台规则<select value={engine} onChange={e => setEngine(e.target.value as RunParams["engine"])}><option value="current">本地练习版（落袋返币）</option><option value="2026-12-03-before">归档旧版</option></select></label>
    <div className="pair-input"><label>起始种子<input type="number" min="0" max="1000000" required value={Number.isFinite(seed) ? seed : ""} onChange={e => setSeed(e.target.valueAsNumber)}/></label>
    <label>种子数<input type="number" min="1" max="100" required value={Number.isFinite(count) ? count : ""} onChange={e => setCount(e.target.valueAsNumber)}/></label></div>
    <label>固定落点（%）<input required value={aims} onChange={e => setAims(e.target.value)} aria-describedby="aim-hint"/></label><small id="aim-hint">0 为最左，100 为最右。多个落点用逗号隔开。</small>
    <label>每局观察时长（秒）<input type="number" required min="1" max="3600" value={Number.isFinite(seconds) ? seconds : ""} onChange={e => setSeconds(e.target.valueAsNumber)}/></label>
    {error && <p role="alert">{error}</p>}
    <button className="primary" disabled={busy}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 2 9 6-9 6z" fill="currentColor"/></svg>{busy ? "计算中…" : "运行模拟"}</button>
    <small>开局 100 枚，固定落点自动投币。每个种子在各落点各跑一局，逐局保存。</small>
  </form>;
}
function App() {
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState<"economy" | "performance">("economy");
  const [ids, setIds] = useState<BatchInfo[]>([]), [id, setId] = useState(initialId), [compare, setCompare] = useState(initialId === holdout ? baseline : "");
  const [revision, setRevision] = useState(0), [submitting, setSubmitting] = useState(false), [error, setError] = useState("");
  const active = ids.find(b => b.status === "running");
  useEffect(() => {
    let live = true, timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const all = await api<BatchInfo[]>("/api/batches");
        if (live) {
          setIds(all);
          if (all.some(b => b.status === "running")) timer = setTimeout(refresh, 1200);
        }
      } catch (e) { if (live) setError((e as Error).message); }
    }
    refresh();
    return () => { live = false; clearTimeout(timer); };
  }, [revision]);
  const info = ids.find(b => b.id === id), ref = ids.find(b => b.id === compare && b.id !== id);
  const { batch, error: batchError } = useBatch(info, revision), { batch: other, error: comparisonError } = useBatch(ref, revision);
  function select(id: string) {
    setId(id); if (compare === id) setCompare("");
    const url = new URL(location.href); url.searchParams.set("batch", id); history.replaceState(null, "", url);
  }
  async function run(params?: RunParams) {
    setSubmitting(true); setError("");
    try {
      const { id: fresh } = await api<{ id: string }>(params ? "/api/runs" : "/api/runs/" + id + "/resume", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params ?? {}) });
      select(fresh); setCompare(""); setExpanded(false);
    } catch(e) { setError((e as Error).message); }
    finally { setRevision(n => n+1); setSubmitting(false); }
  }
  return <main><header className="mast"><div className="brand"><img src="/coin.webp" width="38" height="38" alt=""/><span>浣熊推币机</span></div>
    <nav aria-label="模拟器视图"><button aria-pressed={tab === "economy"} onClick={() => setTab("economy")}>平衡模拟</button><button aria-pressed={tab === "performance"} onClick={() => setTab("performance")}>性能测量</button></nav></header>
    <div className="heading"><h1>{tab === "economy" ? "单人转盘模拟器" : "手机视口性能测量"}</h1>
      <p>{tab === "economy" ? "按落点和随机种子复跑机台，观察余币何时耗尽、何时回流。" : "回看开局、转盘派奖和倒塔时的帧间隔。"}</p></div>
    {tab === "performance" ? <Performance/> : <>
    {(error || batchError || comparisonError) && <div role="alert" className="notice">{error || batchError || comparisonError} <button onClick={() => { setError("");setRevision(n=>n+1); }}>刷新批次</button></div>}
    <div className="layout"><aside className={expanded ? "expanded" : ""}>
      <button type="button" className="drawer-toggle" aria-expanded={expanded} aria-controls="parameters" onClick={() => setExpanded(!expanded)}>模拟参数与存档 <span>{expanded ? "收起" : "展开"}</span></button>
      <div id="parameters"><RunForm submit={run} busy={submitting || Boolean(active)}/>
      <section className="archive"><h2>查看存档</h2><label>所选批次<select value={id} onChange={e=>select(e.target.value)}>{!info && <option value={id}>{id}</option>}{ids.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
        <label>配对参照<select value={ref?.id ?? ""} onChange={e=>setCompare(e.target.value)}><option value="">不作对照</option>{ids.filter(i=>i.id !== id).map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
        <a className="exploratory" href="/data/solo/2026-12-03/exploratory.jsonl" download>下载初测探索记录（91 条）</a>
      </section></div></aside>
      <article>{active && <p className="notice" role="status">正在计算 · 已保存 {active.completed} / {active.total} 局 {active.id !== id && <button onClick={() => select(active.id)}>查看进度</button>}</p>}
        {info?.resumable && <p className="notice">{info.error || "这组模拟尚有未完成的局。"} <button disabled={submitting || Boolean(active)} onClick={() => run()}>继续运行</button></p>}
        {batch ? <Results key={id} batch={batch} other={other}/> : <p className="empty">{ids.length && !info ? "找不到这个批次，请从查看存档中选择。" : "正在读取已归档的单局数据…"}</p>}
      </article></div></>}
    <footer><span>浣熊推币机 · 单人转盘</span><span>本地数据目录 <code>data/solo/</code></span></footer>
  </main>;
}
createRoot(document.getElementById("root")).render(<App/>);
