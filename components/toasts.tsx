"use client";

import { Glyph } from "./ui";

export interface Toast {
  id: number;
  tone: "info" | "alert" | "success";
  title: string;
  body?: string;
  durationMs?: number;
}

const TONE: Record<Toast["tone"], { bg: string; dot: string }> = {
  info: { bg: "#FFFFFF", dot: "#3C3C3A" },
  alert: { bg: "#FDDADE", dot: "#F8485E" },
  success: { bg: "#D7EBE7", dot: "#5AB891" },
};

/** Toast stack, bottom right above the ticker (next to the verdict column, never over the project sheet). Announced politely to screen readers. */
export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div
      aria-live="polite"
      aria-relevant="additions"
      className="pointer-events-none fixed right-6 bottom-[72px] z-[80] flex w-[min(400px,calc(100vw-48px))] flex-col-reverse gap-2"
    >
      {/* At most two at a time: the newest ones (the rest expire on their own timers). */}
      {toasts.slice(-2).map((toast) => {
        const tone = TONE[toast.tone];
        return (
          <div
            key={toast.id}
            role={toast.tone === "alert" ? "alert" : "status"}
            className="pointer-events-auto flex w-full animate-pop items-start gap-3 rounded-[10px] border border-mist-deep px-5 py-4"
            style={{ background: tone.bg }}
          >
            <span aria-hidden="true" className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: tone.dot }} />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold text-ink">{toast.title}</p>
              {toast.body ? <p className="mt-0.5 text-sm text-ink-soft">{toast.body}</p> : null}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="-mr-1 rounded-md p-1 text-ink-soft hover:bg-white/60 hover:text-ink"
              aria-label="Fermer la notification"
            >
              <Glyph name="close" size={16} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
