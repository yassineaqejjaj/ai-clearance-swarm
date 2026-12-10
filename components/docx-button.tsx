"use client";

import { useRef, useState } from "react";
import type { Dossier } from "@/lib/dossier";
import { Glyph } from "./ui";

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

export async function downloadDossierDocx(dossier: Dossier, signal?: AbortSignal): Promise<string> {
  const response = await fetch("/api/docx", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dossier }),
    signal,
  });
  if (!response.ok) {
    let message = `La génération du document a échoué (${response.status}).`;
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === "string") message = body.error;
    } catch {
      // keep the generic message
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  const name = fileNameFrom(response.headers.get("Content-Disposition"), `Dossier-AI-Clearance-${dossier.projectName}.docx`);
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

export function DocxButton({
  dossier,
  variant = "primary",
  onDone,
  onError,
  className = "",
}: {
  dossier: Dossier;
  variant?: "primary" | "secondary";
  onDone?: (fileName: string) => void;
  onError?: (message: string) => void;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const click = async () => {
    if (busy) return;
    setBusy(true);
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    try {
      const name = await downloadDossierDocx(dossier, current.signal);
      onDone?.(name);
    } catch (error) {
      if (!current.signal.aborted) onError?.(error instanceof Error ? error.message : "Téléchargement impossible.");
    } finally {
      setBusy(false);
    }
  };

  const styles =
    variant === "primary"
      ? "bg-poppy text-white hover:bg-poppy-dark"
      : "bg-white text-ink border border-mist-deep hover:bg-mist";

  return (
    <button
      type="button"
      onClick={click}
      disabled={busy}
      aria-busy={busy}
      data-testid="download-docx"
      className={`inline-flex h-12 items-center gap-2.5 rounded-full px-6 text-[15px] font-medium transition-colors disabled:opacity-70 ${styles} ${className}`}
    >
      <Glyph name="download" size={19} className={busy ? "animate-breathe" : undefined} />
      {busy ? "Génération du .docx…" : "Télécharger le dossier (.docx)"}
    </button>
  );
}
