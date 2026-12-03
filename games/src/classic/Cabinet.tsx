import { towerAnnouncement, TowerMarquee } from "../platform/TowerMarquee";
import { useLayoutEffect, useState, useRef } from "react";
import { mountClassic, type ClassicHUD } from "./machine";
import { Hand } from "./Hand";
import { element } from "./elements";
export function Cabinet() {
  const control = useRef<ReturnType<typeof mountClassic>>(null);
  const [hud, setHUD] = useState<ClassicHUD>(null);
  useLayoutEffect(() => {
    const machine = mountClassic(setHUD);
    control.current = machine;
    return () => {
      machine.dispose();
      control.current = null;
    };
  }, []);
  const match = hud?.match,
    team = match?.teams[hud.view],
    me = match?.teams[0].players[0];
  const ready = match?.phase === "ready",
    done = match?.phase === "finished";
  const blocked = !match || (ready ? match.loadout.length !== 2 : !done && !me.wallet);
  const watching = (hud?.view ?? 0) !== 0;
  function neighbor(side: number) {
    const index = ((hud?.view ?? 0) + side) % 3;
    const label =
      index === 0
        ? "返回我方机台"
        : "查看" + (match?.teams[index].name ?? ["青柚队", "赤焰队", "紫晶队"][index]) + "机台";
    return {
      "data-team": index,
      "aria-label": label,
      title: label,
      onClick: () => control.current?.viewMachine(index),
    };
  }
  const seconds = Math.max(0, Math.ceil(180 - (match?.elapsed ?? 0)));
  const clock = ready
    ? "准备中 · 3:00"
    : done
      ? "对局结束"
      : "剩余 " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  return (
    <>
      <canvas id="skyline" aria-hidden="true"></canvas>
      <header className="masthead">
        <div className="bar">
          <div className="brand">
            <span className="brand-coin clear-only" aria-hidden="true">
              <canvas id="brand-mascot" width="88" height="88"></canvas>
              <img id="photo-badge" src="assets/photo/medallion.webp" alt="" />
            </span>
            <canvas className="raccoon" width="32" height="28" aria-hidden="true"></canvas>
            <span className="brand-text">
              <strong>浣熊街机厅</strong>
              <span className="brand-caption clear-only" aria-hidden="true">
                BANDIT ARCADE
              </span>
              <canvas data-word="BANDIT ARCADE" data-color="#aa96ce" aria-label="Bandit Arcade"></canvas>
            </span>
          </div>
          <nav aria-label="游戏设置">
            <button
              id="sound"
              onClick={() => control.current?.toggleSound()}
              className="nav-button"
              type="button"
              aria-pressed={match?.sound ?? true}
            >
              <span className="icon" data-icon="sound"></span>
              <span className="sound-label">{match?.sound === false ? "音效关" : "音效开"}</span>
            </button>
            <button
              id="help"
              onClick={() => control.current?.openRules()}
              className="nav-button"
              type="button"
            >
              <span className="icon" data-icon="help"></span>
              <span>玩法说明</span>
            </button>
          </nav>
        </div>
      </header>
      <main className={watching ? "watching" : undefined}>
        <div className="game-heading">
          <div className="title">
            <i aria-hidden="true"></i>
            <h1>浣熊推币机</h1>
          </div>
          <div className="heading-tools">
            <span className="online">
              <b></b> 本地 AI 对局
            </span>
            <div className="skin-switch" role="group" aria-label="画面风格">
              <button
                type="button"
                data-skin-choice="photo"
                onClick={() => control.current?.chooseSkin("photo")}
                aria-pressed="true"
              >
                实景版
              </button>
              <button
                type="button"
                data-skin-choice="clear"
                onClick={() => control.current?.chooseSkin("clear")}
                aria-pressed="false"
              >
                清晰版
              </button>
              <button
                type="button"
                data-skin-choice="pixel"
                onClick={() => control.current?.chooseSkin("pixel")}
                aria-pressed="false"
              >
                像素版
              </button>
            </div>
          </div>
        </div>
        <div className="layout">
          <section className="arena-stage" aria-label="三队双人赛机台">
            <div className="machine-row">
              <button type="button" className="neighbor left-neighbor" aria-controls="field" {...neighbor(1)}>
                <canvas className="neighbor-field" width="120" height="196" aria-hidden="true"></canvas>
              </button>
              <section className="cabinet" aria-label="推币机游戏区">
                <img id="panorama-plate" src="assets/cabinet-panorama.jpg" alt="" fetchPriority="high" />
                <img id="photo-plate" src="assets/photo/cabinet.jpg" alt="" fetchPriority="high" />
                <div hidden>
                  <img data-photo-sprite="coin" src="assets/photo/coin.webp" alt="" />
                  <img data-photo-sprite="jade" src="assets/photo/jade.webp" alt="" />
                  <img data-photo-sprite="ruby" src="assets/photo/ruby.webp" alt="" />
                  <img data-photo-sprite="crystal" src="assets/photo/crystal.webp" alt="" />
                  <img id="photo-spout" src="assets/photo/spout.webp" alt="" />
                  <img id="photo-grip" src="assets/photo/grip.webp" alt="" />
                </div>
                <canvas id="pixel-plate" width="480" height="270" aria-hidden="true"></canvas>
                <img id="brass-token" src="assets/brass-token.webp" alt="" hidden />
                <img id="mascot-clear-atlas" src="assets/mascot-clear.webp" alt="" hidden />
                <img id="mascot-pixel-atlas" src="assets/mascot-pixel.webp" alt="" hidden />
                <div className="sign-mascot">
                  <canvas id="marquee-mascot" width="400" height="400" aria-hidden="true"></canvas>
                </div>
                <div className="playfield">
                  <canvas
                    id="field"
                    tabIndex={-1}
                    width="600"
                    height="334"
                    aria-label={
                      watching
                        ? team.name + "实时盘面"
                        : "推币台。左右移动鼠标瞄准，按空格键投币。触屏可轻触或拖动瞄准。"
                    }
                  ></canvas>
                  <div id="feedback" aria-hidden="true"></div>
                </div>
                <div className="machine-hardware">
                  <button
                    id="cab-drop"
                    onClick={() => control.current?.drop()}
                    disabled={blocked}
                    type="button"
                    aria-label={ready ? "开局并投币" : done ? "再来一局" : "机台投币键"}
                    title="投币"
                  >
                    <span aria-hidden="true"></span>
                    <img id="photo-button" src="assets/photo/button.webp" alt="" />
                  </button>
                  <input
                    id="cab-aim"
                    onChange={(e) => control.current?.setAim(e.currentTarget.valueAsNumber)}
                    type="range"
                    min="0"
                    max="100"
                    defaultValue="50"
                    aria-label="机台投币位置"
                  />
                </div>
                <div className="physical-readout">
                  <span>出币口</span>
                  <strong id="gate-phase">高位</strong>
                </div>
              </section>
              <button
                type="button"
                className="neighbor right-neighbor"
                aria-controls="field"
                {...neighbor(2)}
              >
                <canvas className="neighbor-field" width="120" height="196" aria-hidden="true"></canvas>
              </button>
              <div id="station-scores" role="group" aria-label="各台实时积分">
                <svg
                  id="overhead-lights"
                  viewBox="0 0 1672 120"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                ></svg>
                <svg
                  id="score-mounts"
                  viewBox="0 0 1672 941"
                  preserveAspectRatio="none"
                  role="group"
                  aria-label="机台计分屏"
                >
                  <defs></defs>
                </svg>
              </div>
            </div>
            <div className="match-rail">
              <span className="match-mode">三队双人赛</span>
              <div id="watch-bar" hidden={!watching}>
                <strong id="watch-title">{watching ? "观战 · " + team.name : ""}</strong>
                <button id="back-home" onClick={() => control.current?.home()} type="button">
                  返回我方
                </button>
              </div>
              <TowerMarquee message={towerAnnouncement(team, match?.phase)} />
              <span id="spill-run">{!done && hud?.spill}</span>
              <span id="match-result" role="status" hidden={!done}>
                {hud?.result}
              </span>
              <span id="match-clock">{clock}</span>
            </div>
          </section>
          <aside className="dashboard" aria-label="游戏面板">
            <section className="panel hand">
              {hud && (
                <Hand
                  hud={hud}
                  play={(i) => control.current.playCard(i)}
                  icon={(el, k) => control.current?.icon(el, k)}
                />
              )}
              <p id="mate-hand">{hud?.mate}</p>
            </section>
            <section className="panel collection">
              <div className="panel-title">
                <h2>
                  <span className="icon" data-icon="chest"></span>
                  <span id="collection-title">{watching ? team.name + "图鉴" : "我队图鉴"}</span>
                </h2>
                <span className="count" id="count">
                  {team?.found.length ?? 0} / 3
                </span>
              </div>
              <div className="gems">
                <div
                  className={"gem" + (team?.found.includes("jade") ? " found" : "")}
                  data-type="jade"
                  aria-label={"翡翠，" + (team?.found.includes("jade") ? "已收集" : "未收集")}
                >
                  <div className="gem-case">
                    <canvas data-sprite="jade"></canvas>
                  </div>
                  <span>翡翠</span>
                </div>
                <div
                  className={"gem" + (team?.found.includes("ruby") ? " found" : "")}
                  data-type="ruby"
                  aria-label={"红宝石，" + (team?.found.includes("ruby") ? "已收集" : "未收集")}
                >
                  <div className="gem-case">
                    <canvas data-sprite="ruby"></canvas>
                  </div>
                  <span>红宝石</span>
                </div>
                <div
                  className={"gem" + (team?.found.includes("crystal") ? " found" : "")}
                  data-type="crystal"
                  aria-label={"紫水晶，" + (team?.found.includes("crystal") ? "已收集" : "未收集")}
                >
                  <div className="gem-case">
                    <canvas data-sprite="crystal"></canvas>
                  </div>
                  <span>紫水晶</span>
                </div>
              </div>
            </section>
            <section className="panel controls">
              <div className="control-title">
                <h2>
                  <span className="icon" data-icon="control"></span>我的投币口
                </h2>
                <span className="balance" aria-label="我的余额">
                  <canvas data-sprite="coin"></canvas>
                  <b id="wallet">{me?.wallet ?? 100}</b>
                </span>
              </div>
              <div className="aim-title">
                <label htmlFor="aim">投币位置</label>
                <span id="aim-value">50%</span>
              </div>
              <div className="aim-row">
                <button
                  className="nudge"
                  id="aim-left"
                  onClick={() => control.current?.nudge(-5)}
                  aria-label="投币口向左移"
                >
                  <span className="icon" data-icon="left"></span>
                </button>
                <input
                  id="aim"
                  onChange={(e) => control.current?.setAim(e.currentTarget.valueAsNumber)}
                  type="range"
                  min="0"
                  max="100"
                  defaultValue="50"
                />
                <button
                  className="nudge"
                  id="aim-right"
                  onClick={() => control.current?.nudge(5)}
                  aria-label="投币口向右移"
                >
                  <span className="icon" data-icon="right"></span>
                </button>
              </div>
              <button
                id="drop"
                onClick={() => control.current?.drop()}
                disabled={blocked}
                className="drop"
                type="button"
              >
                <canvas data-sprite="coin"></canvas>
                <span id="drop-text">
                  {ready ? "开局并投币" : done ? "再来一局" : me?.wallet === 0 ? "等待回币" : "投入金币"}
                </span>
              </button>
              <div className="cost" id="cost">
                {me?.armed
                  ? hud.cards[me.armed].name + " · 下一投生效"
                  : done
                    ? "重新选牌并组队"
                    : team?.gateRemaining > 0
                      ? "全队缓降闸门生效中"
                      : "每次消耗 1 枚金币"}
              </div>
            </section>
          </aside>
        </div>
        <footer className="foot">
          <div className="keys">
            <span className="icon" data-icon="keyboard"></span>
            <span>左右移动鼠标瞄准</span>
            <kbd>空格</kbd>
            <span>投币，长按连投</span>
          </div>
          <span className="touch-tip">轻触台面可调整投币位置</span>
          <span className="save">
            <i></i>
            <span id="save-state">进度自动保存</span>
          </span>
        </footer>
      </main>
      <dialog id="rules" aria-labelledby="rules-title">
        <div className="dialog-head">
          <h2 id="rules-title">玩法说明</h2>
          <button id="close-help" onClick={() => element("rules").close()} aria-label="关闭玩法说明">
            ×
          </button>
        </div>
        <p>
          三队六人，每队两人共用一台推币机。你与一名 AI 搭档，两支对手队各有两名
          AI。三分钟内团队总分最高者获胜，同分并列。机台上方的红色数码管显示队伍积分，得分时彩灯沿台顶跑一圈。点击左右邻台或它的计分牌，可以观战盘面和两名队员的出牌。点击「返回我方」继续投币。
        </p>
        <ol>
          <li>
            <b>配卡与传牌</b>
            <span>
              每人选两张，开局随机自留一张，另一张传给下一队的一位玩家。三队循环传牌，每人最终两张，每张限用一次。重压和分流影响自己的下一投，缓降影响全队。
            </span>
          </li>
          <li>
            <b>瞄准币堆</b>
            <span>
              在机台上左右移动鼠标，投币口会跟随鼠标。也可用左右方向键微调。手机上轻触或拖动台面即可瞄准。
            </span>
          </li>
          <li>
            <b>投入金币</b>
            <span>
              点击「投入金币」或轻按空格投一枚。按住空格可连续投币，每次至少间隔 0.7 秒。落在另一枚金币正中容易叠住；瞄准币堆侧边，有机会撞落顶层金币。
            </span>
          </li>
          <li>
            <b>金币塔</b>
            <span>
              开局先推前沿的塔。之后每满 200
              分，中央叠塔机逐枚送币。每层六枚，层层交错，满十六层后整塔旋转升起。瞄准塔沿可以叠币，正对圆心的金币可以落进塔内。塔到出口后会倾斜，上层先滑落。一秒内接连落袋的金币会一起计数。升塔位被挡住时，下一座会排队等候。
            </span>
          </li>
          <li>
            <b>收集奖励</b>
            <span>
              出币口会缓缓升降，前沿落低时，金币更容易被推过坡顶。落袋金币每枚为队伍加 10 分，宝石加 100
              分并点亮图鉴。两人各有 100 枚起始币；回收的金币（宝石折 5 枚）轮流进入两人的钱包。
            </span>
          </li>
        </ol>
        <button className="dialog-go" id="play" onClick={() => element("rules").close()}>
          返回机台
        </button>
      </dialog>
      <div id="announce" className="sr-only" role="status" aria-live="polite"></div>
      <div id="station-sign" hidden>
        <button className="station-head" type="button" aria-controls="field">
          <svg className="score-digits" aria-hidden="true"></svg>
        </button>
        <svg>
          <g className="lamp-bank">
            <defs>
              <linearGradient x2="100%" y2="0%">
                <stop offset="0" className="lamp-first"></stop>
                <stop offset=".48" className="lamp-mid"></stop>
                <stop offset="1" className="lamp-last"></stop>
              </linearGradient>
              <mask maskUnits="userSpaceOnUse" x="0" y="0" width="1672" height="130">
                <path
                  className="lamp-tail"
                  fill="none"
                  stroke="#aaa"
                  strokeWidth="22"
                  pathLength="100"
                  strokeDasharray="15 85"
                ></path>
                <path
                  className="lamp-head"
                  fill="none"
                  stroke="white"
                  strokeWidth="22"
                  pathLength="100"
                  strokeDasharray="5 95"
                ></path>
              </mask>
            </defs>
            <path className="lamp-groove"></path>
            <path className="lamp-track" pathLength="100"></path>
            <path className="lamp-runner" pathLength="100"></path>
          </g>
        </svg>
      </div>
    </>
  );
}
