import { isDossier } from "@/lib/dossier";
import { readLimited } from "@/lib/server/read-limited";
import { buildDossierDocx, dossierFileName, DOCX_MIME } from "@/lib/docx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1024 * 1024;

function bad(status: number, message: string) {
  return Response.json({ error: message }, { status });
}

export async function POST(req: Request) {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return bad(413, "Dossier trop volumineux (1 Mo maximum).");

  let raw: string | null;
  try {
    raw = await readLimited(req, MAX_BODY_BYTES);
  } catch {
    return bad(400, "Lecture du corps de requête impossible.");
  }
  if (raw === null) return bad(413, "Dossier trop volumineux (1 Mo maximum).");

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return bad(400, "Corps de requête JSON invalide.");
  }
  const dossier = body && typeof body === "object" ? (body as { dossier?: unknown }).dossier : undefined;
  if (!isDossier(dossier)) return bad(400, "Dossier invalide ou incomplet.");

  const now = new Date();
  let buffer: Buffer;
  try {
    buffer = await buildDossierDocx(dossier, { brandName: process.env.CLEARANCE_BRAND_NAME || process.env.NEXT_PUBLIC_BRAND_NAME || "Devoteam", generatedAt: now });
  } catch {
    return bad(500, "La génération du document Word a échoué.");
  }

  const fileName = dossierFileName(dossier.projectName, now);
  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": DOCX_MIME,
      "Content-Disposition": `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Content-Length": String(buffer.byteLength),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
