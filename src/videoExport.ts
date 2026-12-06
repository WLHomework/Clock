import {
  BufferTarget,
  CanvasSource,
  AudioBufferSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  canEncodeAudio,
  canEncodeVideo,
} from "mediabunny";

export type ExportTheme = "light" | "dark" | "oled" | "contrast";
export type ExportFrameRate = 30 | 60;

export type ExportResolution = {
  width: number;
  height: number;
};

export type VideoExportOptions = {
  durationMilliseconds: number;
  resolution: ExportResolution;
  frameRate: ExportFrameRate;
  endHoldSeconds: number;
  fractionDigits?: 3 | 2 | 1 | 0;
  hideHours?: boolean;
  displayColor?: string;
  audioEnabled?: boolean;
  audioVolume?: number;
  theme: ExportTheme;
  signal?: AbortSignal;
  onStage?: (stage: "audio" | "video") => void;
  onProgress?: (progress: number) => void;
};

const PALETTES: Record<ExportTheme, { background: string; foreground: string; muted: string }> = {
  light: { background: "#fafbfc", foreground: "#3d4044", muted: "#656a72" },
  dark: { background: "#18191b", foreground: "#e5e7ea", muted: "#aeb2b8" },
  oled: { background: "#000000", foreground: "#ffffff", muted: "#c4c4c4" },
  contrast: { background: "#000000", foreground: "#ffffff", muted: "#ffd400" },
};

function pad(value: number, length = 2) {
  return Math.floor(value).toString().padStart(length, "0");
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("视频导出已取消", "AbortError");
}

function formatCountdown(milliseconds: number, fractionDigits: 3 | 2 | 1 | 0 = 2, hideHours = false) {
  const safe = Math.max(0, milliseconds);
  if (hideHours) {
    return {
      main: `${pad(Math.floor(safe / 60_000))}:${pad(Math.floor((safe % 60_000) / 1_000))}`,
      fraction: fractionDigits > 0 ? `.${String(fractionDigits === 3 ? Math.floor(safe % 1_000) : fractionDigits === 2 ? Math.floor((safe % 1_000) / 10) : Math.floor((safe % 1_000) / 100)).padStart(fractionDigits, "0")}` : "",
    };
  }
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1_000);
  const fractionValue = fractionDigits === 3 ? Math.floor(safe % 1_000) : fractionDigits === 2 ? Math.floor((safe % 1_000) / 10) : fractionDigits === 1 ? Math.floor((safe % 1_000) / 100) : 0;
  return {
    main: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
    fraction: fractionDigits > 0 ? `.${String(fractionValue).padStart(fractionDigits, "0")}` : "",
  };
}

function renderFrame(
  context: CanvasRenderingContext2D,
  resolution: ExportResolution,
  remainingMilliseconds: number,
  theme: ExportTheme,
  fractionDigits: 3 | 2 | 1 | 0,
  displayColor?: string,
  hideHours = false,
) {
  const { width, height } = resolution;
  const palette = PALETTES[theme];
  const value = formatCountdown(remainingMilliseconds, fractionDigits, hideHours);

  context.fillStyle = palette.background;
  context.fillRect(0, 0, width, height);
  context.fillStyle = displayColor || palette.foreground;
  context.textAlign = "left";
  context.textBaseline = "alphabetic";

  let mainSize = Math.floor(height * 0.25);
  const measure = () => {
    context.font = `500 ${mainSize}px "Cascadia Mono", Consolas, monospace`;
    const mainWidth = context.measureText(value.main).width;
    context.font = `500 ${Math.floor(mainSize * 0.38)}px "Cascadia Mono", Consolas, monospace`;
    return { mainWidth, fractionWidth: context.measureText(value.fraction).width };
  };
  let metrics = measure();
  const maximumWidth = width * 0.9;
  if (metrics.mainWidth + metrics.fractionWidth > maximumWidth) {
    mainSize = Math.floor(mainSize * maximumWidth / (metrics.mainWidth + metrics.fractionWidth));
    metrics = measure();
  }

  const startX = (width - metrics.mainWidth - metrics.fractionWidth) / 2;
  const baseline = height / 2 + mainSize * 0.34;
  context.font = `500 ${mainSize}px "Cascadia Mono", Consolas, monospace`;
  context.fillText(value.main, startX, baseline);
  context.font = `500 ${Math.floor(mainSize * 0.38)}px "Cascadia Mono", Consolas, monospace`;
  context.fillText(value.fraction, startX + metrics.mainWidth, baseline);
}

const AUDIO_CHUNK_SECONDS = 30;

async function addCountdownAudio(
  source: AudioBufferSource,
  durationMilliseconds: number,
  endHoldSeconds: number,
  volume: number,
  signal?: AbortSignal,
  onChunkProgress?: (progress: number) => void,
) {
  const sampleRate = 48_000;
  const totalSeconds = durationMilliseconds / 1_000 + Math.max(endHoldSeconds, 1 / 30);
  const finalBeatSeconds = [
    durationMilliseconds / 1_000,
    durationMilliseconds / 1_000 + 0.38,
    durationMilliseconds / 1_000 + 0.76,
  ];
  // Encode in short chunks so a long countdown never has to allocate one giant
  // AudioBuffer, and so the UI thread keeps getting control between chunks.
  const chunkCount = Math.max(1, Math.ceil(totalSeconds / AUDIO_CHUNK_SECONDS));
  let chunkIndex = 0;
  for (let chunkStart = 0; chunkStart < totalSeconds; chunkStart += AUDIO_CHUNK_SECONDS) {
    throwIfAborted(signal);
    const chunkLength = Math.min(AUDIO_CHUNK_SECONDS, totalSeconds - chunkStart);
    const context = new OfflineAudioContext(1, Math.ceil(chunkLength * sampleRate), sampleRate);
    const tone = (at: number, frequency: number, length: number, peak: number) => {
      if (at < 0 || at >= chunkLength) return;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * volume), at + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, Math.min(chunkLength, at + length));
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(Math.min(chunkLength, at + length + 0.01));
    };
    for (let at = Math.max(1, Math.ceil(chunkStart)); at < chunkStart + chunkLength; at += 1) {
      tone(at - chunkStart, 920, 0.12, 0.65);
    }
    for (const beat of finalBeatSeconds) {
      if (beat >= chunkStart && beat < chunkStart + chunkLength) tone(beat - chunkStart, 740, 0.28, 1);
    }
    await source.add(await context.startRendering());
    chunkIndex += 1;
    onChunkProgress?.(Math.min(1, chunkIndex / chunkCount));
    throwIfAborted(signal);
  }
}

async function createCoverImage(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => value ? resolve(value) : reject(new Error("无法生成视频封面")), "image/png");
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function supportsMp4Export(resolution: ExportResolution) {
  if (!("VideoEncoder" in window)) return false;
  try {
    return await canEncodeVideo("avc", {
      width: resolution.width,
      height: resolution.height,
      bitrate: QUALITY_HIGH,
    });
  } catch {
    return false;
  }
}

export function getExportFrameCount(durationMilliseconds: number, frameRate: ExportFrameRate) {
  return Math.ceil(durationMilliseconds / 1_000 * frameRate) + 1;
}

export async function exportCountdownVideo(options: VideoExportOptions): Promise<Uint8Array> {
  const { durationMilliseconds, resolution, frameRate, endHoldSeconds, fractionDigits = 2, hideHours = false, displayColor, audioEnabled = false, audioVolume = 0.6, theme, signal, onStage, onProgress } = options;
  throwIfAborted(signal);

  const canvas = document.createElement("canvas");
  canvas.width = resolution.width;
  canvas.height = resolution.height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("无法创建视频画布");

  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
    target,
  });
  const source = new CanvasSource(canvas, {
    codec: "avc",
    bitrate: QUALITY_HIGH,
    keyFrameInterval: 1,
  });
  output.addVideoTrack(source);
  let audioSource: AudioBufferSource | null = null;
  if (
    audioEnabled
    && audioVolume > 0
    && "OfflineAudioContext" in window
    && await canEncodeAudio("aac", { numberOfChannels: 1, sampleRate: 48_000, bitrate: 128_000 })
  ) {
    audioSource = new AudioBufferSource({ codec: "aac", bitrate: 128_000 });
    output.addAudioTrack(audioSource);
  }

  const frameCount = getExportFrameCount(durationMilliseconds, frameRate);
  const frameDuration = 1 / frameRate;

  try {
    await document.fonts?.ready;
    renderFrame(context, resolution, durationMilliseconds, theme, fractionDigits, displayColor, hideHours);
    // Force WebView2 to commit the initial canvas surface before the hardware encoder starts.
    context.getImageData(0, 0, 1, 1);
    output.setMetadataTags({
      title: `倒计时 ${formatCountdown(durationMilliseconds).main}`,
      images: [{
        data: await createCoverImage(canvas),
        mimeType: "image/png",
        kind: "coverFront",
        name: "countdown-preview.png",
      }],
    });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await output.start();
    const audioProgressShare = audioSource ? 0.02 : 0;
    if (audioSource) {
      onStage?.("audio");
      await addCountdownAudio(
        audioSource,
        durationMilliseconds,
        endHoldSeconds,
        audioVolume,
        signal,
        (progress) => onProgress?.(progress * audioProgressShare),
      );
    }
    onStage?.("video");
    let lastYieldAt = performance.now();
    for (let frame = 0; frame < frameCount; frame += 1) {
      throwIfAborted(signal);
      const isFinalFrame = frame === frameCount - 1;
      const durationSeconds = durationMilliseconds / 1_000;
      const timestamp = isFinalFrame ? durationSeconds : Math.min(durationSeconds, frame * frameDuration);
      const nextTimestamp = Math.min(durationSeconds, (frame + 1) * frameDuration);
      const elapsedMilliseconds = timestamp * 1_000;
      const remainingMilliseconds = Math.max(0, durationMilliseconds - elapsedMilliseconds);
      const duration = isFinalFrame ? Math.max(endHoldSeconds, 1 / 30) : nextTimestamp - timestamp;

      renderFrame(context, resolution, remainingMilliseconds, theme, fractionDigits, displayColor, hideHours);
      await source.add(timestamp, duration, {
        keyFrame: frame % frameRate === 0 || isFinalFrame,
      });
      onProgress?.(audioProgressShare + (1 - audioProgressShare) * (frame + 1) / frameCount);

      if (performance.now() - lastYieldAt > 12) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        lastYieldAt = performance.now();
      }
    }
    throwIfAborted(signal);
    await output.finalize();
    if (!target.buffer) throw new Error("视频编码完成，但没有生成文件");
    return new Uint8Array(target.buffer);
  } catch (error) {
    await output.cancel().catch(() => undefined);
    throw error;
  }
}
