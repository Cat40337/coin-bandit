import { createRoot } from "react-dom/client";
import { Cabinet } from "../arena/Cabinet";
import { WheelConsole } from "./WheelConsole";

createRoot(document.getElementById("root")).render(<Cabinet wheel={WheelConsole} />);
