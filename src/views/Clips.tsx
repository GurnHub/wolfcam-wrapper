import { Clapperboard, Copy, FolderOpen, Play, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Empty, Field, Modal, Progress, Toggle } from "../components/ui";
import { backend, invoke, type DemoInfo } from "../lib/backend";
import { baseName, clock, duration, fileSize, stripExt, uid } from "../lib/format";
import { BLUR_MAX, BLUR_SUGGESTIONS, DEPTH_MAX, DEPTH_SUGGESTIONS, estimateBytesPerSecond, suggestedBlur, presetFps, RESOLUTIONS, type BlurType, type CapturePreset, type EncodePreset, type RenderEffects } from "../lib/presets";
import { useStore, type Clip } from "../lib/store";

/** A slider with its value beside it, as in Wolf Whisperer's Graphics Settings. */
function Slider(props: { value: number; min: number; max: number; step?: number; disabled?: boolean; onChange: (v: number) => void; label: string }) {
  const clamp = (v: number) => Math.min(props.max, Math.max(props.min, v));
  return (
    <div className={"range" + (props.disabled ? " is-disabled" : "")}>
      <input type="range" aria-label={props.label} min={props.min} max={props.max} step={props.step ?? 1} value={props.value} disabled={props.disabled} onChange={(e) => props.onChange(Number(e.target.value))} />
      <input type="number" aria-label={props.label} min={props.min} max={props.max} step={props.step ?? 1} value={props.value} disabled={props.disabled} onChange={(e) => props.onChange(clamp(Number(e.target.value) || 0))} />
    </div>
  );
}

const BLUR_TYPES: [BlurType, string, string][] = [
  ["gaussian", "Gaussian", "The middle sub-frames count most and the first and last hardly at all: soft and clean, lighter than the numbers suggest. The best all-round choice; add overlap to lengthen it."],
  ["triangle", "Triangle", "Weights rise and fall evenly from the middle: a little stronger than gaussian. Good with overlap for longer trails."],
  ["median", "Median", "Every sub-frame counts the same (an average, despite the name), like a film camera's open shutter: the strongest smear. Keep overlap low so action stays readable."],
];

const FORMATS: [CapturePreset["format"], string][] = [
  ["avi", "AVI with sound"],
  ["avi-nosound", "AVI without sound"],
  ["avi-wav", "AVI + separate WAV"],
  ["tga", "TGA image sequence + WAV"],
  ["png", "PNG image sequence + WAV"],
  ["jpg", "JPG image sequence + WAV"],
];

export function ClipsView() {
  const clips = useStore((s) => s.clips);
  const rendering = useStore((s) => s.rendering);
  const settings = useStore((s) => s.settings);
  const capturePresets = useStore((s) => s.capturePresets);
  const encodePresets = useStore((s) => s.encodePresets);
  const profiles = useStore((s) => s.profiles);
  const ffmpeg = useStore((s) => s.ffmpegVersion);
  const st = useStore.getState();

  const [picked, setPicked] = useState<string[]>([]);
  const [editing, setEditing] = useState<Clip | null>(null);
  const [editPreset, setEditPreset] = useState(false);
  const [videos, setVideos] = useState<{ path: string; free: number | null } | null>(null);
  useEffect(() => {
    // Free space where WolfcamQL writes its captures; refreshed when a render ends.
    void invoke<[string, number | null]>("game_folder", { home: settings.wolfcamHome, sub: "videos" })
      .then(([path, free]) => setVideos({ path, free }))
      .catch(() => setVideos(null));
  }, [settings.wolfcamHome, rendering]);

  const capture = capturePresets.find((p) => p.id === settings.capturePreset) ?? capturePresets[0];
  const encode = encodePresets.find((p) => p.id === settings.encodePreset) ?? encodePresets[0];
  const targets = picked.length ? clips.filter((c) => picked.includes(c.id)) : clips;
  const totalMs = targets.reduce((n, c) => n + (c.endTime - c.startTime) / (c.speed && c.speed > 0 ? c.speed : 1), 0);
  const canEncode = capture?.format.startsWith("avi");
  const fps = capture ? presetFps(capture, settings.customFps) : 60;
  const fx = settings.render;
  const blurOn = fx.blurFrames > 1;
  const setFx = (patch: Partial<RenderEffects>) => st.updateSettings({ render: { ...fx, ...patch } });
  const framesFor = (id: string) => suggestedBlur(BLUR_SUGGESTIONS.find((b) => b.id === id)!, fps).blurFrames;
  const activeBlur = BLUR_SUGGESTIONS.find((sg) => {
    const v = suggestedBlur(sg, fps);
    return blurOn && fx.blurFrames === v.blurFrames && fx.blurOverlap === v.blurOverlap && fx.blurType === v.blurType;
  });
  const blurNote = !blurOn ? "Pick a starting point, then adjust the sliders. Rendering time grows with the blur frames." : activeBlur ? activeBlur.note : "Your own settings.";
  const depthNote = fx.depth ? DEPTH_SUGGESTIONS.find((d) => d.focus === fx.depthFocus && d.range === fx.depthRange)?.note : undefined;
  const perMinute = capture ? estimateBytesPerSecond(capture, fps, fx.depth) * 60 : 0;
  const needed = capture ? (estimateBytesPerSecond(capture, fps, fx.depth) * totalMs) / 1000 : 0;
  // Encoding while recording keeps only the encoded file, a small fraction of the capture.
  const liveEncoding = !!canEncode && encode?.id !== "none" && settings.encodeLive;
  const tooLittle = !liveEncoding && videos?.free != null && needed > videos.free;

  const toggle = (id: string, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) setPicked(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id]);
    else setPicked(picked.length === 1 && picked[0] === id ? [] : [id]);
  };

  const patchPreset = (patch: Partial<CapturePreset>) => st.savePresets(capturePresets.map((p) => (p.id === capture.id ? { ...p, ...patch } : p)), encodePresets);

  return (
    <div className="clips">
      <section className="pane">
        <header className="toolbar">
          <h2>Clips</h2>
          <span className="muted">{clips.length} clip{clips.length === 1 ? "" : "s"} · {duration(clips.reduce((n, c) => n + (c.endTime - c.startTime) / (c.speed && c.speed > 0 ? c.speed : 1), 0))} of video</span>
          <span className="spacer" />
          <Button onClick={async () => videos && (await backend()).openPath(videos.path)} disabled={!videos} title="Open the folder WolfcamQL records into">
            <FolderOpen size={14} /> Videos
          </Button>
          {picked.length > 0 && (
            <Button
              onClick={() => {
                st.removeClips(picked);
                setPicked([]);
              }}
              disabled={rendering}
            >
              <Trash2 size={14} /> Remove {picked.length}
            </Button>
          )}
        </header>
        {clips.length === 0 ? (
          <Empty title="No clips yet">
            Add clips from a demo's kill list or from the highlights (frags, last man alive, whole matches). They are rendered here in one unattended batch.
          </Empty>
        ) : (
          <div className="clip-list">
            {clips.map((c) => {
              const r = c.render;
              const active = r && (r.status === "capturing" || r.status === "encoding");
              return (
                <div key={c.id} className={"clip" + (picked.includes(c.id) ? " is-selected" : "")} onClick={(e) => toggle(c.id, e)} onDoubleClick={() => !rendering && setEditing(c)}>
                  <div className="clip-main">
                    <strong>{c.name}</strong>
                    <small className="muted">
                      {c.label} · {c.povName ? `POV ${c.povName}` : "recorded POV"}
                      {c.speed && c.speed !== 1 ? ` · ${c.speed}× speed` : ""}
                      {c.commands?.trim() ? " · extra commands" : ""} · {stripExt(baseName(c.demo))}
                    </small>
                    {r && (
                      <div className={`clip-status clip-${r.status}`}>
                        {r.status === "queued" ? (
                          <span>Queued</span>
                        ) : active ? (
                          <>
                            <Progress value={r.progress} />
                            <span>{r.message} {Math.round(r.progress * 100)}%</span>
                          </>
                        ) : (
                          <span title={r.message}>{r.status === "done" ? `Done · ${baseName(r.outputs?.[0] ?? "")}` : r.status === "failed" ? `Failed: ${r.message}` : "Cancelled"}</span>
                        )}
                      </div>
                    )}
                  </div>
                  <span className="num">{duration((c.endTime - c.startTime) / (c.speed && c.speed > 0 ? c.speed : 1))}</span>
                  {r?.status === "done" && r.outputs?.[0] && (
                    <button type="button" className="icon-btn" title="Show the file" onClick={async (e) => { e.stopPropagation(); (await backend()).reveal(r.outputs![0]); }}>
                      <FolderOpen size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    title="Preview in WolfcamQL"
                    disabled={rendering}
                    onClick={(e) => {
                      e.stopPropagation();
                      void st.play(c.demo, { startTime: c.startTime, pov: c.pov });
                    }}
                  >
                    <Play size={14} />
                  </button>
                  <button type="button" className="icon-btn" title="Remove" disabled={rendering} onClick={(e) => { e.stopPropagation(); st.removeClips([c.id]); }}>
                    <X size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <aside className="detail">
        <div className="detail-body">
          <h2>Render</h2>
          <Field label="Capture preset" hint={capture ? `${capture.width}×${capture.height} at ${fps} fps, ${capture.format.startsWith("avi") ? `${capture.codec} AVI` : `${capture.format.toUpperCase()} images`}` : ""}>
            <div className="row">
              <select value={capture?.id} onChange={(e) => st.updateSettings({ capturePreset: e.target.value })}>
                {[720, 1080, 1440, 2160].map((h) => (
                  <optgroup key={h} label={h === 2160 ? "2160p (4K)" : `${h}p`}>
                    {capturePresets.filter((p) => p.builtin && p.height === h).map((p) => <option key={p.id} value={p.id}>{p.customFps ? `${h}p, custom frame rate` : p.name}</option>)}
                  </optgroup>
                ))}
                {capturePresets.some((p) => !p.builtin) && (
                  <optgroup label="Your presets">
                    {capturePresets.filter((p) => !p.builtin).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </optgroup>
                )}
              </select>
              <Button onClick={() => setEditPreset(true)} title={capture?.builtin ? "Built-in presets can be duplicated and then changed" : "Change this preset"}>
                {capture?.builtin ? "Details" : "Edit"}
              </Button>
            </div>
          </Field>
          {capture?.customFps && (
            <Field label="Frame rate" hint="Frames per second of the video.">
              <input type="number" min={1} max={1000} value={settings.customFps} onChange={(e) => st.updateSettings({ customFps: Math.max(1, Math.min(1000, Math.round(Number(e.target.value) || 1))) })} />
            </Field>
          )}

          <h4>Motion blur</h4>
          <div className="suggestions">
            <span className="field-label">Suggestions for {fps} fps <small className="muted">blur frames / overlap</small></span>
            <div className="chips" role="group" aria-label="Motion blur suggestions">
              <button type="button" className={"chip" + (!blurOn ? " is-active" : "")} onClick={() => setFx({ blurFrames: 0, blurOverlap: 0 })} title="No motion blur: every frame is one sharp render.">Off</button>
              {BLUR_SUGGESTIONS.map((sg) => {
                const v = suggestedBlur(sg, fps);
                const on = blurOn && fx.blurFrames === v.blurFrames && fx.blurOverlap === v.blurOverlap && fx.blurType === v.blurType;
                return (
                  <button key={sg.id} type="button" className={"chip" + (on ? " is-active" : "")} onClick={() => setFx(v)} title={`${sg.note} ${v.blurFrames} frames, overlap ${v.blurOverlap}, ${v.blurType}.`}>
                    {sg.label} <small>{v.blurFrames}/{v.blurOverlap}</small>
                  </button>
                );
              })}
            </div>
            <p className="muted small">{blurNote}</p>
          </div>
          <Field label="Blur frames" hint={blurOn ? `${fx.blurFrames} sub-frames blended into each frame: WolfcamQL renders ${(fps * fx.blurFrames).toLocaleString()} frames per second of video, so rendering takes about ${fx.blurFrames}× as long.` : "Off. 2 or more blends that many sub-frames into each frame of video."}>
            <Slider label="Blur frames" value={fx.blurFrames} min={0} max={BLUR_MAX} onChange={(v) => setFx({ blurFrames: v })} />
          </Field>
          <p className="slider-tip">
            Suggested at {fps} fps: {framesFor("subtle")} light, {framesFor("smooth")} smooth, {framesFor("cinematic")} strong. Aim for 600–1000 sub-frames per second; fewer shows fast movement as separate copies.
          </p>
          <Field label="Blur overlap" hint={blurOn ? "Sub-frames of the neighbouring frames blended in as well, for a longer, smoother smear. Costs no extra rendering." : "Used with motion blur."}>
            <Slider label="Blur overlap" value={fx.blurOverlap} min={0} max={BLUR_MAX} disabled={!blurOn} onChange={(v) => setFx({ blurOverlap: v })} />
          </Field>
          <p className="slider-tip">
            {blurOn
              ? <>Suggested: 0 for a crisp, camera-like look; {Math.round(fx.blurFrames / 2)} (half the blur frames) for a smoother one with gaussian; {fx.blurFrames} (equal to the blur frames) for long trails in slow motion.</>
              : "Suggested: 0, or about half the blur frames for a smoother look."}
          </p>
          <div className={"field" + (blurOn ? "" : " is-disabled")}>
            <span className="field-label">Blur type</span>
            <div className="radio-row" role="radiogroup" aria-label="Blur type">
              {BLUR_TYPES.map(([v, l, t]) => (
                <label key={v} className="radio" title={t}>
                  <input type="radio" name="blur-type" checked={fx.blurType === v} disabled={!blurOn} onChange={() => setFx({ blurType: v })} /> {l}
                </label>
              ))}
            </div>
            <span className="field-hint">{BLUR_TYPES.find(([v]) => v === fx.blurType)?.[2]}</span>
          </div>

          <h4>Depth of field</h4>
          <Toggle checked={fx.depth} onChange={(v) => setFx({ depth: v })} label="Also record a depth video" />
          <p className="muted small">
            A second, greyscale video for depth of field in an editor: black at the focal point minus the range and nearer, mid grey at the focal point, white at the focal point plus the range and beyond. Distances are in game units; a player is 56 tall.
          </p>
          <div className={"suggestions" + (fx.depth ? "" : " is-disabled")}>
            <div className="chips" role="group" aria-label="Depth of field suggestions">
              {DEPTH_SUGGESTIONS.map((d) => (
                <button key={d.id} type="button" disabled={!fx.depth} className={"chip" + (fx.depth && fx.depthFocus === d.focus && fx.depthRange === d.range ? " is-active" : "")} onClick={() => setFx({ depthFocus: d.focus, depthRange: d.range })} title={d.note}>
                  {d.label} <small>{d.focus}/{d.range}</small>
                </button>
              ))}
            </div>
            {depthNote && <p className="muted small">{depthNote}</p>}
          </div>
          <Field label="Focal point" hint="Distance that is in focus. Suggested: 250 close up, 600 for a room, 1200 for open areas.">
            <Slider label="Focal point" value={fx.depthFocus} min={0} max={DEPTH_MAX} step={50} disabled={!fx.depth} onChange={(v) => setFx({ depthFocus: v })} />
          </Field>
          <Field label="Range" hint="How quickly things leave focus either side. Suggested: about the focal point, or less for a shallower look.">
            <Slider label="Range" value={fx.depthRange} min={50} max={DEPTH_MAX} step={50} disabled={!fx.depth} onChange={(v) => setFx({ depthRange: v })} />
          </Field>

          <h4>Output</h4>
          <Field label="Config profile" hint="HUD, models and graphics settings used while recording.">
            <select value={settings.activeProfile} onChange={(e) => st.updateSettings({ activeProfile: e.target.value })}>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field
            label="Encode with ffmpeg"
            hint={!canEncode ? "Image sequences are left as they are." : encode?.id !== "none" && !ffmpeg ? "ffmpeg was not found; set its location in Settings." : undefined}
          >
            <select value={encode?.id} disabled={!canEncode} onChange={(e) => st.updateSettings({ encodePreset: e.target.value })}>
              {encodePresets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          {canEncode && encode?.id !== "none" && (
            <>
              <EncodeArgs preset={encode} />
              <Field label="Output folder" hint={settings.outputDir ? undefined : "Empty: next to the capture, in WolfcamQL's videos folder."}>
                <div className="row">
                  <input value={settings.outputDir} onChange={(e) => st.updateSettings({ outputDir: e.target.value })} placeholder="WolfcamQL videos folder" spellCheck={false} />
                  <Button onClick={async () => { const d = await (await backend()).pickFolder("Output folder"); if (d) st.updateSettings({ outputDir: d }); }}>Browse</Button>
                </div>
              </Field>
              <Toggle
                checked={settings.encodeLive}
                onChange={(v) => st.updateSettings({ encodeLive: v })}
                label="Encode while recording (no AVI on disk)"
              />
              <p className="muted small">
                {settings.encodeLive
                  ? "WolfcamQL streams each clip straight into ffmpeg. Needs far less disk space; recording may be slower with heavy encode settings."
                  : "WolfcamQL first writes an AVI, which ffmpeg then encodes."}
              </p>
              {!settings.encodeLive && (
                <Toggle checked={settings.deleteSource} onChange={(v) => st.updateSettings({ deleteSource: v })} label="Delete the AVI after a successful encode" />
              )}
            </>
          )}
          <Field label="Lead-in before recording" hint="Seconds played before each clip starts recording, so effects and positions have settled.">
            <input type="number" min={0} max={30} step={0.5} value={settings.capturePreRoll} onChange={(e) => st.updateSettings({ capturePreRoll: Math.max(0, Number(e.target.value) || 0) })} />
          </Field>

          {capture && (
            <dl className="disk-info">
              <dt>Video</dt>
              <dd>{capture.width}×{capture.height} at {fps} fps{blurOn ? `, ${fx.blurFrames}-frame ${fx.blurType} blur` : ""}{fx.depth ? ", plus depth video" : ""}</dd>
              <dt>Quality</dt>
              <dd>{canEncode && encode?.id !== "none" ? encode?.name : `${capture.format.startsWith("avi") ? capture.codec + " AVI" : capture.format.toUpperCase() + " sequence"} (not encoded)`}</dd>
              <dt>Capture size</dt>
              <dd>{liveEncoding ? "encoded while recording; no AVI is kept" : `about ${fileSize(perMinute)} per minute, before encoding`}</dd>
              <dt>Disk space left</dt>
              <dd className={tooLittle ? "is-low" : ""}>{videos?.free != null ? fileSize(videos.free) : "unknown"}</dd>
            </dl>
          )}
          {capture && targets.length > 0 && (
            <p className={"notice" + (tooLittle ? " notice-bad" : "")}>
              {targets.length} clip{targets.length === 1 ? "" : "s"}, {duration(totalMs)} of video
              {liveEncoding
                ? ", encoded while recording."
                : <>: WolfcamQL's own output needs roughly {fileSize(needed)}{tooLittle ? ", which is more than the free space on that disk." : "."}</>}
            </p>
          )}
          <div className="actions">
            {rendering ? (
              <Button variant="danger" onClick={() => void st.cancelRender()}>Cancel render</Button>
            ) : (
              <Button variant="primary" disabled={!targets.length} onClick={() => void st.startRender(targets.map((c) => c.id))}>
                <Clapperboard size={14} /> Render {picked.length ? `${picked.length} selected` : "all"}
              </Button>
            )}
          </div>
          <p className="muted small">WolfcamQL opens once per clip, records it and closes again. Leave its window alone while it works.</p>
        </div>
      </aside>

      {editing && <ClipEditor clip={editing} onClose={() => setEditing(null)} />}
      {editPreset && capture && (
        <Modal
          title="Capture preset"
          wide
          onClose={() => setEditPreset(false)}
          footer={
            <>
              <Button
                onClick={() => {
                  const { builtin: _builtin, ...rest } = capture;
                  const copy: CapturePreset = { ...rest, id: uid(), name: `${capture.name} copy`, fps: presetFps(capture, settings.customFps), customFps: false };
                  st.savePresets([...capturePresets, copy], encodePresets);
                  st.updateSettings({ capturePreset: copy.id });
                }}
              >
                <Copy size={14} /> Duplicate
              </Button>
              <Button
                disabled={!!capture.builtin}
                onClick={() => {
                  const rest = capturePresets.filter((p) => p.id !== capture.id);
                  st.savePresets(rest, encodePresets);
                  st.updateSettings({ capturePreset: rest[0].id });
                }}
              >
                <Trash2 size={14} /> Delete
              </Button>
              <span className="spacer" />
              <Button variant="primary" onClick={() => setEditPreset(false)}>Done</Button>
            </>
          }
        >
          {capture.builtin && (
            <p className="notice">Built-in presets cannot be changed. <b>Duplicate</b> this one to make your own: another size, frame rate, codec or image sequence.</p>
          )}
          <fieldset className="form-grid plain-fieldset" disabled={!!capture.builtin}>
            <Field label="Name" wide>
              <input value={capture.name} onChange={(e) => patchPreset({ name: e.target.value })} />
            </Field>
            <Field label="Resolution">
              <select
                value={RESOLUTIONS.find((r) => r[1] === capture.width && r[2] === capture.height)?.[0] ?? "custom"}
                onChange={(e) => {
                  const r = RESOLUTIONS.find((x) => x[0] === e.target.value);
                  if (r) patchPreset({ width: r[1], height: r[2] });
                }}
              >
                {RESOLUTIONS.map((r) => <option key={r[0]} value={r[0]}>{r[0]} ({r[1]}×{r[2]})</option>)}
                <option value="custom">Custom</option>
              </select>
            </Field>
            <Field label="Width × height">
              <div className="row">
                <input type="number" min={320} step={2} value={capture.width} onChange={(e) => patchPreset({ width: Number(e.target.value) || capture.width })} />
                <input type="number" min={200} step={2} value={capture.height} onChange={(e) => patchPreset({ height: Number(e.target.value) || capture.height })} />
              </div>
            </Field>
            <Field label="Frame rate" hint={capture.customFps ? "Set next to the preset in the render panel." : undefined}>
              <input type="number" min={1} max={1000} value={capture.customFps ? settings.customFps : capture.fps} disabled={capture.customFps} onChange={(e) => patchPreset({ fps: Math.max(1, Math.min(1000, Math.round(Number(e.target.value) || 1))) })} />
            </Field>
            <Field label="Output">
              <select value={capture.format} onChange={(e) => patchPreset({ format: e.target.value as CapturePreset["format"] })}>
                {FORMATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="AVI codec" hint="HuffYUV is lossless; MJPEG is small and lossy.">
              <select value={capture.codec} disabled={!capture.format.startsWith("avi")} onChange={(e) => patchPreset({ codec: e.target.value as CapturePreset["codec"] })}>
                <option value="huffyuv">HuffYUV (lossless)</option>
                <option value="mjpeg">MJPEG</option>
                <option value="uncompressed">Uncompressed</option>
              </select>
            </Field>
            <Field label="Extra cvars" hint="One 'name value' per line, applied before the demo loads. Example: r_useFbo 1" wide>
              <textarea rows={3} value={capture.extra} onChange={(e) => patchPreset({ extra: e.target.value })} spellCheck={false} />
            </Field>
          </fieldset>
          <p className="muted small">Motion blur and depth of field are set in the render panel and apply to every preset.</p>
        </Modal>
      )}
    </div>
  );
}

function EncodeArgs({ preset }: { preset: EncodePreset }) {
  const { capturePresets, encodePresets, savePresets, updateSettings } = useStore.getState();
  if (preset.builtin) {
    return (
      <p className="muted small code-line">
        {preset.args}{" "}
        <button
          type="button"
          className="link"
          onClick={() => {
            const copy: EncodePreset = { ...preset, id: uid(), name: `${preset.name} (custom)`, builtin: false };
            savePresets(capturePresets, [...encodePresets, copy]);
            updateSettings({ encodePreset: copy.id });
          }}
        >
          customise
        </button>
      </p>
    );
  }
  const patch = (p: Partial<EncodePreset>) => savePresets(capturePresets, encodePresets.map((x) => (x.id === preset.id ? { ...x, ...p } : x)));
  return (
    <div className="form-grid">
      <Field label="Preset name"><input value={preset.name} onChange={(e) => patch({ name: e.target.value })} /></Field>
      <Field label="File extension"><input value={preset.extension} onChange={(e) => patch({ extension: e.target.value.replace(/[^a-z0-9]/gi, "") })} /></Field>
      <Field label="ffmpeg arguments" hint="Placed between the input and the output file." wide>
        <textarea rows={3} value={preset.args} onChange={(e) => patch({ args: e.target.value })} spellCheck={false} />
      </Field>
      <div className="field field-wide">
        <Button
          small
          onClick={() => {
            savePresets(capturePresets, encodePresets.filter((x) => x.id !== preset.id));
            updateSettings({ encodePreset: "h264" });
          }}
        >
          <Trash2 size={13} /> Delete this preset
        </Button>
      </div>
    </div>
  );
}

function gameTime(info: DemoInfo, t: number): string {
  const gs = info.gameStartTime ?? info.firstServerTime;
  return t < gs ? "w" + clock(t - info.firstServerTime, true) : clock(t - gs, true);
}

function ClipEditor({ clip, onClose }: { clip: Clip; onClose: () => void }) {
  const info = useStore((s) => s.demoInfo[clip.demo]);
  const { updateClip, loadDemoInfo } = useStore.getState();
  const [c, setC] = useState(clip);
  useEffect(() => {
    void loadDemoInfo(clip.demo);
  }, [clip.demo, loadDemoInfo]);
  const save = () => {
    updateClip(clip.id, {
      name: c.name, startTime: c.startTime, endTime: Math.max(c.endTime, c.startTime + 500), pov: c.pov, povName: c.povName,
      speed: c.speed && c.speed !== 1 ? c.speed : undefined, commands: c.commands?.trim() ? c.commands : undefined,
    });
    onClose();
  };
  const nudge = (key: "startTime" | "endTime", sec: number) => setC({ ...c, [key]: c[key] + sec * 1000 });
  return (
    <Modal title="Edit clip" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
      <div className="form-grid">
        <Field label="File name" wide><input autoFocus value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
        {(["startTime", "endTime"] as const).map((key) => (
          <Field key={key} label={key === "startTime" ? "Start" : "End"} hint={info ? `${gameTime(info, c[key])} on the game clock (server time in ms)` : "Demo server time in ms"}>
            <div className="row">
              <Button small onClick={() => nudge(key, -1)}>−1 s</Button>
              <input type="number" step={100} value={Math.round(c[key])} onChange={(e) => setC({ ...c, [key]: Number(e.target.value) || c[key] })} />
              <Button small onClick={() => nudge(key, 1)}><Plus size={11} />1 s</Button>
            </div>
          </Field>
        ))}
        <Field label="Point of view" wide hint={`Length ${duration(Math.max(0, c.endTime - c.startTime))} of demo${c.speed && c.speed !== 1 ? `, ${duration((c.endTime - c.startTime) / c.speed)} of video` : ""}`}>
          <select
            value={c.pov ?? -1}
            onChange={(e) => {
              const n = Number(e.target.value);
              setC({ ...c, pov: n < 0 ? null : n, povName: n < 0 ? "" : (info?.players.find((p) => p.clientNum === n)?.name ?? c.povName) });
            }}
          >
            <option value={-1}>As recorded</option>
            {info ? info.players.filter((p) => p.team !== 3).map((p) => <option key={`${p.clientNum}-${p.name}`} value={p.clientNum}>{p.name}</option>) : c.pov != null && <option value={c.pov}>{c.povName}</option>}
          </select>
        </Field>
        <Field label="Speed" hint="Below 1 records the clip in slow motion; the video gets longer, the frame rate stays the same.">
          <select value={c.speed ?? 1} onChange={(e) => setC({ ...c, speed: Number(e.target.value) })}>
            {[1, 0.75, 0.5, 0.25, 0.1, 1.5, 2].map((v) => <option key={v} value={v}>{v === 1 ? "Real time" : v < 1 ? `${v}× slow motion` : `${v}× fast`}</option>)}
          </select>
        </Field>
        <Field label="Extra commands for this clip" hint="Run after the demo loads, after the config profile. Example: cg_fov 110, or at <server time> cvarinterp cg_fov 90 120 2" wide>
          <textarea rows={3} value={c.commands ?? ""} onChange={(e) => setC({ ...c, commands: e.target.value })} spellCheck={false} placeholder="cg_thirdPerson 1" />
        </Field>
      </div>
    </Modal>
  );
}
