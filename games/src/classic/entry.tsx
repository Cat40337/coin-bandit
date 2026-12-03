import { createRoot } from "react-dom/client";
import { Cabinet } from "./Cabinet";
try {
  const skin = localStorage.getItem("coin-bandit.skin");
  if (["photo", "clear", "pixel"].includes(skin)) {
    document.documentElement.dataset.skin = skin;
    document.documentElement.classList.toggle("enamel-console", skin !== "pixel");
  }
} catch {}
createRoot(document.getElementById("root")).render(<Cabinet />);
