import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { AriaLiveProvider } from "@/core/a11y/AriaLive";
import { getRouterBasename } from "./core/platform/assetUrl";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter basename={getRouterBasename()}>
      <AriaLiveProvider>
        <App />
      </AriaLiveProvider>
    </BrowserRouter>
  </StrictMode>
);
