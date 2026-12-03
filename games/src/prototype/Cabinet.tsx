import { towerAnnouncement, TowerMarquee } from "../platform/TowerMarquee";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import board from "../arena/board";
import { arena } from "./rules";
import { createPrototype } from "./machine";
const relations = ["我方", "下家", "上家"],
  colors = ["#99d6bc", "#e89c88", "#cea7d7"];
export function Cabinet() {
  const [session] = useState(createPrototype);
  useSyncExternalStore(session.subscribe, session.getRevision);
  const { match, view, paused, finished, playing, ready, notice, pressed } = session.state;
  const field = useRef<HTMLCanvasElement>(null),
    primary = useRef<HTMLButtonElement>(null),
    pauseButton = useRef<HTMLButtonElement>(null);
  const open = paused || finished;
  useLayoutEffect(() => session.mount(field.current), [session]);
  useLayoutEffect(() => {
    if (open) primary.current.focus();
  }, [open]);
  const here = match.teams[view],
    our = match.teams[0],
    local = our.players[0];
  const rank = (score: number) => 1 + match.teams.filter((t) => t.score > score).length;
  const status = board.towerStatus(here);
  const announcement = towerAnnouncement(here, match.phase);
  const towerStatus = (view ? "观战 · " : "") + status.rear;
  const distance = here.gateRemaining > 0 ? `缓降中 · ${Math.ceil(here.gateRemaining)} 秒` : status.front;
  const seconds = Math.ceil(arena.duration - match.elapsed);
  return (
    <>
      <main className={"machine" + (view ? " spectating" : "")} id="machine">
        <header className="top" inert={open}>
          <div className="brand">
            <svg className="emblem" viewBox="0 0 30 30" fill="none" aria-hidden="true">
              <path
                d="M3 8 9 9 15 6 21 9 27 8 25 16 21 22 15 25 9 22 5 16Z"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <path d="m6 14 8 2-4 3-4-3zm18 0-8 2 4 3 4-3zM12.5 21h5L15 23z" fill="currentColor" />
            </svg>
            COIN BANDIT
          </div>
          <div className="clock-group">
            剩余{" "}
            <time id="clock">
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
            </time>
          </div>
          <button
            className="pause"
            id="pause"
            ref={pauseButton}
            onClick={() => session.pause(true)}
            aria-label="暂停对局"
          >
            <svg className="ico" viewBox="0 0 20 20">
              <path d="M7 4v12M13 4v12" strokeWidth="2.8" />
            </svg>
          </button>
        </header>
        <nav className="scores" inert={open} id="scores" aria-label="三队比分，点击切换机台">
          {[2, 0, 1].map((i) => (
            <button
              key={i}
              className="score"
              style={{ "--team": colors[i] } as React.CSSProperties}
              aria-label={"查看" + relations[i] + "机台"}
              aria-pressed={view === i}
              onClick={() => session.select(i)}
            >
              <span className="teamline">
                {relations[i]} · {match.teams[i].name.replace(/队$/, "")}
              </span>
              <span className="scoreline">
                <b className="value">{match.teams[i].score}</b>
                <span className="rank">第{rank(match.teams[i].score)}</span>
              </span>
            </button>
          ))}
        </nav>
        <section className="stage" inert={open} aria-label="推币机台">
          <canvas
            id="field"
            ref={field}
            role="img"
            aria-label={
              relations[view] +
              "机台。" +
              towerStatus +
              "。" +
              distance +
              (view ? "" : "。移动鼠标或在触屏上拖动以瞄准。")
            }
          ></canvas>
          <div className={"notice" + (notice ? " show" : "")} id="notice" role="status">
            {notice}
          </div>
        </section>
        <div className="status" inert={open}>
          <span hidden={!!announcement}>
            <svg viewBox="0 0 18 18" className="ico">
              <ellipse cx="9" cy="4" rx="6" ry="2.3" />
              <path d="M3 4v8c0 3 12 3 12 0V4M3 8c0 3 12 3 12 0" />
            </svg>
            <b id="towerstatus">{towerStatus}</b>
          </span>
          <TowerMarquee message={announcement} />
          <span id="distance" className="distance">
            {distance}
          </span>
        </div>
        <section className="intel" inert={open} aria-label="上下家手牌">
          <div className="intelhead">
            <span>对手手牌</span>
            <span>1P 手牌</span>
            <span>2P 手牌</span>
          </div>
          <div id="rivals">
            {[2, 1].map((i) => (
              <div key={i} className="oprow">
                <div className="opwho">
                  <span>{match.teams[i].name.replace(/队$/, "")}</span>
                  <small>{relations[i]}</small>
                </div>
                {match.teams[i].players.map((p, seat) => (
                  <div key={seat} className="pair">
                    {p.hand.map((c, j) => (
                      <div key={j} className={"othercard" + (c.used ? " spent" : "")}>
                        <span className="name">{arena.cards[c.kind].name}</span>
                        <span className="usedword" hidden={!c.used}>
                          已用
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>
        <section id="hands" className="hands" inert={open} aria-label="我方四张手牌">
          {our.players.map((p, seat) => (
            <div key={seat} className={seat ? "mate" : "mine"}>
              <div className="handHead">
                <span className="seat">{seat + 1}P</span>
                <span>{seat ? "队友手牌" : "我的手牌"}</span>
              </div>
              <div className="slots">
                {p.hand.map((c, i) => {
                  const armed =
                    c.used &&
                    p.armed === c.kind &&
                    p.hand.findIndex((h) => h.used && h.kind === p.armed) === i;
                  const meta =
                    (c.from === 0 ? "自带" : "传入") + " · " + (armed ? "就绪" : c.used ? "已用" : "可用");
                  return (
                    <button
                      key={i}
                      className={"card" + (armed ? " armed" : c.used ? " used" : "")}
                      disabled={!!(seat || view || c.used || open || (p.armed && c.kind !== "gate"))}
                      onClick={() => session.card(i)}
                      aria-label={arena.cards[c.kind].name + "，" + meta + "。" + arena.cards[c.kind].detail}
                    >
                      <span className="name">{arena.cards[c.kind].name}</span>
                      <small>{meta}</small>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
        <footer className="console" inert={open}>
          <div className="aimzone">
            <div className="aimtitle">
              <label htmlFor="aim">左右瞄准</label>
              <span className="wallet">
                余币 <b id="wallet">{local.wallet}</b>
              </span>
            </div>
            <div className="rangewrap">
              <input
                type="range"
                id="aim"
                min="0"
                max="100"
                value={local.aim}
                disabled={!!view || open}
                onChange={(e) => session.setAim(e.currentTarget.valueAsNumber)}
                aria-label="投币位置"
              />
            </div>
          </div>
          <button
            id="drop"
            className={"drop" + (pressed ? " pressed" : "")}
            disabled={!ready || open || !!view}
            onClick={session.drop}
            aria-label="投币"
          >
            <img src="assets/photo/button.webp" alt="" />
            <span id="dropText">{playing ? "投币" : "投币开始"}</span>
          </button>
          <button className="return" id="home" onClick={() => session.select(0)}>
            返回我方
          </button>
        </footer>
        <div className="cover" id="cover" hidden={!open}>
          <section className="panel" role="dialog" aria-modal="true" aria-labelledby="panelTitle">
            <h1 id="panelTitle">{finished ? "对局结束" : "对局暂停"}</h1>
            <div id="panelBody">
              {finished ? (
                [...match.teams]
                  .sort((a, b) => b.score - a.score)
                  .map((t) => (
                    <div className="resultrow" key={t.name}>
                      <span>
                        第{rank(t.score)} · {t.name.replace(/队$/, "")}（{relations[match.teams.indexOf(t)]}）
                      </span>
                      <b>{t.score}</b>
                    </div>
                  ))
              ) : (
                <>
                  <p>滑动或移动鼠标瞄准，轻按空格投一枚，按住空格连续投币，每次至少间隔 0.7 秒。对准前塔的塔脚，趁推板前进把它推向出口。</p>
                  <p>点上方比分可观战，点自己的可用手牌发动效果。每累计 200 分，后场可再造一座塔。</p>
                </>
              )}
            </div>
            <button
              id="primary"
              ref={primary}
              onClick={() => {
                if (finished) session.reset();
                else session.pause(false);
                requestAnimationFrame(() => pauseButton.current.focus());
              }}
            >
              {finished ? "再玩 48 秒" : "继续对局"}
            </button>
            <button id="secondary" hidden={finished} onClick={session.reset}>
              重新试玩
            </button>
          </section>
        </div>
      </main>
    </>
  );
}
