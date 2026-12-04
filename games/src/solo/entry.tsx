import { createRoot } from "react-dom/client";
import { Cabinet } from "../arena/Cabinet";
import { createCoinAudio } from "./coin-audio";
import { WheelConsole } from "./WheelConsole";
import { Online } from "./online";

const root = createRoot(document.getElementById("root"));
const portablePage = location.protocol === "file:" || location.pathname.endsWith(".html");
const practice = portablePage && new URLSearchParams(location.search).has("practice");
const serverURL = new URL("/solo", location.protocol === "file:" ? "http://127.0.0.1" : location.origin);
serverURL.port = "4174";
async function open() {
  if (portablePage && !practice) {
    let previous = false;
    try {
      previous = !!localStorage.getItem("coin-bandit.solo-wheel.v1");
    } catch {}
    if (previous)
      root.render(
        <main className="cabinet">
          <h2>单人转盘</h2>
          <p>这份文件里有此前的离线存档。联网机台按服务端记录续局。</p>
          <a className="primary" href={serverURL.href}>
            进入服务端机台
          </a>
          <a className="secondary" href="?practice=1">
            继续原离线存档
          </a>
        </main>,
      );
    else location.replace(serverURL.href);
    return;
  }
  try {
    const online = practice ? undefined : await Online.open();
    root.render(<Cabinet wheel={WheelConsole} coinAudio={createCoinAudio} online={online} />);
  } catch {
    root.render(
      <main className="cabinet">
        <p role="alert">无法读取服务端机台。请确认已在项目根目录运行 make server，再重试。</p>
        <button className="primary" onClick={open}>
          重新连接原局
        </button>
      </main>,
    );
  }
}
void open();
