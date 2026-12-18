/**
 * Shared sessionStorage string-or-null cache helpers.
 *
 * Uses `""` to encode a cached `null` result (e.g. "looked up, not found")
 * so it is distinguishable from a cache miss (`undefined`, when
 * `sessionStorage.getItem` returns `null`).
 */
export interface SessionLookupCache {
  read(key: string): string | null | undefined;
  write(key: string, value: string | null): void;
  remove(key: string): void;
}

/** Create a namespaced sessionStorage cache for string-or-null lookup results. */
export function createSessionLookupCache(prefix: string): SessionLookupCache {
  return {
    read(key: string): string | null | undefined {
      if (typeof sessionStorage === "undefined") return undefined;
      try {
        const raw = sessionStorage.getItem(prefix + key);
        if (raw === null) return undefined;
        return raw === "" ? null : raw;
      } catch {
        return undefined;
      }
    },
    write(key: string, value: string | null): void {
      if (typeof sessionStorage === "undefined") return;
      try {
        sessionStorage.setItem(prefix + key, value ?? "");
      } catch {
        // Ignore quota / privacy-mode storage errors.
      }
    },
    remove(key: string): void {
      if (typeof sessionStorage === "undefined") return;
      try {
        sessionStorage.removeItem(prefix + key);
      } catch {
        // Ignore storage errors.
      }
    },
  };
}
