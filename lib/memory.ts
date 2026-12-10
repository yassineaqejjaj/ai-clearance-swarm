/**
 * Client-side organisation memory ("l'équipe se souvient").
 *
 * What the swarm learns on a project (memory.learned) is stored in the browser, keyed by organisation,
 * and sent back with the next run of the same organisation (RunRequest.memory). Nothing leaves the
 * browser except through that request. SSR-safe: every access to localStorage is guarded.
 */

import { useSyncExternalStore } from "react";
import { isAgentId } from "./agents";
import type { MemoryItem } from "./protocol";

export const MEMORY_STORAGE_KEY = "clearance.memory.v1";
/** Maximum number of facts kept per organisation (the API also caps what it accepts at 40). */
export const MEMORY_CAP = 40;

interface StoredOrganisation {
  items: MemoryItem[];
  updatedAt: number;
}

interface StoredMemory {
  version: 1;
  organisations: Record<string, StoredOrganisation>;
}

const EMPTY: readonly MemoryItem[] = Object.freeze([]);
const listeners = new Set<() => void>();

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    // Disabled storage (privacy mode, sandboxed iframe): behave as an empty, non-persistent memory.
    return null;
  }
}

function isMemoryItem(value: unknown): value is MemoryItem {
  if (!value || typeof value !== "object") return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.key === "string" &&
    m.key.length > 0 &&
    typeof m.fact === "string" &&
    m.fact.length > 0 &&
    typeof m.source === "string" &&
    isAgentId(m.agent)
  );
}

function emptyStore(): StoredMemory {
  return { version: 1, organisations: {} };
}

function parse(raw: string | null): StoredMemory {
  if (!raw) return emptyStore();
  try {
    const data = JSON.parse(raw) as Partial<StoredMemory>;
    if (!data || data.version !== 1 || typeof data.organisations !== "object" || !data.organisations) {
      return emptyStore();
    }
    const organisations: Record<string, StoredOrganisation> = {};
    for (const [org, value] of Object.entries(data.organisations)) {
      const items = Array.isArray(value?.items) ? value.items.filter(isMemoryItem).slice(-MEMORY_CAP) : [];
      organisations[org] = { items, updatedAt: typeof value?.updatedAt === "number" ? value.updatedAt : 0 };
    }
    return { version: 1, organisations };
  } catch {
    return emptyStore();
  }
}

// Snapshot cache: useSyncExternalStore needs referentially stable results between changes.
let cachedRaw: string | null | undefined;
let cachedStore: StoredMemory = emptyStore();
const cachedLists = new Map<string, readonly MemoryItem[]>();

function readStore(): StoredMemory {
  const raw = storage()?.getItem(MEMORY_STORAGE_KEY) ?? null;
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedStore = parse(raw);
    cachedLists.clear();
  }
  return cachedStore;
}

function writeStore(store: StoredMemory): void {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(MEMORY_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Quota exceeded or storage disabled: memory simply does not persist.
  }
  notify();
}

function notify(): void {
  for (const listener of listeners) listener();
}

/** Facts remembered for an organisation, oldest first. */
export function getMemory(organisation: string): readonly MemoryItem[] {
  const store = readStore();
  const cached = cachedLists.get(organisation);
  if (cached) return cached;
  const list = Object.freeze([...(store.organisations[organisation]?.items ?? [])]);
  cachedLists.set(organisation, list.length ? list : EMPTY);
  return cachedLists.get(organisation) ?? EMPTY;
}

/**
 * Merges new facts into an organisation's memory. A fact with an existing key replaces the old one
 * (and moves to the most recent position). Keeps the MEMORY_CAP most recent facts.
 * Returns the number of facts that were genuinely new (unknown keys).
 */
export function rememberFacts(organisation: string, items: readonly MemoryItem[]): number {
  const valid = items.filter(isMemoryItem);
  if (!organisation || valid.length === 0) return 0;
  const store = readStore();
  const current = store.organisations[organisation]?.items ?? [];
  const known = new Set(current.map((m) => m.key));
  const incomingKeys = new Set(valid.map((m) => m.key));
  const merged = [...current.filter((m) => !incomingKeys.has(m.key)), ...dedupeByKey(valid)].slice(-MEMORY_CAP);
  const next: StoredMemory = {
    version: 1,
    organisations: { ...store.organisations, [organisation]: { items: merged, updatedAt: Date.now() } },
  };
  writeStore(next);
  return valid.filter((m) => !known.has(m.key)).length;
}

function dedupeByKey(items: MemoryItem[]): MemoryItem[] {
  const byKey = new Map<string, MemoryItem>();
  for (const item of items) {
    byKey.delete(item.key);
    byKey.set(item.key, item);
  }
  return [...byKey.values()];
}

/** Forgets one organisation, or everything when called without argument. */
export function clearMemory(organisation?: string): void {
  if (organisation === undefined) {
    writeStore(emptyStore());
    return;
  }
  const store = readStore();
  if (!store.organisations[organisation]) return;
  const organisations = { ...store.organisations };
  delete organisations[organisation];
  writeStore({ version: 1, organisations });
}

export function subscribeMemory(listener: () => void): () => void {
  listeners.add(listener);
  // Other tabs (e.g. the rehearsal window and the projector window) stay in sync.
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === MEMORY_STORAGE_KEY) listener();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

/** React binding: the organisation's facts, re-rendering on every change (SSR: always empty). */
export function useOrganisationMemory(organisation: string): readonly MemoryItem[] {
  return useSyncExternalStore(
    subscribeMemory,
    () => getMemory(organisation),
    () => EMPTY,
  );
}
