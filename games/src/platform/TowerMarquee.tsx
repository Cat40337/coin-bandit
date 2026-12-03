import type { Match, Team } from "../core/model";

export function towerAnnouncement(team: Team | undefined, phase: Match["phase"]) {
  if (!team || phase !== "playing") return "";
  const lift =
    team.classicLift ?? team.towers?.find((t) => ["build", "ready", "rise", "release"].includes(t.phase));
  if (lift?.phase === "rise" || lift?.phase === "release") return "金币塔正在升起";
  return lift || team.pendingTowers > 0 ? "金币塔即将升起" : "";
}

export function TowerMarquee({ message }: { message: string }) {
  return (
    <span className="tower-marquee" role="status" aria-atomic="true" hidden={!message}>
      <span className="tower-marquee-label">{message}</span>
      {message && (
        <span className="tower-marquee-track" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <b key={i}>{message}</b>
          ))}
        </span>
      )}
    </span>
  );
}
