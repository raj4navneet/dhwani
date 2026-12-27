/**
 * Dhwani Theme Engine — Built-in Dark & Light Modes + VS Code–Style Custom Theme Editor
 *
 * Theme JSON Schema (VS Code–inspired):
 * {
 *   "id": "my_custom_theme",
 *   "name": "My Studio Theme",
 *   "type": "dark" | "light",
 *   "colors": {
 *     "bg": "#09090b",
 *     "bgElevated": "#111116",
 *     "surface": "#16161d",
 *     "surface2": "#202029",
 *     "surface3": "#2b2b36",
 *     "text": "#f4f3ef",
 *     "muted": "#9c9aa6",
 *     "accent": "#faf8f4",
 *     "accentInk": "#09090b",
 *     "browseRowA": "#181820",
 *     "browseRowB": "#1e1f28",
 *     "stageBg": "#0d0d12",
 *     "chromaA": "#ff3b5c",
 *     "chromaB": "#00c2ff",
 *     "chromaC": "#8b5cf6"
 *   }
 * }
 */

export const THEME_STORAGE_KEY = "dhwani_ui_theme_v2";
export const CUSTOM_THEMES_STORAGE_KEY = "dhwani_custom_themes_v1";

export const TOKEN_SCHEMA = [
  { key: "bg",          cssVar: "--bg",            label: "App Canvas",         group: "Surfaces" },
  { key: "bgElevated",  cssVar: "--bg-elevated",   label: "Elevated Panel",     group: "Surfaces" },
  { key: "surface",     cssVar: "--surface",       label: "Card Surface",       group: "Surfaces" },
  { key: "surface2",    cssVar: "--surface-2",     label: "Control / Input",    group: "Surfaces" },
  { key: "surface3",    cssVar: "--surface-3",     label: "Hover Surface",      group: "Surfaces" },
  { key: "stageBg",     cssVar: "--stage-bg",      label: "Cascade Stage",      group: "Surfaces" },
  { key: "browseRowA",  cssVar: "--browse-row-a",  label: "Browse Row A",       group: "Browse Grid" },
  { key: "browseRowB",  cssVar: "--browse-row-b",  label: "Browse Row B",       group: "Browse Grid" },
  { key: "text",        cssVar: "--text",          label: "Primary Text",       group: "Typography" },
  { key: "muted",       cssVar: "--muted",         label: "Secondary Text",     group: "Typography" },
  { key: "accent",      cssVar: "--ivory",         label: "Primary Accent",     group: "Accents" },
  { key: "accentInk",   cssVar: "--ivory-ink",     label: "Accent Ink",         group: "Accents" },
  { key: "chromaA",     cssVar: "--chroma-a",      label: "Fluid Prism Red",    group: "Fluid Chromatic" },
  { key: "chromaB",     cssVar: "--chroma-b",      label: "Fluid Prism Cyan",   group: "Fluid Chromatic" },
  { key: "chromaC",     cssVar: "--chroma-c",      label: "Fluid Prism Violet", group: "Fluid Chromatic" }
];

export const BUILTIN_THEMES = [
  {
    id: "ebony",
    name: "Ebony & Ivory",
    type: "dark",
    builtin: true,
    colors: {
      bg: "#0b0c10",
      bgElevated: "#12131a",
      surface: "#171821",
      surface2: "#21232e",
      surface3: "#2c2f3d",
      stageBg: "#0d0e14",
      browseRowA: "#181a24",
      browseRowB: "#222533",
      text: "#ebeae6",
      muted: "#9a9ba8",
      accent: "#f7f5f0",
      accentInk: "#0b0c10",
      chromaA: "#ff3b6b",
      chromaB: "#00c8ff",
      chromaC: "#8b5cf6"
    }
  },
  {
    id: "ivory-light",
    name: "Ivory Studio",
    type: "light",
    builtin: true,
    colors: {
      bg: "#f2f1ec",
      bgElevated: "#faf9f6",
      surface: "#ffffff",
      surface2: "#ebe9e2",
      surface3: "#dfdcd3",
      stageBg: "#f6f5f0",
      browseRowA: "#ffffff",
      browseRowB: "#f1efe8",
      text: "#181920",
      muted: "#5f6270",
      accent: "#161822",
      accentInk: "#faf9f6",
      chromaA: "#ff4f7a",
      chromaB: "#009ee3",
      chromaC: "#7c52f5"
    }
  },
  {
    id: "graphite",
    name: "Graphite Studio",
    type: "dark",
    builtin: true,
    colors: {
      bg: "#16181e",
      bgElevated: "#1d2028",
      surface: "#22252f",
      surface2: "#2b2f3b",
      surface3: "#353a48",
      stageBg: "#171a21",
      browseRowA: "#222630",
      browseRowB: "#2c3140",
      text: "#e6e8ef",
      muted: "#9ca3b5",
      accent: "#f2f4f8",
      accentInk: "#16181e",
      chromaA: "#ff5c8a",
      chromaB: "#38bdf8",
      chromaC: "#a78bfa"
    }
  },
  {
    id: "classic-blue",
    name: "Midnight Blue",
    type: "dark",
    builtin: true,
    colors: {
      bg: "#080d1a",
      bgElevated: "#0e1529",
      surface: "#131c33",
      surface2: "#1c2845",
      surface3: "#263559",
      stageBg: "#0a1020",
      browseRowA: "#141f38",
      browseRowB: "#1e2e52",
      text: "#e9f0ff",
      muted: "#8fa3ca",
      accent: "#f0f6ff",
      accentInk: "#080d1a",
      chromaA: "#ff4d79",
      chromaB: "#00d4ff",
      chromaC: "#6366f1"
    }
  },
  {
    id: "warm-parchment",
    name: "Warm Parchment",
    type: "light",
    builtin: true,
    colors: {
      bg: "#efe8dc",
      bgElevated: "#f8f3ea",
      surface: "#fcf9f2",
      surface2: "#e8dfd0",
      surface3: "#ddd2bf",
      stageBg: "#f4ede0",
      browseRowA: "#fcf9f2",
      browseRowB: "#f1e8d8",
      text: "#231f1a",
      muted: "#6d6357",
      accent: "#29231d",
      accentInk: "#fcf9f2",
      chromaA: "#e85d4a",
      chromaB: "#1e96b8",
      chromaC: "#8a5cf0"
    }
  },
  {
    id: "nordic-daylight",
    name: "Nordic Daylight",
    type: "light",
    builtin: true,
    colors: {
      bg: "#e9eef5",
      bgElevated: "#f4f7fb",
      surface: "#ffffff",
      surface2: "#e1e8f2",
      surface3: "#d2dce9",
      stageBg: "#eef2f8",
      browseRowA: "#ffffff",
      browseRowB: "#eaeff7",
      text: "#141d2b",
      muted: "#58677d",
      accent: "#16243b",
      accentInk: "#f8fafc",
      chromaA: "#f43f5e",
      chromaB: "#0284c7",
      chromaC: "#6366f1"
    }
  }
];

function isValidHex(val) {
  return typeof val === "string" && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

function hexToRgbTuple(hex) {
  const clean = (hex || "#000000").replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return `${r}, ${g}, ${b}`;
}

export function sanitizeThemeObject(raw, fallbackType = "dark") {
  if (!raw || typeof raw !== "object") return null;
  const type = raw.type === "light" ? "light" : (raw.type === "dark" ? "dark" : fallbackType);
  const base = BUILTIN_THEMES.find(t => t.type === type) || BUILTIN_THEMES[0];
  const name = typeof raw.name === "string" && raw.name.trim()
    ? raw.name.trim().slice(0, 48)
    : "Custom Theme";
  const rawId = typeof raw.id === "string" && raw.id.trim()
    ? raw.id.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-")
    : `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || Date.now()}`;
  const id = BUILTIN_THEMES.some(b => b.id === rawId) ? `custom-${rawId}` : rawId;

  const srcColors = (raw.colors && typeof raw.colors === "object") ? raw.colors : {};
  const colors = {};
  for (const tok of TOKEN_SCHEMA) {
    const candidate = srcColors[tok.key];
    colors[tok.key] = isValidHex(candidate) ? candidate.trim().toLowerCase() : base.colors[tok.key];
  }
  return { id, name, type, builtin: false, colors };
}

export function loadCustomThemes() {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.map(t => sanitizeThemeObject(t)).filter(Boolean);
  } catch {
    return [];
  }
}

export function saveCustomThemes(themes) {
  try {
    if (typeof localStorage === "undefined") return;
    const clean = themes.filter(t => t && !t.builtin).map(t => sanitizeThemeObject(t)).filter(Boolean);
    localStorage.setItem(CUSTOM_THEMES_STORAGE_KEY, JSON.stringify(clean));
  } catch {}
}

export function getAllThemes() {
  return [...BUILTIN_THEMES, ...loadCustomThemes()];
}

export function findThemeById(themeId) {
  const all = getAllThemes();
  return all.find(t => t.id === themeId) || BUILTIN_THEMES[0];
}

export function saveCustomTheme(themeObj) {
  const clean = sanitizeThemeObject(themeObj);
  if (!clean) return null;
  const existing = loadCustomThemes().filter(t => t.id !== clean.id);
  existing.push(clean);
  saveCustomThemes(existing);
  return clean;
}

export function deleteCustomTheme(themeId) {
  const existing = loadCustomThemes().filter(t => t.id !== themeId);
  saveCustomThemes(existing);
}

export function exportThemeJson(theme) {
  const payload = {
    $schema: "dhwani-theme-v1",
    name: theme.name,
    type: theme.type,
    colors: { ...theme.colors }
  };
  return JSON.stringify(payload, null, 2);
}

export function parseThemeJson(jsonText) {
  try {
    const parsed = JSON.parse(jsonText);
    const clean = sanitizeThemeObject(parsed);
    if (!clean) return { ok: false, error: "Invalid theme object" };
    return { ok: true, theme: clean };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export function applyThemeToDocument(themeOrId, { persist = true } = {}) {
  const theme = typeof themeOrId === "string" ? findThemeById(themeOrId) : (sanitizeThemeObject(themeOrId) || themeOrId || BUILTIN_THEMES[0]);
  if (typeof document !== "undefined" && document.documentElement) {
    const root = document.documentElement;
    root.dataset.theme = theme.id;
    root.dataset.colorMode = theme.type; // "dark" | "light"
    for (const tok of TOKEN_SCHEMA) {
      const val = theme.colors[tok.key];
      if (val) root.style.setProperty(tok.cssVar, val);
    }
    // Derived translucent & border variables for crisp glass & contrast in both light & dark modes
    const isLight = theme.type === "light";
    root.style.setProperty("--surface-rgb", hexToRgbTuple(theme.colors.surface));
    root.style.setProperty("--bg-rgb", hexToRgbTuple(theme.colors.bg));
    root.style.setProperty("--bg-elevated-rgb", hexToRgbTuple(theme.colors.bgElevated));
    root.style.setProperty("--ivory-soft", isLight ? "#363945" : "#dedcd6");
    root.style.setProperty("--muted-2", isLight ? "#7a7e8f" : "#717282");
    root.style.setProperty("--border", isLight ? "rgba(18, 22, 34, 0.11)" : "rgba(255, 255, 255, 0.09)");
    root.style.setProperty("--border-strong", isLight ? "rgba(18, 22, 34, 0.21)" : "rgba(255, 255, 255, 0.17)");
    root.style.setProperty("--shadow", isLight ? "0 14px 36px rgba(18, 24, 38, 0.08)" : "0 18px 46px rgba(0, 0, 0, 0.45)");
  }
  if (persist) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(THEME_STORAGE_KEY, theme.id);
      }
    } catch {}
  }
  return theme;
}

export function loadSavedThemeId() {
  try {
    if (typeof localStorage === "undefined") return "ebony";
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && getAllThemes().some(t => t.id === saved)) return saved;
  } catch {}
  return "ebony";
}
