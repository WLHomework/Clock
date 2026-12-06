import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  Download,
  Expand,
  Flag,
  Focus,
  Minimize,
  Minus,
  Palette,
  PanelsTopLeft,
  Pause,
  Pencil,
  Pipette,
  Play,
  Power,
  Plus,
  RotateCcw,
  Settings,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { getCurrentWindow, monitorFromPoint, primaryMonitor } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { LogicalPosition, LogicalSize, PhysicalPosition } from "@tauri-apps/api/dpi";
import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { disable as disableAutostart, enable as enableAutostart, isEnabled as isAutostartEnabled } from "@tauri-apps/plugin-autostart";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import "./App.css";
import {
  exportCountdownVideo,
  supportsMp4Export,
  type ExportFrameRate,
  type ExportResolution,
  type ExportTheme,
} from "./videoExport";
type Mode = "countdown" | "stopwatch" | "alarm" | "current";
const MODE_LABELS: Record<Mode, string> = {
  countdown: "倒计时",
  stopwatch: "秒表",
  alarm: "闹钟",
  current: "当前时间",
};
const FONT_SIZES = ["small", "medium", "large", "xlarge"] as const;
const IMMERSIVE_FONT_SIZES = [36, 40, 44, 48, 52] as const;
const TIME_FORMATS = [3, 2, 1, 0, -1] as const;
// -1 is the compact "minutes:seconds" format (no hours, no fraction).
const TIME_FORMAT_LABELS: Record<(typeof TIME_FORMATS)[number], string> = {
  3: "00:00:00.000",
  2: "00:00:00.00",
  1: "00:00:00.0",
  0: "00:00:00",
  [-1]: "00:00",
};
type FontSize = (typeof FONT_SIZES)[number];
type WindowTransitionPhase = "idle" | "hiding" | "scaled" | "settling";
type ThemeChoice = "system" | "light" | "dark" | "oled" | "contrast";
type DisplayColor = "default" | "red" | "orange" | "green" | "teal" | "blue" | "violet" | "pink" | "custom";
type PresetDisplayColor = Exclude<DisplayColor, "custom">;
type PowerPointEndBehavior = "continue" | "pause" | "reset";
type MiniWindowSize = { width: number; height: number };
function isHoverPointer(event: { pointerType: string }) {
  return event.pointerType === "mouse";
}
const EXPORT_RESOLUTIONS: Record<string, ExportResolution> = {
  "720p": { width: 1280, height: 720 },
  "1080p": { width: 1920, height: 1080 },
  portrait: { width: 1080, height: 1920 },
};
const MIN_EXPORT_DIMENSION = 320;
const MAX_EXPORT_DIMENSION = 7680;
const THEME_LABELS: Record<ThemeChoice, string> = {
  system: "跟随系统",
  light: "明亮",
  dark: "深色",
  oled: "OLED 黑色",
  contrast: "高对比",
};
const DISPLAY_COLORS: Record<PresetDisplayColor, { label: string; light: string; dark: string }> = {
  default: { label: "默认", light: "#3d4044", dark: "#e5e7ea" },
  red: { label: "红色", light: "#b42318", dark: "#ff7b72" },
  orange: { label: "橙色", light: "#a24b00", dark: "#ffb55e" },
  green: { label: "绿色", light: "#18794e", dark: "#65d99b" },
  teal: { label: "青色", light: "#087e8b", dark: "#57d7df" },
  blue: { label: "蓝色", light: "#245ea8", dark: "#78aef8" },
  violet: { label: "紫色", light: "#7048a8", dark: "#c3a3f5" },
  pink: { label: "粉色", light: "#a52f65", dark: "#f28bb8" },
};
const PRESET_DISPLAY_COLORS = Object.keys(DISPLAY_COLORS) as PresetDisplayColor[];
const CUSTOM_TEXT_COLORS = ["#111827", "#ffffff", "#b42318", "#a24b00", "#18794e", "#087e8b", "#245ea8", "#7048a8", "#a52f65"];
const CUSTOM_DISPLAY_COLOR_FALLBACK = "#3d4044";
function displayColorLabel(color: DisplayColor) {
  return color === "custom" ? "自定义" : DISPLAY_COLORS[color].label;
}
function resolveDisplayColor(color: DisplayColor, theme: "light" | "dark", custom: string) {
  return color === "custom" ? custom : DISPLAY_COLORS[color][theme];
}
// The custom-text colour picker lives inside the settings popover. A native
// A native colour picker opens an OS dialog that steals focus and collapses
// the menu, so the palette is rendered in-page instead.
type TimeParts = {
  hours: number;
  minutes: number;
  seconds: number;
};
type StopwatchLap = {
  id: number;
  splitMilliseconds: number;
  totalMilliseconds: number;
};
const TIME_PART_KEYS = ["hours", "minutes", "seconds"] as const;
function pad(value: number, length = 2) {
  return Math.floor(value).toString().padStart(length, "0");
}
function wait(milliseconds: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));
}
function nextPaint() {
  return new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}
function formatDuration(milliseconds: number, fractionDigits = 2) {
  const safe = Math.max(0, milliseconds);
  if (fractionDigits < 0) {
    return { main: `${pad(Math.floor(safe / 60_000))}:${pad(Math.floor((safe % 60_000) / 1_000))}`, fraction: "" };
  }
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1_000);
  const fractionValue = fractionDigits === 3 ? Math.floor(safe % 1_000) : fractionDigits === 2 ? Math.floor((safe % 1_000) / 10) : fractionDigits === 1 ? Math.floor((safe % 1_000) / 100) : 0;
  return {
    main: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
    fraction: fractionDigits > 0 ? String(fractionValue).padStart(fractionDigits, "0") : "",
  };
}
function formatCurrentTime(timestamp: number, fractionDigits = 2) {
  const date = new Date(timestamp);
  if (fractionDigits < 0) {
    return { main: `${pad(date.getMinutes())}:${pad(date.getSeconds())}`, fraction: "" };
  }
  const fractionValue = fractionDigits === 3 ? date.getMilliseconds() : fractionDigits === 2 ? Math.floor(date.getMilliseconds() / 10) : fractionDigits === 1 ? Math.floor(date.getMilliseconds() / 100) : 0;
  return {
    main: `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`,
    fraction: fractionDigits > 0 ? String(fractionValue).padStart(fractionDigits, "0") : "",
  };
}
function nextAlarmTimestamp(time: string) {
  const [hours, minutes, seconds = 0] = time.split(":").map(Number);
  const target = new Date();
  target.setHours(hours, minutes, seconds, 0);
  if (target.getTime() <= Date.now()) target.setDate(target.getDate() + 1);
  return target.getTime();
}
let sharedAudioContext: AudioContext | null = null;
function getAudioContext() {
  const AudioContextClass = window.AudioContext;
  if (!AudioContextClass) return null;
  if (!sharedAudioContext || sharedAudioContext.state === "closed") {
    sharedAudioContext = new AudioContextClass();
  }
  // WebView2 may suspend audio contexts until they are resumed by a user gesture.
  void sharedAudioContext.resume();
  return sharedAudioContext;
}
function playAlert(volume: number) {
  const context = getAudioContext();
  if (!context) return;
  [0, 0.38, 0.76].forEach((delay) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 740;
    gain.gain.setValueAtTime(0.0001, context.currentTime + delay);
    gain.gain.exponentialRampToValueAtTime(1 * volume, context.currentTime + delay + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + delay + 0.22);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(context.currentTime + delay);
    oscillator.stop(context.currentTime + delay + 0.24);
  });
}
function playCue(frequency: number, duration: number, volume: number) {
  const context = getAudioContext();
  if (!context) return;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(volume, context.currentTime + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + duration);
}
function playCountdownTick(volume: number) {
  playCue(920, 0.12, 0.65 * volume);
}
function playLapCue(volume: number) {
  playCue(620, 0.18, 0.75 * volume);
}
type MiniContextState = {
  opacity: number;
  theme: "light" | "dark" | "oled" | "contrast";
  mode: Mode;
  running: boolean;
  isFullscreen: boolean;
  soundEnabled: boolean;
  soundVolume: number;
  timeFormatDigits: (typeof TIME_FORMATS)[number];
  displayColor: DisplayColor;
  customDisplayColor: string;
};
type MiniContextAction =
  | { action: "toggle-running" }
  | { action: "reset" }
  | { action: "toggle-sound" }
  | { action: "mode"; value: Mode }
  | { action: "format"; value: (typeof TIME_FORMATS)[number] }
  | { action: "color"; value: DisplayColor }
  | { action: "pick-display-color" }
  | { action: "toggle-immersive" }
  | { action: "toggle-fullscreen" }
  | { action: "exit" };
type MiniContextSubmenuType = "mode" | "format" | "color";
type MiniContextSubmenuOpen = {
  type: MiniContextSubmenuType;
  top: number;
};
type MiniContextSubmenuHover = {
  type: MiniContextSubmenuType;
  hovered: boolean;
};
export function MiniContextMenuApp() {
  const [opacity, setOpacity] = useState(() => {
    const saved = Number(localStorage.getItem("clock-immersive-opacity"));
    return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 1;
  });
  const [theme, setTheme] = useState<MiniContextState["theme"]>(() => {
    const savedTheme = localStorage.getItem("clock-theme");
    if (savedTheme === "dark" || savedTheme === "oled" || savedTheme === "contrast") return savedTheme;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  const [state, setState] = useState<Omit<MiniContextState, "opacity" | "theme">>({
    mode: "countdown",
    running: false,
    isFullscreen: false,
    soundEnabled: true,
    soundVolume: 0.6,
    timeFormatDigits: 2,
    displayColor: "default",
    customDisplayColor: CUSTOM_DISPLAY_COLOR_FALLBACK,
  });
  const [openSubmenu, setOpenSubmenu] = useState<"mode" | "format" | "color" | null>(null);
  const openSubmenuRef = useRef<MiniContextSubmenuType | null>(null);
  const submenuCloseTimerRef = useRef<number | null>(null);
  const lastWindowSizeRef = useRef("");
  const initialReadyRef = useRef(false);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.setProperty("--immersive-opacity", String(opacity));
    localStorage.setItem("clock-immersive-opacity", String(opacity));
  }, [opacity, theme]);
  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const appRoot = document.getElementById("root");
    root.style.backgroundColor = "transparent";
    body.style.backgroundColor = "transparent";
    if (appRoot) appRoot.style.backgroundColor = "transparent";
    return () => {
      root.style.backgroundColor = "";
      body.style.backgroundColor = "";
      if (appRoot) appRoot.style.backgroundColor = "";
    };
  }, []);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let disposed = false;
    let stopState: (() => void) | undefined;
    let stopFocus: (() => void) | undefined;
    let stopSubmenuHover: (() => void) | undefined;
    void listen<MiniContextState>("mini-context-state", (event) => {
      if (disposed) return;
      setOpacity(Math.max(0, Math.min(1, event.payload.opacity)));
      setTheme(event.payload.theme);
      setState({
        mode: event.payload.mode,
        running: event.payload.running,
        isFullscreen: event.payload.isFullscreen,
        soundEnabled: event.payload.soundEnabled,
        soundVolume: event.payload.soundVolume,
        timeFormatDigits: event.payload.timeFormatDigits,
        displayColor: event.payload.displayColor,
        customDisplayColor: event.payload.customDisplayColor,
      });
    }).then((stop) => {
      if (disposed) stop();
      else stopState = stop;
    });
    void getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (!focused) void emitTo("main", "mini-context-menu-blurred");
    }).then((stop) => {
      if (disposed) stop();
      else stopFocus = stop;
    });
    void listen<MiniContextSubmenuHover>("mini-context-submenu-hover", (event) => {
      if (event.payload.hovered) {
        if (submenuCloseTimerRef.current !== null) {
          window.clearTimeout(submenuCloseTimerRef.current);
          submenuCloseTimerRef.current = null;
        }
        return;
      }
      if (openSubmenuRef.current !== event.payload.type) return;
      if (submenuCloseTimerRef.current !== null) window.clearTimeout(submenuCloseTimerRef.current);
      submenuCloseTimerRef.current = window.setTimeout(() => {
        submenuCloseTimerRef.current = null;
        if (openSubmenuRef.current !== event.payload.type) return;
        openSubmenuRef.current = null;
        setOpenSubmenu(null);
        void emitTo("main", "mini-context-submenu-close");
      }, 120);
    }).then((stop) => {
      if (disposed) stop();
      else stopSubmenuHover = stop;
    });
    return () => {
      disposed = true;
      stopState?.();
      stopFocus?.();
      stopSubmenuHover?.();
      if (submenuCloseTimerRef.current !== null) window.clearTimeout(submenuCloseTimerRef.current);
    };
  }, []);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      const menu = document.querySelector<HTMLElement>(".mini-context-menu");
      if (!menu) return;
      const menuBounds = menu.getBoundingClientRect();
      const width = Math.max(1, Math.ceil(menuBounds.right));
      const height = Math.max(1, Math.ceil(menuBounds.bottom));
      const sizeKey = `${width}x${height}`;
      if (sizeKey === lastWindowSizeRef.current) return;
      lastWindowSizeRef.current = sizeKey;
      void (async () => {
        await getCurrentWindow().setSize(new LogicalSize(width, height)).catch(() => undefined);
        if (cancelled || initialReadyRef.current) return;
        initialReadyRef.current = true;
        await emitTo("main", "mini-context-ready").catch(() => undefined);
      })();
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [state.mode, state.running]);
  const changeOpacity = (value: number) => {
    setOpacity(value);
    void emitTo("main", "mini-context-opacity", { opacity: value });
  };
  const sendAction = (action: MiniContextAction) => {
    void emitTo("main", "mini-context-action", action);
    void emitTo("main", "mini-context-submenu-close");
    void getCurrentWindow().close();
  };
  const showSubmenu = (type: MiniContextSubmenuType, button: HTMLButtonElement) => {
    if (submenuCloseTimerRef.current !== null) {
      window.clearTimeout(submenuCloseTimerRef.current);
      submenuCloseTimerRef.current = null;
    }
    if (openSubmenuRef.current === type) return;
    openSubmenuRef.current = type;
    setOpenSubmenu(type);
    const bounds = button.getBoundingClientRect();
    void emitTo("main", "mini-context-submenu-open", { type, top: bounds.top });
  };
  const scheduleSubmenuClose = (type: MiniContextSubmenuType) => {
    if (submenuCloseTimerRef.current !== null) window.clearTimeout(submenuCloseTimerRef.current);
    submenuCloseTimerRef.current = window.setTimeout(() => {
      submenuCloseTimerRef.current = null;
      if (openSubmenuRef.current !== type) return;
      openSubmenuRef.current = null;
      setOpenSubmenu(null);
      void emitTo("main", "mini-context-submenu-close");
    }, 120);
  };
  return (
    <main className="mini-context-window">
      <div className="mini-context-menu" role="menu" aria-label="Mini 菜单">
        {state.mode !== "current" && (
          <button type="button" role="menuitem" onClick={() => sendAction({ action: "toggle-running" })}>
            {state.running ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
            <span>{state.running ? "暂停" : state.mode === "alarm" ? "启用" : "开始"}</span>
            <kbd>Space</kbd>
          </button>
        )}
        {state.mode !== "current" && (
          <button type="button" role="menuitem" onClick={() => sendAction({ action: "reset" })}>
            <RotateCcw size={17} aria-hidden="true" />
            <span>重置</span>
            <kbd>R</kbd>
          </button>
        )}
        <span className="context-separator" role="separator" />
        <button type="button" role="menuitemcheckbox" aria-checked={state.soundEnabled} onClick={() => sendAction({ action: "toggle-sound" })}>
          {state.soundEnabled && state.soundVolume > 0 ? <Volume2 size={17} aria-hidden="true" /> : <VolumeX size={17} aria-hidden="true" />}
          <span>{state.soundEnabled ? "关闭音效" : "开启音效"}</span>
          <kbd>M</kbd>
        </button>
        <div className="mini-context-submenu-wrap">
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={openSubmenu === "mode"}
            onPointerEnter={(event) => {
              if (!isHoverPointer(event)) return;
              showSubmenu("mode", event.currentTarget);
            }}
            onPointerLeave={(event) => {
              if (!isHoverPointer(event)) return;
              scheduleSubmenuClose("mode");
            }}
            onClick={(event) => showSubmenu("mode", event.currentTarget)}
          >
            <PanelsTopLeft size={17} aria-hidden="true" />
            <span>切换模式</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="mini-context-submenu-wrap">
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={openSubmenu === "format"}
            onPointerEnter={(event) => {
              if (!isHoverPointer(event)) return;
              showSubmenu("format", event.currentTarget);
            }}
            onPointerLeave={(event) => {
              if (!isHoverPointer(event)) return;
              scheduleSubmenuClose("format");
            }}
            onClick={(event) => showSubmenu("format", event.currentTarget)}
          >
            <Clock3 size={17} aria-hidden="true" />
            <span>时间格式</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="mini-context-submenu-wrap">
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={openSubmenu === "color"}
            onPointerEnter={(event) => {
              if (!isHoverPointer(event)) return;
              showSubmenu("color", event.currentTarget);
            }}
            onPointerLeave={(event) => {
              if (!isHoverPointer(event)) return;
              scheduleSubmenuClose("color");
            }}
            onClick={(event) => showSubmenu("color", event.currentTarget)}
          >
            <Pipette size={17} aria-hidden="true" />
            <span>数字颜色</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
        <button type="button" role="menuitem" onClick={() => sendAction({ action: "toggle-immersive" })}>
          <Focus size={17} aria-hidden="true" />
          <span>退出沉浸模式</span>
          <kbd>I</kbd>
        </button>
        <button type="button" role="menuitem" onClick={() => sendAction({ action: "toggle-fullscreen" })}>
          {state.isFullscreen ? <Minimize size={17} aria-hidden="true" /> : <Expand size={17} aria-hidden="true" />}
          <span>{state.isFullscreen ? "退出全屏" : "进入全屏"}</span>
          <kbd>F11</kbd>
        </button>
        <span className="context-separator" role="separator" />
        <label className="mini-opacity-control">
          <span>背景透明度</span>
          <output>{Math.round(opacity * 100)}%</output>
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            value={Math.round(opacity * 100)}
            onChange={(event) => changeOpacity(Number(event.target.value) / 100)}
          />
        </label>
        <button className="mini-exit-action" type="button" role="menuitem" onClick={() => sendAction({ action: "exit" })}>
          <Power size={17} aria-hidden="true" />
          <span>退出应用</span>
        </button>
      </div>
    </main>
  );
}
export function MiniContextSubmenuApp() {
  const submenuType = new URLSearchParams(window.location.search).get("type") as MiniContextSubmenuType | null;
  const type: MiniContextSubmenuType = submenuType === "format" || submenuType === "color" ? submenuType : "mode";
  const [theme, setTheme] = useState<MiniContextState["theme"]>(() => {
    const savedTheme = localStorage.getItem("clock-theme");
    if (savedTheme === "dark" || savedTheme === "oled" || savedTheme === "contrast") return savedTheme;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  const [state, setState] = useState<Omit<MiniContextState, "opacity" | "theme">>({
    mode: "countdown",
    running: false,
    isFullscreen: false,
    soundEnabled: true,
    soundVolume: 0.6,
    timeFormatDigits: 2,
    displayColor: "default",
    customDisplayColor: CUSTOM_DISPLAY_COLOR_FALLBACK,
  });
  const lastWindowSizeRef = useRef("");
  const initialReadyRef = useRef(false);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const root = document.documentElement;
    const body = document.body;
    const appRoot = document.getElementById("root");
    root.style.backgroundColor = "transparent";
    body.style.backgroundColor = "transparent";
    if (appRoot) appRoot.style.backgroundColor = "transparent";
    return () => {
      root.style.backgroundColor = "";
      body.style.backgroundColor = "";
      if (appRoot) appRoot.style.backgroundColor = "";
    };
  }, [theme]);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let disposed = false;
    let stopState: (() => void) | undefined;
    let stopFocus: (() => void) | undefined;
    void listen<MiniContextState>("mini-context-state", (event) => {
      if (disposed) return;
      setTheme(event.payload.theme);
      setState({
        mode: event.payload.mode,
        running: event.payload.running,
        isFullscreen: event.payload.isFullscreen,
        soundEnabled: event.payload.soundEnabled,
        soundVolume: event.payload.soundVolume,
        timeFormatDigits: event.payload.timeFormatDigits,
        displayColor: event.payload.displayColor,
        customDisplayColor: event.payload.customDisplayColor,
      });
    }).then((stop) => {
      if (disposed) stop();
      else stopState = stop;
    });
    void getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (!focused) {
        void emitTo("main", "mini-context-submenu-dismissed");
        void getCurrentWindow().close();
      }
    }).then((stop) => {
      if (disposed) stop();
      else stopFocus = stop;
    });
    return () => {
      disposed = true;
      stopState?.();
      stopFocus?.();
    };
  }, []);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    const frame = requestAnimationFrame(() => {
      const menu = document.querySelector<HTMLElement>(".mini-context-submenu");
      if (!menu) return;
      const bounds = menu.getBoundingClientRect();
      const width = Math.max(1, Math.ceil(bounds.right));
      const height = Math.max(1, Math.ceil(bounds.bottom));
      const sizeKey = `${width}x${height}`;
      if (sizeKey === lastWindowSizeRef.current) return;
      lastWindowSizeRef.current = sizeKey;
      void (async () => {
        await getCurrentWindow().setSize(new LogicalSize(width, height)).catch(() => undefined);
        if (initialReadyRef.current) return;
        initialReadyRef.current = true;
        await emitTo("main", "mini-context-submenu-ready").catch(() => undefined);
      })();
    });
    return () => cancelAnimationFrame(frame);
  }, [state.displayColor, state.mode, state.timeFormatDigits, type]);
  const sendAction = (action: MiniContextAction) => {
    void emitTo("main", "mini-context-action", action);
    void emitTo("main", "mini-context-submenu-close");
    void getCurrentWindow().close();
  };
  const isDarkTheme = theme !== "light";
  return (
    <main className="mini-context-window">
      <div
        className={`mini-context-submenu ${type === "color" ? "mini-color-context-submenu" : ""}`}
        role="menu"
        onPointerEnter={() => void emitTo("mini-context-menu", "mini-context-submenu-hover", { type, hovered: true })}
        onPointerLeave={() => void emitTo("mini-context-menu", "mini-context-submenu-hover", { type, hovered: false })}
      >
        {type === "mode" && (Object.keys(MODE_LABELS) as Mode[]).map((item, index) => (
          <button key={item} type="button" role="menuitemradio" aria-checked={item === state.mode} onClick={() => sendAction({ action: "mode", value: item })}>
            <span>{MODE_LABELS[item]}</span>
            <kbd>Ctrl+{index + 1}</kbd>
            {item === state.mode && <Check size={16} aria-hidden="true" />}
          </button>
        ))}
        {type === "format" && TIME_FORMATS.map((item) => (
          <button key={item} type="button" role="menuitemradio" aria-checked={item === state.timeFormatDigits} onClick={() => sendAction({ action: "format", value: item })}>
            <span>{TIME_FORMAT_LABELS[item]}</span>
            {item === state.timeFormatDigits && <Check size={16} aria-hidden="true" />}
          </button>
        ))}
        {type === "color" && PRESET_DISPLAY_COLORS.map((item) => (
          <button key={item} type="button" role="menuitemradio" aria-checked={item === state.displayColor} onClick={() => sendAction({ action: "color", value: item })}>
            <span className="color-option-label">
              <span className="display-color-swatch" style={{ backgroundColor: DISPLAY_COLORS[item][isDarkTheme ? "dark" : "light"] }} aria-hidden="true" />
              {DISPLAY_COLORS[item].label}
            </span>
            {item === state.displayColor && <Check size={16} aria-hidden="true" />}
          </button>
        ))}
        {type === "color" && (
          <div className="color-custom-row">
            <button type="button" role="menuitemradio" aria-checked={state.displayColor === "custom"} onClick={() => sendAction({ action: "color", value: "custom" })}>
              <span className="color-option-label">
                <span className="display-color-swatch" style={{ backgroundColor: state.customDisplayColor }} aria-hidden="true" />
                自定义
              </span>
              {state.displayColor === "custom" && <Check size={16} aria-hidden="true" />}
            </button>
            <button className="display-color-pick" type="button" title="从屏幕取色" aria-label="从屏幕取色" onClick={() => sendAction({ action: "pick-display-color" })}>
              <Pipette size={14} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
function App() {
  const [mode, setMode] = useState<Mode>("countdown");
  const [menuOpen, setMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [formatMenuOpen, setFormatMenuOpen] = useState(false);
  const [colorMenuOpen, setColorMenuOpen] = useState(false);
  const [soundMenuOpen, setSoundMenuOpen] = useState(false);
  const [systemMenuOpen, setSystemMenuOpen] = useState(false);
  const [powerPointMenuOpen, setPowerPointMenuOpen] = useState(false);
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [powerPointEnabled, setPowerPointEnabled] = useState(() => localStorage.getItem("clock-powerpoint-enabled") !== "false");
  const [powerPointAutoStart, setPowerPointAutoStart] = useState(() => localStorage.getItem("clock-powerpoint-auto-start") !== "false");
  const [powerPointResetOnStart, setPowerPointResetOnStart] = useState(() => localStorage.getItem("clock-powerpoint-reset-on-start") === "true");
  const [powerPointEndBehavior, setPowerPointEndBehavior] = useState<PowerPointEndBehavior>(() => {
    const saved = localStorage.getItem("clock-powerpoint-end-behavior");
    return saved === "pause" || saved === "reset" ? saved : "continue";
  });
  const [powerPointOnlyAuto, setPowerPointOnlyAuto] = useState(() => localStorage.getItem("clock-powerpoint-only-auto") !== "false");
  const [healthMenuOpen, setHealthMenuOpen] = useState(false);
  const [customTextMenuOpen, setCustomTextMenuOpen] = useState(false);
  const [healthEnabled, setHealthEnabled] = useState(() => localStorage.getItem("clock-health-enabled") === "true");
  const [waterInterval, setWaterInterval] = useState(() => Number(localStorage.getItem("clock-health-water-interval")) || 45);
  const [standInterval, setStandInterval] = useState(() => Number(localStorage.getItem("clock-health-stand-interval")) || 60);
  const [customText, setCustomText] = useState(() => localStorage.getItem("clock-custom-text") || "");
  const [customTextSize, setCustomTextSize] = useState(() => Number(localStorage.getItem("clock-custom-text-size")) || 24);
  const [customTextColor, setCustomTextColor] = useState(() => localStorage.getItem("clock-custom-text-color") || "");
  const [customTextFont, setCustomTextFont] = useState(() => localStorage.getItem("clock-custom-text-font") || "system-ui");
  const [availableFonts, setAvailableFonts] = useState<string[]>(() => Array.from(new Set(["system-ui", "Microsoft YaHei", "SimSun", "SimHei", "KaiTi", "Arial", "Segoe UI", "Consolas", customTextFont])));
  const [fontPickerOpen, setFontPickerOpen] = useState(false);
  // The native colour dialog is its own window: while it is open the pointer
  // leaves the menu, so the settings panel must not collapse on pointerleave.
  const colorPickerBusyRef = useRef(false);
  const colorPickTargetRef = useRef<"display" | "text">("text");
  const colorPickTimerRef = useRef(0);
  // Microsoft's Chinese IME must never leak keystrokes into the global shortcuts.
  // During a composition the keydown events arrive with keyCode 229 / key "Process"
  // (and some IME builds deliver them with the physical key code and a body target),
  // so track the composition itself instead of trusting the event target alone.
  const composingRef = useRef(false);
  const compositionEndedAtRef = useRef(0);
  const lastCompositionAtRef = useRef(0);
  // A pointerleave swallowed by the IME window must still take effect once the
  // user really moves the pointer off the panel, so re-check after the composition.
  const pendingImeLeaveRef = useRef<{ x: number; y: number } | null>(null);
  const closeTopbarMenusRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const onCompositionStart = () => { composingRef.current = true; lastCompositionAtRef.current = Date.now(); };
    const onCompositionEnd = () => {
      composingRef.current = false;
      compositionEndedAtRef.current = Date.now();
      lastCompositionAtRef.current = Date.now();
      window.setTimeout(() => {
        const pending = pendingImeLeaveRef.current;
        if (!pending) return;
        pendingImeLeaveRef.current = null;
        const hit = document.elementFromPoint(pending.x, pending.y);
        if (!hit?.closest(".system-picker")) closeTopbarMenusRef.current?.();
      }, 800);
    };
    window.addEventListener("compositionstart", onCompositionStart, true);
    window.addEventListener("compositionend", onCompositionEnd, true);
    return () => {
      window.removeEventListener("compositionstart", onCompositionStart, true);
      window.removeEventListener("compositionend", onCompositionEnd, true);
    };
  }, []);
  // The IME candidate window is a topmost OS window: while it is shown over the
  // pointer, WebView2 reports a pointerleave for the element underneath and the
  // top-bar panel would close itself in the middle of a Chinese composition.
  const holdMenusForIme = () =>
    composingRef.current || Date.now() - lastCompositionAtRef.current < 700;
  const rememberImeLeave = (event: { clientX: number; clientY: number }) => {
    pendingImeLeaveRef.current = { x: event.clientX, y: event.clientY };
  };
  const isImeKeyboardEvent = (event: KeyboardEvent) => event.isComposing
    || event.keyCode === 229
    || event.key === "Process"
    || event.key === "Unidentified"
    || composingRef.current
    || Date.now() - compositionEndedAtRef.current < 150;
  const [customTextPosition, setCustomTextPosition] = useState(() => { try { return JSON.parse(localStorage.getItem("clock-custom-text-position") || "null") || { x: 50, y: 72 }; } catch { return { x: 50, y: 72 }; } });
  const [editingCustomText, setEditingCustomText] = useState(false);
  const [customTextDraft, setCustomTextDraft] = useState("");
  const customTextDragRef = useRef<{ pointerId: number; lastX: number; lastY: number; offsetX: number; offsetY: number; startX: number; startY: number } | null>(null);
  const customTextNodeRef = useRef<HTMLDivElement | null>(null);
  const customTextResizeRef = useRef<{ startSize: number; startDistance: number; centerX: number; centerY: number } | null>(null);
  const [customTextSelected, setCustomTextSelected] = useState(false);
  const [customTextStyleMenu, setCustomTextStyleMenu] = useState<{ x: number; y: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [countdownMinutes, setCountdownMinutes] = useState(5);
  const [countdownSeconds, setCountdownSeconds] = useState(0);
  const [countdownLeft, setCountdownLeft] = useState(300_000);
  const [countdownEnd, setCountdownEnd] = useState<number | null>(null);
  const [stopwatchElapsed, setStopwatchElapsed] = useState(0);
  const [stopwatchStart, setStopwatchStart] = useState<number | null>(null);
  const [stopwatchLaps, setStopwatchLaps] = useState<StopwatchLap[]>([]);
  const [alarmTime, setAlarmTime] = useState("09:00:00");
  const [alarmTarget, setAlarmTarget] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(Date.now());
  const [fontSize, setFontSize] = useState<FontSize>(() => {
    return (localStorage.getItem("clock-font-size") as FontSize) || "medium";
  });
  const [immersiveFontSize, setImmersiveFontSize] = useState(() => {
    const saved = Number(localStorage.getItem("clock-immersive-font-size"));
    return IMMERSIVE_FONT_SIZES.includes(saved as (typeof IMMERSIVE_FONT_SIZES)[number]) ? saved : 52;
  });
  const [immersiveOpacity, setImmersiveOpacity] = useState(() => {
    const saved = Number(localStorage.getItem("clock-immersive-opacity"));
    return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 1;
  });
  const [theme, setTheme] = useState<ThemeChoice>(() => {
    const saved = localStorage.getItem("clock-theme") as ThemeChoice | null;
    return saved && saved in THEME_LABELS ? saved : "system";
  });
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem("clock-sound-enabled") !== "false");
  const [soundVolume, setSoundVolume] = useState(() => {
    const raw = localStorage.getItem("clock-sound-volume");
    const saved = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0.6;
  });
  const [displayColor, setDisplayColor] = useState<DisplayColor>(() => {
    const saved = localStorage.getItem("clock-display-color") as DisplayColor | null;
    return saved === "custom" || (saved && saved in DISPLAY_COLORS) ? saved : "default";
  });
  const [customDisplayColor, setCustomDisplayColor] = useState(() => localStorage.getItem("clock-display-custom-color") || CUSTOM_DISPLAY_COLOR_FALLBACK);
  const [timeFormatDigits, setTimeFormatDigits] = useState<(typeof TIME_FORMATS)[number]>(() => {
    const saved = Number(localStorage.getItem("clock-time-format-digits"));
    return TIME_FORMATS.includes(saved as (typeof TIME_FORMATS)[number]) ? (saved as (typeof TIME_FORMATS)[number]) : 2;
  });
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isImmersive, setIsImmersive] = useState(false);
  const [miniPointerActive, setMiniPointerActive] = useState(false);
  const [windowTransition, setWindowTransition] = useState<WindowTransitionPhase>("idle");
  const [windowScale, setWindowScale] = useState(1);
  const [fullscreenControlsVisible, setFullscreenControlsVisible] = useState(true);
  const [topbarHovered, setTopbarHovered] = useState(false);
  const [editingTime, setEditingTime] = useState(false);
  const [timeDraft, setTimeDraft] = useState<TimeParts>({ hours: 0, minutes: 5, seconds: 0 });
  const [focusedTimePart, setFocusedTimePart] = useState<keyof TimeParts | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportResolution, setExportResolution] = useState("1080p");
  const [customExportWidth, setCustomExportWidth] = useState(1920);
  const [customExportHeight, setCustomExportHeight] = useState(1080);
  const [exportFrameRate, setExportFrameRate] = useState<ExportFrameRate>(30);
  const [exportEndHold, setExportEndHold] = useState(2);
  const [exportProgress, setExportProgress] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportStage, setExportStage] = useState<"audio" | "encoding" | "choosing" | "saving">("encoding");
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportToast, setExportToast] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [exportSupported, setExportSupported] = useState<boolean | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [contextModeMenuOpen, setContextModeMenuOpen] = useState(false);
  const [contextFormatMenuOpen, setContextFormatMenuOpen] = useState(false);
  const [contextColorMenuOpen, setContextColorMenuOpen] = useState(false);
  const timeEditorRef = useRef<HTMLDivElement>(null);
  const timeDisplayRef = useRef<HTMLDivElement>(null);
  const clockStageRef = useRef<HTMLElement>(null);
  const [stageFontSize, setStageFontSize] = useState<number | null>(null);
  const customTextInputRef = useRef<HTMLInputElement>(null);
  const customTextSettingsRef = useRef<HTMLInputElement>(null);

  // The settings field is uncontrolled so an IME can compose freely; sync it when
  // the text changes elsewhere (for example after editing the overlay in place).
  useEffect(() => {
    const input = customTextSettingsRef.current;
    if (!input || document.activeElement === input) return;
    if (input.value !== customText) input.value = customText;
  }, [customText]);
  const appRootRef = useRef<HTMLElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const miniContextWindowRef = useRef<WebviewWindow | null>(null);
  const miniContextClosePromiseRef = useRef<Promise<void> | null>(null);
  const miniContextSubmenuWindowRef = useRef<WebviewWindow | null>(null);
  const miniContextSubmenuClosePromiseRef = useRef<Promise<void> | null>(null);
  const miniContextSubmenuRequestRef = useRef(0);
  const alertedRef = useRef(false);
  const controlsHideTimerRef = useRef<number | undefined>(undefined);
  // True while the pointer is on the top bar or one of its menus: auto-hide must wait.
  const controlsPinnedRef = useRef(false);
  const immersiveWindowSizeRef = useRef<MiniWindowSize | null>(null);
  const immersiveWindowPositionRef = useRef<{ x: number; y: number } | null>(null);
  const immersiveWasFullscreenRef = useRef(false);
  const immersiveWasAlwaysOnTopRef = useRef(false);
  const exportAbortRef = useRef<AbortController | null>(null);
  const lastCountdownSecondRef = useRef<number | null>(null);
  const immersivePointerRef = useRef<{
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    started: boolean;
    preparing: boolean;
    scaleFactor: number;
    windowPosition: { x: number; y: number } | null;
  } | null>(null);
  const miniMoveRafRef = useRef(0);
  const miniMoveInFlightRef = useRef(false);
  const miniMovePendingRef = useRef<{ x: number; y: number } | null>(null);
  const immersiveAutoSizeRef = useRef<string | null>(null);
  const immersivePendingPositionRef = useRef<{ x: number; y: number } | null>(null);
  const immersiveEntryPlacementRef = useRef(false);
  const startupMiniHandledRef = useRef(false);
  const modeRef = useRef(mode);
  const runningRef = useRef(running);
  const countdownLeftRef = useRef(countdownLeft);
  const configuredCountdownRef = useRef(300_000);
  const powerPointEnabledRef = useRef(powerPointEnabled);
  const powerPointAutoStartRef = useRef(powerPointAutoStart);
  const powerPointResetOnStartRef = useRef(powerPointResetOnStart);
  const powerPointEndBehaviorRef = useRef(powerPointEndBehavior);
  const powerPointOnlyAutoRef = useRef(powerPointOnlyAuto);
  const countdownStartedByPowerPointRef = useRef(false);
  const toggleRunningRef = useRef<() => void>(() => undefined);
  const resetRef = useRef<() => void>(() => undefined);
  modeRef.current = mode;
  runningRef.current = running;
  countdownLeftRef.current = countdownLeft;
  powerPointEnabledRef.current = powerPointEnabled;
  powerPointAutoStartRef.current = powerPointAutoStart;
  powerPointResetOnStartRef.current = powerPointResetOnStart;
  powerPointEndBehaviorRef.current = powerPointEndBehavior;
  powerPointOnlyAutoRef.current = powerPointOnlyAuto;
  const configuredCountdown = (countdownMinutes * 60 + countdownSeconds) * 1000;
  configuredCountdownRef.current = configuredCountdown;
  const effectiveTheme: ExportTheme = theme === "system" ? (systemDark ? "dark" : "light") : theme;
  const exportDuration = Math.max(0, countdownLeft);
  const selectedExportResolution = exportResolution === "custom"
    ? { width: customExportWidth, height: customExportHeight }
    : EXPORT_RESOLUTIONS[exportResolution];
  const customResolutionError = exportResolution === "custom" && (
    customExportWidth < MIN_EXPORT_DIMENSION || customExportWidth > MAX_EXPORT_DIMENSION
    || customExportHeight < MIN_EXPORT_DIMENSION || customExportHeight > MAX_EXPORT_DIMENSION
  ) ? `宽高必须在 ${MIN_EXPORT_DIMENSION}–${MAX_EXPORT_DIMENSION} 像素之间` : null;
  const scheduleControlsHide = useCallback((delay: number) => {
    window.clearTimeout(controlsHideTimerRef.current);
    const hideIfIdle = () => {
      // Operating the top bar (hover, open menus, picking a font) must never be
      // interrupted by the fullscreen auto-hide: keep pushing the deadline out.
      if (controlsPinnedRef.current) {
        controlsHideTimerRef.current = window.setTimeout(hideIfIdle, 1500);
        return;
      }
      setMenuOpen(false);
      setThemeMenuOpen(false);
      setSoundMenuOpen(false);
      setSystemMenuOpen(false);
      setPowerPointMenuOpen(false);
      setHealthMenuOpen(false);
      setFullscreenControlsVisible(false);
    };
    controlsHideTimerRef.current = window.setTimeout(hideIfIdle, delay);
  }, []);
  const notifyComplete = useCallback(async (message: string) => {
    if (alertedRef.current) return;
    alertedRef.current = true;
    if (soundEnabled && soundVolume > 0) playAlert(soundVolume);
    if ("__TAURI_INTERNALS__" in window) {
      let permitted = await isPermissionGranted();
      if (!permitted) permitted = (await requestPermission()) === "granted";
      if (permitted) sendNotification({ title: "时钟", body: message });
    } else if ("Notification" in window && Notification.permission === "granted") {
      new Notification("时钟", { body: message });
    }
  }, [soundEnabled, soundVolume]);
  useEffect(() => {
    localStorage.setItem("clock-font-size", fontSize);
  }, [fontSize]);
  useEffect(() => {
    localStorage.setItem("clock-immersive-font-size", String(immersiveFontSize));
  }, [immersiveFontSize]);
  useEffect(() => {
    localStorage.setItem("clock-immersive-opacity", String(immersiveOpacity));
  }, [immersiveOpacity]);
  useEffect(() => {
    localStorage.setItem("clock-sound-enabled", String(soundEnabled));
  }, [soundEnabled]);
  useEffect(() => {
    localStorage.setItem("clock-sound-volume", String(soundVolume));
  }, [soundVolume]);
  useEffect(() => {
    localStorage.setItem("clock-powerpoint-enabled", String(powerPointEnabled));
  }, [powerPointEnabled]);
  useEffect(() => {
    localStorage.setItem("clock-powerpoint-auto-start", String(powerPointAutoStart));
  }, [powerPointAutoStart]);
  useEffect(() => {
    localStorage.setItem("clock-powerpoint-reset-on-start", String(powerPointResetOnStart));
  }, [powerPointResetOnStart]);
  useEffect(() => {
    localStorage.setItem("clock-powerpoint-end-behavior", powerPointEndBehavior);
  }, [powerPointEndBehavior]);
  useEffect(() => {
    localStorage.setItem("clock-powerpoint-only-auto", String(powerPointOnlyAuto));
  }, [powerPointOnlyAuto]);
  useEffect(() => {
    localStorage.setItem("clock-health-enabled", String(healthEnabled));
    localStorage.setItem("clock-health-water-interval", String(waterInterval));
    localStorage.setItem("clock-health-stand-interval", String(standInterval));
  }, [healthEnabled, waterInterval, standInterval]);
  useEffect(() => {
    if (!healthEnabled) return;
    const timers = [
      window.setInterval(() => {
        setExportToast({ type: "success", message: "该喝水了" });
        void notifyComplete("喝水提醒");
      }, waterInterval * 60_000),
      window.setInterval(() => {
        setExportToast({ type: "success", message: "起来活动一下" });
        void notifyComplete("久坐提醒：请站立活动");
      }, standInterval * 60_000),
    ];
    return () => timers.forEach(window.clearInterval);
  }, [healthEnabled, notifyComplete, standInterval, waterInterval]);
  useEffect(() => {
    localStorage.setItem("clock-custom-text", customText);
    localStorage.setItem("clock-custom-text-size", String(customTextSize));
    localStorage.setItem("clock-custom-text-color", customTextColor);
    localStorage.setItem("clock-custom-text-position", JSON.stringify(customTextPosition));
    localStorage.setItem("clock-custom-text-font", customTextFont);
  }, [customText, customTextColor, customTextFont, customTextPosition, customTextSize]);

  useEffect(() => {
    const browserFonts = Array.from(document.fonts)
      .map((font) => font.family.replace(/^['"]|['"]$/g, ""))
      .filter(Boolean);
    const mergeFonts = (fonts: string[]) => {
      setAvailableFonts((current) => Array.from(new Set([...current, ...fonts, ...browserFonts, customTextFont])).sort((a, b) => a.localeCompare(b, "zh-CN")));
    };
    void invoke<string[]>("list_system_fonts")
      .then((fonts) => mergeFonts(fonts))
      .catch(() => mergeFonts([]));
  }, []);
  useEffect(() => {
    localStorage.setItem("clock-time-format-digits", String(timeFormatDigits));
  }, [timeFormatDigits]);
  useEffect(() => {
    localStorage.setItem("clock-display-color", displayColor);
  }, [displayColor]);
  useEffect(() => {
    localStorage.setItem("clock-display-custom-color", customDisplayColor);
  }, [customDisplayColor]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const effectiveTheme = theme === "system" ? (systemDark ? "dark" : "light") : theme;
    document.documentElement.dataset.theme = effectiveTheme;
    const backgroundColors = {
      light: "#fafbfc",
      dark: "#18191b",
      oled: "#000000",
      contrast: "#000000",
    };
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      ?.setAttribute("content", backgroundColors[effectiveTheme]);
    localStorage.setItem("clock-theme", theme);
  }, [systemDark, theme]);
  useEffect(() => {
    if (!exportOpen) return;
    setExportSupported(null);
    if (customResolutionError) {
      setExportSupported(false);
      return;
    }
    void supportsMp4Export(selectedExportResolution).then(setExportSupported);
  }, [customResolutionError, exportOpen, selectedExportResolution.height, selectedExportResolution.width]);
  useEffect(() => {
    if (!exportToast) return;
    const timer = window.setTimeout(() => setExportToast(null), 4_500);
    return () => window.clearTimeout(timer);
  }, [exportToast]);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    void isAutostartEnabled().then(setAutostartEnabled).catch(() => undefined);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const appRoot = document.getElementById("root");
    if (isImmersive) {
      root.style.backgroundColor = "transparent";
      body.style.backgroundColor = "transparent";
      if (appRoot) appRoot.style.backgroundColor = "transparent";
      return;
    }
    root.style.backgroundColor = "";
    body.style.backgroundColor = "";
    if (appRoot) appRoot.style.backgroundColor = "";
  }, [isImmersive]);
  useEffect(() => {
    if (!contextMenu) return;
    const frame = requestAnimationFrame(() => {
      const bounds = contextMenuRef.current?.getBoundingClientRect();
      if (!bounds) return;
      const x = Math.max(8, Math.min(contextMenu.x, window.innerWidth - bounds.width - 8));
      const y = Math.max(8, Math.min(contextMenu.y, window.innerHeight - bounds.height - 8));
      if (x !== contextMenu.x || y !== contextMenu.y) setContextMenu({ x, y });
    });
    const close = () => {
      setContextMenu(null);
      setContextModeMenuOpen(false);
    };
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [contextMenu, isImmersive]);
  useEffect(() => {
    const closeContextMenuWithEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !contextMenu) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setContextMenu(null);
      setContextModeMenuOpen(false);
    };
    window.addEventListener("keydown", closeContextMenuWithEscape, true);
    return () => window.removeEventListener("keydown", closeContextMenuWithEscape, true);
  }, [contextMenu]);
  useEffect(() => {
    const closeExportWithEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !exportOpen || exporting) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setExportOpen(false);
    };
    window.addEventListener("keydown", closeExportWithEscape, true);
    return () => window.removeEventListener("keydown", closeExportWithEscape, true);
  }, [exportOpen, exporting]);
  useEffect(() => {
    controlsPinnedRef.current = topbarHovered || menuOpen || themeMenuOpen || soundMenuOpen
      || systemMenuOpen || powerPointMenuOpen || healthMenuOpen || customTextMenuOpen || fontPickerOpen;
    if (!isFullscreen || !controlsPinnedRef.current) return;
    setFullscreenControlsVisible(true);
    scheduleControlsHide(6000);
  }, [customTextMenuOpen, fontPickerOpen, healthMenuOpen, isFullscreen, menuOpen, powerPointMenuOpen, scheduleControlsHide, soundMenuOpen, systemMenuOpen, themeMenuOpen, topbarHovered]);
  useEffect(() => {
    window.clearTimeout(controlsHideTimerRef.current);
    if (!isFullscreen) {
      setFullscreenControlsVisible(true);
      return;
    }
    setFullscreenControlsVisible(true);
    scheduleControlsHide(menuOpen || themeMenuOpen || soundMenuOpen || systemMenuOpen ? 6000 : 2500);
    return () => window.clearTimeout(controlsHideTimerRef.current);
  }, [isFullscreen, menuOpen, scheduleControlsHide, soundMenuOpen, systemMenuOpen, themeMenuOpen]);
  useEffect(() => {
    if (!editingTime || !focusedTimePart) return;
    timeEditorRef.current
      ?.querySelector<HTMLInputElement>(`input[data-time-part="${focusedTimePart}"]`)
      ?.focus();
  }, [editingTime, focusedTimePart]);
  useEffect(() => {
    if (!editingCustomText) return;
    customTextInputRef.current?.focus();
    customTextInputRef.current?.select();
  }, [editingCustomText]);
  useEffect(() => {
    if (!customTextStyleMenu) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setCustomTextStyleMenu(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [customTextStyleMenu]);
  useEffect(() => {
    if (mode !== "current" || windowTransition !== "idle") return;
    setCurrentTime(Date.now());
    const interval = window.setInterval(() => setCurrentTime(Date.now()), 30);
    return () => window.clearInterval(interval);
  }, [mode, windowTransition]);
  useEffect(() => {
    if (mode !== "alarm" || running) return;
    setCurrentTime(Date.now());
    const interval = window.setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [mode, running]);
  const beginTimeEdit = (initialPart: keyof TimeParts = "hours") => {
    if (running || (mode !== "countdown" && mode !== "alarm")) return;
    if (mode === "countdown") {
      const totalSeconds = Math.floor(countdownLeft / 1000);
      setTimeDraft({
        hours: Math.floor(totalSeconds / 3600),
        minutes: Math.floor((totalSeconds % 3600) / 60),
        seconds: totalSeconds % 60,
      });
    } else {
      const [hours, minutes, seconds = 0] = alarmTime.split(":").map(Number);
      setTimeDraft({ hours, minutes, seconds });
    }
    setFocusedTimePart(initialPart);
    setEditingTime(true);
  };
  const commitTimeEdit = () => {
    if (!editingTime) return;
    if (mode === "countdown") {
      const totalSeconds = timeDraft.hours * 3600 + timeDraft.minutes * 60 + timeDraft.seconds;
      setCountdownMinutes(timeDraft.hours * 60 + timeDraft.minutes);
      setCountdownSeconds(timeDraft.seconds);
      setCountdownLeft(totalSeconds * 1000);
    } else if (mode === "alarm") {
      setAlarmTime(`${pad(timeDraft.hours)}:${pad(timeDraft.minutes)}:${pad(timeDraft.seconds)}`);
    }
    setFocusedTimePart(null);
    setEditingTime(false);
  };
  const cancelTimeEdit = () => {
    setFocusedTimePart(null);
    setEditingTime(false);
  };
  const beginCustomTextEdit = () => {
    customTextDragRef.current = null;
    setCustomTextDraft(customText);
    setEditingCustomText(true);
  };
  const releaseColorPickerMenu = () => {
    window.clearTimeout(colorPickTimerRef.current);
    colorPickTimerRef.current = window.setTimeout(() => {
      colorPickerBusyRef.current = false;
    }, 300);
  };
  const beginCustomTextColorPick = () => {
    colorPickerBusyRef.current = true;
    window.clearTimeout(colorPickTimerRef.current);
    colorPickTimerRef.current = window.setTimeout(() => {
      colorPickerBusyRef.current = false;
    }, 30_000);
  };
  useEffect(() => {
    // The native picker closes when the window gets focus back.
    const release = () => {
      if (!colorPickerBusyRef.current) return;
      releaseColorPickerMenu();
    };
    window.addEventListener("focus", release);
    return () => {
      window.removeEventListener("focus", release);
      window.clearTimeout(colorPickTimerRef.current);
    };
  }, []);
  useEffect(() => {
    const picked = listen<string>("color-picked", (event) => {
      if (colorPickTargetRef.current === "display") {
        setCustomDisplayColor(event.payload);
        setDisplayColor("custom");
      } else {
        setCustomTextColor(event.payload);
      }
      releaseColorPickerMenu();
    });
    const cancelled = listen("color-picked-cancelled", () => {
      releaseColorPickerMenu();
    });
    return () => {
      void picked.then((unlisten) => unlisten());
      void cancelled.then((unlisten) => unlisten());
    };
  }, []);
  const openScreenColorPicker = async (target: "display" | "text" = "text") => {
    // The magnifier lives in its own full-screen window, so the clock itself
    // stays exactly where it is while the colour is being picked.
    colorPickTargetRef.current = target;
    beginCustomTextColorPick();
    try {
      // The clock window is intentionally left visible; the magnifier is its own window.
      const overlay = new WebviewWindow("color-picker", {
        url: "index.html?color-picker=1",
        decorations: false,
        transparent: true,
        shadow: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: false,
        visible: false,
        focus: true,
      });
      overlay.once("tauri://error", () => {
        releaseColorPickerMenu();
      });
    } catch (error) {
      console.warn("screen colour pick failed", error);
      releaseColorPickerMenu();
    }
  };
  const commitCustomTextEdit = () => {
    setCustomText(customTextDraft);
    setEditingCustomText(false);
  };
  const cancelCustomTextEdit = () => {
    setEditingCustomText(false);
  };
  // Selecting the overlay shows a frame with corner handles; dragging a handle
  // scales the font size, because a text label has no separate box to resize.
  const beginCustomTextResize = (event: React.PointerEvent<HTMLElement>) => {
    const node = customTextNodeRef.current;
    if (!node) return;
    const nodeBounds = node.getBoundingClientRect();
    const centerX = nodeBounds.left + nodeBounds.width / 2;
    const centerY = nodeBounds.top + nodeBounds.height / 2;
    customTextResizeRef.current = {
      startSize: customTextSize,
      startDistance: Math.max(12, Math.hypot(event.clientX - centerX, event.clientY - centerY)),
      centerX,
      centerY,
    };
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveCustomTextResize = (event: React.PointerEvent<HTMLElement>) => {
    const resize = customTextResizeRef.current;
    if (!resize) return;
    const ratio = Math.hypot(event.clientX - resize.centerX, event.clientY - resize.centerY) / resize.startDistance;
    setCustomTextSize(Math.max(12, Math.min(240, Math.round(resize.startSize * ratio))));
  };
  const endCustomTextResize = (event: React.PointerEvent<HTMLElement>) => {
    customTextResizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const moveCustomText = (event: React.PointerEvent<HTMLElement>) => {
    const drag = customTextDragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const parent = event.currentTarget.parentElement;
    if (!parent) return;
    const maxX = (parent.clientWidth * (100 - drag.startX)) / 100;
    const minX = -(parent.clientWidth * drag.startX) / 100;
    const maxY = (parent.clientHeight * (100 - drag.startY)) / 100;
    const minY = -(parent.clientHeight * drag.startY) / 100;
    drag.offsetX = Math.max(minX, Math.min(maxX, drag.offsetX + event.clientX - drag.lastX));
    drag.offsetY = Math.max(minY, Math.min(maxY, drag.offsetY + event.clientY - drag.lastY));
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    event.currentTarget.style.setProperty("--custom-text-drag-x", `${Math.round(drag.offsetX)}px`);
    event.currentTarget.style.setProperty("--custom-text-drag-y", `${Math.round(drag.offsetY)}px`);
  };

  const endCustomTextDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = customTextDragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    customTextDragRef.current = null;
    const node = event.currentTarget;
    const parent = node.parentElement;
    node.classList.remove("is-dragging");
    node.style.removeProperty("--custom-text-drag-x");
    node.style.removeProperty("--custom-text-drag-y");
    if (drag.offsetX !== 0 || drag.offsetY !== 0) {
      if (parent) {
        setCustomTextPosition({
          x: Math.max(0, Math.min(100, drag.startX + (drag.offsetX / parent.clientWidth) * 100)),
          y: Math.max(0, Math.min(100, drag.startY + (drag.offsetY / parent.clientHeight) * 100)),
        });
      }
    }
    if (node.hasPointerCapture(event.pointerId)) node.releasePointerCapture(event.pointerId);
  };

  const openCustomTextStyleMenu = (event: ReactMouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setCustomTextSelected(true);
    closeContextMenu();
    closeTopbarMenus();
    const menuWidth = 252;
    const menuHeight = 288;
    setCustomTextStyleMenu({
      x: Math.max(8, Math.min(window.innerWidth - menuWidth - 8, event.clientX)),
      y: Math.max(8, Math.min(window.innerHeight - menuHeight - 8, event.clientY)),
    });
  };
  const removeCustomText = () => {
    setCustomText("");
    setCustomTextSelected(false);
    setCustomTextStyleMenu(null);
  };
  const handleClockStageDoubleClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (isImmersive || customText || editingTime) return;
    const target = event.target as HTMLElement;
    if (target.closest(".custom-text-layer, .time-display, button, input, select, textarea, a")) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const x = Math.max(0, Math.min(100, ((event.clientX - bounds.left) / bounds.width) * 100));
    const y = Math.max(0, Math.min(100, ((event.clientY - bounds.top) / bounds.height) * 100));
    setCustomTextPosition({ x, y });
    setCustomTextDraft("");
    setEditingCustomText(true);
  };
  const updateTimePart = (part: keyof TimeParts, rawValue: string) => {
    const max = part === "hours" ? (mode === "alarm" ? 23 : 99) : 59;
    const numeric = Number(rawValue.replace(/\D/g, ""));
    setTimeDraft((draft) => ({ ...draft, [part]: Math.min(max, Number.isFinite(numeric) ? numeric : 0) }));
  };
  const stepTimePart = (part: keyof TimeParts, direction: -1 | 1) => {
    const max = part === "hours" ? (mode === "alarm" ? 23 : 99) : 59;
    setTimeDraft((draft) => {
      const next = draft[part] + direction;
      return { ...draft, [part]: next < 0 ? max : next > max ? 0 : next };
    });
  };
  const handleTimeInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>, part: keyof TimeParts) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      stepTimePart(part, event.key === "ArrowUp" ? 1 : -1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      commitTimeEdit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancelTimeEdit();
    }
  };
  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const now = Date.now();
      if (mode === "countdown" && countdownEnd !== null) {
        const next = Math.max(0, countdownEnd - now);
        const wholeSeconds = Math.ceil(next / 1_000);
        if (
          soundEnabled
          && soundVolume > 0
          && wholeSeconds > 0
          && lastCountdownSecondRef.current !== null
          && wholeSeconds < lastCountdownSecondRef.current
        ) {
          playCountdownTick(soundVolume);
        }
        lastCountdownSecondRef.current = wholeSeconds;
        if (next === 0) {
          countdownLeftRef.current = 0;
          runningRef.current = false;
          setCountdownLeft(0);
          setCountdownEnd(null);
          setRunning(false);
          notifyComplete("倒计时结束");
          return;
        }
        if (windowTransition === "idle") setCountdownLeft(next);
      }
      if (mode === "stopwatch" && stopwatchStart !== null && windowTransition === "idle") {
        setStopwatchElapsed(now - stopwatchStart);
      }
      if (mode === "alarm" && alarmTarget !== null) {
        if (windowTransition === "idle") {
          setCurrentTime((previous) => Math.floor(previous / 1000) === Math.floor(now / 1000) ? previous : now);
        }
        if (now >= alarmTarget) {
          setRunning(false);
          notifyComplete("闹钟时间到了");
          return;
        }
      }
    };
    tick();
    const interval = window.setInterval(tick, 30);
    return () => window.clearInterval(interval);
  }, [alarmTarget, countdownEnd, mode, notifyComplete, running, soundEnabled, soundVolume, stopwatchStart, windowTransition]);
  const toggleRunning = useCallback(() => {
    if (mode === "current") return;
    alertedRef.current = false;
    const now = Date.now();
    if (running) {
      if (mode === "countdown" && countdownEnd !== null) {
        setCountdownLeft(Math.max(0, countdownEnd - now));
        setCountdownEnd(null);
        lastCountdownSecondRef.current = null;
      }
      if (mode === "stopwatch" && stopwatchStart !== null) {
        setStopwatchElapsed(now - stopwatchStart);
        setStopwatchStart(null);
      }
      setRunning(false);
      return;
    }
    if (mode === "countdown") {
      countdownStartedByPowerPointRef.current = false;
      const duration = countdownLeftRef.current > 0 ? countdownLeftRef.current : configuredCountdown;
      if (duration <= 0) return;
      setCountdownLeft(duration);
      setCountdownEnd(now + duration);
      lastCountdownSecondRef.current = Math.ceil(duration / 1_000);
    } else if (mode === "stopwatch") {
      setStopwatchStart(now - stopwatchElapsed);
    } else {
      setAlarmTarget(nextAlarmTimestamp(alarmTime));
      setCurrentTime(now);
      if (!("__TAURI_INTERNALS__" in window) && "Notification" in window && Notification.permission === "default") {
        void Notification.requestPermission();
      }
    }
    setRunning(true);
  }, [alarmTime, configuredCountdown, countdownEnd, mode, running, stopwatchElapsed, stopwatchStart]);
  toggleRunningRef.current = toggleRunning;
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let disposed = false;
    const unlistenPromises: Promise<() => void>[] = [];
    const startCountdownFromPowerPoint = () => {
      if (disposed || !powerPointEnabledRef.current || !powerPointAutoStartRef.current || modeRef.current !== "countdown") return false;
      if (powerPointResetOnStartRef.current) {
        const duration = configuredCountdownRef.current;
        if (duration <= 0) return false;
        countdownLeftRef.current = duration;
        lastCountdownSecondRef.current = Math.ceil(duration / 1_000);
        setCountdownLeft(duration);
        setCountdownEnd(Date.now() + duration);
        runningRef.current = true;
        setRunning(true);
        countdownStartedByPowerPointRef.current = true;
        return true;
      }
      if (runningRef.current || countdownLeftRef.current <= 0) return false;
      runningRef.current = true;
      toggleRunningRef.current();
      countdownStartedByPowerPointRef.current = true;
      return true;
    };
    const pauseCountdownForPowerPointEnd = () => {
      if (disposed || !powerPointEnabledRef.current || powerPointEndBehaviorRef.current === "continue" || modeRef.current !== "countdown") return;
      if (powerPointOnlyAutoRef.current && !countdownStartedByPowerPointRef.current) return;
      const behavior = powerPointEndBehaviorRef.current;
      countdownStartedByPowerPointRef.current = false;
      if (behavior === "reset") resetRef.current();
      else if (runningRef.current) {
        runningRef.current = false;
        toggleRunningRef.current();
      }
    };
    unlistenPromises.push(listen("powerpoint-slideshow-started", () => {
      startCountdownFromPowerPoint();
    }).then((stop) => {
      if (disposed) stop();
      else {
          void invoke<boolean>("slideshow_active").then((active) => {
          if (active) startCountdownFromPowerPoint();
        });
      }
      return stop;
    }));
    unlistenPromises.push(listen("powerpoint-slideshow-stopped", () => {
      pauseCountdownForPowerPointEnd();
    }));
    return () => {
      disposed = true;
      void Promise.all(unlistenPromises).then((stops) => stops.forEach((stop) => stop()));
    };
  }, []);
  const reset = useCallback(() => {
    countdownStartedByPowerPointRef.current = false;
    setRunning(false);
    alertedRef.current = false;
    setCountdownEnd(null);
    lastCountdownSecondRef.current = null;
    setStopwatchStart(null);
    setAlarmTarget(null);
    if (mode === "countdown") setCountdownLeft(configuredCountdown);
    if (mode === "stopwatch") {
      setStopwatchElapsed(0);
      setStopwatchLaps([]);
    }
  }, [configuredCountdown, mode]);
  resetRef.current = reset;
  const recordStopwatchLap = () => {
    if (mode !== "stopwatch" || !running || stopwatchStart === null) return;
    const totalMilliseconds = Math.max(0, Date.now() - stopwatchStart);
    if (soundEnabled && soundVolume > 0) playLapCue(soundVolume);
    setStopwatchElapsed(totalMilliseconds);
    setStopwatchLaps((laps) => {
      const previousTotal = laps[laps.length - 1]?.totalMilliseconds ?? 0;
      return [...laps, {
        id: laps.length + 1,
        splitMilliseconds: totalMilliseconds - previousTotal,
        totalMilliseconds,
      }];
    });
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || isImeKeyboardEvent(event)) return;
      const target = event.target as HTMLElement;
      if (target.matches("input, button, select, textarea, [contenteditable='true']")) return;
      if (document.activeElement?.matches("input, select, textarea, [contenteditable='true']")) return;
      if (event.code === "Space") {
        event.preventDefault();
        toggleRunning();
      } else if (event.code === "KeyR" && mode !== "current") {
        event.preventDefault();
        reset();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode, reset, toggleRunning]);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) {
      const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
      document.addEventListener("fullscreenchange", onFullscreenChange);
      return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
    }
    const appWindow = getCurrentWindow();
    let disposed = false;
    let unlisten: (() => void) | undefined;
    let resizeTimer: number | undefined;
    void appWindow.isFullscreen().then(setIsFullscreen);
    void appWindow.onResized(async () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(async () => {
        setIsFullscreen(await appWindow.isFullscreen());
        const scaleFactor = await appWindow.scaleFactor().catch(() => 1);
        const logicalWindowSize = (await appWindow.outerSize()).toLogical(scaleFactor);
        if (isImmersive && logicalWindowSize.width >= 120 && logicalWindowSize.height >= 60) {
          localStorage.setItem("clock-immersive-window-size", JSON.stringify({
            width: Math.round(logicalWindowSize.width),
            height: Math.round(logicalWindowSize.height),
          }));
        }
      }, 120);
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => {
      disposed = true;
      window.clearTimeout(resizeTimer);
      unlisten?.();
    };
  }, [isImmersive]);
  const toggleFullscreen = async () => {
    if (windowTransition !== "idle") return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const previousSize = { width: window.innerWidth, height: window.innerHeight };
    setWindowTransition("hiding");
    if (!reduceMotion) {
      await nextPaint();
      await wait(70);
    }
    try {
      if ("__TAURI_INTERNALS__" in window) {
        const appWindow = getCurrentWindow();
        const next = !isFullscreen;
        await appWindow.setFullscreen(next);
        setIsFullscreen(next);
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
      if (reduceMotion) return;
      await nextPaint();
      const widthRatio = previousSize.width / window.innerWidth;
      const heightRatio = previousSize.height / window.innerHeight;
      setWindowScale(Math.min(2, Math.max(0.45, Math.min(widthRatio, heightRatio))));
      setWindowTransition("scaled");
      await nextPaint();
      setWindowTransition("settling");
      await wait(250);
    } catch {
      if ("__TAURI_INTERNALS__" in window) {
        setIsFullscreen(await getCurrentWindow().isFullscreen());
      } else {
        setIsFullscreen(false);
      }
    } finally {
      setWindowScale(1);
      setWindowTransition("idle");
    }
  };
  const toggleFullscreenFromMini = async () => {
    if (!isImmersive) {
      await toggleFullscreen();
      return;
    }
    const wasFullscreenBeforeMini = immersiveWasFullscreenRef.current;
    await toggleImmersive();
    if (!wasFullscreenBeforeMini) {
      await toggleFullscreen();
    }
  };
  useEffect(() => {
    const exitFullscreenWithEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || exportOpen || !isFullscreen || windowTransition !== "idle") return;
      const target = event.target as HTMLElement;
      if (target.matches("input, textarea, [contenteditable='true']")) return;
      event.preventDefault();
      void toggleFullscreen();
    };
    window.addEventListener("keydown", exitFullscreenWithEscape);
    return () => window.removeEventListener("keydown", exitFullscreenWithEscape);
  }, [exportOpen, isFullscreen, windowTransition]);
  const saveExportedVideo = async (bytes: Uint8Array) => {
    const filename = `倒计时-${formatDuration(exportDuration).main.replace(/:/g, "-")}.mp4`;
    if ("__TAURI_INTERNALS__" in window) {
      setExportStage("choosing");
      const path = await save({
        defaultPath: filename,
        filters: [{ name: "MP4 视频", extensions: ["mp4"] }],
      });
      if (!path) return false;
      setExportStage("saving");
      await writeFile(path, bytes);
      return true;
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    return true;
  };
  const startVideoExport = async () => {
    if (exporting || exportDuration <= 0) return;
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExporting(true);
    setExportStage("encoding");
    setExportProgress(0);
    setExportError(null);
    let encodingCompleted = false;
    try {
      const bytes = await exportCountdownVideo({
        durationMilliseconds: exportDuration,
        resolution: selectedExportResolution,
        frameRate: exportFrameRate,
        endHoldSeconds: exportEndHold,
        fractionDigits: (timeFormatDigits < 0 ? 0 : timeFormatDigits) as 0 | 1 | 2 | 3,
        hideHours: timeFormatDigits < 0,
        displayColor: resolveDisplayColor(displayColor, effectiveTheme === "light" ? "light" : "dark", customDisplayColor),
        audioEnabled: soundEnabled,
        audioVolume: soundVolume,
        theme: effectiveTheme,
        signal: controller.signal,
        onStage: (stage) => setExportStage(stage === "audio" ? "audio" : "encoding"),
        onProgress: setExportProgress,
      });
      encodingCompleted = true;
      const saved = await saveExportedVideo(bytes);
      if (saved) {
        setExportOpen(false);
        setExportToast({ type: "success", message: "视频已成功导出" });
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        const detail = error instanceof Error
          ? error.message
          : typeof error === "string"
            ? error
            : (() => {
                try {
                  return JSON.stringify(error);
                } catch {
                  return String(error);
                }
              })();
        const action = encodingCompleted ? "视频保存失败" : "视频编码失败";
        const message = detail && detail !== "{}" ? `${action}：${detail}` : action;
        setExportError(null);
        setExportToast({ type: "error", message });
      }
    } finally {
      exportAbortRef.current = null;
      setExporting(false);
    }
  };
  const updateAutostart = async (enabled: boolean) => {
    if (autostartBusy || !("__TAURI_INTERNALS__" in window)) return;
    setAutostartBusy(true);
    try {
      if (enabled) await enableAutostart();
      else await disableAutostart();
      const registered = await isAutostartEnabled();
      setAutostartEnabled(registered);
      setExportToast({
        type: "success",
        message: registered ? "已开启开机启动" : "已关闭开机启动",
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setExportToast({ type: "error", message: `开机启动设置失败：${detail}` });
    } finally {
      setAutostartBusy(false);
    }
  };
  const minimizeWindow = async () => {
    if ("__TAURI_INTERNALS__" in window) await getCurrentWindow().minimize();
  };
  const closeWindow = async () => {
    await closeMiniContextWindow();
    if ("__TAURI_INTERNALS__" in window) await getCurrentWindow().close();
  };
  const closeMiniContextSubmenuWindow = async (invalidatePendingOpen = true) => {
    if (invalidatePendingOpen) miniContextSubmenuRequestRef.current += 1;
    const submenuWindow = miniContextSubmenuWindowRef.current;
    miniContextSubmenuWindowRef.current = null;
    if (!submenuWindow) {
      await miniContextSubmenuClosePromiseRef.current;
      return;
    }
    const closePromise = submenuWindow.close().catch(() => undefined);
    miniContextSubmenuClosePromiseRef.current = closePromise;
    await closePromise;
    if (miniContextSubmenuClosePromiseRef.current === closePromise) miniContextSubmenuClosePromiseRef.current = null;
  };
  const closeMiniContextWindow = async () => {
    await closeMiniContextSubmenuWindow();
    const menuWindow = miniContextWindowRef.current;
    miniContextWindowRef.current = null;
    if (!menuWindow) {
      await miniContextClosePromiseRef.current;
      return;
    }
    const closePromise = menuWindow.close().catch(() => undefined);
    miniContextClosePromiseRef.current = closePromise;
    await closePromise;
    if (miniContextClosePromiseRef.current === closePromise) miniContextClosePromiseRef.current = null;
  };
  const openMiniContextWindow = async (x: number, y: number) => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    await closeMiniContextWindow();
    const menuWidth = 224;
    const menuHeight = 520;
    const margin = 8;
    const monitor = await monitorFromPoint(x, y).catch(() => null) ?? await primaryMonitor().catch(() => null);
    const scaleFactor = monitor?.scaleFactor || 1;
    const workPosition = monitor?.workArea.position.toLogical(scaleFactor);
    const workSize = monitor?.workArea.size.toLogical(scaleFactor);
    const workLeft = workPosition?.x ?? 0;
    const workTop = workPosition?.y ?? 0;
    const workRight = workLeft + (workSize?.width ?? Number.POSITIVE_INFINITY);
    const workBottom = workTop + (workSize?.height ?? Number.POSITIVE_INFINITY);
    const preferredX = x + menuWidth + margin <= workRight ? x : x - menuWidth;
    const preferredY = y + menuHeight + margin <= workBottom ? y : y - menuHeight;
    const positionX = Math.max(workLeft + margin, Math.min(preferredX, workRight - menuWidth - margin));
    const positionY = Math.max(workTop + margin, Math.min(preferredY, workBottom - menuHeight - margin));
    const menuWindow = new WebviewWindow("mini-context-menu", {
      url: "index.html?mini-context-menu=1",
      x: positionX,
      y: positionY,
      width: menuWidth,
      height: menuHeight,
      decorations: false,
      transparent: true,
      shadow: false,
      resizable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      visible: false,
      focus: true,
      parent: "main",
    });
    miniContextWindowRef.current = menuWindow;
    menuWindow.once("tauri://created", () => undefined);
    menuWindow.once("tauri://error", () => {
      if (miniContextWindowRef.current === menuWindow) miniContextWindowRef.current = null;
    });
  };
  const openMiniContextSubmenuWindow = async ({ type, top }: MiniContextSubmenuOpen) => {
    const menuWindow = miniContextWindowRef.current;
    if (!menuWindow || !("__TAURI_INTERNALS__" in window)) return;
    const requestId = ++miniContextSubmenuRequestRef.current;
    await closeMiniContextSubmenuWindow(false);
    if (requestId !== miniContextSubmenuRequestRef.current || miniContextWindowRef.current !== menuWindow) return;
    const [position, size, scaleFactor] = await Promise.all([
      menuWindow.innerPosition(),
      menuWindow.innerSize(),
      menuWindow.scaleFactor(),
    ]).catch(() => [null, null, 1] as const);
    if (requestId !== miniContextSubmenuRequestRef.current || miniContextWindowRef.current !== menuWindow || !position || !size) return;
    const logicalPosition = position.toLogical(scaleFactor);
    const logicalSize = size.toLogical(scaleFactor);
    const submenuWindow = new WebviewWindow("mini-context-submenu", {
      url: `index.html?mini-context-submenu=1&type=${type}`,
      x: logicalPosition.x + logicalSize.width - 1,
      y: logicalPosition.y + top,
      width: type === "color" ? 208 : 188,
      height: type === "color" ? 380 : 196,
      decorations: false,
      transparent: true,
      shadow: false,
      resizable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      visible: false,
      focus: false,
      parent: "main",
    });
    miniContextSubmenuWindowRef.current = submenuWindow;
    submenuWindow.once("tauri://error", () => {
      if (miniContextSubmenuWindowRef.current === submenuWindow) miniContextSubmenuWindowRef.current = null;
    });
  };
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let disposed = false;
    const emitMiniContextState = (target: "mini-context-menu" | "mini-context-submenu") => emitTo(target, "mini-context-state", {
      opacity: immersiveOpacity,
      theme: effectiveTheme,
      mode,
      running,
      isFullscreen,
      soundEnabled,
      soundVolume,
      timeFormatDigits,
      displayColor,
      customDisplayColor,
    } satisfies MiniContextState).catch(() => undefined);
    const unlistenPromises = [
      listen("mini-context-ready", () => {
        if (disposed || !isImmersive) return;
        void emitMiniContextState("mini-context-menu").then(async () => {
          const menuWindow = miniContextWindowRef.current;
          await menuWindow?.show().catch(() => undefined);
          await menuWindow?.setFocus().catch(() => undefined);
        });
      }),
      listen<MiniContextSubmenuOpen>("mini-context-submenu-open", (event) => {
        if (disposed || !isImmersive) return;
        void openMiniContextSubmenuWindow(event.payload);
      }),
      listen("mini-context-submenu-ready", () => {
        if (disposed || !isImmersive) return;
        void emitMiniContextState("mini-context-submenu").then(async () => {
          const submenuWindow = miniContextSubmenuWindowRef.current;
          await submenuWindow?.show().catch(() => undefined);
        });
      }),
      listen("mini-context-submenu-close", () => {
        if (!disposed) void closeMiniContextSubmenuWindow();
      }),
      listen("mini-context-submenu-dismissed", () => {
        if (disposed) return;
        miniContextSubmenuWindowRef.current = null;
        void emitTo("mini-context-menu", "mini-context-submenu-dismissed").catch(() => undefined);
      }),
      listen("mini-context-menu-blurred", () => {
        if (disposed) return;
        window.setTimeout(() => {
          const submenuWindow = miniContextSubmenuWindowRef.current;
          void submenuWindow?.isFocused().then((focused) => {
            if (!focused) void closeMiniContextWindow();
          }).catch(() => void closeMiniContextWindow());
          if (!submenuWindow) void closeMiniContextWindow();
        }, 80);
      }),
      listen<{ opacity: number }>("mini-context-opacity", (event) => {
        if (disposed) return;
        const next = Math.max(0, Math.min(1, Number(event.payload.opacity)));
        if (Number.isFinite(next)) setImmersiveOpacity(next);
      }),
      listen<MiniContextAction>("mini-context-action", (event) => {
        if (disposed) return;
        void closeMiniContextWindow();
        switch (event.payload.action) {
          case "toggle-running":
            toggleRunning();
            break;
          case "reset":
            reset();
            break;
          case "toggle-sound":
            setSoundEnabled((enabled) => !enabled);
            break;
          case "mode":
            chooseMode(event.payload.value);
            break;
          case "format":
            setTimeFormatDigits(event.payload.value);
            break;
          case "color":
            setDisplayColor(event.payload.value);
            break;
          case "pick-display-color":
            void openScreenColorPicker("display");
            break;
          case "toggle-immersive":
            void toggleImmersive();
            break;
          case "toggle-fullscreen":
            void toggleFullscreenFromMini();
            break;
          case "exit":
            void closeWindow();
            break;
        }
      }),
    ];
    return () => {
      disposed = true;
      void Promise.all(unlistenPromises).then((stops) => stops.forEach((stop) => stop()));
    };
  }, [closeMiniContextSubmenuWindow, closeMiniContextWindow, closeWindow, customDisplayColor, displayColor, effectiveTheme, immersiveOpacity, isFullscreen, isImmersive, mode, openMiniContextSubmenuWindow, reset, running, soundEnabled, soundVolume, timeFormatDigits, toggleFullscreenFromMini, toggleRunning]);
  useEffect(() => {
    if (!isImmersive || !("__TAURI_INTERNALS__" in window)) return;
    const state = {
      opacity: immersiveOpacity,
      theme: effectiveTheme,
      mode,
      running,
      isFullscreen,
      soundEnabled,
      soundVolume,
      timeFormatDigits,
      displayColor,
      customDisplayColor,
    } satisfies MiniContextState;
    void emitTo("mini-context-menu", "mini-context-state", state).catch(() => undefined);
    void emitTo("mini-context-submenu", "mini-context-state", state).catch(() => undefined);
  }, [customDisplayColor, displayColor, effectiveTheme, immersiveOpacity, isFullscreen, isImmersive, mode, running, soundEnabled, soundVolume, timeFormatDigits]);
  const canStartImmersiveDrag = (target: HTMLElement) => (
    isImmersive
    && !target.closest(".app-context-menu")
    && !target.closest("input, textarea, button, [contenteditable=\"true\"]")
    && "__TAURI_INTERNALS__" in window
  );
  // One SetWindowPos per animation frame, always targeting the latest pointer
  // sample. Touch digitisers report far faster than 60 Hz, and firing an IPC
  // window move for every sample let the calls pile up (and complete out of
  // order), which is what made Mini dragging feel like it was stuttering.
  const applyImmersiveWindowPosition = async (target: { x: number; y: number }) => {
    if (miniMoveInFlightRef.current) {
      miniMovePendingRef.current = target;
      return;
    }
    miniMoveInFlightRef.current = true;
    try {
      await getCurrentWindow().setPosition(new PhysicalPosition(Math.round(target.x), Math.round(target.y)));
    } catch {
      // The window can be gone while a move is in flight; ignore platform errors.
    } finally {
      miniMoveInFlightRef.current = false;
      const pending = miniMovePendingRef.current;
      if (pending) {
        miniMovePendingRef.current = null;
        void applyImmersiveWindowPosition(pending);
      }
    }
  };
  const scheduleImmersiveWindowMove = (target: { x: number; y: number }) => {
    miniMovePendingRef.current = target;
    if (miniMoveRafRef.current) return;
    miniMoveRafRef.current = window.requestAnimationFrame(() => {
      miniMoveRafRef.current = 0;
      const pending = miniMovePendingRef.current;
      miniMovePendingRef.current = null;
      if (pending) void applyImmersiveWindowPosition(pending);
    });
  };
  const stopImmersiveWindowMove = () => {
    if (miniMoveRafRef.current) {
      window.cancelAnimationFrame(miniMoveRafRef.current);
      miniMoveRafRef.current = 0;
    }
    const pending = miniMovePendingRef.current;
    miniMovePendingRef.current = null;
    if (pending) void applyImmersiveWindowPosition(pending);
  };
  const handleImmersivePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const pointer = immersivePointerRef.current;
    if (!pointer || pointer.pointerId !== event.pointerId || (pointer.started && isHoverPointer(pointer))) return;
    pointer.lastX = event.screenX;
    pointer.lastY = event.screenY;
    const deltaX = event.screenX - pointer.startX;
    const deltaY = event.screenY - pointer.startY;
    if (Math.hypot(deltaX, deltaY) < 4) return;
    pointer.started = true;

    if (!isHoverPointer(pointer)) {
      if (!pointer.windowPosition) return;
      scheduleImmersiveWindowMove({
        x: pointer.windowPosition.x + deltaX * pointer.scaleFactor,
        y: pointer.windowPosition.y + deltaY * pointer.scaleFactor,
      });
      return;
    }

    void getCurrentWindow().startDragging();
  };
  const chooseMode = (nextMode: Mode) => {
    setRunning(false);
    setEditingTime(false);
    setMode(nextMode);
    setMenuOpen(false);
    setSoundMenuOpen(false);
    setCountdownEnd(null);
    lastCountdownSecondRef.current = null;
    setStopwatchStart(null);
    setAlarmTarget(null);
  };
  const display = useMemo(() => {
    if (mode === "current") return formatCurrentTime(currentTime, timeFormatDigits);
    if (mode === "stopwatch") return formatDuration(stopwatchElapsed, timeFormatDigits);
    if (mode === "countdown") return formatDuration(countdownLeft, timeFormatDigits);
    return { main: alarmTime, fraction: "" };
  }, [alarmTarget, alarmTime, countdownLeft, currentTime, mode, running, stopwatchElapsed, timeFormatDigits]);
  const resizeMiniWindowToContent = useCallback(async (
    fixedSize?: { width: number; height: number },
    position?: { x: number; y: number } | null,
  ) => {
    const displayElement = timeDisplayRef.current;
    if (!displayElement || !("__TAURI_INTERNALS__" in window)) return;
    // offsetWidth/offsetHeight are layout sizes, unaffected by the window's
    // scale transition — measuring the rect here can under-size the window
    // while the webview is still animating, which clips the digits.
    const bounds = { width: displayElement.offsetWidth, height: displayElement.offsetHeight };
    if (!fixedSize && (bounds.width === 0 || bounds.height === 0)) return;
    const width = fixedSize?.width ?? Math.max(20, Math.ceil(bounds.width) + 16);
    const height = fixedSize?.height ?? Math.max(20, Math.ceil(bounds.height) + 10);
    const sizeKey = `${width}x${height}`;
    if (immersiveAutoSizeRef.current === sizeKey) return;
    immersiveAutoSizeRef.current = sizeKey;
    const appWindow = getCurrentWindow();
    await appWindow.setSize(new LogicalSize(width, height)).catch(() => undefined);
    if (position) {
      await appWindow.setPosition(new LogicalPosition(position.x, position.y)).catch(() => undefined);
      return;
    }
    if (position !== null) return;
    const monitor = await primaryMonitor().catch(() => null);
    if (!monitor) return;
    const workPosition = monitor.workArea.position.toLogical(monitor.scaleFactor);
    const workSize = monitor.workArea.size.toLogical(monitor.scaleFactor);
    await appWindow.setPosition(new LogicalPosition(
      workPosition.x + workSize.width - width - 16,
      workPosition.y + 16,
    )).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!isImmersive || !timeDisplayRef.current || !("__TAURI_INTERNALS__" in window)) return;
    if (editingTime) return;
    // Effects run after the immersive layout is committed, so the measured text
    // already uses the fixed Mini font. The second frame lets the window finish
    // settling before the size is applied.
    // The entry into Mini mode places the window once (saved position, or the
    // default corner); later resizes — font size, time format — keep it where
    // the user dragged it.
    const placeOnEntry = immersiveEntryPlacementRef.current;
    immersiveEntryPlacementRef.current = false;
    const pendingPosition = immersivePendingPositionRef.current;
    immersivePendingPositionRef.current = null;
    let inner = 0;
    const frame = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        if (placeOnEntry) void resizeMiniWindowToContent(undefined, pendingPosition);
        else void resizeMiniWindowToContent();
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (inner) cancelAnimationFrame(inner);
    };
  }, [editingTime, immersiveFontSize, isImmersive, mode, resizeMiniWindowToContent, timeFormatDigits]);
  useLayoutEffect(() => {
    if (isImmersive) {
      setStageFontSize(null);
      return;
    }
    const stage = clockStageRef.current;
    if (!stage) return;
    const fill = { small: 0.55, medium: 0.7, large: 0.85, xlarge: 1 }[fontSize];
    const measure = () => {
      const display = timeDisplayRef.current;
      if (!display || editingTime) return;
      const styles = window.getComputedStyle(stage);
      const availableWidth = stage.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
      const availableHeight = stage.clientHeight - parseFloat(styles.paddingTop) - parseFloat(styles.paddingBottom);
      if (availableWidth <= 0 || availableHeight <= 0) return;
      const text = display.textContent ?? "";
      if (!text.trim()) return;
      const context = document.createElement("canvas").getContext("2d");
      if (!context) return;
      context.font = '500 100px "Cascadia Mono", "Segoe UI Mono", Consolas, monospace';
      const textWidth = context.measureText(text).width;
      if (textWidth <= 0) return;
      const byWidth = availableWidth * fill / (textWidth / 100);
      setStageFontSize(Math.max(24, Math.floor(Math.min(byWidth, availableHeight * 0.98))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [editingTime, fontSize, isImmersive, mode, timeFormatDigits]);
  const changeFontSize = (direction: -1 | 1) => {
    const current = FONT_SIZES.indexOf(fontSize);
    const next = Math.min(FONT_SIZES.length - 1, Math.max(0, current + direction));
    setFontSize(FONT_SIZES[next]);
  };
  const canEditTime = !running && (mode === "countdown" || mode === "alarm");
  const alarmScheduleText = useMemo(() => {
    if (mode !== "alarm") return "";
    const target = new Date(running && alarmTarget ? alarmTarget : nextAlarmTimestamp(alarmTime));
    const now = new Date(currentTime);
    const isToday =
      target.getFullYear() === now.getFullYear() &&
      target.getMonth() === now.getMonth() &&
      target.getDate() === now.getDate();
    return `${isToday ? "今天" : "明天"} ${alarmTime} 响铃`;
  }, [alarmTarget, alarmTime, currentTime, mode, running]);
  const closeContextMenu = () => {
    setContextMenu(null);
    setContextModeMenuOpen(false);
    setContextFormatMenuOpen(false);
    setContextColorMenuOpen(false);
    void closeMiniContextWindow();
  };
  const closeTopbarMenus = () => {
    setMenuOpen(false);
    setThemeMenuOpen(false);
    setFormatMenuOpen(false);
    setColorMenuOpen(false);
    setSoundMenuOpen(false);
    setSystemMenuOpen(false);
    setPowerPointMenuOpen(false);
    setHealthMenuOpen(false);
    setCustomTextMenuOpen(false);
    setFontPickerOpen(false);
  };
  closeTopbarMenusRef.current = closeTopbarMenus;
  const changeImmersiveFontSize = (direction: -1 | 1) => {
    setImmersiveFontSize((currentSize) => {
      const current = IMMERSIVE_FONT_SIZES.indexOf(currentSize as (typeof IMMERSIVE_FONT_SIZES)[number]);
      const next = Math.min(IMMERSIVE_FONT_SIZES.length - 1, Math.max(0, current + direction));
      return IMMERSIVE_FONT_SIZES[next];
    });
  };
  const toggleImmersive = async () => {
    setMenuOpen(false);
    setThemeMenuOpen(false);
    setSoundMenuOpen(false);
    setSystemMenuOpen(false);
    closeContextMenu();
    cancelTimeEdit();
    setCustomTextSelected(false);
    setCustomTextStyleMenu(null);
    if (!isImmersive) (document.activeElement as HTMLElement | null)?.blur();
    const enteringImmersive = !isImmersive;
    if (!("__TAURI_INTERNALS__" in window)) {
      setIsImmersive((immersive) => !immersive);
      return;
    }
    const appWindow = getCurrentWindow();
    try {
      if (!isImmersive) {
        // Re-apply the fixed Mini size on every entry, including after a prior Mini session.
        immersiveAutoSizeRef.current = null;
        const currentWindowSize = await appWindow.outerSize();
        const monitor = await primaryMonitor();
        const logicalWindowSize = currentWindowSize.toLogical(monitor?.scaleFactor || 1);
        if (logicalWindowSize.width >= 640 && logicalWindowSize.height >= 480) {
          immersiveWindowSizeRef.current = logicalWindowSize;
        }
        immersiveWasFullscreenRef.current = await appWindow.isFullscreen();
        immersiveWasAlwaysOnTopRef.current = await appWindow.isAlwaysOnTop();
        if (immersiveWasFullscreenRef.current) {
          await appWindow.setFullscreen(false);
          setIsFullscreen(false);
        }
        immersivePendingPositionRef.current = immersiveWindowPositionRef.current;
        immersiveEntryPlacementRef.current = true;
        setIsImmersive(true);
        await nextPaint();
        await appWindow.setShadow(false);
        await appWindow.setSkipTaskbar(true);
        await appWindow.setMinSize(new LogicalSize(20, 20));
        await appWindow.setAlwaysOnTop(true);
        await appWindow.show();
      } else {
        const miniMonitor = await primaryMonitor().catch(() => null);
        const miniPosition = await appWindow.outerPosition().catch(() => null);
        if (miniPosition) {
          immersiveWindowPositionRef.current = miniPosition.toLogical(miniMonitor?.scaleFactor || 1);
        }
        setIsImmersive(false);
        await nextPaint();
        if (isFullscreen && !immersiveWasFullscreenRef.current) {
          await appWindow.setFullscreen(false);
          setIsFullscreen(false);
        }
        if (immersiveWasFullscreenRef.current) {
          await appWindow.setMinSize(new LogicalSize(640, 480));
          await appWindow.setFullscreen(true);
          setIsFullscreen(true);
        } else {
          await appWindow.setMinSize(new LogicalSize(640, 480));
          const monitor = await primaryMonitor();
          if (immersiveWindowSizeRef.current && immersiveWindowSizeRef.current.width >= 640 && immersiveWindowSizeRef.current.height >= 480) {
            const target = immersiveWindowSizeRef.current;
            if (monitor) {
              const workPosition = monitor.workArea.position.toLogical(monitor.scaleFactor);
              const workSize = monitor.workArea.size.toLogical(monitor.scaleFactor);
              await appWindow.setPosition(new LogicalPosition(
                workPosition.x + (workSize.width - target.width) / 2,
                workPosition.y + (workSize.height - target.height) / 2,
              ));
            }
            await appWindow.setSize(new LogicalSize(target.width, target.height));
            const scaleFactor = monitor?.scaleFactor || 1;
            const actualOuter = (await appWindow.outerSize()).toLogical(scaleFactor);
            const actualInner = (await appWindow.innerSize()).toLogical(scaleFactor);
            const widthDelta = target.width - actualOuter.width;
            const heightDelta = target.height - actualOuter.height;
            if (Math.abs(widthDelta) > 0.5 || Math.abs(heightDelta) > 0.5) {
              await appWindow.setSize(new LogicalSize(actualInner.width + widthDelta, actualInner.height + heightDelta));
            }
          } else {
            const target = { width: 1280, height: 760 };
            if (monitor) {
              const workPosition = monitor.workArea.position.toLogical(monitor.scaleFactor);
              const workSize = monitor.workArea.size.toLogical(monitor.scaleFactor);
              await appWindow.setPosition(new LogicalPosition(
                workPosition.x + (workSize.width - target.width) / 2,
                workPosition.y + (workSize.height - target.height) / 2,
              ));
            }
            await appWindow.setSize(new LogicalSize(target.width, target.height));
          }
        }
        await appWindow.setShadow(true);
        await appWindow.setSkipTaskbar(false);
        await appWindow.setAlwaysOnTop(immersiveWasAlwaysOnTopRef.current);
      }
    } catch {
      setIsImmersive(enteringImmersive);
      if (enteringImmersive) await appWindow.show().catch(() => undefined);
    }
  };
  useEffect(() => {
    if (startupMiniHandledRef.current || !("__TAURI_INTERNALS__" in window)) return;
    startupMiniHandledRef.current = true;
    void invoke<boolean>("startup_mode").then((shouldStartMini) => {
      if (shouldStartMini) {
        chooseMode("current");
        void toggleImmersive();
      }
    }).catch(() => undefined);
  }, [toggleImmersive]);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen("tray-show-main", () => {
      if (disposed) return;
      const restoreMainWindow = isImmersive ? toggleImmersive() : Promise.resolve();
      void restoreMainWindow.then(async () => {
        const appWindow = getCurrentWindow();
        await appWindow.setSkipTaskbar(false);
        await appWindow.show();
        await appWindow.setFocus();
      });
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [isImmersive, toggleImmersive]);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<number>("tray-set-mini-opacity", (event) => {
      if (disposed) return;
      const next = Math.max(0, Math.min(1, Number(event.payload)));
      if (Number.isFinite(next)) setImmersiveOpacity(next);
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    const miniActive = isImmersive && !isFullscreen;
    // A fully transparent Mini window must not swallow clicks meant for the apps below it.
    if (miniActive && immersiveOpacity <= 0) {
      void invoke("set_mini_hit_test", { enabled: false }).catch(() => undefined);
      void getCurrentWindow().setIgnoreCursorEvents(true).catch(() => undefined);
      return;
    }
    void getCurrentWindow().setIgnoreCursorEvents(false).catch(() => undefined);
    void invoke("set_mini_hit_test", {
      enabled: miniActive && !editingTime && !miniPointerActive,
    }).catch(() => undefined);
  }, [editingTime, immersiveOpacity, isFullscreen, isImmersive, miniPointerActive]);
  useEffect(() => {
    if (!isImmersive || !("__TAURI_INTERNALS__" in window)) return;
    const appWindow = getCurrentWindow();
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const element = timeDisplayRef.current;
        if (!element) return;
        const bounds = element.getBoundingClientRect();
        void appWindow.scaleFactor().then((scale) => invoke("set_mini_hit_rect", {
          x: bounds.left * scale,
          y: bounds.top * scale,
          width: bounds.width * scale,
          height: bounds.height * scale,
        })).catch(() => undefined);
      });
    };
    update();
    const observer = new ResizeObserver(update);
    if (timeDisplayRef.current) observer.observe(timeDisplayRef.current);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [editingTime, immersiveFontSize, isImmersive, mode, timeFormatDigits]);
  useEffect(() => {
    const exitImmersiveWithEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || exportOpen || !isImmersive || isFullscreen) return;
      const target = event.target as HTMLElement;
      if (target.matches("input, textarea, [contenteditable='true']")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      void toggleImmersive();
    };
    window.addEventListener("keydown", exitImmersiveWithEscape, true);
    return () => window.removeEventListener("keydown", exitImmersiveWithEscape, true);
  }, [exportOpen, isFullscreen, isImmersive]);
  useEffect(() => {
    const onCommandShortcut = (event: KeyboardEvent) => {
      if (event.repeat || isImeKeyboardEvent(event)) return;
      const target = event.target as HTMLElement;
      const activeElement = document.activeElement;
      const isEditing = target.matches("input, select, textarea, [contenteditable='true']")
        || activeElement?.matches("input, select, textarea, [contenteditable='true']");
      if (isEditing) return;
      if (event.key === "F11") {
        if (exportOpen || exporting || windowTransition !== "idle") return;
        event.preventDefault();
        closeContextMenu();
        void (isImmersive ? toggleFullscreenFromMini() : toggleFullscreen());
        return;
      }
      // A top-bar panel with text fields is open (custom text settings, font list,
      // colour controls) or an in-place editor is active: typing there must never
      // trigger a global shortcut such as I (mini), M (sound) or the start/pause keys.
      if (menuOpen || themeMenuOpen || formatMenuOpen || colorMenuOpen || soundMenuOpen || systemMenuOpen || powerPointMenuOpen || healthMenuOpen || customTextMenuOpen || fontPickerOpen || editingCustomText || editingTime) return;
      if (exportOpen || exporting) return;
      if (event.ctrlKey && !event.altKey && !event.metaKey && (event.code === "Minus" || event.code === "NumpadSubtract")) {
        event.preventDefault();
        if (isImmersive) changeImmersiveFontSize(-1);
        else changeFontSize(-1);
      } else if (event.ctrlKey && !event.altKey && !event.metaKey && (event.code === "Equal" || event.code === "NumpadAdd")) {
        event.preventDefault();
        if (isImmersive) changeImmersiveFontSize(1);
        else changeFontSize(1);
      } else if (!event.ctrlKey && !event.altKey && !event.metaKey && event.code === "KeyI") {
        event.preventDefault();
        void toggleImmersive();
      } else if (!event.ctrlKey && !event.altKey && !event.metaKey && event.code === "KeyE") {
        if (isImmersive) return;
        if (mode !== "countdown" || running || countdownLeft <= 0) return;
        event.preventDefault();
        setMenuOpen(false);
        setThemeMenuOpen(false);
        setSoundMenuOpen(false);
        setExportError(null);
        setExportOpen(true);
        closeContextMenu();
      } else if (!event.ctrlKey && !event.altKey && !event.metaKey && event.code === "KeyM") {
        event.preventDefault();
        setSoundEnabled((enabled) => !enabled);
        closeContextMenu();
      } else if (event.ctrlKey && !event.altKey && !event.metaKey && /^Digit[1-4]$/.test(event.code)) {
        event.preventDefault();
        const modes = Object.keys(MODE_LABELS) as Mode[];
        chooseMode(modes[Number(event.code.slice(-1)) - 1]);
        closeContextMenu();
      }
    };
    window.addEventListener("keydown", onCommandShortcut);
    return () => window.removeEventListener("keydown", onCommandShortcut);
  }, [colorMenuOpen, countdownLeft, customTextMenuOpen, editingCustomText, editingTime, exportOpen, exporting, fontPickerOpen, formatMenuOpen, healthMenuOpen, isImmersive, menuOpen, mode, powerPointMenuOpen, running, soundEnabled, soundMenuOpen, systemMenuOpen, themeMenuOpen, toggleFullscreenFromMini, windowTransition]);
  return (
    <main
      ref={appRootRef}
      className={`clock-app clock-${fontSize} window-${windowTransition} ${isImmersive ? "immersive-mode" : ""}`}
      style={{ "--window-scale": windowScale, "--clock-font-size": stageFontSize ? `${stageFontSize}px` : undefined, "--immersive-font-size": `${immersiveFontSize}px`, "--immersive-opacity": immersiveOpacity, "--color-display": resolveDisplayColor(displayColor, effectiveTheme === "light" ? "light" : "dark", customDisplayColor) } as CSSProperties}
      onPointerDown={(event) => {
        const target = event.target as HTMLElement;
        if (miniContextWindowRef.current) void closeMiniContextWindow();
        if (contextMenu && !target.closest(".app-context-menu")) closeContextMenu();
        if (!target.closest(".custom-text-style-menu")) {
          setCustomTextStyleMenu(null);
          if (!target.closest(".custom-text-layer")) setCustomTextSelected(false);
        }
        if (!target.closest(".mode-picker, .format-picker, .color-picker, .theme-picker, .sound-picker, .system-picker")) {
          closeTopbarMenus();
        }
        if (event.button === 0 && canStartImmersiveDrag(target)) {
          const pointer = {
            pointerId: event.pointerId,
            pointerType: event.pointerType,
            startX: event.screenX,
            startY: event.screenY,
            lastX: event.screenX,
            lastY: event.screenY,
            started: false,
            preparing: !isHoverPointer(event),
            scaleFactor: 1,
            windowPosition: null as { x: number; y: number } | null,
          };
          immersivePointerRef.current = pointer;
          setMiniPointerActive(true);
          if (!isHoverPointer(event)) {
            event.currentTarget.setPointerCapture(event.pointerId);
            void (async () => {
              const appWindow = getCurrentWindow();
              const [position, scaleFactor] = await Promise.all([
                appWindow.outerPosition(),
                appWindow.scaleFactor(),
              ]).catch(() => [null, 1] as const);
              const current = immersivePointerRef.current;
              if (!current || current.pointerId !== event.pointerId) return;
              current.preparing = false;
              current.scaleFactor = scaleFactor || 1;
              if (!position) return;
              current.windowPosition = { x: position.x, y: position.y };
              if (current.started) {
                scheduleImmersiveWindowMove({
                  x: current.windowPosition.x + (current.lastX - current.startX) * current.scaleFactor,
                  y: current.windowPosition.y + (current.lastY - current.startY) * current.scaleFactor,
                });
              }
            })();
          }
        }
        if (!isFullscreen) return;
        if (target.closest(".topbar")) {
          scheduleControlsHide(3500);
          return;
        }
        setFullscreenControlsVisible(true);
        scheduleControlsHide(2500);
      }}
      onPointerMove={handleImmersivePointerMove}
      onPointerUp={(event) => {
        if (immersivePointerRef.current?.pointerId === event.pointerId) immersivePointerRef.current = null;
        stopImmersiveWindowMove();
        setMiniPointerActive(false);
      }}
      onPointerCancel={() => {
        immersivePointerRef.current = null;
        stopImmersiveWindowMove();
        setMiniPointerActive(false);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        if (exportOpen || exporting) {
          closeContextMenu();
          return;
        }
        if (isImmersive) {
          closeContextMenu();
          void openMiniContextWindow(event.screenX, event.screenY);
          return;
        }
        setMenuOpen(false);
        setThemeMenuOpen(false);
        setSoundMenuOpen(false);
        setSystemMenuOpen(false);
        setContextModeMenuOpen(false);
        setContextMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <header
        className={`topbar ${isFullscreen && !fullscreenControlsVisible ? "topbar-hidden" : ""}`}
        data-tauri-drag-region
        onPointerEnter={() => setTopbarHovered(true)}
        onPointerLeave={() => setTopbarHovered(false)}
      >
        <div className="mode-controls">
        <div
          className="mode-picker"
          onPointerEnter={(event) => {
            if (!isHoverPointer(event)) return;
            setThemeMenuOpen(false);
            setFormatMenuOpen(false);
            setColorMenuOpen(false);
            setSoundMenuOpen(false);
            setSystemMenuOpen(false);
            setMenuOpen(true);
          }}
          onPointerLeave={(event) => {
            if (!isHoverPointer(event)) return;
            setMenuOpen(false);
          }}
        >
          <button
            className="mode-button"
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => {
              setThemeMenuOpen(false);
              setSoundMenuOpen(false);
              setSystemMenuOpen(false);
              setMenuOpen((open) => !open);
            }}
          >
            <span>{MODE_LABELS[mode]}</span>
            <ChevronDown size={17} aria-hidden="true" />
          </button>
          {menuOpen && (
            <div className="mode-menu" role="menu">
              {(Object.keys(MODE_LABELS) as Mode[]).map((item, index) => (
                <button key={item} role="menuitem" type="button" onClick={() => chooseMode(item)}>
                  <span>{MODE_LABELS[item]}</span>
                  <kbd>Ctrl+{index + 1}</kbd>
                  {item === mode && <Check size={16} aria-hidden="true" />}
                </button>
              ))}
            </div>
          )}
        </div>
        <div
          className="format-picker"
          onPointerEnter={(event) => {
            if (!isHoverPointer(event)) return;
            setMenuOpen(false);
            setThemeMenuOpen(false);
            setColorMenuOpen(false);
            setSoundMenuOpen(false);
            setSystemMenuOpen(false);
            setFormatMenuOpen(true);
          }}
          onPointerLeave={(event) => {
            if (!isHoverPointer(event)) return;
            setFormatMenuOpen(false);
          }}
        >
          <button
            className="mode-button format-button"
            type="button"
            title="时间格式"
            aria-label="时间格式"
            aria-haspopup="menu"
            aria-expanded={formatMenuOpen}
            onClick={() => {
              setMenuOpen(false);
              setThemeMenuOpen(false);
              setSoundMenuOpen(false);
              setSystemMenuOpen(false);
              setFormatMenuOpen((open) => !open);
            }}
          >
            <span>{TIME_FORMAT_LABELS[timeFormatDigits]}</span>
            <ChevronDown size={17} aria-hidden="true" />
          </button>
          {formatMenuOpen && (
            <div className="format-menu mode-menu" role="menu" aria-label="时间格式">
              {TIME_FORMATS.map((item) => (
                <button key={item} type="button" role="menuitemradio" aria-checked={item === timeFormatDigits} onClick={() => {
                  setTimeFormatDigits(item);
                  setFormatMenuOpen(false);
                }}>
                  <span>{TIME_FORMAT_LABELS[item]}</span>
                  {item === timeFormatDigits && <Check size={16} aria-hidden="true" />}
                </button>
              ))}
            </div>
          )}
        </div>
        </div>
        <div className="window-tools" aria-label="显示与窗口设置">
          <button type="button" title="缩小数字" aria-label="缩小数字" onClick={() => changeFontSize(-1)} disabled={fontSize === "small"}>
            <Minus size={19} />
          </button>
          <button type="button" title="放大数字" aria-label="放大数字" onClick={() => changeFontSize(1)} disabled={fontSize === "xlarge"}>
            <Plus size={19} />
          </button>
          <div
            className="color-picker"
            onPointerEnter={(event) => {
              if (!isHoverPointer(event)) return;
              pendingImeLeaveRef.current = null;
              setMenuOpen(false);
              setThemeMenuOpen(false);
              setFormatMenuOpen(false);
              setSoundMenuOpen(false);
              setSystemMenuOpen(false);
              setColorMenuOpen(true);
            }}
            onPointerLeave={(event) => {
              if (!isHoverPointer(event) || colorPickerBusyRef.current) return;
              setColorMenuOpen(false);
            }}
          >
            <button
              type="button"
              title="数字颜色"
              aria-label={`数字颜色：${displayColorLabel(displayColor)}`}
              aria-haspopup="menu"
              aria-expanded={colorMenuOpen}
              onClick={() => {
                setMenuOpen(false);
                setThemeMenuOpen(false);
                setFormatMenuOpen(false);
                setSoundMenuOpen(false);
                setSystemMenuOpen(false);
                setColorMenuOpen((open) => !open);
              }}
            >
              <span className="display-color-swatch" style={{ backgroundColor: resolveDisplayColor(displayColor, effectiveTheme === "light" ? "light" : "dark", customDisplayColor) }} aria-hidden="true" />
            </button>
            {colorMenuOpen && (
              <div className="color-menu" role="menu" aria-label="数字颜色">
                {PRESET_DISPLAY_COLORS.map((item) => (
                  <button key={item} type="button" role="menuitemradio" aria-checked={item === displayColor} onClick={() => {
                    setDisplayColor(item);
                    setColorMenuOpen(false);
                  }}>
                    <span className="color-option-label">
                      <span className="display-color-swatch" style={{ backgroundColor: DISPLAY_COLORS[item][effectiveTheme === "light" ? "light" : "dark"] }} aria-hidden="true" />
                      {DISPLAY_COLORS[item].label}
                    </span>
                    {item === displayColor && <Check size={16} aria-hidden="true" />}
                  </button>
                ))}
                <div className="color-custom-row">
                  <button type="button" role="menuitemradio" aria-checked={displayColor === "custom"} onClick={() => {
                    setDisplayColor("custom");
                    setColorMenuOpen(false);
                  }}>
                    <span className="color-option-label">
                      <span className="display-color-swatch" style={{ backgroundColor: customDisplayColor }} aria-hidden="true" />
                      自定义
                    </span>
                    {displayColor === "custom" && <Check size={16} aria-hidden="true" />}
                  </button>
                  <label className="display-color-input-wrap" title="自选颜色">
                    <input className="display-color-input" type="color" value={customDisplayColor} aria-label="自定义数字颜色" onClick={beginCustomTextColorPick} onChange={(event) => {
                      setCustomDisplayColor(event.target.value);
                      setDisplayColor("custom");
                    }} />
                  </label>
                  <button className="display-color-pick" type="button" title="从屏幕取色" aria-label="从屏幕取色" onClick={() => void openScreenColorPicker("display")}>
                    <Pipette size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
          <div
            className="theme-picker"
            onPointerEnter={(event) => {
              if (!isHoverPointer(event)) return;
              setMenuOpen(false);
              setFormatMenuOpen(false);
              setColorMenuOpen(false);
              setSoundMenuOpen(false);
              setSystemMenuOpen(false);
              setThemeMenuOpen(true);
            }}
            onPointerLeave={(event) => {
              if (!isHoverPointer(event)) return;
              setThemeMenuOpen(false);
            }}
          >
            <button
              type="button"
              title="切换主题"
              aria-label="切换主题"
              aria-haspopup="menu"
              aria-expanded={themeMenuOpen}
              onClick={() => {
                setMenuOpen(false);
                setSoundMenuOpen(false);
                setSystemMenuOpen(false);
                setThemeMenuOpen((open) => !open);
              }}
            >
              <Palette size={19} />
            </button>
            {themeMenuOpen && (
              <div className="theme-menu" role="menu">
                {(Object.keys(THEME_LABELS) as ThemeChoice[]).map((item) => (
                  <button
                    key={item}
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      setTheme(item);
                      setThemeMenuOpen(false);
                    }}
                  >
                    <span className="theme-option-label">
                      <span className="theme-swatch" data-theme-option={item} aria-hidden="true" />
                      {THEME_LABELS[item]}
                    </span>
                    {item === theme && <Check size={16} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div
            className="sound-picker"
            onPointerEnter={(event) => {
              if (!isHoverPointer(event)) return;
              setMenuOpen(false);
              setThemeMenuOpen(false);
              setFormatMenuOpen(false);
              setColorMenuOpen(false);
              setSystemMenuOpen(false);
              setSoundMenuOpen(true);
            }}
            onPointerLeave={(event) => {
              if (!isHoverPointer(event)) return;
              setSoundMenuOpen(false);
            }}
          >
            <button
              type="button"
              title="声音设置（M 开关音效）"
              aria-label="声音设置，M 开关音效"
              aria-haspopup="dialog"
              aria-expanded={soundMenuOpen}
              onClick={() => {
                setMenuOpen(false);
                setThemeMenuOpen(false);
                setSystemMenuOpen(false);
                setSoundMenuOpen((open) => !open);
              }}
            >
              {soundEnabled && soundVolume > 0 ? <Volume2 size={19} aria-hidden="true" /> : <VolumeX size={19} aria-hidden="true" />}
            </button>
            {soundMenuOpen && (
              <div className="sound-menu" role="group" aria-label="声音设置">
                <label className="sound-toggle">
                  <span>播放音效</span>
                  <input type="checkbox" checked={soundEnabled} onChange={(event) => setSoundEnabled(event.target.checked)} />
                </label>
                <label className="volume-control">
                  <span><span>音量</span><output>{Math.round(soundVolume * 100)}%</output></span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={Math.round(soundVolume * 100)}
                    disabled={!soundEnabled}
                    aria-label="音效音量"
                    style={{ "--volume-percent": `${Math.round(soundVolume * 100)}%` } as CSSProperties}
                    onChange={(event) => setSoundVolume(Number(event.target.value) / 100)}
                  />
                </label>
              </div>
            )}
          </div>
          <div
            className="system-picker"
            onPointerEnter={(event) => {
              if (!isHoverPointer(event)) return;
              setMenuOpen(false);
              setThemeMenuOpen(false);
              setFormatMenuOpen(false);
              setColorMenuOpen(false);
              setSoundMenuOpen(false);
              setSystemMenuOpen(true);
            }}
            onPointerLeave={(event) => {
              if (!isHoverPointer(event)) return;
              if (holdMenusForIme()) { rememberImeLeave(event); return; }
              if (colorPickerBusyRef.current) return;
              setSystemMenuOpen(false);
              setPowerPointMenuOpen(false);
              setHealthMenuOpen(false);
              setCustomTextMenuOpen(false);
              setFontPickerOpen(false);
            }}
          >
            <button
              type="button"
              title="系统设置"
              aria-label="系统设置"
              aria-haspopup="dialog"
              aria-expanded={systemMenuOpen}
              onClick={() => {
                setMenuOpen(false);
                setThemeMenuOpen(false);
                setSoundMenuOpen(false);
                setPowerPointMenuOpen(false);
                setHealthMenuOpen(false);
                setCustomTextMenuOpen(false);
                setSystemMenuOpen(true);
              }}
            >
              <Settings size={19} aria-hidden="true" />
            </button>
            {systemMenuOpen && (
              <div className="system-menu" role="group" aria-label="系统设置">
                <div className="system-submenu-wrap" onPointerEnter={(event) => { if (!isHoverPointer(event)) return; setPowerPointMenuOpen(false); setHealthMenuOpen(false); setCustomTextMenuOpen(true); }} onPointerLeave={(event) => { if (!isHoverPointer(event)) return; if (holdMenusForIme()) { rememberImeLeave(event); return; } if (colorPickerBusyRef.current) return; setCustomTextMenuOpen(false); setFontPickerOpen(false); }}><button className="system-submenu-trigger" type="button" aria-haspopup="menu" aria-expanded={customTextMenuOpen} onClick={() => { setPowerPointMenuOpen(false); setHealthMenuOpen(false); setFontPickerOpen(false); setCustomTextMenuOpen(true); }}><span>自定义文字</span><ChevronRight size={16} aria-hidden="true" /></button>{customTextMenuOpen && <div className="system-submenu custom-text-submenu" role="group" aria-label="自定义文字设置"><label className="custom-text-settings"><span>文字</span><input ref={customTextSettingsRef} type="text" defaultValue={customText} onChange={(event) => { if (!(event.nativeEvent as InputEvent).isComposing) setCustomText(event.target.value); }} onCompositionEnd={(event) => setCustomText(event.currentTarget.value)} placeholder="输入文字" aria-label="自定义文字" /></label><div className="custom-text-settings"><span>字体</span><div className="custom-font-picker"><button className="custom-font-picker-trigger" type="button" aria-haspopup="listbox" aria-expanded={fontPickerOpen} onClick={() => { setFontPickerOpen((open) => !open); }}><span title={customTextFont}>{customTextFont}</span><ChevronDown size={16} aria-hidden="true" /></button>{fontPickerOpen && <div className="custom-font-picker-options" role="listbox" aria-label="字体选择">{availableFonts.map((font) => <button key={font} type="button" role="option" aria-selected={font === customTextFont} title={font} onClick={() => { setCustomTextFont(font); setFontPickerOpen(false); }}><span>{font}</span>{font === customTextFont && <Check size={15} aria-hidden="true" />}</button>)}</div>}</div></div><label className="custom-text-settings"><span>字号</span><input type="number" min="12" max="240" value={customTextSize} onChange={(event) => setCustomTextSize(Math.max(12, Math.min(240, Number(event.target.value) || 24)))} /></label><div className="custom-text-settings"><span>颜色</span><div className="custom-text-color-row"><input className="custom-text-color" type="color" value={customTextColor || "#111827"} aria-label="文字颜色" onClick={beginCustomTextColorPick} onChange={(event) => setCustomTextColor(event.target.value)} /><button className="custom-text-color-pick" type="button" title="从屏幕取色" aria-label="从屏幕取色" onClick={() => void openScreenColorPicker("text")}><Pipette size={14} aria-hidden="true" /></button></div></div></div>}</div>
                <label className="sound-toggle">
                  <span>开机启动</span>
                  <input
                    type="checkbox"
                    checked={autostartEnabled}
                    disabled={autostartBusy}
                    onChange={(event) => void updateAutostart(event.target.checked)}
                  />
                </label>
                <div className="system-submenu-wrap" onPointerEnter={(event) => { if (!isHoverPointer(event)) return; setCustomTextMenuOpen(false); setFontPickerOpen(false); setHealthMenuOpen(false); setPowerPointMenuOpen(true); }} onPointerLeave={(event) => { if (!isHoverPointer(event)) return; if (holdMenusForIme()) { rememberImeLeave(event); return; } setPowerPointMenuOpen(false); }}>
                  <button
                    className="system-submenu-trigger"
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={powerPointMenuOpen}
                    onClick={() => {
                      setCustomTextMenuOpen(false);
                      setFontPickerOpen(false);
                      setHealthMenuOpen(false);
                      setPowerPointMenuOpen(true);
                    }}
                  >
                    <span>PPT</span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                  {powerPointMenuOpen && (
                    <div className="system-submenu" role="group" aria-label="PPT 联动设置">
                      <label className="sound-toggle" title="开启后才会响应 PowerPoint 放映状态">
                        <span>启用联动</span>
                        <input type="checkbox" checked={powerPointEnabled} onChange={(event) => setPowerPointEnabled(event.target.checked)} />
                      </label>
                      <label className="sound-toggle" title="PowerPoint 开始放映时自动启动倒计时">
                        <span>自动开始</span>
                        <input type="checkbox" checked={powerPointAutoStart} disabled={!powerPointEnabled} onChange={(event) => setPowerPointAutoStart(event.target.checked)} />
                      </label>
                      <label className="sound-toggle" title="每次开始放映都恢复预设倒计时">
                        <span>开始重置</span>
                        <input type="checkbox" checked={powerPointResetOnStart} disabled={!powerPointEnabled || !powerPointAutoStart} onChange={(event) => setPowerPointResetOnStart(event.target.checked)} />
                      </label>
                      <div className="powerpoint-end-behavior">
                        <span>结束行为</span>
                        <div className="powerpoint-end-options" role="group" aria-label="结束行为">
                          {(["continue", "pause", "reset"] as const).map((behavior) => (
                            <button
                              key={behavior}
                              type="button"
                              className={powerPointEndBehavior === behavior ? "is-selected" : ""}
                              aria-pressed={powerPointEndBehavior === behavior}
                              disabled={!powerPointEnabled}
                              onClick={() => setPowerPointEndBehavior(behavior)}
                            >
                              {behavior === "continue" ? "继续" : behavior === "pause" ? "暂停" : "重置"}
                            </button>
                          ))}
</div>
                      </div>
                      <label className="sound-toggle" title="只影响由 PowerPoint 自动启动的倒计时">
                        <span>只控自动计时</span>
                        <input type="checkbox" checked={powerPointOnlyAuto} disabled={!powerPointEnabled} onChange={(event) => setPowerPointOnlyAuto(event.target.checked)} />
                      </label>
                    </div>
                  )}
                </div>
                <div className="system-submenu-wrap" onPointerEnter={(event) => { if (!isHoverPointer(event)) return; setCustomTextMenuOpen(false); setFontPickerOpen(false); setPowerPointMenuOpen(false); setHealthMenuOpen(true); }} onPointerLeave={(event) => { if (!isHoverPointer(event)) return; if (holdMenusForIme()) { rememberImeLeave(event); return; } setHealthMenuOpen(false); }}>
                  <button className="system-submenu-trigger" type="button" aria-haspopup="menu" aria-expanded={healthMenuOpen} onClick={() => {
                    setCustomTextMenuOpen(false);
                    setFontPickerOpen(false);
                    setPowerPointMenuOpen(false);
                    setHealthMenuOpen(true);
                  }}>
                    <span>健康提醒</span><ChevronRight size={16} aria-hidden="true" />
                  </button>
                  {healthMenuOpen && <div className="system-submenu health-submenu" role="group" aria-label="健康提醒设置">
                    <label className="sound-toggle"><span>启用提醒</span><input type="checkbox" checked={healthEnabled} onChange={(event) => setHealthEnabled(event.target.checked)} /></label>
                    <label className="health-select"><span>喝水间隔</span><select value={waterInterval} onChange={(event) => setWaterInterval(Number(event.target.value))}>{[30, 45, 60, 90].map((value) => <option key={value} value={value}>{value} 分钟</option>)}</select></label>
                    <label className="health-select"><span>站立间隔</span><select value={standInterval} onChange={(event) => setStandInterval(Number(event.target.value))}>{[30, 45, 60].map((value) => <option key={value} value={value}>{value} 分钟</option>)}</select></label>
                  </div>}
                </div>
              </div>
            )}
          </div>
          {mode === "countdown" && (
            <button
              type="button"
              title="导出视频（E）"
              aria-label="导出视频，快捷键 E"
              disabled={running || countdownLeft <= 0}
              onClick={() => {
                setMenuOpen(false);
                setThemeMenuOpen(false);
                setSoundMenuOpen(false);
                setSystemMenuOpen(false);
                setExportError(null);
                setExportOpen(true);
              }}
            >
              <Download size={19} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            title={`${isImmersive ? "退出" : "进入"}沉浸模式（Mini，I）`}
            aria-label={`${isImmersive ? "退出" : "进入"}沉浸模式，快捷键 I`}
            aria-pressed={isImmersive}
            onClick={() => void toggleImmersive()}
          >
            <Focus size={19} aria-hidden="true" />
          </button>
          <span className="tool-divider" aria-hidden="true" />
          <button type="button" title="最小化窗口" aria-label="最小化窗口" onClick={minimizeWindow}>
            <Minus size={19} />
          </button>
          <button type="button" title={`${isFullscreen ? "退出全屏" : "进入全屏"}（F11）`} aria-label={`${isFullscreen ? "退出全屏" : "进入全屏"}，快捷键 F11`} onClick={toggleFullscreen} disabled={windowTransition !== "idle"}>
            {isFullscreen ? <Minimize size={19} /> : <Expand size={19} />}
          </button>
          <button className="window-close" type="button" title="关闭窗口" aria-label="关闭窗口" onClick={closeWindow}>
            <X size={19} />
          </button>
        </div>
      </header>
      <section ref={clockStageRef} className="clock-stage" aria-live="polite" onDoubleClick={handleClockStageDoubleClick}>
        {!isImmersive && (customText || editingCustomText) && (editingCustomText ? (
          <input
            ref={customTextInputRef}
            className="custom-text-layer custom-text-editor"
            type="text"
            size={Math.max(4, customTextDraft.length)}
            defaultValue={customTextDraft}
            style={{ left: `${customTextPosition.x}%`, top: `${customTextPosition.y}%`, fontSize: `${customTextSize}px`, color: customTextColor || "var(--color-text)", fontFamily: customTextFont }}
            aria-label="编辑自定义文字"
            onChange={(event) => { if (!(event.nativeEvent as InputEvent).isComposing) setCustomTextDraft(event.target.value); }}
            onCompositionEnd={(event) => { setCustomTextDraft(event.currentTarget.value); if (document.activeElement !== event.currentTarget) event.currentTarget.focus(); }}
            onBlur={() => { if (composingRef.current) return; commitCustomTextEdit(); }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") {
                event.preventDefault();
                commitCustomTextEdit();
              } else if (event.key === "Escape") {
                event.preventDefault();
                cancelCustomTextEdit();
              }
            }}
          />
        ) : (
          <div
            ref={customTextNodeRef}
            className={`custom-text-layer ${customTextSelected ? "is-selected" : ""}`}
            style={{ left: `${customTextPosition.x}%`, top: `${customTextPosition.y}%`, fontSize: `${customTextSize}px`, color: customTextColor || "var(--color-text)", fontFamily: customTextFont }}
            title="双击编辑，右键设置颜色与字体"
            onDoubleClick={beginCustomTextEdit}
            onContextMenu={openCustomTextStyleMenu}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              setCustomTextSelected(true);
              customTextDragRef.current = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY, offsetX: 0, offsetY: 0, startX: customTextPosition.x, startY: customTextPosition.y };
              event.currentTarget.classList.add("is-dragging");
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={moveCustomText}
            onPointerUp={endCustomTextDrag}
            onPointerCancel={endCustomTextDrag}
          >
            {customText}
            {customTextSelected && (
              <>
                {(["nw", "ne", "sw", "se"] as const).map((corner) => (
                  <span
                    key={corner}
                    className={`custom-text-handle custom-text-handle-${corner}`}
                    role="presentation"
                    title="拖动调整文字大小"
                    onPointerDown={beginCustomTextResize}
                    onPointerMove={moveCustomTextResize}
                    onPointerUp={endCustomTextResize}
                    onPointerCancel={endCustomTextResize}
                  />
                ))}
              </>
            )}
          </div>
        ))}
        {editingTime ? (
          <div
            ref={(node) => {
              timeEditorRef.current = node;
              timeDisplayRef.current = node;
            }}
            className="time-display time-editor"
            aria-label={`编辑${MODE_LABELS[mode]}`}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) commitTimeEdit();
            }}
          >
            {TIME_PART_KEYS.map((part, index) => (
              <div className="time-part" key={part}>
                {index > 0 && <span className="time-separator">:</span>}
                <input
                  type="text"
                  data-time-part={part}
                  inputMode="numeric"
                  maxLength={2}
                  value={focusedTimePart === part ? String(timeDraft[part]) : pad(timeDraft[part])}
                  aria-label={part === "hours" ? "小时" : part === "minutes" ? "分钟" : "秒"}
                  onFocus={(event) => {
                    setFocusedTimePart(part);
                    event.currentTarget.select();
                  }}
                  onChange={(event) => updateTimePart(part, event.target.value)}
                  onKeyDown={(event) => handleTimeInputKeyDown(event, part)}
                />
              </div>
            ))}
            {mode === "countdown" && timeFormatDigits > 0 && <small>.{"0".repeat(timeFormatDigits)}</small>}
          </div>
        ) : (
          <div
            ref={timeDisplayRef}
            className={`time-display ${canEditTime ? "is-editable" : ""}`}
            aria-label={`${MODE_LABELS[mode]} ${display.main} ${display.fraction}`}
            role={canEditTime && !isImmersive ? "button" : undefined}
            tabIndex={canEditTime && !isImmersive ? 0 : undefined}
            title={canEditTime && !isImmersive ? "双击编辑时间" : undefined}
            onDoubleClick={(event) => {
              const target = (event.target as HTMLElement).closest<HTMLElement>("[data-time-part]");
              const selectedPart = target?.dataset.timePart as keyof TimeParts | undefined;
              beginTimeEdit(selectedPart ?? "hours");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && canEditTime) beginTimeEdit();
            }}
          >
            {display.main.split(":").map((value, index) => {
              const partKey = timeFormatDigits < 0 ? TIME_PART_KEYS[index + 1] : TIME_PART_KEYS[index];
              return (
              <span className="display-time-part" data-time-part={partKey} key={partKey}>
                {index > 0 && <span className="display-time-separator">:</span>}
                {value}
              </span>
              );
            })}
            {display.fraction && <small data-time-part="seconds">.{display.fraction}</small>}
          </div>
        )}
        <div className="settings-row">
          {mode === "alarm" && (
            <p className="target-note">{alarmScheduleText}</p>
          )}
        </div>
        {mode !== "current" && (
          <div className="actions">
            <button className="primary-action" type="button" onClick={toggleRunning}>
              {running ? "暂停" : mode === "alarm" ? "启用" : "开始"}
            </button>
            {mode === "stopwatch" && (
              <button className="secondary-action" type="button" disabled={!running} onClick={recordStopwatchLap}>
                <Flag size={16} aria-hidden="true" />
                阶段
              </button>
            )}
            <button className="secondary-action" type="button" onClick={reset}>
              <RotateCcw size={16} aria-hidden="true" />
              重置
            </button>
          </div>
        )}
        {mode === "stopwatch" && stopwatchLaps.length > 0 && (
          <section className="lap-panel" aria-label="阶段计时记录">
            <div className="lap-header" aria-hidden="true">
              <span>阶段</span>
              <span>阶段用时</span>
              <span>累计时间</span>
            </div>
            <ol>
              {[...stopwatchLaps].reverse().map((lap) => {
                const split = formatDuration(lap.splitMilliseconds, timeFormatDigits);
                const total = formatDuration(lap.totalMilliseconds, timeFormatDigits);
                return (
                  <li className="lap-row" key={lap.id}>
                    <span>#{lap.id}</span>
                    <time>{split.main}{split.fraction && `.${split.fraction}`}</time>
                    <time>{total.main}{total.fraction && `.${total.fraction}`}</time>
                  </li>
                );
              })}
            </ol>
          </section>
        )}
      </section>
      {exportOpen && (
        <div className="export-overlay" role="presentation" onMouseDown={(event) => {
          if (!exporting && event.target === event.currentTarget) setExportOpen(false);
        }}>
          <section className="export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <header className="export-dialog-header">
              <div>
                <h2 id="export-title">导出倒计时视频</h2>
                <p>离线生成 MP4，无需等待倒计时播放</p>
              </div>
              <button type="button" aria-label="关闭" title="关闭" disabled={exporting} onClick={() => setExportOpen(false)}>
                <X size={19} />
              </button>
            </header>
            <div className="export-field">
              <span className="export-label">画面尺寸</span>
              <div className="export-segments export-resolution" role="group" aria-label="画面尺寸">
                {[
                  ["720p", "720p"],
                  ["1080p", "1080p"],
                  ["portrait", "竖屏"],
                  ["custom", "自定义"],
                ].map(([value, label]) => (
                  <button type="button" key={value} className={exportResolution === value ? "is-selected" : ""} disabled={exporting} onClick={() => setExportResolution(value)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {exportResolution === "custom" && (
              <div className="export-custom-resolution">
                <label>
                  <span>宽度</span>
                  <input
                    type="number"
                    min={MIN_EXPORT_DIMENSION}
                    max={MAX_EXPORT_DIMENSION}
                    step="2"
                    inputMode="numeric"
                    value={customExportWidth}
                    disabled={exporting}
                    aria-invalid={Boolean(customResolutionError)}
                    onChange={(event) => setCustomExportWidth(Number(event.target.value))}
                    onBlur={() => setCustomExportWidth((value) => Math.round(Math.min(MAX_EXPORT_DIMENSION, Math.max(MIN_EXPORT_DIMENSION, value || MIN_EXPORT_DIMENSION)) / 2) * 2)}
                  />
                </label>
                <span className="export-dimension-times" aria-hidden="true">×</span>
                <label>
                  <span>高度</span>
                  <input
                    type="number"
                    min={MIN_EXPORT_DIMENSION}
                    max={MAX_EXPORT_DIMENSION}
                    step="2"
                    inputMode="numeric"
                    value={customExportHeight}
                    disabled={exporting}
                    aria-invalid={Boolean(customResolutionError)}
                    onChange={(event) => setCustomExportHeight(Number(event.target.value))}
                    onBlur={() => setCustomExportHeight((value) => Math.round(Math.min(MAX_EXPORT_DIMENSION, Math.max(MIN_EXPORT_DIMENSION, value || MIN_EXPORT_DIMENSION)) / 2) * 2)}
                  />
                </label>
                {customResolutionError && <p role="alert">{customResolutionError}</p>}
              </div>
            )}
            <div className="export-field">
              <span className="export-label">视频帧率</span>
              <div className="export-segments" role="group" aria-label="视频帧率">
                {([30, 60] as ExportFrameRate[]).map((frameRate) => (
                  <button
                    type="button"
                    key={frameRate}
                    className={exportFrameRate === frameRate ? "is-selected" : ""}
                    disabled={exporting}
                    aria-pressed={exportFrameRate === frameRate}
                    onClick={() => setExportFrameRate(frameRate)}
                  >
                    {frameRate} FPS
                  </button>
                ))}
              </div>
            </div>
            <label className="export-field export-hold">
              <span className="export-label">结束停留</span>
              <span className="export-number-wrap">
                <input type="number" min="0" max="10" step="1" value={exportEndHold} disabled={exporting} onChange={(event) => setExportEndHold(Math.min(10, Math.max(0, Number(event.target.value) || 0)))} />
                <span>秒</span>
              </span>
            </label>
            {exporting && (
              <div className="export-progress" aria-live="polite">
                <div className="export-progress-label">
                  <span>{exportStage === "audio" ? "正在生成音轨" : exportStage === "encoding" ? "正在编码" : exportStage === "choosing" ? "请选择保存位置" : "正在保存"}</span>
                  <span>{exportProgress >= 1 ? "100%" : `${(exportProgress * 100).toFixed(exportProgress < 0.01 ? 2 : 1)}%`}</span>
                </div>
                <progress max="1" value={exportProgress} />
              </div>
            )}
            {exportSupported === false && !customResolutionError && <p className="export-error" role="alert">当前系统不支持该分辨率的 H.264 硬件编码。</p>}
            {exportError && <p className="export-error" role="alert">{exportError}</p>}
            <footer className="export-dialog-actions">
              {exporting ? (
                <button className="secondary-action" type="button" onClick={() => exportAbortRef.current?.abort()}>取消导出</button>
              ) : (
                <>
                  <button className="secondary-action" type="button" onClick={() => setExportOpen(false)}>取消</button>
                  <button className="primary-action" type="button" disabled={exportSupported !== true || exportDuration <= 0 || Boolean(customResolutionError)} onClick={() => void startVideoExport()}>
                    <Download size={16} aria-hidden="true" />
                    开始导出
                  </button>
                </>
              )}
            </footer>
          </section>
        </div>
      )}
      {exportToast && (
        <div className={`export-toast is-${exportToast.type}`} role={exportToast.type === "error" ? "alert" : "status"}>
          {exportToast.type === "success" ? <CheckCircle2 size={20} aria-hidden="true" /> : <CircleAlert size={20} aria-hidden="true" />}
          <span>{exportToast.message}</span>
          <button type="button" aria-label="关闭通知" title="关闭通知" onClick={() => setExportToast(null)}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      )}
      {contextMenu && createPortal((
        <div
          ref={contextMenuRef}
          className={`app-context-menu ${isImmersive ? "immersive-context-menu" : ""}`}
          role="menu"
          aria-label="时钟快捷菜单"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {mode !== "current" && (
            <button className="immersive-context-action" type="button" role="menuitem" onClick={() => {
              toggleRunning();
              closeContextMenu();
            }}>
              {running ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
              <span>{running ? "暂停" : mode === "alarm" ? "启用" : "开始"}</span>
              <kbd>Space</kbd>
            </button>
          )}
          {mode === "stopwatch" && (
            <button type="button" role="menuitem" disabled={!running} onClick={() => {
              recordStopwatchLap();
              closeContextMenu();
            }}>
              <Flag size={17} aria-hidden="true" />
              <span>记录阶段</span>
            </button>
          )}
          {mode !== "current" && (
            <button className="immersive-context-action" type="button" role="menuitem" onClick={() => {
              reset();
              closeContextMenu();
            }}>
              <RotateCcw size={17} aria-hidden="true" />
              <span>重置</span>
              <kbd>R</kbd>
            </button>
          )}
          {isImmersive && canEditTime && (
            <button className="immersive-context-action" type="button" role="menuitem" onClick={() => {
              closeContextMenu();
              beginTimeEdit("hours");
            }}>
              <Pencil size={17} aria-hidden="true" />
              <span>编辑时间</span>
            </button>
          )}
          {mode === "countdown" && (
            <button type="button" role="menuitem" disabled={running || countdownLeft <= 0} onClick={() => {
              setExportError(null);
              setExportOpen(true);
              closeContextMenu();
            }}>
              <Download size={17} aria-hidden="true" />
              <span>导出视频</span>
              <kbd>E</kbd>
            </button>
          )}
          {isImmersive && (
            <div className="immersive-opacity-control" role="group" aria-label="背景透明度">
              <label htmlFor="immersive-opacity-range">
                <span>背景透明度</span>
                <output>{Math.round(immersiveOpacity * 100)}%</output>
              </label>
              <input
                id="immersive-opacity-range"
                type="range"
                min="0"
                max="100"
                step="1"
                value={Math.round(immersiveOpacity * 100)}
                onChange={(event) => setImmersiveOpacity(Number(event.target.value) / 100)}
              />
            </div>
          )}
          {isImmersive && (
            <button
              className="immersive-exit-action"
              type="button"
              role="menuitem"
              onClick={() => {
                closeContextMenu();
                void closeWindow();
              }}
            >
              <Power size={17} aria-hidden="true" />
              <span>退出应用</span>
            </button>
          )}
          <span className="context-separator" role="separator" />
          <button type="button" role="menuitemcheckbox" aria-checked={soundEnabled} onClick={() => setSoundEnabled((enabled) => !enabled)}>
            {soundEnabled && soundVolume > 0 ? <Volume2 size={17} aria-hidden="true" /> : <VolumeX size={17} aria-hidden="true" />}
            <span>{soundEnabled ? "关闭音效" : "开启音效"}</span>
            <kbd>M</kbd>
          </button>
          <div
            className="context-submenu-wrap"
            onPointerLeave={(event) => {
              if (!isHoverPointer(event)) return;
              setContextModeMenuOpen(false);
            }}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={contextModeMenuOpen}
              onClick={() => setContextModeMenuOpen((open) => !open)}
              onPointerEnter={(event) => {
                if (!isHoverPointer(event)) return;
                setContextModeMenuOpen(true);
              }}
            >
              <PanelsTopLeft size={17} aria-hidden="true" />
              <span>切换模式</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            {contextModeMenuOpen && (
              <div className={`context-submenu ${contextMenu.x > window.innerWidth - 430 ? "opens-left" : ""}`} role="menu" aria-label="切换模式">
                {(Object.keys(MODE_LABELS) as Mode[]).map((item, index) => (
                  <button key={item} type="button" role="menuitemradio" aria-checked={item === mode} onClick={() => {
                    chooseMode(item);
                    closeContextMenu();
                  }}>
                    <span>{MODE_LABELS[item]}</span>
                    <kbd>Ctrl+{index + 1}</kbd>
                    {item === mode && <Check size={16} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div
            className="context-submenu-wrap"
            onPointerLeave={(event) => {
              if (!isHoverPointer(event)) return;
              setContextFormatMenuOpen(false);
            }}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={contextFormatMenuOpen}
              onClick={() => setContextFormatMenuOpen((open) => !open)}
              onPointerEnter={(event) => {
                if (!isHoverPointer(event)) return;
                setContextFormatMenuOpen(true);
              }}
            >
              <Clock3 size={17} aria-hidden="true" />
              <span>时间格式</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            {contextFormatMenuOpen && (
              <div className={`context-submenu ${contextMenu.x > window.innerWidth - 430 ? "opens-left" : ""}`} role="menu" aria-label="时间格式">
                {TIME_FORMATS.map((item) => (
                  <button key={item} type="button" role="menuitemradio" aria-checked={item === timeFormatDigits} onClick={() => {
                    setTimeFormatDigits(item);
                    closeContextMenu();
                  }}>
                    <span>{TIME_FORMAT_LABELS[item]}</span>
                    {item === timeFormatDigits && <Check size={16} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div
            className="context-submenu-wrap"
            onPointerLeave={(event) => {
              if (!isHoverPointer(event) || colorPickerBusyRef.current) return;
              setContextColorMenuOpen(false);
            }}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={contextColorMenuOpen}
              onClick={() => setContextColorMenuOpen((open) => !open)}
              onPointerEnter={(event) => {
                if (!isHoverPointer(event)) return;
                setContextColorMenuOpen(true);
              }}
            >
              <Pipette size={17} aria-hidden="true" />
              <span>数字颜色</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            {contextColorMenuOpen && (
              <div className={`context-submenu color-context-submenu ${contextMenu.x > window.innerWidth - 430 ? "opens-left" : ""}`} role="menu" aria-label="数字颜色">
                {PRESET_DISPLAY_COLORS.map((item) => (
                  <button key={item} type="button" role="menuitemradio" aria-checked={item === displayColor} onClick={() => {
                    setDisplayColor(item);
                    closeContextMenu();
                  }}>
                    <span className="color-option-label">
                      <span className="display-color-swatch" style={{ backgroundColor: DISPLAY_COLORS[item][effectiveTheme === "light" ? "light" : "dark"] }} aria-hidden="true" />
                      {DISPLAY_COLORS[item].label}
                    </span>
                    {item === displayColor && <Check size={16} aria-hidden="true" />}
                  </button>
                ))}
                <div className="color-custom-row">
                  <button type="button" role="menuitemradio" aria-checked={displayColor === "custom"} onClick={() => {
                    setDisplayColor("custom");
                    closeContextMenu();
                  }}>
                    <span className="color-option-label">
                      <span className="display-color-swatch" style={{ backgroundColor: customDisplayColor }} aria-hidden="true" />
                      自定义
                    </span>
                    {displayColor === "custom" && <Check size={16} aria-hidden="true" />}
                  </button>
                  <label className="display-color-input-wrap" title="自选颜色">
                    <input className="display-color-input" type="color" value={customDisplayColor} aria-label="自定义数字颜色" onClick={beginCustomTextColorPick} onChange={(event) => {
                      setCustomDisplayColor(event.target.value);
                      setDisplayColor("custom");
                    }} />
                  </label>
                  <button className="display-color-pick" type="button" title="从屏幕取色" aria-label="从屏幕取色" onClick={() => void openScreenColorPicker("display")}>
                    <Pipette size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
          {isImmersive && (
            <>
              <button
                className="immersive-context-action"
                type="button"
                role="menuitem"
                disabled={immersiveFontSize === IMMERSIVE_FONT_SIZES[0]}
                onClick={() => changeImmersiveFontSize(-1)}
              >
                <Minus size={17} aria-hidden="true" />
                <span>缩小字号</span>
                <kbd>Ctrl+-</kbd>
              </button>
              <button
                className="immersive-context-action"
                type="button"
                role="menuitem"
                disabled={immersiveFontSize === IMMERSIVE_FONT_SIZES[IMMERSIVE_FONT_SIZES.length - 1]}
                onClick={() => changeImmersiveFontSize(1)}
              >
                <Plus size={17} aria-hidden="true" />
                <span>放大字号</span>
                <kbd>Ctrl++</kbd>
              </button>
            </>
          )}
          <button className="immersive-context-action" type="button" role="menuitemcheckbox" aria-checked={isImmersive} onClick={() => void toggleImmersive()}>
            <Focus size={17} aria-hidden="true" />
            <span>{isImmersive ? "退出沉浸模式" : "进入沉浸模式"}</span>
            <kbd>I</kbd>
          </button>
          <button type="button" role="menuitem" onClick={() => {
            void toggleFullscreen();
            closeContextMenu();
          }}>
            {isFullscreen ? <Minimize size={17} aria-hidden="true" /> : <Expand size={17} aria-hidden="true" />}
            <span>{isFullscreen ? "退出全屏" : "进入全屏"}</span>
            <kbd>F11</kbd>
          </button>
        </div>
      ), document.body)}
      {customTextStyleMenu && customText && createPortal((
        <div
          className="custom-text-style-menu"
          role="menu"
          aria-label="自定义文字样式"
          style={{ left: customTextStyleMenu.x, top: customTextStyleMenu.y }}
          onPointerDown={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div className="custom-text-style-section">
            <div className="custom-text-style-line">
              <span className="custom-text-style-label">颜色</span>
              <div className="custom-text-style-tools">
                <label className="custom-text-style-swatch-wrap" title="自定义颜色">
                  <span className="custom-text-style-swatch-current" style={{ background: customTextColor || "transparent" }} />
                  <input
                    className="custom-text-style-swatch-input"
                    type="color"
                    value={customTextColor || "#111827"}
                    aria-label="自定义文字颜色"
                    onClick={beginCustomTextColorPick}
                    onChange={(event) => setCustomTextColor(event.target.value)}
                  />
                </label>
                <button type="button" className="custom-text-style-icon" title="从屏幕取色" aria-label="从屏幕取色" onClick={() => void openScreenColorPicker("text")}>
                  <Pipette size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="custom-text-style-colors">
              {CUSTOM_TEXT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`custom-text-style-swatch ${customTextColor.toLowerCase() === color ? "is-active" : ""}`}
                  style={{ background: color }}
                  title={color}
                  aria-label={`文字颜色 ${color}`}
                  aria-pressed={customTextColor.toLowerCase() === color}
                  onClick={() => setCustomTextColor(color)}
                />
              ))}
            </div>
          </div>
          <div className="custom-text-style-section">
            <div className="custom-text-style-line">
              <span className="custom-text-style-label">字号</span>
              <div className="custom-text-style-size">
                <button type="button" aria-label="减小字号" onClick={() => setCustomTextSize((size) => Math.max(12, size - 2))}>
                  <Minus size={13} aria-hidden="true" />
                </button>
                <span className="custom-text-style-size-value">{customTextSize}</span>
                <button type="button" aria-label="增大字号" onClick={() => setCustomTextSize((size) => Math.min(240, size + 2))}>
                  <Plus size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
            <input className="custom-text-style-range" type="range" min="12" max="240" step="2" value={customTextSize} aria-label="文字大小" onChange={(event) => setCustomTextSize(Number(event.target.value))} />
          </div>
          <div className="custom-text-style-section">
            <div className="custom-text-style-line">
              <span className="custom-text-style-label">字体</span>
              <select className="custom-text-style-select" value={customTextFont} aria-label="文字字体" onChange={(event) => setCustomTextFont(event.target.value)}>
                {availableFonts.map((font) => <option key={font} value={font}>{font}</option>)}
              </select>
            </div>
          </div>
          <div className="custom-text-style-footer">
            <button type="button" className="custom-text-style-action" onClick={() => { setCustomTextStyleMenu(null); beginCustomTextEdit(); }}>
              <Pencil size={13} aria-hidden="true" />
              编辑文字
            </button>
            <button type="button" className="custom-text-style-action custom-text-style-remove" onClick={removeCustomText}>
              <Trash2 size={13} aria-hidden="true" />
              删除
            </button>
          </div>
        </div>
      ), document.body)}
    </main>
  );
}
export default App;
