// The boot error trap must be installed before anything else runs.
import "./boot";
import "./styles.css";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App";

// Render the React HUD synchronously so the WebGL canvas exists before the game modules evaluate.
const root = createRoot(document.getElementById("root")!);
flushSync(() => root.render(<App />));

void import("./game/bootstrap");
