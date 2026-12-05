import { useEffect, useRef, type CSSProperties } from "react";
import type { Session } from "../arena/session";
import { availableSpins, spinInterval, wheelPrizes } from "../core/wheel";

function Wing({ right = false }: { right?: boolean }) {
  return <div className={right ? "wheel-wing right" : "wheel-wing"} aria-hidden="true"><i /></div>;
}

function TunnelLights({ spinning }: { spinning: boolean }) {
  const sweep = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const animation = sweep.current.getAnimations()[0];
    if (!animation) return;
    const target = spinning ? 4 : 1;
    const initial = animation.playbackRate;
    if (initial === target) return;
    // Change speed on the same timeline so the lit group never jumps to a different bulb.
    const start = performance.now();
    const ramp = spinning ? 300 : 600;
    let request: number;
    function adjust(now: number) {
      const t = Math.min(1, (now - start) / ramp);
      const eased = t * t * (3 - 2 * t);
      animation.updatePlaybackRate(initial + (target - initial) * eased);
      if (t < 1) request = requestAnimationFrame(adjust);
    }
    request = requestAnimationFrame(adjust);
    return () => cancelAnimationFrame(request);
  }, [spinning]);
  return <div className="tunnel-lights" aria-hidden="true"><span ref={sweep} className="tunnel-sweep" /></div>;
}

export function WheelConsole({ session, skin }: { session: Session; skin?: string }) {
  const { match, spinning, wheelAngle, panel } = session.state;
  const consoleRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = consoleRef.current;
    let inView = true;
    const sync = () => { element.toggleAttribute("data-hidden", !inView || document.hidden); };
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    observer.observe(element);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const spins = availableSpins(match);
  const team = match.teams[0];
  const remaining = spinInterval - team.score % spinInterval;
  const prize = match.wheel.lastPrize;
  const winner = spinning || prize === null ? -1 : wheelPrizes.findIndex(value => value === prize);
  return (
    <section
      className="wheel-console"
      ref={consoleRef}
      aria-labelledby="wheel-title"
      data-spinning={spinning}
      data-paying={team.rainRemaining > 0 || team.chute.length > 0}
      data-covered={!!panel}
    >
      {skin === "pearl" && <TunnelLights spinning={spinning} />}
      <div className="wheel-stage">
        <Wing />
        <div className="wheel-rim" role="img" aria-label={`六个奖格，分别为 ${wheelPrizes.join("、")} 枚金币`}>
          <div className="wheel-disc" data-winner={winner >= 0} style={{
            transform: `rotate(${wheelAngle}deg)`,
            "--winner-start": `${(winner - 0.5) * 360 / wheelPrizes.length}deg`,
          } as CSSProperties}>
            {wheelPrizes.map((value, index) => {
              const angle = index * 2 * Math.PI / wheelPrizes.length;
              return <b key={value} aria-hidden="true" data-winning={!spinning && value === prize} style={{
                left: `${50 + 32 * Math.sin(angle)}%`,
                top: `${50 - 32 * Math.cos(angle)}%`,
                "--sector-angle": `${index * 360 / wheelPrizes.length}deg`,
                "--label-angle": `${index >= 2 && index <= 4 ? 180 : 0}deg`,
              } as CSSProperties}>{value}</b>;
            })}
          </div>
          <div className="wheel-lamps" aria-hidden="true" />
          <div className="wheel-hub"><img src="assets/photo/coin.webp" alt="" /></div>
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
      <div className="wheel-meter" aria-hidden="true">
        <i style={{ transform: `scaleX(${spins > 0 || spinning ? 1 : 1 - remaining / spinInterval})` }} />
      </div>
    </section>
  );
}
