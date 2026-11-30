// Colour themes. Each sets the base colours of the UI; everything else
// (hover, soft tints, control greys) is derived from them in styles.css. The
// palettes follow the published colours of each scheme; where a scheme's
// comment grey is too faint for small text, `muted` is a lighter step of it.

export interface ThemeColors {
  /** Main content background. */
  bg: string;
  /** Sidebar, filters and cards. */
  panel: string;
  /** Inputs, buttons, menus. */
  raised: string;
  hover: string;
  line: string;
  lineSoft: string;
  text: string;
  muted: string;
  accent: string;
  /** Text on the accent colour. */
  accentInk: string;
  ok: string;
  bad: string;
  info: string;
  teamRed: string;
  teamBlue: string;
}

export interface Theme {
  id: string;
  name: string;
  light?: boolean;
  colors: ThemeColors;
}

export const THEMES: Theme[] = [
  {
    id: "default", name: "Default",
    colors: {
      bg: "#101216", panel: "#171a20", raised: "#1f232b", hover: "#272c36", line: "#2b313c", lineSoft: "#222730",
      text: "#e4e7ec", muted: "#8d95a3", accent: "#f2a33a", accentInk: "#1a1305", ok: "#4ec98a", bad: "#f0665c", info: "#5aa9f0",
      teamRed: "#e5584f", teamBlue: "#4f8fe5",
    },
  },
  {
    id: "monokai", name: "Monokai",
    colors: {
      bg: "#272822", panel: "#1e1f1c", raised: "#3e3d32", hover: "#49483e", line: "#49483e", lineSoft: "#34352d",
      text: "#f8f8f2", muted: "#a6a28c", accent: "#fd971f", accentInk: "#272822", ok: "#a6e22e", bad: "#f92672", info: "#66d9ef",
      teamRed: "#f92672", teamBlue: "#66d9ef",
    },
  },
  {
    id: "dracula", name: "Dracula",
    colors: {
      bg: "#282a36", panel: "#21222c", raised: "#343746", hover: "#44475a", line: "#44475a", lineSoft: "#343746",
      text: "#f8f8f2", muted: "#9ea8c7", accent: "#bd93f9", accentInk: "#21222c", ok: "#50fa7b", bad: "#ff5555", info: "#8be9fd",
      teamRed: "#ff5555", teamBlue: "#8be9fd",
    },
  },
  {
    id: "gruvbox-dark", name: "Gruvbox Dark",
    colors: {
      bg: "#282828", panel: "#1d2021", raised: "#3c3836", hover: "#504945", line: "#504945", lineSoft: "#32302f",
      text: "#ebdbb2", muted: "#a89984", accent: "#fabd2f", accentInk: "#282828", ok: "#b8bb26", bad: "#fb4934", info: "#83a598",
      teamRed: "#fb4934", teamBlue: "#83a598",
    },
  },
  {
    id: "gruvbox-light", name: "Gruvbox Light", light: true,
    colors: {
      bg: "#fbf1c7", panel: "#f2e5bc", raised: "#ebdbb2", hover: "#e2cfa0", line: "#d5c4a1", lineSoft: "#e5d6ae",
      text: "#3c3836", muted: "#7c6f64", accent: "#af3a03", accentInk: "#fbf1c7", ok: "#79740e", bad: "#9d0006", info: "#076678",
      teamRed: "#cc241d", teamBlue: "#458588",
    },
  },
  {
    id: "nord", name: "Nord",
    colors: {
      bg: "#2e3440", panel: "#292e39", raised: "#3b4252", hover: "#434c5e", line: "#434c5e", lineSoft: "#3b4252",
      text: "#eceff4", muted: "#a3adbf", accent: "#88c0d0", accentInk: "#2e3440", ok: "#a3be8c", bad: "#bf616a", info: "#81a1c1",
      teamRed: "#bf616a", teamBlue: "#5e81ac",
    },
  },
  {
    id: "one-dark", name: "One Dark",
    colors: {
      bg: "#282c34", panel: "#21252b", raised: "#2c313a", hover: "#3a3f4b", line: "#3e4451", lineSoft: "#2c313a",
      text: "#d7dae0", muted: "#8b929e", accent: "#61afef", accentInk: "#1e2127", ok: "#98c379", bad: "#e06c75", info: "#56b6c2",
      teamRed: "#e06c75", teamBlue: "#61afef",
    },
  },
  {
    id: "tokyo-night", name: "Tokyo Night",
    colors: {
      bg: "#1a1b26", panel: "#16161e", raised: "#24283b", hover: "#292e42", line: "#2f334d", lineSoft: "#232433",
      text: "#c0caf5", muted: "#8089b3", accent: "#7aa2f7", accentInk: "#16161e", ok: "#9ece6a", bad: "#f7768e", info: "#7dcfff",
      teamRed: "#f7768e", teamBlue: "#7aa2f7",
    },
  },
  {
    id: "catppuccin", name: "Catppuccin Mocha",
    colors: {
      bg: "#1e1e2e", panel: "#181825", raised: "#313244", hover: "#45475a", line: "#45475a", lineSoft: "#2a2b3c",
      text: "#cdd6f4", muted: "#a6adc8", accent: "#cba6f7", accentInk: "#1e1e2e", ok: "#a6e3a1", bad: "#f38ba8", info: "#89b4fa",
      teamRed: "#f38ba8", teamBlue: "#89b4fa",
    },
  },
  {
    id: "solarized-dark", name: "Solarized Dark",
    colors: {
      bg: "#002b36", panel: "#00212b", raised: "#073642", hover: "#0d4352", line: "#0f4654", lineSoft: "#06323d",
      text: "#c5d0d0", muted: "#839496", accent: "#b58900", accentInk: "#002b36", ok: "#859900", bad: "#dc322f", info: "#268bd2",
      teamRed: "#dc322f", teamBlue: "#268bd2",
    },
  },
  {
    id: "solarized-light", name: "Solarized Light", light: true,
    colors: {
      bg: "#fdf6e3", panel: "#eee8d5", raised: "#f6efdc", hover: "#e6dfca", line: "#d9d2bd", lineSoft: "#e9e2cd",
      text: "#3d5158", muted: "#748387", accent: "#cb4b16", accentInk: "#fdf6e3", ok: "#859900", bad: "#dc322f", info: "#268bd2",
      teamRed: "#dc322f", teamBlue: "#268bd2",
    },
  },
];

const VARS: Record<keyof ThemeColors, string> = {
  bg: "--bg", panel: "--panel", raised: "--raised", hover: "--hover", line: "--line", lineSoft: "--line-soft",
  text: "--text", muted: "--muted", accent: "--accent", accentInk: "--accent-ink", ok: "--ok", bad: "--bad", info: "--info",
  teamRed: "--team-red", teamBlue: "--team-blue",
};

export function themeById(id: string | undefined): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

const CACHE_KEY = "wolfcam-wrapper-theme";

/** Sets a theme's colours on the page, and remembers it so the next start shows it straight away. */
export function applyTheme(id: string | undefined) {
  const theme = themeById(id);
  const root = document.documentElement;
  for (const [key, cssVar] of Object.entries(VARS) as [keyof ThemeColors, string][]) {
    root.style.setProperty(cssVar, theme.colors[key]);
  }
  root.style.colorScheme = theme.light ? "light" : "dark";
  root.dataset.theme = theme.id;
  try {
    localStorage.setItem(CACHE_KEY, theme.id);
  } catch {
    /* storage unavailable: the theme is applied once settings have loaded */
  }
}

/** Applies the theme used last time, before settings have loaded, so the window does not flash. */
export function applyCachedTheme() {
  try {
    const id = localStorage.getItem(CACHE_KEY);
    if (id) applyTheme(id);
  } catch {
    /* storage unavailable */
  }
}
