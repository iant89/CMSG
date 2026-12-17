import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import "@fontsource/barlow-condensed/latin-500.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<App />);
