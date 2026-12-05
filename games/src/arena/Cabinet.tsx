import { towerAnnouncement, TowerMarquee } from "../platform/TowerMarquee";
import { type ComponentType, type ReactNode, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createSession, type Session } from "./session";
import ArenaBoard from "./board";
import ArenaBumpers from "./pins";
import { Drawer } from "./Drawer";
import type { CoinAudio } from "../solo/coin-audio";

import type { Online } from "../solo/online";
import { ScoreMeter } from "../solo/ScoreMeter";

export function Cabinet({ wheel: Wheel, coinAudio, online, skin }: {
  online?: Online;
  wheel?: ComponentType<{ session: Session; skin?: string }>;
  coinAudio?: () => CoinAudio;
  skin?: { id: string; marquee?: string; plate?: string; switcher: ReactNode };
}) {
  const [session] = useState(() => createSession(!!Wheel, coinAudio?.(), online));
  const { arena, solo } = session;
  useSyncExternalStore(session.subscribe, session.getRevision);
  const { match, view, ready, message, pressed, autoDrop } = session.state;
  const team = match.teams[view],
    player = team.players[0],
    local = match.teams[0].players[0];
  const seconds = solo ? null : Math.max(0, Math.ceil(arena.duration - match.elapsed)),
    tower = ArenaBoard.towerStatus(team);
  const announcement = towerAnnouncement(team, match.phase);
  const raining = !!(team.rainRemaining || team.chute.length);
  const targets = useRef<HTMLCanvasElement>(null),
    tray = useRef<HTMLCanvasElement>(null);
  const minis = useRef<HTMLCanvasElement[]>([]);
  useLayoutEffect(() => {
    ArenaBumpers.setPlate(targets.current, skin?.plate);
  }, [skin?.plate]);
  useLayoutEffect(
    () => session.mount({ targets: targets.current, tray: tray.current, minis: minis.current }),
    [session],
  );
  return (
    <>
      <main className="cabinet" data-skin={skin?.id} aria-label={solo ? "浣熊推币机，单人转盘" : "浣熊推币机，三队双人赛"}>
        <header className="crown">
          <h1>
            <img src={skin?.marquee ?? "assets/arena/marquee.webp"} alt="浣熊推币机" />
          </h1>
          <button
            className="clock"
            id="pause"
            onClick={() => session.openPanel(match.phase === "finished" ? "result" : "rules")}
            title="暂停与玩法"
            aria-label="暂停与玩法"
          >
            {seconds === null ? (match.phase === "ready" ? "玩法" : "暂停") : (
              <>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 6v6l4 2" />
                </svg>
                <time id="clock">
                  {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
                </time>
              </>
            )}
          </button>
          {skin?.switcher}
          <button
            className="sound"
            id="sound"
            aria-label={match.sound ? "关闭音效" : "开启音效"}
            aria-pressed={match.sound}
            onClick={session.toggleSound}
            title="音效"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 9h4l5-4v14l-5-4H3z" fill="currentColor" />
              <path className="waves" d="M15 8c3 2 3 6 0 8m3-11c5 4 5 10 0 14" />
              <path className="mute" d="m16 9 6 6m0-6-6 6" />
            </svg>
          </button>
        </header>
        {Wheel ? <Wheel session={session} skin={skin?.id} /> : <section className="monitors flange" aria-label="对手实时机台">
          {[2, 1].map((i) => {
            const rival = match.teams[i],
              status = ArenaBoard.towerStatus(rival).front;
            return (
              <button
                key={i}
                className={"monitor " + (i === 2 ? "violet" : "red")}
                type="button"
                data-team={i}
                aria-label={`观战${rival.name}，${rival.score} 分，${status}`}
                aria-pressed={view === i}
                onClick={() => session.choose(i)}
              >
                <span className="monitor-head">
                  <span>{rival.name}</span>
                  <b data-score>{rival.score}</b>
                </span>
                <canvas
                  aria-hidden="true"
                  ref={(node) => {
                    minis.current[i - 1] = node;
                  }}
                />
                <span className="monitor-foot">
                  <span data-status>{status}</span>
                  <i aria-hidden="true" />
                </span>
              </button>
            );
          })}
        </section>}
        <div className={online ? "team-rail solo-totals" : "team-rail"}>
          {solo ? <ScoreMeter score={team.score} /> : <div className="team-plate">
            <span id="team-name">
              {(view ? "观战 · " : "我方 · ") + team.name}
            </span>
            <strong id="score">{team.score}</strong>
          </div>}
          {online && (
            <div className="ticket-plate" role="status" aria-atomic="true">
              <div className="ticket-paper">
                <span className="ticket-stub" aria-hidden="true">
                  <img src="assets/arena/ticket-stamp.png" alt="" />
                </span>
                <span className="ticket-print">
                  <span>彩票</span>
                  <span className="ticket-quantity"><strong id="tickets">{session.state.tickets}</strong> 张</span>
                </span>
              </div>
            </div>
          )}
          <button id="home" hidden={!view} onClick={() => session.choose(0)}>
            返回我方
          </button>
        </div>
        {!solo && (
          <section className={"jackpot flange" + (raining ? " paying" : "")} aria-label="分槽积分与金币雨">
            <div className="meter">
              <div className="meter-label">
                <strong id="bonus-title">{raining ? "落币中" : "金币雨"}</strong>
                <span>
                  <b id="charge">{team.charge}</b> / 100
                </span>
              </div>
              <div className="lamps" id="lamps" aria-hidden="true">
                {Array.from({ length: 10 }, (_, i) => (
                  <i key={i} className={team.charge >= (i + 1) * 10 ? "on" : ""} />
                ))}
              </div>
            </div>
            <div className="hopper">
              <strong>奖励 <b>30</b> 枚</strong>
            </div>
          </section>
        )}
        <section className="glass" aria-label="满幅针板与推币台">
          <canvas
            id="targets"
            ref={targets}
            aria-label="移动鼠标或在触屏上拖动以选择投币位置。金币经过针阵，七个分槽从左到右为 1、25、2、10、2、25、1 分。"
          ></canvas>
          <div className="bed">
            <canvas id="tray" ref={tray} aria-label="双层推币台与中空金币塔"></canvas>
            <div className="tower-tags">
              <span id="front-tower">{tower.front}</span>
              <span id="spill-run">{match.phase === "finished" ? "" : arena.spillLabel(team)}</span>
              <span id="rear-tower" hidden={!!announcement}>
                {tower.rear}
              </span>
              <TowerMarquee message={announcement} />
            </div>
            <div id="event" className="event" role="status">
              {message}
            </div>
          </div>
        </section>
        <div className="deck flange">
          <label className="aim">
            <span>落点</span>
            <input
              id="aim"
              type="range"
              min="0"
              max="100"
              value={player.aim}
              disabled={!!view || autoDrop || match.phase === "finished" || (!!online && !ready)}
              onChange={(e) => session.setAim(e.currentTarget.valueAsNumber)}
              aria-label="落点位置"
            />
          </label>
          <div className="wallet">
            <strong>
              <img src="assets/photo/coin.webp" alt="余币" />
              <b id="wallet">{local.wallet}</b>
            </strong>
            <small id="cost">{view ? "观战中" : match.phase === "ready" ? "投币开局" : online && !local.wallet ? "余币用尽" : autoDrop && !local.wallet ? "等待回币" : "每次 1 枚"}</small>
          </div>
          <button
            id="drop"
            type="button"
            onClick={session.drop}
            className={pressed ? "pressed" : ""}
            disabled={!ready || !!view || match.phase === "finished" || !local.wallet}
          >
            投币
          </button>
          {solo && (
            <button
              id="auto-drop"
              type="button"
              aria-pressed={autoDrop}
              aria-keyshortcuts="Space"
              title="空格切换，固定当前落点连续投币"
              disabled={!ready || match.phase === "finished"}
              onClick={session.toggleAutoDrop}
            >
              <span className="auto-switch" aria-hidden="true" />
              自动投币
            </button>
          )}
        </div>
        {!solo && (
          <nav className="drawers flange" aria-label="本队物品">
            <button id="hand" onClick={() => session.openPanel("hand")}>
              <span>
                出战卡牌{" "}
                <b id="hand-count">
                  {match.phase === "ready" ? match.loadout.length : player.hand.filter((c) => !c.used).length}/2
                </b>
              </span>
              <i className="card-pair" aria-hidden="true"></i>
            </button>
            <button id="album" onClick={() => session.openPanel("album")}>
              <span id="album-title">{view ? "对手图鉴" : "我队图鉴"}</span>
              <b id="gem-count">{team.found.length}/3</b>
              <span className="jewels" aria-hidden="true">
                <img src="assets/photo/ruby.webp" alt="" />
                <img src="assets/photo/jade.webp" alt="" />
                <img src="assets/photo/crystal.webp" alt="" />
              </span>
            </button>
          </nav>
        )}
      </main>
      <Drawer session={session} />
    </>
  );
}
