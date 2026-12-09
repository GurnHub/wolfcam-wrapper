// Capture presets (what WolfcamQL records) and encode presets (what ffmpeg
// turns the recording into), and the translation of both into engine cvars
// and ffmpeg arguments.

/** What WolfcamQL records: picture size, frame rate and file format. */
export interface CapturePreset {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  /** The frame rate is the "custom frame rate" setting instead of `fps`. */
  customFps?: boolean;
  /** Container/format written by the engine. */
  format: "avi" | "avi-nosound" | "avi-wav" | "tga" | "png" | "jpg";
  codec: "huffyuv" | "mjpeg" | "uncompressed";
  /** Extra cvars, one "name value" per line. */
  extra: string;
  /** Shipped with the app; cannot be changed, only duplicated. */
  builtin?: boolean;
}

export type BlurType = "gaussian" | "triangle" | "median";

/**
 * Motion blur and depth of field for renders, applied whatever the capture preset
 * (the same controls as Wolf Whisperer's Graphics Settings). In WolfcamQL:
 * - `mme_blurFrames`: sub-frames rendered and blended into each output frame, so
 *   the engine renders fps × blurFrames frames per second of video. 0 or 1 is off.
 * - `mme_blurOverlap`: extra sub-frames of the neighbouring frames blended in too,
 *   for a longer, smoother smear; it adds no rendering. Frames + overlap ≤ 256.
 * - `mme_blurType`: weighting of the sub-frames: gaussian (soft, the default),
 *   triangle, or median (all equal).
 * - `mme_saveDepth`, `mme_depthFocus`, `mme_depthRange`: a second, greyscale video of
 *   the depth buffer for depth of field in an editor: black at focus − range and
 *   nearer, mid grey at the focal distance, white at focus + range and beyond.
 */
export interface RenderEffects {
  blurFrames: number;
  blurOverlap: number;
  blurType: BlurType;
  depth: boolean;
  depthFocus: number;
  depthRange: number;
}

export const defaultRenderEffects: RenderEffects = { blurFrames: 0, blurOverlap: 0, blurType: "gaussian", depth: false, depthFocus: 0, depthRange: 2000 };

/** Limits of the sliders; Wolf Whisperer's ranges. */
export const BLUR_MAX = 32;
export const DEPTH_MAX = 2000;

export interface EncodePreset {
  id: string;
  name: string;
  extension: string;
  /** ffmpeg arguments between inputs and output. {fps} is substituted. */
  args: string;
  builtin?: boolean;
}

export const RESOLUTIONS: [string, number, number][] = [
  ["720p", 1280, 720],
  ["1080p", 1920, 1080],
  ["1440p", 2560, 1440],
  ["4K", 3840, 2160],
  ["Square 1080", 1080, 1080],
  ["Vertical 1080×1920", 1080, 1920],
];

/** The built-in presets: lossless AVI with sound at the usual sizes and frame rates. */
export const BUILTIN_CAPTURE_PRESETS: CapturePreset[] = (
  [
    [720, 1280, [30, 60]],
    [1080, 1920, [30, 60, 120, 0]],
    [1440, 2560, [30, 60, 120, 0]],
    [2160, 3840, [30, 60, 120, 0]],
  ] as [number, number, number[]][]
).flatMap(([h, w, rates]) =>
  rates.map((fps) => ({
    id: fps ? `${h}p${fps}` : `${h}p-custom`,
    name: fps ? `${h}p${fps}` : `${h}p, custom frame rate`,
    width: w, height: h, fps: fps || 60, customFps: !fps,
    format: "avi" as const, codec: "huffyuv" as const, extra: "", builtin: true,
  })),
);

export const defaultCapturePresets = BUILTIN_CAPTURE_PRESETS;

/** Presets of earlier versions and the built-in preset that replaces each. */
const RETIRED: Record<string, string> = { hq1080: "1080p60", blur1080: "1080p60", film4k: "2160p30", draft: "720p30" };

/**
 * The built-in presets followed by the user's own, from what was saved. Presets
 * of earlier versions held their own motion blur; the selected one's blur is
 * returned so it can become the render setting.
 */
export function loadCapturePresets(saved: unknown[], selected: string): { presets: CapturePreset[]; selected: string; blur: Partial<RenderEffects> | null } {
  const own = (saved as (CapturePreset & Partial<RenderEffects>)[])
    .filter((p) => p && !p.builtin && !(p.id in RETIRED) && !BUILTIN_CAPTURE_PRESETS.some((b) => b.id === p.id))
    .map(({ id, name, width, height, fps, customFps, format, codec, extra }) => ({ id, name, width, height, fps, customFps, format, codec, extra: extra ?? "" }));
  const old = (saved as (CapturePreset & Partial<RenderEffects>)[]).find((p) => p?.id === selected);
  const blur = old && (old.blurFrames ?? 0) > 1 ? { blurFrames: old.blurFrames, blurOverlap: old.blurOverlap ?? 0, depth: !!old.depth } : null;
  const presets = [...BUILTIN_CAPTURE_PRESETS, ...own];
  const id = RETIRED[selected] ?? (presets.some((p) => p.id === selected) ? selected : "1080p60");
  return { presets, selected: id, blur };
}

/** The frame rate a preset records at. */
export function presetFps(p: CapturePreset, customFps: number): number {
  return p.customFps ? Math.max(1, Math.round(customFps || p.fps)) : p.fps;
}

export const defaultEncodePresets: EncodePreset[] = [
  { id: "none", name: "Keep the AVI (no encode)", extension: "", args: "", builtin: true },
  { id: "h264", name: "H.264 MP4, high quality", extension: "mp4", args: "-c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -c:a aac -b:a 320k -movflags +faststart", builtin: true },
  { id: "youtube", name: "H.264 MP4 for YouTube", extension: "mp4", args: "-c:v libx264 -preset slow -crf 18 -bf 2 -g {fps} -pix_fmt yuv420p -c:a aac -b:a 384k -ar 48000 -movflags +faststart", builtin: true },
  { id: "h265", name: "H.265 MP4", extension: "mp4", args: "-c:v libx265 -preset medium -crf 18 -pix_fmt yuv420p -tag:v hvc1 -c:a aac -b:a 320k -movflags +faststart", builtin: true },
  { id: "prores", name: "ProRes 422 HQ (editing)", extension: "mov", args: "-c:v prores_ks -profile:v 3 -pix_fmt yuv422p10le -c:a pcm_s16le", builtin: true },
  { id: "dnxhr", name: "DNxHR HQ (editing)", extension: "mov", args: "-c:v dnxhd -profile:v dnxhr_hq -pix_fmt yuv422p -c:a pcm_s16le", builtin: true },
  { id: "ffv1", name: "FFV1 MKV (lossless)", extension: "mkv", args: "-c:v ffv1 -level 3 -c:a flac", builtin: true },
];

export function parseCvarLines(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/^(seta?|set)\s+/i, "");
    if (!line || line.startsWith("//")) continue;
    const i = line.search(/\s/);
    if (i < 0) continue;
    out.push([line.slice(0, i), line.slice(i + 1).trim().replace(/^"(.*)"$/, "$1")]);
  }
  return out;
}

/** Engine cvars for a capture preset and the render effects; set before the demo loads. */
export function captureCvars(p: CapturePreset, fx: RenderEffects, fps: number): [string, string][] {
  const blur = fx.blurFrames > 1 ? Math.min(fx.blurFrames, 256) : 0;
  const overlap = blur ? Math.max(0, Math.min(fx.blurOverlap, 256 - blur)) : 0;
  const c: [string, string][] = [
    ["r_fullscreen", "0"],
    ["r_mode", "-1"],
    ["r_customwidth", String(p.width)],
    ["r_customheight", String(p.height)],
    ["cl_aviFrameRate", String(fps)],
    ["cl_aviCodec", p.codec],
    ["cl_aviAllowLargeFiles", "1"],
    // The engine can only record sound through the SDL backend.
    ["s_useOpenAL", "0"],
    ["mme_blurFrames", String(blur)],
    ["mme_blurOverlap", String(overlap)],
    ["mme_blurType", fx.blurType],
    ["mme_saveDepth", fx.depth ? "1" : "0"],
    ["mme_depthFocus", String(Math.max(0, Math.round(fx.depthFocus)))],
    ["mme_depthRange", String(Math.max(1, Math.round(fx.depthRange)))],
    ["com_logo", "0"],
  ];
  return [...c, ...parseCvarLines(p.extra)];
}

/** Arguments for the engine's `video` command. */
export function videoArgs(p: CapturePreset): string {
  switch (p.format) {
    case "avi":
      return "avi";
    case "avi-nosound":
      return "avins";
    case "avi-wav":
      return "avins wav";
    default:
      return `${p.format} wav`;
  }
}

export function encodeArgs(p: EncodePreset, fps: number): string[] {
  return p.args
    .replace(/\{fps\}/g, String(Math.max(1, Math.round(fps / 2))))
    .split(/\s+/)
    .filter(Boolean);
}

/** Rough disk usage of the engine's own output, per second of footage. */
export function estimateBytesPerSecond(p: CapturePreset, fps: number, depth = false): number {
  const raw = p.width * p.height * 3 * fps * (depth ? 4 / 3 : 1);
  const ratio = p.codec === "uncompressed" ? 1 : p.codec === "huffyuv" ? 0.45 : 0.12;
  return raw * (p.format === "tga" ? 1 : p.format === "png" ? 0.5 : p.format === "jpg" ? 0.12 : ratio);
}
