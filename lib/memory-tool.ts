/**
 * Request-scoped virtual filesystem behind the Claude Memory tool (type "memory_20250818", name "memory").
 *
 * Stretch goal S3 — memory across deals, two scopes:
 *   /memories/organisations/<slug>.md  facts about this client, reused on its next project ("organisation")
 *   /memories/cabinet.md               firm-wide lessons reused across ALL clients ("cabinet")
 * One bullet per fact: "- [key] fact (agent)".
 *
 * The browser is the only persistent store: the filesystem is seeded from RunRequest.memory at the start
 * of a run and parsed back into MemoryItem[] at the end. Nothing touches the real disk. Every path the
 * model sends is untrusted: it is normalised and must stay under /memories; sizes are bounded.
 *
 * Dependency-free apart from type imports (server-only in practice).
 */

import { isAgentId, type AgentId } from "./agents.ts";
import type { MemoryItem, MemoryScope } from "./protocol.ts";

export const MEMORY_ROOT = "/memories";
export const CABINET_FILE = `${MEMORY_ROOT}/cabinet.md`;
export const ORGANISATIONS_DIR = `${MEMORY_ROOT}/organisations`;

/** Limits (characters). Generous for a few dozen one-line facts, small enough to keep prompts bounded. */
export const MEMORY_LIMITS = {
  pathChars: 200,
  fileChars: 16_000,
  totalChars: 64_000,
  files: 24,
  viewChars: 20_000,
  factChars: 400,
  keyChars: 100,
} as const;

export type MemoryCommandName = "view" | "create" | "str_replace" | "insert" | "delete" | "rename";

export interface MemoryCommandResult {
  /** Text returned to the model as the tool_result content. */
  text: string;
  isError: boolean;
  /** Parsed command name ("invalide" when the input could not be read). */
  command: MemoryCommandName | "invalide";
  /** Main path the command touched (for the memory.tool event). */
  path: string;
  /** True when the command changed the filesystem. */
  mutated: boolean;
}

/** "Banque Hexagone (fictive)" -> "banque-hexagone-fictive". */
export function organisationSlug(organisation: string): string {
  const slug = organisation
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return slug || "organisation";
}

export function organisationFile(organisation: string): string {
  return `${ORGANISATIONS_DIR}/${organisationSlug(organisation)}.md`;
}

function oneLine(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

function bullet(item: MemoryItem): string {
  const key = oneLine(item.key.replace(/[[\]]/g, ""), MEMORY_LIMITS.keyChars);
  const fact = oneLine(item.fact, MEMORY_LIMITS.factChars);
  return `- [${key}] ${fact} (${item.agent})`;
}

/**
 * Normalises an untrusted path. Returns null when it escapes /memories or is malformed.
 * Accepts "/memories", "/memories/x.md", "memories/x.md"; rejects "..", backslashes, control characters.
 */
export function normaliseMemoryPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let p = raw.trim();
  if (!p || p.length > MEMORY_LIMITS.pathChars) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\\]/.test(p)) return null;
  if (!p.startsWith("/")) p = `/${p}`;
  const parts: string[] = [];
  for (const part of p.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  const normalised = `/${parts.join("/")}`;
  if (normalised !== MEMORY_ROOT && !normalised.startsWith(`${MEMORY_ROOT}/`)) return null;
  return normalised;
}

export class MemoryFs {
  private readonly files = new Map<string, string>();
  /** Directories created explicitly (implicit parents of files are derived). */
  private readonly dirs = new Set<string>([MEMORY_ROOT]);

  // --- seeding / export -----------------------------------------------------------------------------

  /** Seeds the organisation file and the cabinet file from the browser's memory. */
  static fromItems(items: readonly MemoryItem[], organisation: string): MemoryFs {
    const fs = new MemoryFs();
    fs.dirs.add(ORGANISATIONS_DIR);
    const org = items.filter((m) => (m.scope ?? "organisation") === "organisation");
    const cabinet = items.filter((m) => m.scope === "cabinet");
    if (org.length > 0) {
      fs.files.set(
        organisationFile(organisation),
        [
          `# Mémoire de l'organisation — ${oneLine(organisation, 120)}`,
          "Faits durables établis lors des projets précédents (une puce par fait : - [clé] fait (agent)).",
          "",
          ...org.map(bullet),
          "",
        ].join("\n"),
      );
    }
    if (cabinet.length > 0) {
      fs.files.set(
        CABINET_FILE,
        [
          "# Mémoire du cabinet",
          "Leçons transverses, anonymisées, réutilisables pour tous les clients (une puce par fait : - [clé] fait (agent)).",
          "",
          ...cabinet.map(bullet),
          "",
        ].join("\n"),
      );
    }
    return fs;
  }

  /** Read-only snapshot (path -> content). */
  snapshot(): ReadonlyMap<string, string> {
    return new Map(this.files);
  }

  read(path: string): string | undefined {
    return this.files.get(path);
  }

  get size(): number {
    return this.files.size;
  }

  // --- command handler ------------------------------------------------------------------------------

  /** Executes one Memory tool command (the tool_use input, untrusted). Never throws. */
  handle(input: unknown): MemoryCommandResult {
    if (!input || typeof input !== "object") return invalid("Entrée de l'outil memory illisible.");
    const cmd = input as Record<string, unknown>;
    try {
      switch (cmd.command) {
        case "view":
          return this.view(cmd);
        case "create":
          return this.create(cmd);
        case "str_replace":
          return this.strReplace(cmd);
        case "insert":
          return this.insert(cmd);
        case "delete":
          return this.remove(cmd);
        case "rename":
          return this.rename(cmd);
        default:
          return invalid(`Commande inconnue : ${String(cmd.command).slice(0, 40)}.`);
      }
    } catch (error) {
      return invalid(`Erreur interne de l'outil memory : ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** True when an ancestor of `path` is an existing file (a path cannot be both file and directory). */
  private underFile(path: string): boolean {
    for (let i = path.lastIndexOf("/"); i > 0; i = path.lastIndexOf("/", i - 1)) {
      if (this.files.has(path.slice(0, i))) return true;
    }
    return false;
  }

  /** The organisation and cabinet files are what the browser keeps: they are edited, never moved away. */
  private isProtected(path: string): boolean {
    return (
      path === CABINET_FILE ||
      path === ORGANISATIONS_DIR ||
      path.startsWith(`${ORGANISATIONS_DIR}/`)
    );
  }

  private isDir(path: string): boolean {
    if (this.dirs.has(path)) return true;
    const prefix = `${path}/`;
    for (const file of this.files.keys()) if (file.startsWith(prefix)) return true;
    return false;
  }

  private totalChars(): number {
    let total = 0;
    for (const content of this.files.values()) total += content.length;
    return total;
  }

  /** Checks the size limits for writing `content` to `path` (replacing what is there). */
  private fits(path: string, content: string): string | null {
    if (content.length > MEMORY_LIMITS.fileChars) {
      return `Fichier trop volumineux (${content.length} caractères, maximum ${MEMORY_LIMITS.fileChars}). Condense les faits.`;
    }
    const current = this.files.get(path);
    if (current === undefined && this.files.size >= MEMORY_LIMITS.files) {
      return `Trop de fichiers dans ${MEMORY_ROOT} (maximum ${MEMORY_LIMITS.files}).`;
    }
    const total = this.totalChars() - (current?.length ?? 0) + content.length;
    if (total > MEMORY_LIMITS.totalChars) {
      return `Mémoire pleine (${total} caractères, maximum ${MEMORY_LIMITS.totalChars}). Supprime ou condense des faits.`;
    }
    return null;
  }

  private view(cmd: Record<string, unknown>): MemoryCommandResult {
    const path = normaliseMemoryPath(cmd.path);
    if (!path) return invalid(`Chemin refusé : il doit rester sous ${MEMORY_ROOT}.`, "view", String(cmd.path ?? ""));
    const file = this.files.get(path);
    if (file !== undefined) {
      const lines = file.split("\n");
      let start = 1;
      let end = lines.length;
      if (cmd.view_range !== undefined && cmd.view_range !== null) {
        const range = cmd.view_range;
        if (
          !Array.isArray(range) ||
          range.length !== 2 ||
          !range.every((n) => Number.isInteger(n))
        ) {
          return invalid("view_range doit être [début, fin] (entiers, fin = -1 pour la fin du fichier).", "view", path);
        }
        start = range[0] as number;
        end = (range[1] as number) === -1 ? lines.length : (range[1] as number);
        if (start < 1 || start > Math.max(1, lines.length) || end < start || end > lines.length) {
          return invalid(`view_range hors limites : le fichier compte ${lines.length} ligne(s).`, "view", path);
        }
      }
      const body = lines
        .slice(start - 1, end)
        .map((line, i) => `${String(start + i).padStart(6, " ")}\t${line}`)
        .join("\n");
      return ok(clip(`Contenu de ${path} :\n${body}`), "view", path);
    }
    if (!this.isDir(path)) return invalid(`Le chemin ${path} n'existe pas.`, "view", path);
    const entries = this.listing(path);
    const lines = [`Fichiers et répertoires jusqu'à 2 niveaux sous ${path} :`, `${formatSize(this.dirSize(path))}\t${path}`];
    for (const entry of entries) lines.push(`${formatSize(entry.size)}\t${entry.path}`);
    if (entries.length === 0) lines.push("(vide)");
    return ok(clip(lines.join("\n")), "view", path);
  }

  private dirSize(dir: string): number {
    let size = 0;
    for (const [file, content] of this.files) if (file.startsWith(`${dir}/`)) size += byteLength(content);
    return size;
  }

  /** Files and directories up to 2 levels below `dir`, sorted. */
  private listing(dir: string): { path: string; size: number }[] {
    const depthOf = (p: string) => p.slice(dir.length + 1).split("/").length;
    const out = new Map<string, number>();
    const consider = (p: string, size: number) => {
      if (!p.startsWith(`${dir}/`)) return;
      // Register every intermediate directory within 2 levels.
      const rel = p.slice(dir.length + 1).split("/");
      for (let i = 1; i < rel.length && i <= 2; i++) {
        const sub = `${dir}/${rel.slice(0, i).join("/")}`;
        if (!out.has(sub)) out.set(sub, this.dirSize(sub));
      }
      if (depthOf(p) <= 2) out.set(p, size);
    };
    for (const d of this.dirs) if (d !== dir) consider(d, this.dirSize(d));
    for (const [file, content] of this.files) consider(file, byteLength(content));
    return [...out.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([path, size]) => ({ path, size }));
  }

  private create(cmd: Record<string, unknown>): MemoryCommandResult {
    const path = normaliseMemoryPath(cmd.path);
    if (!path || path === MEMORY_ROOT) {
      return invalid(`Chemin refusé : il doit désigner un fichier sous ${MEMORY_ROOT}.`, "create", String(cmd.path ?? ""));
    }
    if (typeof cmd.file_text !== "string") return invalid("file_text (chaîne) est requis.", "create", path);
    if (this.isDir(path) && !this.files.has(path)) return invalid(`${path} est un répertoire.`, "create", path);
    if (this.underFile(path)) return invalid(`Un parent de ${path} est un fichier.`, "create", path);
    const tooBig = this.fits(path, cmd.file_text);
    if (tooBig) return invalid(tooBig, "create", path);
    const existed = this.files.has(path);
    this.files.set(path, cmd.file_text);
    return ok(existed ? `Fichier ${path} remplacé.` : `Fichier créé : ${path}`, "create", path, true);
  }

  private strReplace(cmd: Record<string, unknown>): MemoryCommandResult {
    const path = normaliseMemoryPath(cmd.path);
    if (!path) return invalid(`Chemin refusé : il doit rester sous ${MEMORY_ROOT}.`, "str_replace", String(cmd.path ?? ""));
    if (typeof cmd.old_str !== "string" || typeof cmd.new_str !== "string") {
      return invalid("old_str et new_str (chaînes) sont requis.", "str_replace", path);
    }
    const file = this.files.get(path);
    if (file === undefined) return invalid(`Le fichier ${path} n'existe pas.`, "str_replace", path);
    if (!cmd.old_str) return invalid("old_str ne peut pas être vide.", "str_replace", path);
    const first = file.indexOf(cmd.old_str);
    if (first < 0) {
      return invalid(`Aucun remplacement : old_str n'apparaît pas tel quel dans ${path}.`, "str_replace", path);
    }
    if (file.indexOf(cmd.old_str, first + 1) >= 0) {
      return invalid(`Aucun remplacement : old_str apparaît plusieurs fois dans ${path} ; il doit être unique.`, "str_replace", path);
    }
    const next = file.slice(0, first) + cmd.new_str + file.slice(first + cmd.old_str.length);
    const tooBig = this.fits(path, next);
    if (tooBig) return invalid(tooBig, "str_replace", path);
    this.files.set(path, next);
    return ok(`Fichier ${path} modifié.`, "str_replace", path, true);
  }

  private insert(cmd: Record<string, unknown>): MemoryCommandResult {
    const path = normaliseMemoryPath(cmd.path);
    if (!path) return invalid(`Chemin refusé : il doit rester sous ${MEMORY_ROOT}.`, "insert", String(cmd.path ?? ""));
    if (!Number.isInteger(cmd.insert_line) || typeof cmd.insert_text !== "string") {
      return invalid("insert_line (entier) et insert_text (chaîne) sont requis.", "insert", path);
    }
    const file = this.files.get(path);
    if (file === undefined) return invalid(`Le fichier ${path} n'existe pas.`, "insert", path);
    const lines = file.split("\n");
    const at = cmd.insert_line as number;
    if (at < 0 || at > lines.length) {
      return invalid(`insert_line hors limites (0 à ${lines.length}).`, "insert", path);
    }
    const text = cmd.insert_text.endsWith("\n") ? cmd.insert_text.slice(0, -1) : cmd.insert_text;
    lines.splice(at, 0, ...text.split("\n"));
    const next = lines.join("\n");
    const tooBig = this.fits(path, next);
    if (tooBig) return invalid(tooBig, "insert", path);
    this.files.set(path, next);
    return ok(`Texte inséré dans ${path} après la ligne ${at}.`, "insert", path, true);
  }

  private remove(cmd: Record<string, unknown>): MemoryCommandResult {
    const path = normaliseMemoryPath(cmd.path);
    if (!path) return invalid(`Chemin refusé : il doit rester sous ${MEMORY_ROOT}.`, "delete", String(cmd.path ?? ""));
    if (path === MEMORY_ROOT) return invalid(`Le répertoire ${MEMORY_ROOT} ne peut pas être supprimé.`, "delete", path);
    if (this.isProtected(path)) {
      return invalid(`${path} ne peut pas être supprimé : retire ou corrige les puces avec str_replace.`, "delete", path);
    }
    if (this.files.delete(path)) return ok(`Fichier supprimé : ${path}`, "delete", path, true);
    if (!this.isDir(path)) return invalid(`Le chemin ${path} n'existe pas.`, "delete", path);
    for (const file of [...this.files.keys()]) if (file.startsWith(`${path}/`)) this.files.delete(file);
    for (const dir of [...this.dirs]) if (dir === path || dir.startsWith(`${path}/`)) this.dirs.delete(dir);
    return ok(`Répertoire supprimé : ${path}`, "delete", path, true);
  }

  private rename(cmd: Record<string, unknown>): MemoryCommandResult {
    const from = normaliseMemoryPath(cmd.old_path);
    const to = normaliseMemoryPath(cmd.new_path);
    if (!from || !to || from === MEMORY_ROOT || to === MEMORY_ROOT) {
      return invalid(`Chemins refusés : old_path et new_path doivent rester sous ${MEMORY_ROOT}.`, "rename", String(cmd.old_path ?? ""));
    }
    if (this.files.has(to) || this.isDir(to)) return invalid(`La destination ${to} existe déjà.`, "rename", from);
    if (this.underFile(to)) return invalid(`Un parent de ${to} est un fichier.`, "rename", from);
    if (this.isProtected(from) || this.isProtected(to)) {
      return invalid(`${from} ne peut pas être renommé ni remplacé : modifie son contenu avec str_replace.`, "rename", from);
    }
    const file = this.files.get(from);
    if (file !== undefined) {
      this.files.delete(from);
      this.files.set(to, file);
      return ok(`${from} renommé en ${to}.`, "rename", from, true);
    }
    if (!this.isDir(from)) return invalid(`Le chemin ${from} n'existe pas.`, "rename", from);
    if (to.startsWith(`${from}/`)) return invalid("Impossible de déplacer un répertoire dans lui-même.", "rename", from);
    for (const [path, content] of [...this.files]) {
      if (!path.startsWith(`${from}/`)) continue;
      this.files.delete(path);
      this.files.set(`${to}${path.slice(from.length)}`, content);
    }
    for (const dir of [...this.dirs]) {
      if (dir !== from && !dir.startsWith(`${from}/`)) continue;
      this.dirs.delete(dir);
      this.dirs.add(`${to}${dir.slice(from.length)}`);
    }
    return ok(`${from} renommé en ${to}.`, "rename", from, true);
  }
}

function ok(text: string, command: MemoryCommandName, path: string, mutated = false): MemoryCommandResult {
  return { text, isError: false, command, path, mutated };
}

function invalid(text: string, command: MemoryCommandResult["command"] = "invalide", path = ""): MemoryCommandResult {
  return { text: `Erreur : ${text}`, isError: true, command, path: path.slice(0, MEMORY_LIMITS.pathChars), mutated: false };
}

function clip(text: string): string {
  return text.length <= MEMORY_LIMITS.viewChars ? text : `${text.slice(0, MEMORY_LIMITS.viewChars)}\n… (tronqué)`;
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}o`;
  return `${(bytes / 1024).toFixed(1)}K`;
}

// --- parsing back into MemoryItem[] -------------------------------------------------------------------

const BULLET = /^\s*[-*]\s*\[([^\]\n]{1,200})\]\s*(.+?)\s*$/;
const TRAILING_AGENT = /\s*\(([a-z]+)\)\s*$/;

/** Parses the bullets of one memory file. Lines that are not "- [key] fact (agent)" are ignored. */
export function parseMemoryBullets(content: string): { key: string; fact: string; agent: AgentId }[] {
  const out = new Map<string, { key: string; fact: string; agent: AgentId }>();
  for (const line of content.split("\n")) {
    const match = BULLET.exec(line);
    if (!match) continue;
    const key = oneLine(match[1], MEMORY_LIMITS.keyChars);
    let fact = match[2];
    let agent: AgentId = "coordinator";
    const tail = TRAILING_AGENT.exec(fact);
    if (tail && isAgentId(tail[1])) {
      agent = tail[1];
      fact = fact.slice(0, tail.index);
    }
    fact = oneLine(fact, MEMORY_LIMITS.factChars);
    if (!key || !fact) continue;
    out.delete(key); // last occurrence wins
    out.set(key, { key, fact, agent });
  }
  return [...out.values()];
}

/** Source shown for cabinet lessons: never the project or client they were learned on. */
export const CABINET_SOURCE_LABEL = "Leçon du cabinet (anonymisée)";

/** Words too generic to identify a client on their own (a lesson may say « une banque »). */
const GENERIC_NAME_WORDS = new Set([
  "banque", "banques", "groupe", "assurance", "assurances", "assureur", "mutuelle", "societe", "credit",
  "caisse", "compagnie", "fictive", "fictif", "france", "projet", "conseiller", "copilote", "assistant",
]);

function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * True when a cabinet lesson would leak client data to other clients: it names the organisation
 * (a distinctive word of its name), the project, or an internal register identifier (RI-, CIA-, SIA-).
 */
export function cabinetFactLeaks(fact: string, context: { organisation: string; project?: string }): boolean {
  if (/\b(?:RI|CIA|SIA)-\d/i.test(fact)) return true;
  const words = new Set(plain(fact).split(" "));
  const text = ` ${plain(fact)} `;
  const distinctive = plain(context.organisation)
    .split(" ")
    .filter((w) => w.length >= 4 && !GENERIC_NAME_WORDS.has(w));
  if (distinctive.some((w) => words.has(w))) return true;
  const project = context.project ? plain(context.project) : "";
  if (project.length >= 4 && text.includes(` ${project} `)) return true;
  return project
    .split(" ")
    .some((w) => w.length >= 6 && !GENERIC_NAME_WORDS.has(w) && words.has(w));
}

/**
 * Enforces the anonymisation promise on learned items: cabinet lessons get a neutral source and any
 * cabinet lesson naming the client, the project or an internal identifier is dropped.
 */
export function anonymiseCabinetItems<T extends MemoryItem>(
  items: readonly T[],
  context: { organisation: string; project?: string },
): T[] {
  return items
    .filter((m) => m.scope !== "cabinet" || !cabinetFactLeaks(m.fact, context))
    .map((m) => (m.scope === "cabinet" ? { ...m, source: CABINET_SOURCE_LABEL } : m));
}

export interface ParseMemoryOptions {
  organisation: string;
  /** Source recorded on new or changed facts (the project analysed in this run). */
  source: string;
  /** Items the filesystem was seeded with: unchanged facts keep their original source. */
  previous?: readonly MemoryItem[];
}

/**
 * Reads the organisation file and the cabinet file back into MemoryItem[] (scope from the path).
 * Other files (e.g. another organisation's) are ignored: a run only learns for its own client.
 */
export function memoryItemsFromFs(fs: MemoryFs, options: ParseMemoryOptions): MemoryItem[] {
  const sources: { path: string; scope: MemoryScope }[] = [
    { path: organisationFile(options.organisation), scope: "organisation" },
    { path: CABINET_FILE, scope: "cabinet" },
  ];
  const previous = new Map<string, MemoryItem>();
  for (const item of options.previous ?? []) previous.set(`${item.scope ?? "organisation"}:${item.key}`, item);
  const items: MemoryItem[] = [];
  for (const { path, scope } of sources) {
    const content = fs.read(path);
    if (content === undefined) continue;
    for (const parsed of parseMemoryBullets(content)) {
      const before = previous.get(`${scope}:${parsed.key}`);
      const unchanged =
        before && oneLine(before.fact, MEMORY_LIMITS.factChars) === parsed.fact && before.agent === parsed.agent;
      if (unchanged) {
        items.push({ ...parsed, scope, source: before.source });
      } else if (scope === "cabinet") {
        if (cabinetFactLeaks(parsed.fact, { organisation: options.organisation, project: options.source })) continue;
        items.push({ ...parsed, scope, source: CABINET_SOURCE_LABEL });
      } else {
        items.push({ ...parsed, scope, source: options.source });
      }
    }
  }
  return items;
}

/** Items that are new or whose fact changed compared to the seed (what memory.learned reports). */
export function changedMemoryItems(after: readonly MemoryItem[], before: readonly MemoryItem[]): MemoryItem[] {
  const seen = new Map<string, MemoryItem>();
  for (const item of before) seen.set(`${item.scope ?? "organisation"}:${item.key}`, item);
  return after.filter((item) => {
    const old = seen.get(`${item.scope ?? "organisation"}:${item.key}`);
    return (
      !old ||
      oneLine(old.fact, MEMORY_LIMITS.factChars) !== oneLine(item.fact, MEMORY_LIMITS.factChars) ||
      old.agent !== item.agent
    );
  });
}
