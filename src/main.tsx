import React from "react";
import ReactDOM from "react-dom/client";
import App, { MiniContextMenuApp, MiniContextSubmenuApp } from "./App";
import ColorPickerOverlay from "./ColorPickerOverlay";

const isMiniContextMenu = new URLSearchParams(window.location.search).has("mini-context-menu");
const isMiniContextSubmenu = new URLSearchParams(window.location.search).has("mini-context-submenu");
const isColorPicker = new URLSearchParams(window.location.search).has("color-picker");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isColorPicker ? (
      <ColorPickerOverlay />
    ) : isMiniContextMenu ? (
      <MiniContextMenuApp />
    ) : isMiniContextSubmenu ? (
      <MiniContextSubmenuApp />
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
