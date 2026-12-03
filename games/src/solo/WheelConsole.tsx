import type { CSSProperties } from "react";
import type { Session } from "../arena/session";
import { silverCoin } from "../arena/silver-coin";
import { availableSpins, spinInterval, wheelPrizes } from "../core/wheel";

const colors = ["#ff569c", "#ffab48", "#c3f75c", "#45f6d2", "#65baff", "#cc87ff"];
const lampCount = 36;
const dialLamps = Array.from({ length: lampCount }, (_, i) => {
  const angle = i * 2 * Math.PI / lampCount;
  return <i key={i} style={{
    left: `${50 + 46.8 * Math.sin(angle)}%`,
    top: `${50 - 46.8 * Math.cos(angle)}%`,
    "--lamp": colors[Math.floor(i * colors.length / lampCount)],
    "--phase": i / lampCount - 1,
  } as CSSProperties} />;
});

function Wing({ right = false }: { right?: boolean }) {
  return <div className={right ? "wheel-wing right" : "wheel-wing"} aria-hidden="true"><i /><i /><i /></div>;
}

export function WheelConsole({ session }: { session: Session }) {
  const { match, spinning, wheelAngle } = session.state;
  const spins = availableSpins(match);
  const remaining = spinInterval - match.teams[0].score % spinInterval;
  const prize = match.wheel.lastPrize;
  return (
    <section className="wheel-console" aria-labelledby="wheel-title" data-spinning={spinning}>
      <div className="wheel-stage">
        <Wing />
        <div className="wheel-rim" role="img" aria-label={`六个奖格，分别为 ${wheelPrizes.join("、")} 枚金币`}>
          <div className="wheel-disc" style={{ transform: `rotate(${wheelAngle}deg)` }}>
            {wheelPrizes.map((value, index) => {
              const angle = index * 2 * Math.PI / wheelPrizes.length;
              return <b key={value} aria-hidden="true" data-winning={!spinning && value === prize} style={{
                left: `${50 + 32 * Math.sin(angle)}%`,
                top: `${50 - 32 * Math.cos(angle)}%`,
                transform: `translate(-50%, -50%) rotate(${index * 360 / wheelPrizes.length}deg)`,
              }}>{value}</b>;
            })}
          </div>
          <div className="wheel-lamps" aria-hidden="true">{dialLamps}</div>
          <div className="wheel-hub">{silverCoin && <img src={silverCoin.medallion} alt="" />}</div>
        </div>
        <Wing right />
      </div>
      <div className="wheel-controls">
        <div>
          <h2 id="wheel-title">大转盘</h2>
          <p aria-live="polite">{spinning ? "转盘转动中…" : prize ? `上次开出 ${prize} 枚` : "中奖币落到推台"}</p>
        </div>
        <div className="wheel-progress">
          <strong>每 {spinInterval} 分自动转动</strong>
          <small>{spins > 0 ? `还有 ${spins} 次待转` : `距下次还差 ${remaining} 分`}</small>
        </div>
      </div>
    </section>
  );
}
