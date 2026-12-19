import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";

function render() {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

// The hosted web demo can't set cross-origin isolation headers (GitHub Pages), so a
// service worker adds them; it takes effect after one reload. Without it the voice
// engine still works, just single-threaded.
const RELOADED = "lektor:coi-reloaded";
if (
  import.meta.env.VITE_WEB_DEMO &&
  !self.crossOriginIsolated &&
  "serviceWorker" in navigator &&
  !sessionStorage.getItem(RELOADED)
) {
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}coi-sw.js`)
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      sessionStorage.setItem(RELOADED, "1");
      location.reload();
    })
    .catch(render);
} else {
  render();
}
