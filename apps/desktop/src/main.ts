import { mount } from "svelte";
import App from "./App.svelte";
import ComputerUseHud from "./lib/computerUse/ComputerUseHud.svelte";
import "@fontsource/geist-sans/400.css";
import "@fontsource/geist-sans/500.css";
import "@fontsource/geist-sans/600.css";
import "@fontsource/geist-mono/400.css";
import "diff2html/bundles/css/diff2html.min.css";
import "./styles.css";
import "./plans.css";
import "./workspaces.css";
import "./themes/index.css";
import "./settings-controls.css";
import "katex/dist/katex.min.css";

const windowRole = new URLSearchParams(window.location.search).get("window");
const Root = windowRole === "computer-use-hud" ? ComputerUseHud : App;

mount(Root, {
  target: document.getElementById("app")!
});
