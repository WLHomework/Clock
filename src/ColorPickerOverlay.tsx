import { useEffect, useRef } from "react";
import { currentMonitor, getCurrentWindow } from "@tauri-apps/api/window";
import { PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";

const GRID = 15;
const PIXEL_SIZE = 11;
const CANVAS_SIZE = GRID * PIXEL_SIZE;
const LOUPE_WIDTH = 196;
const LOUPE_HEIGHT = 262;
const OFFSET = 24;
const EDGE = 12;
const SAMPLE_INTERVAL = 60;

const toHex = (pixels: number[], offset: number) =>
  `#${[pixels[offset], pixels[offset + 1], pixels[offset + 2]]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`.toUpperCase();

export default function ColorPickerOverlay() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLDivElement>(null);
  const hexRef = useRef<HTMLSpanElement>(null);
  const rgbRef = useRef<HTMLSpanElement>(null);
  const moveRef = useRef<(x: number, y: number) => void>(() => undefined);
  const colorRef = useRef("#000000");
  const finishedRef = useRef(false);
  const originRef = useRef({ x: 0, y: 0 });
  const scaleRef = useRef(1);
  const screenRef = useRef({ width: 0, height: 0 });

  useEffect(() => {
    document.documentElement.classList.add("color-picker-root");
    document.body.classList.add("color-picker-body");
    let cancelled = false;
    let timer = 0;

    const finish = async (value: string | null) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      if (value) await emit("color-picked", value);
      else await emit("color-picked-cancelled");
      await getCurrentWindow().close();
    };

    // The panel follows the pointer straight from the pointer event; sampling
    // the screen is far slower, so it only refreshes the swatch and the values.
    const placeLoupe = (localX: number, localY: number) => {
      const screen = screenRef.current;
      if (!loupeRef.current || screen.width === 0) return;
      const placeRight = localX + OFFSET + LOUPE_WIDTH + EDGE <= screen.width;
      const placeBelow = localY + OFFSET + LOUPE_HEIGHT + EDGE <= screen.height;
      const left = Math.max(
        EDGE,
        Math.min(placeRight ? localX + OFFSET : localX - OFFSET - LOUPE_WIDTH, screen.width - LOUPE_WIDTH - EDGE),
      );
      const top = Math.max(
        EDGE,
        Math.min(placeBelow ? localY + OFFSET : localY - OFFSET - LOUPE_HEIGHT, screen.height - LOUPE_HEIGHT - EDGE),
      );
      loupeRef.current.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
    };
    moveRef.current = placeLoupe;

    const paint = (pixels: number[]) => {
      const context = canvasRef.current?.getContext("2d");
      if (context) {
        const image = context.createImageData(GRID, GRID);
        image.data.set(Uint8Array.from(pixels));
        context.putImageData(image, 0, 0);
      }
      const half = Math.floor(GRID / 2);
      const offset = (half * GRID + half) * 4;
      const hex = toHex(pixels, offset);
      colorRef.current = hex;
      if (hexRef.current) hexRef.current.textContent = hex;
      if (rgbRef.current) {
        rgbRef.current.textContent = `R ${pixels[offset]} · G ${pixels[offset + 1]} · B ${pixels[offset + 2]}`;
      }
    };

    const sample = async () => {
      if (cancelled) return;
      try {
        const [cursorX, cursorY, pixels] = await invoke<[number, number, number[]]>(
          "sample_screen_at_cursor",
          { size: GRID },
        );
        if (!cancelled) {
          paint(pixels);
          const scale = scaleRef.current || 1;
          placeLoupe((cursorX - originRef.current.x) / scale, (cursorY - originRef.current.y) / scale);
        }
      } catch {
        // The window can disappear while the picker closes; ignore the frame.
      }
      if (!cancelled) timer = window.setTimeout(() => void sample(), SAMPLE_INTERVAL);
    };

    const setup = async () => {
      const win = getCurrentWindow();
      const monitor = await currentMonitor();
      if (monitor) {
        await win.setPosition(new PhysicalPosition(monitor.position.x, monitor.position.y));
        await win.setSize(new PhysicalSize(monitor.size.width, monitor.size.height));
        originRef.current = { x: monitor.position.x, y: monitor.position.y };
        // The webview can run at a DPR that differs from the monitor scale
        // factor, so derive the physical-to-CSS ratio from the viewport size.
        scaleRef.current = monitor.size.width / (window.innerWidth || monitor.size.width);
        screenRef.current = { width: window.innerWidth, height: window.innerHeight };
      }
      await win.setAlwaysOnTop(true);
      await win.show();
      await win.setFocus();
      await sample();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        void finish(null);
      } else if (event.key === "Enter") {
        event.preventDefault();
        void finish(colorRef.current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    void setup();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("color-picker-body");
      document.documentElement.classList.remove("color-picker-root");
    };
  }, []);

  const finishWithCurrentColor = async () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    try {
      // Sample once more at the click point: the loop may still be one tick behind.
      const [, , pixels] = await invoke<[number, number, number[]]>("sample_screen_at_cursor", { size: 1 });
      colorRef.current = toHex(pixels, 0);
    } catch {
      // Keep the last sampled colour when the final sample fails.
    }
    await emit("color-picked", colorRef.current);
    await getCurrentWindow().close();
  };

  return (
    <div
      className="color-picker-overlay"
      onPointerMove={(event) => moveRef.current(event.clientX, event.clientY)}
      onPointerDown={(event) => {
        event.preventDefault();
        void finishWithCurrentColor();
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div ref={loupeRef} className="color-picker-loupe" style={{ left: 0, top: 0 }}>
        <div className="color-picker-canvas-wrap" style={{ width: CANVAS_SIZE, height: CANVAS_SIZE }}>
          <canvas ref={canvasRef} className="color-picker-canvas" width={GRID} height={GRID} />
          <span className="color-picker-crosshair" aria-hidden="true" />
        </div>
        <div className="color-picker-values">
          <span ref={hexRef} className="color-picker-hex">
            #000000
          </span>
          <span ref={rgbRef} className="color-picker-rgb">
            R 0 · G 0 · B 0
          </span>
          <span className="color-picker-hint">单击取色 · Esc 取消</span>
        </div>
      </div>
    </div>
  );
}
