import { useState } from "react";
import { Cabinet } from "../arena/Cabinet";
import { createCoinAudio } from "./coin-audio";
import type { Online } from "./online";
import { WheelConsole } from "./WheelConsole";

type Skin = "pearl" | "neon";
const storageKey = "coin-bandit.solo.skin";
const names = { pearl: "珍珠幻彩", neon: "经典霓虹" };

export function SoloCabinet({ online }: { online?: Online }) {
  const [skin, setSkin] = useState<Skin>(() => {
    try { return localStorage.getItem(storageKey) === "neon" ? "neon" : "pearl"; }
    catch { return "pearl"; }
  });
  const pearl = skin === "pearl";
  const next = pearl ? "neon" : "pearl";
  function switchSkin() {
    setSkin(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Keep the choice for this visit. */ }
  }
  return <Cabinet wheel={WheelConsole} coinAudio={createCoinAudio} online={online} skin={{
    id: skin,
    marquee: pearl ? "assets/solo/pearl/marquee.jpg" : undefined,
    plate: pearl ? "assets/solo/pearl/board.jpg" : undefined,
    switcher: <button type="button" className="skin-key" onClick={switchSkin}
      aria-label={`换肤，当前${names[skin]}，切换为${names[next]}`} title={`切换为${names[next]}`}>换肤</button>,
  }} />;
}
