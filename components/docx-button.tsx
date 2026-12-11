"use client";

/**
 * Deliverable downloads: the Word dossier (POST /api/docx) and the executive deck (POST /api/pptx).
 * Both routes take { dossier } and answer with the file; one blob-download helper serves both.
 */

import { useEffect, useRef, useState } from "react";
import type { Dossier } from "@/lib/dossier";
import { Glyph } from "./ui";

export type DeliverableKind = "docx" | "pptx";

const DELIVERABLE: Record<DeliverableKind, { route: string; label: string; busy: string; prefix: string; testId: string }> = {
  docx: {
    route: "/api/docx",
    label: "Dossier Word (.docx)",
    busy: "Génération du .docx…",
    prefix: "Dossier-AI-Clearance",
    testId: "download-docx",
  },
  pptx: {
    route: "/api/pptx",
    label: "Deck exécutif (.pptx)",
    busy: "Génération du .pptx…",
    prefix: "Deck-AI-Clearance",
    testId: "download-pptx",
  },
};

/** Extracts the file name from Content-Disposition (RFC 5987 filename* first, then filename). */
function fileNameFrom(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(disposition);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ""));
    } catch {
      // malformed encoding: fall back to the plain parameter
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/.exec(disposition);
  return plain?.[1]?.trim() || fallback;
}

function safeName(text: string): string {
  return text.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "projet";
}

/** POSTs the dossier to the deliverable route and saves the answer as a file. Returns the file name. */
export async function downloadDeliverable(kind: DeliverableKind, dossier: Dossier, signal?: AbortSignal): Promise<string> {
  const spec = DELIVERABLE[kind];
  const response = await fetch(spec.route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dossier }),
    signal,
  });
  if (!response.ok) {
    let message = `La génération du fichier .${kind} a échoué (${response.status}).`;
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === "string") message = body.error;
    } catch {
      // keep the generic message
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  const name = fileNameFrom(
    response.headers.get("Content-Disposition"),
    `${spec.prefix}-${safeName(dossier.projectName)}.${kind}`,
  );
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    // Give the browser time to start the download before releasing the blob.
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return name;
}

/** Kept for callers of v1. */
export function downloadDossierDocx(dossier: Dossier, signal?: AbortSignal): Promise<string> {
  return downloadDeliverable("docx", dossier, signal);
}

export function DownloadButton({
  kind,
  dossier,
  variant = "primary",
  onDone,
  onError,
  className = "",
}: {
  kind: DeliverableKind;
  dossier: Dossier;
  variant?: "primary" | "secondary";
  onDone?: (fileName: string) => void;
  onError?: (message: string) => void;
  className?: string;
}) {
  const spec = DELIVERABLE[kind];
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);

  // Abort an in-flight generation when the button unmounts (finale closed, view changed).
  useEffect(() => () => controller.current?.abort(), []);

  const click = async () => {
    if (busy) return;
    setBusy(true);
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    try {
      const name = await downloadDeliverable(kind, dossier, current.signal);
      if (!current.signal.aborted) onDone?.(name);
    } catch (error) {
      if (!current.signal.aborted) onError?.(error instanceof Error ? error.message : "Téléchargement impossible.");
    } finally {
      if (!current.signal.aborted) setBusy(false);
    }
  };

  const styles = variant === "primary" ? "bg-poppy text-white hover:bg-poppy-dark" : "bg-mist text-ink hover:bg-mist-deep";

  return (
    <button
      type="button"
      onClick={click}
      disabled={busy}
      aria-busy={busy}
      data-testid={spec.testId}
      className={`inline-flex h-12 items-center gap-2.5 rounded-full px-6 text-[15px] font-medium transition-colors disabled:opacity-70 ${styles} ${className}`}
    >
      <Glyph name="download" size={19} className={busy ? "animate-breathe" : undefined} />
      {busy ? spec.busy : spec.label}
    </button>
  );
}

export function DocxButton(props: Omit<Parameters<typeof DownloadButton>[0], "kind">) {
  return <DownloadButton kind="docx" {...props} />;
}

export function PptxButton(props: Omit<Parameters<typeof DownloadButton>[0], "kind">) {
  return <DownloadButton kind="pptx" {...props} />;
}
