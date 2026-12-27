import { createTranslator } from "next-intl";
import ar from "../locales/ar.json";
import he from "../locales/he.json";
import { useMemo } from "react";
import en from "../locales/en.json";
import pt from "../locales/pt.json";
import es from "../locales/es.json";
import { useSettings } from "@/src/context/SettingsContext";

type Messages = typeof en;
type Namespace = keyof Messages;
type Key<N extends Namespace> = keyof Messages[N] & string;

function mergeWithFallback(
  base: Messages,
  override: Partial<Record<Namespace, Record<string, string>>>,
): Messages {
  const merged = { ...base };
  for (const ns of Object.keys(base) as Namespace[]) {
    if (override[ns]) {
      Object.assign(merged, { [ns]: { ...base[ns], ...override[ns] } });
    }
  }
  return merged;
}

const translations: Record<string, Messages> = {
  en,
  pt,
  es,
  ar: mergeWithFallback(en, ar),
  he: mergeWithFallback(en, he),
};

/** next-intl translation adapter with English fallback and a stable function per locale. */
export function useTranslations<N extends Namespace>(namespace: N) {
  let language = "en";
  try {
    const settings = useSettings();
    if (settings) language = settings.language;
  } catch (err) {
    // Fallback to "en" only when SettingsProvider is absent (e.g. in tests)
    if (
      !(err instanceof Error) ||
      err.message !== "useSettings must be used within SettingsProvider"
    ) {
      throw err;
    }
  }

  return useMemo(() => {
    const messages = (translations[language] || en)[namespace] as Record<string, string>;
    const t = createTranslator({ locale: language, messages });
    return (key: Key<N>, vars?: Record<string, string>): string => t(String(key), vars);
  }, [language, namespace]);
}
