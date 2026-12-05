import { Fragment, useLayoutEffect, useRef } from "react";
import type { Session } from "./session";
import type { Kind } from "../core/model";
import { onlineSoloRules, rules, soloRules } from "./rules";

const gems = [
  ["jade", "翡翠", "assets/photo/jade.webp"],
  ["ruby", "红宝石", "assets/photo/ruby.webp"],
  ["crystal", "紫水晶", "assets/photo/crystal.webp"],
] as const;

export function Drawer({ session }: { session: Session }) {
  const { arena, solo } = session;
  const { match, view, panel } = session.state;
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = dialog.current;
    if (panel && !d.open) d.showModal();
    if (!panel && d.open) d.close();
  }, [panel]);
  const team = match.teams[view];
  const titles = {
    "": "",
    hand: view ? "对手手牌" : "出战卡牌",
    album: view ? "对手图鉴" : "我队图鉴",
    rules: "机台玩法",
    result: "对局结束",
  };
  const restart = async (fresh = false) => {
    await session.restart(fresh);
    if (!session.state.panel) document.getElementById("drop")?.focus();
  };
  const rulesCopy = panel === "rules" && (session.online ? onlineSoloRules : solo ? soloRules : rules).map(line => (
    <p className="dialog-copy" key={line}>{line}</p>
  ));
  const fromBeginning = session.online && (panel === "rules" || panel === "result") && (
    <>
      <button className="secondary" disabled={session.state.restarting} onClick={() => restart(true)}>
        从头开始（100 枚币，彩票归零）
      </button>
      {session.state.restarting && <p className="dialog-copy" role="status">正在归档旧局并开新局…</p>}
      {session.state.restartError && <p className="dialog-copy" role="alert">{session.state.restartError}</p>}
    </>
  );
  return (
    <dialog
      id="drawer"
      ref={dialog}
      aria-labelledby="drawer-title"
      onCancel={(e) => {
        e.preventDefault();
        session.dismiss();
      }}
    >
      <div className="drawer-head">
        <h2 id="drawer-title">{titles[panel]}</h2>
        <button id="close" hidden={panel === "result"} onClick={session.dismiss} aria-label="关闭">
          ×
        </button>
      </div>
      <div id="drawer-body">
        {panel === "hand" &&
          (match.phase === "ready" ? (
            view ? (
              <p className="dialog-copy">开局后可查看对手手牌。</p>
            ) : (
              <>
                <p className="dialog-copy">选两张出战卡。开局后留一张，另一张传给下队。</p>
                {arena.kinds.map((kind) => {
                  const selected = match.loadout.includes(kind),
                    card = arena.cards[kind];
                  return (
                    <button
                      className="row-action"
                      key={kind}
                      aria-pressed={selected}
                      disabled={!selected && match.loadout.length === 2}
                      onClick={() => session.toggleCard(kind)}
                    >
                      <strong>
                        {card.name}
                        {selected && " · 已选"}
                      </strong>
                      <small>{card.detail}</small>
                    </button>
                  );
                })}
              </>
            )
          ) : (
            team.players.map((p, seat) => (
              <Fragment key={seat}>
                <h3 className="subhead">
                  {!seat && !view ? "你" : p.name} · {seat + 1}P
                </h3>
                {p.hand.map((c, slot) => (
                  <button
                    className="row-action"
                    key={slot}
                    disabled={
                      !!(
                        view ||
                        seat ||
                        c.used ||
                        match.phase !== "playing" ||
                        (c.kind === "gate" ? team.gateRemaining > 0 : p.armed || !p.wallet)
                      )
                    }
                    onClick={() => session.playCard(slot)}
                  >
                    <strong>
                      {arena.cards[c.kind].name} ·{" "}
                      {c.used ? (p.armed === c.kind ? "已就绪" : "已使用") : "可用"}
                    </strong>
                    <small>{arena.cards[c.kind].detail}</small>
                  </button>
                ))}
              </Fragment>
            ))
          ))}
        {panel === "album" &&
          gems.map(([kind, label, src]) => (
            <div className="inventory" key={kind}>
              <img src={src} alt="" />
              <span>{label}</span>
              <small>{team.found.includes(kind as Kind) ? "已收集" : "待收集"}</small>
            </div>
          ))}
        {panel === "rules" && (
          <>
            {!session.online && rulesCopy}
            <button className="primary" onClick={session.dismiss}>
              {match.phase === "ready" ? "返回机台" : "继续对局"}
            </button>
            {(session.online || match.phase === "playing") && (
              <button className="secondary" disabled={session.state.restarting} onClick={() => restart()}>
                重新开局
              </button>
            )}
            {fromBeginning}
            {session.online && rulesCopy}
            {solo && (
              <>
                <button className="secondary" onClick={session.exportHistory}>{session.online ? "导出服务端对局与碰钉记录" : "导出本机对局记录"}</button>
                {session.state.historyStorageFailed && <p className="dialog-copy" role="alert">本机存储不可用或空间已满，请在关闭页面前导出记录。</p>}
                {session.state.historyNotice && <p className="dialog-copy" role="status">{session.state.historyNotice}</p>}
              </>
            )}
            {!document.documentElement.hasAttribute("data-portable") && (
              <a className="classic-link" href="classic.html">
                经典机台
              </a>
            )}
          </>
        )}
        {panel === "result" && (
          <>
            {[...match.teams]
              .sort((a, b) => b.score - a.score)
              .map((t) => (
                <div className="rankline" key={t.name}>
                  <span>
                    第 {1 + match.teams.filter((other) => other.score > t.score).length} 名 · {t.name}
                  </span>
                  <b>{t.score} 分</b>
                </div>
              ))}
            <button className="primary" disabled={session.state.restarting} onClick={() => restart()}>
              再来一局
            </button>
            {fromBeginning}
          </>
        )}
      </div>
    </dialog>
  );
}
