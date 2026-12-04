import { createRoot } from "react-dom/client";
import { Cabinet } from "../arena/Cabinet";
import { createCoinAudio } from "./coin-audio";
import { WheelConsole } from "./WheelConsole";

createRoot(document.getElementById("root")).render(<Cabinet wheel={WheelConsole} coinAudio={createCoinAudio} />);
