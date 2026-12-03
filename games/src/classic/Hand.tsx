import type { ClassicHUD } from "./machine";
import type { Card, CardKind } from "../core/model";

export function Hand({
  hud,
  play,
  icon,
}: {
  hud: ClassicHUD;
  play: (slot: number) => void;
  icon: (el: HTMLElement, kind: string) => void;
}) {
  const { match, view, cards } = hud,
    team = match.teams[view],
    me = team.players[0];
  const ready = match.phase === "ready",
    hands = team.players.flatMap((p) => p.hand);
  const local: (Partial<Card> & Pick<Card, "kind">)[] = ready
    ? (Object.keys(cards) as CardKind[]).map((kind) => ({ kind }))
    : me.hand;
  const count = view
    ? hands.length
      ? "已出 " + hands.filter((c) => c.used).length + " / 4"
      : "待发牌"
    : (ready ? match.loadout.length : me.hand.filter((c) => !c.used).length) + " / 2";
  return (
    <>
      <div className="panel-title">
        <h2 id="hand-title">{view ? team.name + "手牌" : ready ? "出战卡牌" : "我的手牌"}</h2>
        <span className="count" id="hand-count">
          {count}
        </span>
      </div>
      <p id="hand-hint">
        {view
          ? hands.length
            ? "时间为本局的出牌时刻"
            : "开局传牌后显示两名队员的手牌。"
          : ready
            ? "点已携带的牌可换牌，开局随机传出一张。"
            : "点击出牌 · 每张限用一次"}
      </p>
      <div id="cards">
        {view
          ? team.players.map((p, s) => (
              <section className="watch-hand" key={s}>
                <h3>{s + 1} 号位</h3>
                {p.hand.map((c, i) => (
                  <div key={i} className={c.used ? "played" : ""}>
                    <span>{cards[c.kind].name}</span>
                    <span>
                      {c.used ? "已出" : "待出"}
                      {c.used && Number.isFinite(c.usedAt)
                        ? " " +
                          Math.floor(c.usedAt / 60) +
                          ":" +
                          String(Math.floor(c.usedAt) % 60).padStart(2, "0")
                        : ""}
                    </span>
                  </div>
                ))}
              </section>
            ))
          : local.map((c, i) => {
              const selected = match.loadout.includes(c.kind),
                blocked = c.kind === "gate" ? team.gateRemaining > 0 : !!me.armed || !me.wallet;
              const tag = ready
                ? selected
                  ? "已携带"
                  : "选入"
                : c.used
                  ? "已使用"
                  : blocked
                    ? "待用"
                    : c.from === 0
                      ? "自留 · 使用"
                      : "传入 · 使用";
              return (
                <button
                  type="button"
                  key={i}
                  className={"match-card" + (c.used ? " used" : "")}
                  data-slot={i}
                  disabled={!ready && (c.used || blocked || match.phase !== "playing")}
                  aria-pressed={ready ? selected : undefined}
                  onClick={() => play(i)}
                >
                  <span
                    className="card-emblem clear-only"
                    aria-hidden="true"
                    ref={(el) => {
                      if (el && el.dataset.icon !== c.kind) {
                        icon(el, c.kind);
                        el.dataset.icon = c.kind;
                      }
                    }}
                  />
                  <span>
                    <strong>{cards[c.kind].name}</strong>
                    <small>{cards[c.kind].detail}</small>
                  </span>
                  <span className="card-tag">{tag}</span>
                </button>
              );
            })}
      </div>
    </>
  );
}
