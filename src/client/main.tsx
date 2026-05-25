import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@wterm/dom/css";
import { App } from "./App";

const ignoredResizeObserverError = "ResizeObserver loop completed with undelivered notifications";
window.addEventListener(
  "error",
  (event) => {
    if (event.message.includes(ignoredResizeObserverError)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  true,
);

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
