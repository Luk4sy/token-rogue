import { createRoot } from "react-dom/client";
import { App } from "./App";
import { parseParams } from "./params";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<App params={parseParams(location.search)} />);
