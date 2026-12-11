import { createHash, timingSafeEqual } from "node:crypto";
import { encodeSse, type MemoryItem, type RunEvent, type RunOptions, type RunRequest } from "@/lib/protocol";
import { CUSTOM_CASE_ID, CUSTOM_SHEET_MAX_CHARS, findCase } from "@/lib/cases";
import { isAgentId } from "@/lib/agents";
import { availableEngines, liveLockedReason, resolveEngine, runEngine } from "@/lib/engines";
import { readLimited } from "@/lib/server/read-limited";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A full live run takes 6-10 minutes. Vercel caps a function at 300 s on Hobby and 800 s on Pro:
// on a Hobby project, live runs longer than 300 s are cut (the replay is unaffected). Raise to 800 on Pro.
export const maxDuration = 300;

/** The sheet is capped at 12k characters; 64 KB leaves room for memory and UTF-8 accents. */
const MAX_BODY_BYTES = 64 * 1024;
const MAX_MEMORY_ITEMS = 40;
const MAX_ORGANISATION_CHARS = 120;
/** Per-process cap on concurrent live runs (each one spends API budget). */
const MAX_LIVE_RUNS = Math.max(1, Number(process.env.CLEARANCE_MAX_LIVE_RUNS) || 3);
let liveRuns = 0;

function bad(status: number, message: string) {
  return Response.json({ error: message }, { status });
}

function clip(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Keeps only well-formed memory items, with bounded fields: they are interpolated into prompts. */
function sanitizeMemory(raw: unknown[]): MemoryItem[] {
  const items: MemoryItem[] = [];
  for (const entry of raw) {
    if (items.length >= MAX_MEMORY_ITEMS) break;
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const key = clip(item.key, 100);
    const fact = clip(item.fact, 400);
    const source = clip(item.source, 200);
    const agent = isAgentId(item.agent) ? item.agent : null;
    if (!key || !fact || !source || !agent) continue;
    const scope = item.scope === "cabinet" ? "cabinet" : "organisation";
    items.push({ key, fact, source, agent, scope });
  }
  return items;
}

const OPTION_KEYS = ["firmVoice", "vote", "deepDive", "escalation"] as const satisfies readonly (keyof RunOptions)[];

/** Presenter toggles: booleans only, unknown keys dropped. */
function sanitizeOptions(raw: unknown): RunOptions | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const input = raw as Record<string, unknown>;
  const options: RunOptions = {};
  for (const key of OPTION_KEYS) if (typeof input[key] === "boolean") options[key] = input[key];
  return options;
}

/** Constant-time comparison (SHA-256 digests have equal length whatever the inputs). */
function sameCode(given: unknown, expected: string): boolean {
  if (typeof given !== "string") return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function GET() {
  return Response.json({
    engines: availableEngines(),
    protected: Boolean(process.env.CLEARANCE_ACCESS_CODE),
    liveLocked: liveLockedReason() ?? undefined,
  });
}

export async function POST(req: Request) {
  let raw: string | null;
  try {
    raw = await readLimited(req, MAX_BODY_BYTES);
  } catch {
    return bad(400, "Lecture du corps de requête impossible.");
  }
  if (raw === null) return bad(413, "Requête trop volumineuse (64 Ko maximum).");

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return bad(400, "Corps de requête JSON invalide.");
  }
  if (!parsed || typeof parsed !== "object") return bad(400, "Corps de requête JSON invalide.");
  const input = parsed as Record<string, unknown>;
  if (typeof input.caseId !== "string") return bad(400, "caseId manquant.");
  if (input.memory !== undefined && !Array.isArray(input.memory)) return bad(400, "memory doit être une liste.");

  const body: RunRequest = {
    caseId: input.caseId,
    engine: typeof input.engine === "string" ? (input.engine as RunRequest["engine"]) : undefined,
    memory: sanitizeMemory((input.memory as unknown[] | undefined) ?? []),
    speed: typeof input.speed === "number" && Number.isFinite(input.speed) ? input.speed : undefined,
    accessCode: typeof input.accessCode === "string" ? input.accessCode.slice(0, 200) : undefined,
    options: sanitizeOptions(input.options),
  };

  if (body.caseId === CUSTOM_CASE_ID) {
    const sheet = typeof input.customSheet === "string" ? input.customSheet.trim() : "";
    if (sheet.length < 200) return bad(400, "La fiche projet doit faire au moins 200 caractères.");
    if (sheet.length > CUSTOM_SHEET_MAX_CHARS)
      return bad(400, `La fiche projet est limitée à ${CUSTOM_SHEET_MAX_CHARS} caractères.`);
    body.customSheet = sheet;
    if (input.customOrganisation !== undefined && typeof input.customOrganisation !== "string")
      return bad(400, "customOrganisation doit être une chaîne.");
    body.customOrganisation = clip(input.customOrganisation, MAX_ORGANISATION_CHARS) ?? undefined;
  } else if (!findCase(body.caseId)) {
    return bad(404, "Cas inconnu.");
  }

  const engine = resolveEngine(body.engine);
  const accessCode = process.env.CLEARANCE_ACCESS_CODE;
  if (engine !== "replay" && accessCode && !sameCode(body.accessCode, accessCode)) {
    return bad(401, "Code d'accès requis pour les moteurs en direct.");
  }
  if (body.caseId === CUSTOM_CASE_ID && engine === "replay") {
    return bad(400, "Une fiche personnalisée nécessite le moteur en direct (clé API Anthropic).");
  }
  const live = engine !== "replay";
  if (live && liveRuns >= MAX_LIVE_RUNS) {
    return bad(429, "Trop d'analyses en direct simultanées sur ce serveur. Réessayez dans quelques minutes.");
  }

  const runId = `run_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const encoder = new TextEncoder();
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());

  // Shared by start() and cancel(): once the client is gone nothing may touch the controller.
  let closed = false;
  if (live) liveRuns += 1;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };
      const emit = (event: RunEvent) => write(encodeSse(event));
      // Keep proxies from closing an idle connection while a model thinks.
      const heartbeat = setInterval(() => write(": keep-alive\n\n"), 15_000);
      try {
        await runEngine(engine, { request: body, emit, signal: abort.signal, runId });
      } catch (error) {
        // A client that left is a normal cancellation, not a server error (and nobody is listening).
        if (!abort.signal.aborted) {
          const message = error instanceof Error ? error.message : String(error);
          console.error(`[run ${runId}] ${engine} failed:`, error);
          emit({ type: "run.error", message, recoverable: engine !== "replay" });
        }
      } finally {
        clearInterval(heartbeat);
        if (live) liveRuns -= 1;
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed or cancelled
          }
        }
      }
    },
    cancel() {
      closed = true;
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-Clearance-Engine": engine,
    },
  });
}
