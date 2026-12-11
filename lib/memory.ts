/**
 * Client-side memory across deals ("l'équipe se souvient"), two scopes (stretch goal S3):
 *  - "organisation": facts about one client, keyed by organisation, reused on its next projects;
 *  - "cabinet": firm-wide lessons, reused across ALL clients.
 *
 * What the swarm learns (memory.learned) is stored in the browser and sent back with the next run
 * (RunRequest.memory, both scopes, `scope` always set). Nothing leaves the browser except through that
 * request. SSR-safe: every access to localStorage is guarded. Storage v1 (organisations only) is read
 * as organisation-scoped memory.
 */

import { useSyncExternalStore } from "react";
import { isAgentId } from "./agents";
import type { MemoryItem, MemoryScope } from "./protocol";

export const MEMORY_STORAGE_KEY = "clearance.memory.v1";
/** Maximum number of facts kept per organisation, and of cabinet lessons. */
export const MEMORY_CAP = 40;
/** The API accepts at most 40 items per run: cabinet lessons get up to 16 slots, the organisation the rest. */
export const RUN_MEMORY_MAX = 40;
const RUN_CABINET_MAX = 16;

interface StoredList {
  items: MemoryItem[];
  updatedAt: number;
}

interface StoredMemory {
  version: 2;
  organisations: Record<string, StoredList>;
  cabinet: StoredList;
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
    m.key.length <= 200 &&
    typeof m.fact === "string" &&
    m.fact.length > 0 &&
    m.fact.length <= 2_000 &&
    typeof m.source === "string" &&
    m.source.length <= 400 &&
    isAgentId(m.agent) &&
    (m.scope === undefined || m.scope === "organisation" || m.scope === "cabinet")
  );
}

function withScope(item: MemoryItem, scope: MemoryScope): MemoryItem {
  return { key: item.key, fact: item.fact, agent: item.agent, source: item.source, scope };
}

function emptyList(): StoredList {
  return { items: [], updatedAt: 0 };
}

function emptyStore(): StoredMemory {
  return { version: 2, organisations: {}, cabinet: emptyList() };
}

function parseList(value: unknown, scope: MemoryScope): StoredList {
  const v = value as Partial<StoredList> | null | undefined;
  const items = Array.isArray(v?.items)
    ? v.items.filter(isMemoryItem).map((m) => withScope(m, scope)).slice(-MEMORY_CAP)
    : [];
  return { items, updatedAt: typeof v?.updatedAt === "number" ? v.updatedAt : 0 };
}

function parse(raw: string | null): StoredMemory {
  if (!raw) return emptyStore();
  try {
    const data = JSON.parse(raw) as { version?: unknown; organisations?: unknown; cabinet?: unknown };
    if (!data || (data.version !== 1 && data.version !== 2) || typeof data.organisations !== "object" || !data.organisations) {
      return emptyStore();
    }
    const organisations: Record<string, StoredList> = {};
    for (const [org, value] of Object.entries(data.organisations as Record<string, unknown>)) {
      organisations[org] = parseList(value, "organisation");
    }
    const cabinet = data.version === 2 ? parseList(data.cabinet, "cabinet") : emptyList();
    return { version: 2, organisations, cabinet };
  } catch {
    return emptyStore();
  }
}

// Snapshot cache: useSyncExternalStore needs referentially stable results between changes.
let cachedRaw: string | null | undefined;
let cachedStore: StoredMemory = emptyStore();
const cachedLists = new Map<string, readonly MemoryItem[]>();
const CABINET_CACHE_KEY = "\u0000cabinet";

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
  if (s) {
    try {
      s.setItem(MEMORY_STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Quota exceeded or storage disabled: memory simply does not persist.
    }
  }
  notify();
}

function notify(): void {
  for (const listener of listeners) listener();
}

function cachedList(cacheKey: string, items: MemoryItem[]): readonly MemoryItem[] {
  const cached = cachedLists.get(cacheKey);
  if (cached) return cached;
  const list = items.length ? Object.freeze([...items]) : EMPTY;
  cachedLists.set(cacheKey, list);
  return list;
}

/** Facts remembered for an organisation, oldest first. */
export function getMemory(organisation: string): readonly MemoryItem[] {
  const store = readStore();
  return cachedList(`org:${organisation}`, store.organisations[organisation]?.items ?? []);
}

/** Firm-wide lessons, oldest first. */
export function getCabinetMemory(): readonly MemoryItem[] {
  return cachedList(CABINET_CACHE_KEY, readStore().cabinet.items);
}

/**
 * What to send with a run (RunRequest.memory): the most recent cabinet lessons (up to 16) and the
 * organisation's most recent facts, at most RUN_MEMORY_MAX items in all, `scope` always set.
 */
export function getRunMemory(organisation: string): MemoryItem[] {
  const cabinet = getCabinetMemory().slice(-RUN_CABINET_MAX);
  const org = organisation ? getMemory(organisation).slice(-(RUN_MEMORY_MAX - cabinet.length)) : [];
  return [...org.map((m) => withScope(m, "organisation")), ...cabinet.map((m) => withScope(m, "cabinet"))];
}

function dedupeByKey(items: MemoryItem[]): MemoryItem[] {
  const byKey = new Map<string, MemoryItem>();
  for (const item of items) {
    byKey.delete(item.key);
    byKey.set(item.key, item);
  }
  return [...byKey.values()];
}

/** A fact with an existing key replaces the old one and moves to the most recent position. */
function mergeItems(current: MemoryItem[], incoming: MemoryItem[]): MemoryItem[] {
  const keys = new Set(incoming.map((m) => m.key));
  return [...current.filter((m) => !keys.has(m.key)), ...dedupeByKey(incoming)].slice(-MEMORY_CAP);
}

/**
 * Merges new facts: cabinet-scoped items into the firm-wide memory, the others into the organisation's.
 * Returns the number of facts that were genuinely new (unknown keys in their scope).
 */
export function rememberFacts(organisation: string, items: readonly MemoryItem[]): number {
  const valid = items.filter(isMemoryItem);
  if (valid.length === 0) return 0;
  const cabinetItems = valid.filter((m) => m.scope === "cabinet").map((m) => withScope(m, "cabinet"));
  const orgItems = organisation
    ? valid.filter((m) => m.scope !== "cabinet").map((m) => withScope(m, "organisation"))
    : [];
  if (!cabinetItems.length && !orgItems.length) return 0;

  const store = readStore();
  const now = Date.now();
  const currentOrg = organisation ? (store.organisations[organisation]?.items ?? []) : [];
  const knownOrg = new Set(currentOrg.map((m) => m.key));
  const knownCabinet = new Set(store.cabinet.items.map((m) => m.key));
  const next: StoredMemory = {
    version: 2,
    organisations: orgItems.length
      ? { ...store.organisations, [organisation]: { items: mergeItems(currentOrg, orgItems), updatedAt: now } }
      : store.organisations,
    cabinet: cabinetItems.length ? { items: mergeItems(store.cabinet.items, cabinetItems), updatedAt: now } : store.cabinet,
  };
  writeStore(next);
  return (
    orgItems.filter((m) => !knownOrg.has(m.key)).length + cabinetItems.filter((m) => !knownCabinet.has(m.key)).length
  );
}

/** Forgets one organisation, or everything (both scopes) when called without argument. */
export function clearMemory(organisation?: string): void {
  if (organisation === undefined) {
    writeStore(emptyStore());
    return;
  }
  const store = readStore();
  if (!store.organisations[organisation]) return;
  const organisations = { ...store.organisations };
  delete organisations[organisation];
  writeStore({ ...store, organisations });
}

/** Forgets the firm-wide lessons only. */
export function clearCabinetMemory(): void {
  const store = readStore();
  if (!store.cabinet.items.length) return;
  writeStore({ ...store, cabinet: emptyList() });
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

/** React binding: the firm-wide lessons (SSR: always empty). */
export function useCabinetMemory(): readonly MemoryItem[] {
  return useSyncExternalStore(subscribeMemory, getCabinetMemory, () => EMPTY);
}
