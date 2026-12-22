/** The side panel's entry point: mounts <App /> (see App.tsx). */
import { createRoot } from "react-dom/client";
import "../ui/theme.css";
import { App } from "./App.tsx";

createRoot(document.getElementById("root")!).render(<App />);
