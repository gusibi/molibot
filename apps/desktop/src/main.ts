import { mount } from "svelte";
import App from "./App.svelte";
import CaptionWindow from "./lib/miniapps/CaptionWindow.svelte";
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

const windowKind = new URL(window.location.href).searchParams.get("window");
mount(windowKind === "captions" ? CaptionWindow : App, {
  target: document.getElementById("app")!
});
