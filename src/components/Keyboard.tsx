import { useEffect, useRef, useState } from "react";
import { findAction, KEY_GROUPS, KEYBOARD, MOUSE, prettyKey, shortLabel, type BindMap, type BoardKey } from "../lib/keys";

/** Colour family of a bind: its action group, or "custom" for any other command. */
export function bindGroup(command: string | undefined): string | null {
  if (!command) return null;
  return findAction(command)?.group.id ?? "custom";
}

/** Short text for a bound key: the action's name, or the command itself. */
function bindLabel(command: string): string {
  return findAction(command)?.action.label ?? command;
}

const KEYBOARD_W = 22.5;
const KEYBOARD_H = 6.25;
const MOUSE_W = 4.5;
const MOUSE_H = 4.25;
const NO_NUMPAD_W = 18.25;

export const GROUP_LEGEND: [string, string][] = [...KEY_GROUPS.map((g) => [g.id, g.title] as [string, string]), ["custom", "Other commands"]];

function Board(props: {
  keys: BoardKey[];
  width: number;
  height: number;
  unit: number;
  binds: BindMap;
  label: string;
  selected: string | null;
  isDimmed: (key: string, command: string | undefined) => boolean;
  onPick: (key: string) => void;
}) {
  const { unit } = props;
  return (
    <div className="board" role="group" aria-label={props.label} style={{ width: props.width * unit, height: props.height * unit }}>
      {props.keys.map((k, i) => {
        const command = props.binds[k.key];
        const group = bindGroup(command);
        const cap = k.cap ?? prettyKey(k.key);
        const title = command ? `${prettyKey(k.key)}: ${bindLabel(command)}${findAction(command) ? ` (${command})` : ""}` : `${prettyKey(k.key)}: not bound`;
        return (
          <button
            key={`${k.key}-${i}`}
            type="button"
            className={
              "board-key" +
              (group ? ` is-bound kg-${group}` : "") +
              (props.selected === k.key ? " is-selected" : "") +
              (props.isDimmed(k.key, command) ? " is-dimmed" : "")
            }
            style={{ left: k.x * unit, top: k.y * unit, width: (k.w ?? 1) * unit - 4, height: (k.h ?? 1) * unit - 4 }}
            title={title}
            aria-label={title}
            onClick={() => props.onPick(k.key)}
          >
            <span className="board-cap">{cap}</span>
            {command && <span className={"board-bind" + (findAction(command) ? "" : " is-raw")}>{shortLabel(command)}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The keyboard and mouse with what each key does. Keys are sized to fit the
 * width available; the mouse sits under the keyboard with the colour key.
 */
export function Keyboard(props: { binds: BindMap; query: string; selected: string | null; onPick: (key: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1100);
  const [focusGroup, setFocusGroup] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Without the number pad the keyboard is 18.25 keys wide; it is left out when
  // the full keyboard's keys would be too small for their labels.
  const full = width / KEYBOARD_W >= 44;
  const keyboardW = full ? KEYBOARD_W : NO_NUMPAD_W;
  const unit = Math.floor(Math.max(40, Math.min(60, width / keyboardW)));
  const keys = full ? KEYBOARD : KEYBOARD.filter((k) => k.x < NO_NUMPAD_W);

  const q = props.query.trim().toLowerCase();
  const isDimmed = (key: string, command: string | undefined) => {
    if (focusGroup) return bindGroup(command) !== focusGroup;
    if (!q) return false;
    if (prettyKey(key).toLowerCase() === q || key.toLowerCase() === q) return false;
    if (!command) return true;
    return !(command.toLowerCase().includes(q) || bindLabel(command).toLowerCase().includes(q) || shortLabel(command).toLowerCase().includes(q));
  };

  const used = new Set(Object.values(props.binds).map((c) => bindGroup(c)));
  const board = { unit, binds: props.binds, selected: props.selected, isDimmed, onPick: props.onPick };

  return (
    <div className="keyboard" ref={ref} style={{ ["--bind-size" as string]: `${Math.max(9, Math.min(11.5, unit / 5.2)).toFixed(1)}px`, ["--bind-lines" as string]: unit >= 48 ? 2 : 1 }}>
      <div className="keyboard-scroll">
        <Board keys={keys} width={keyboardW} height={KEYBOARD_H} label="Keyboard" {...board} />
      </div>
      <div className="keyboard-under" style={{ gap: unit * 0.75 }}>
        <Board keys={MOUSE} width={MOUSE_W} height={MOUSE_H} label="Mouse" {...board} />
        <div className="keyboard-legend" onMouseLeave={() => setFocusGroup(null)}>
          <p className="muted small">
            Click a key or mouse button to choose what it does. Point at a colour to pick out its keys.
            {!full && " The number pad shows when the window is wider; its keys are also in the list view."}
          </p>
          {GROUP_LEGEND.filter(([id]) => used.has(id)).map(([id, title]) => (
            <span key={id} className={`legend-item kg-${id}`} onMouseEnter={() => setFocusGroup(id)} onFocus={() => setFocusGroup(id)} onBlur={() => setFocusGroup(null)} tabIndex={0}>
              <i /> {title}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
