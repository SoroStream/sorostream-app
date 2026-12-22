"use client";

import { createContext, useContext, useEffect, useState } from "react";

type Theme = "dark" | "light" | "high-contrast";

interface ThemeContextValue {
  /** The currently applied theme. */
  theme: Theme;
  /** True when the user has not made an explicit choice and we follow the OS. */
  isSystem: boolean;
  /**
   * Cycle to the next theme (sets an explicit user override).
   * Order: light → dark → high-contrast → light.
   */
  toggle: () => void;
  /** Explicitly set a theme (user override, persisted to localStorage). */
  setTheme: (theme: Theme) => void;
  /** Clear the user override and follow the system preference again. */
  useSystemTheme: () => void;
}

/** localStorage key for the user's explicit theme choice (#553). */
export const STORAGE_KEY = "sorostream_theme";
/** Pre-#553 key; read once and migrated to STORAGE_KEY. */
const LEGACY_STORAGE_KEY = "theme";

const ThemeContext = createContext<ThemeContextValue>({
  theme: "dark",
  isSystem: true,
  toggle: () => {},
  setTheme: () => {},
  useSystemTheme: () => {},
});

function isValidTheme(v: string): v is Theme {
  return v === "dark" || v === "light" || v === "high-contrast";
}

/** Read the OS-level colour-scheme preference. */
function getSystemTheme(): Theme {
  if (typeof window === "undefined" || !window.matchMedia) return "dark";
  if (window.matchMedia("(prefers-contrast: more)").matches) return "high-contrast";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle("light", theme === "light");
  root.classList.toggle("dark", theme === "dark" || theme === "high-contrast");
  root.classList.toggle("high-contrast", theme === "high-contrast");
  root.style.colorScheme = theme === "high-contrast" ? "dark" : theme;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("dark");
  // `null` means "follow the system"; a string means an explicit user override.
  const [override, setOverride] = useState<Theme | null>(null);
  const [mounted, setMounted] = useState(false);

  // On mount, restore the user's stored choice or fall back to the OS preference.
  useEffect(() => {
    setMounted(true);
    let stored: Theme | null = null;
    try {
      let raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw === null) {
        const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacy !== null) {
          window.localStorage.removeItem(LEGACY_STORAGE_KEY);
          if (isValidTheme(legacy)) {
            window.localStorage.setItem(STORAGE_KEY, legacy);
            raw = legacy;
          }
        }
      }
      if (raw && isValidTheme(raw)) stored = raw;
    } catch {
      // ignore storage access errors (private browsing, etc.)
    }
    setOverride(stored);
    setThemeState(stored ?? getSystemTheme());
  }, []);

  // Apply the active theme to the document and persist the user's override.
  useEffect(() => {
    if (!mounted) return;
    applyTheme(theme);
    try {
      if (override) {
        window.localStorage.setItem(STORAGE_KEY, override);
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, [theme, override, mounted]);

  // While following the system, react live to OS theme changes.
  useEffect(() => {
    if (!mounted || override || !window.matchMedia) return;
    const mqlDark = window.matchMedia("(prefers-color-scheme: dark)");
    const mqlContrast = window.matchMedia("(prefers-contrast: more)");
    const onChange = () => setThemeState(getSystemTheme());
    mqlDark.addEventListener("change", onChange);
    mqlContrast.addEventListener("change", onChange);
    return () => {
      mqlDark.removeEventListener("change", onChange);
      mqlContrast.removeEventListener("change", onChange);
    };
  }, [override, mounted]);

  // Keep multiple tabs in sync when the stored preference changes elsewhere.
  useEffect(() => {
    if (!mounted) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      const raw = e.newValue;
      const next = raw && isValidTheme(raw) ? raw : null;
      setOverride(next);
      setThemeState(next ?? getSystemTheme());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [mounted]);

  const setTheme = (next: Theme) => {
    setOverride(next);
    setThemeState(next);
  };

  /**
   * Cycle the header control through all themes: light → dark → high-contrast → light.
   * Toggling from `high-contrast` intentionally returns to `light` rather than `dark`.
   */
  const toggle = () => {
    const next: Theme =
      theme === "light" ? "dark" : theme === "dark" ? "high-contrast" : "light";
    setTheme(next);
  };

  const useSystemTheme = () => {
    setOverride(null);
    setThemeState(getSystemTheme());
  };

  return (
    <ThemeContext.Provider value={{ theme, isSystem: override === null, toggle, setTheme, useSystemTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

/**
 * Access the current colour theme.
 *
 * @returns {ThemeContextValue} Active theme, whether it follows the OS, and `toggle`/`setTheme` actions.
 */
export function useTheme() {
  return useContext(ThemeContext);
}
