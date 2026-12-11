/**
 * French typography for rendered text (UI, Word, PowerPoint): a no-break space before « : ; ! ? % € »
 * and the closing guillemet, and after the opening guillemet, so punctuation never starts a line and
 * « 94 % » never splits. Plain U+00A0 is used (U+202F is missing from some fonts). Idempotent.
 */
export const NBSP = "\u00A0";

export function frTypo(value: string): string {
  return value
    .replace(/[ \u202F]+([:;!?»%€])/g, `${NBSP}$1`)
    .replace(/«[ \u202F]+/g, `«${NBSP}`)
    .replace(/([≈~]) +(?=\d)/g, `$1${NBSP}`);
}
