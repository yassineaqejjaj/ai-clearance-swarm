/**
 * Tiny, safe markdown renderer for agent outputs and project sheets.
 *
 * Supports: headings (#..####), paragraphs, **bold**, *italic* / _italic_, `code`, bullet and
 * numbered lists (one nesting level by indentation), horizontal rules, blockquotes and simple pipe
 * tables. Everything is rendered as React elements — never dangerouslySetInnerHTML — so model output
 * cannot inject markup. Links are rendered as plain text (no navigation away from the stage).
 * Works in server and client components (no hooks).
 */

import { Fragment, type ReactNode } from "react";
import { frTypo } from "./typo";

type Block =
  | { kind: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "hr" }
  | { kind: "quote"; text: string }
  | { kind: "list"; ordered: boolean; start: number; items: ListItem[] }
  | { kind: "table"; header: string[]; rows: string[][] };

interface ListItem {
  text: string;
  children: { ordered: boolean; items: string[] } | null;
}

const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^(\s*)[-*+]\s+(.*)$/;
const ORDERED = /^(\s*)(\d{1,3})[.)]\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

export function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (HR.test(line)) {
      blocks.push({ kind: "hr" });
      i++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const level = Math.min(4, heading[1].length) as 1 | 2 | 3 | 4;
      blocks.push({ kind: "heading", level, text: heading[2] });
      i++;
      continue;
    }
    if (TABLE_ROW.test(line) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const header = splitRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && TABLE_ROW.test(lines[i])) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      blocks.push({ kind: "table", header, rows });
      continue;
    }
    if (QUOTE.test(line)) {
      const parts: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) {
        parts.push(QUOTE.exec(lines[i])?.[1] ?? "");
        i++;
      }
      blocks.push({ kind: "quote", text: parts.join(" ") });
      continue;
    }
    const firstBullet = BULLET.exec(line);
    const firstOrdered = ORDERED.exec(line);
    if (firstBullet || firstOrdered) {
      const ordered = !firstBullet;
      const baseIndent = (firstBullet?.[1] ?? firstOrdered?.[1] ?? "").length;
      const start = firstOrdered ? Number(firstOrdered[2]) : 1;
      const items: ListItem[] = [];
      while (i < lines.length) {
        const current = lines[i];
        if (!current.trim()) {
          // A blank line ends the list unless the next line continues it.
          const next = lines[i + 1];
          if (next && (BULLET.test(next) || ORDERED.test(next))) {
            i++;
            continue;
          }
          break;
        }
        const b = BULLET.exec(current);
        const o = ORDERED.exec(current);
        const match = b ?? o;
        if (match) {
          const indent = match[1].length;
          const text = b ? b[2] : (o?.[3] ?? "");
          if (indent > baseIndent + 1 && items.length) {
            const parent = items[items.length - 1];
            if (!parent.children) parent.children = { ordered: !b, items: [] };
            parent.children.items.push(text);
          } else if (Boolean(b) === !ordered) {
            items.push({ text, children: null });
          } else {
            break; // switches between bullet and numbered: new list
          }
          i++;
          continue;
        }
        if (HR.test(current) || HEADING.test(current) || QUOTE.test(current)) break;
        // Lazy continuation line: belongs to the previous item.
        if (items.length) {
          const last = items[items.length - 1];
          if (last.children?.items.length) {
            const childItems = last.children.items;
            childItems[childItems.length - 1] += ` ${current.trim()}`;
          } else last.text += ` ${current.trim()}`;
        }
        i++;
      }
      blocks.push({ kind: "list", ordered, start, items });
      continue;
    }
    // Paragraph: consecutive lines until a blank line or another block starts.
    const parts: string[] = [];
    while (i < lines.length) {
      const current = lines[i];
      if (!current.trim()) break;
      if (parts.length && (HR.test(current) || HEADING.test(current) || BULLET.test(current) || ORDERED.test(current) || QUOTE.test(current)))
        break;
      if (parts.length && TABLE_ROW.test(current) && TABLE_SEP.test(lines[i + 1] ?? "")) break;
      parts.push(current.trim());
      i++;
    }
    blocks.push({ kind: "paragraph", text: parts.join("\n") });
  }
  return blocks;
}

// ---------------------------------------------------------------------------------------------
// Inline
// ---------------------------------------------------------------------------------------------

const INLINE = /(\*\*([^*]+?)\*\*|__([^_]+?)__|`([^`]+)`|\*([^*\s][^*]*?)\*|(?<![\p{L}\d])_([^_\s][^_]*?)_(?![\p{L}\d])|\[([^\]]+)\]\(([^)\s]+)\))/gu;

/** Renders inline markdown to React nodes. */
export function renderInline(text: string, keyPrefix = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) out.push(frTypo(text.slice(last, index)));
    const key = `${keyPrefix}-${n++}`;
    if (match[2] !== undefined || match[3] !== undefined) {
      const inner = match[2] ?? match[3] ?? "";
      out.push(<strong key={key}>{renderInline(inner, key)}</strong>);
    } else if (match[4] !== undefined) {
      out.push(<code key={key}>{match[4]}</code>);
    } else if (match[5] !== undefined || match[6] !== undefined) {
      const inner = match[5] ?? match[6] ?? "";
      out.push(<em key={key}>{renderInline(inner, key)}</em>);
    } else if (match[7] !== undefined) {
      out.push(<Fragment key={key}>{renderInline(match[7], key)}</Fragment>);
    }
    last = index + match[0].length;
  }
  if (last < text.length) out.push(frTypo(text.slice(last)));
  return out;
}

/** Strips inline markdown (for excerpts, aria labels and plain-text previews). */
export function stripMarkdown(text: string): string {
  return frTypo(text)
    .replace(/\*\*([^*]+?)\*\*/g, "$1")
    .replace(/__([^_]+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(^|\s)\*([^*\s][^*]*?)\*/g, "$1$2")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/^\s{0,3}([-*_])(\s*\1){2,}\s*$/gm, "")
    .replace(/\*\*/g, "");
}

// ---------------------------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------------------------

export interface MarkdownProps {
  source: string;
  className?: string;
  /** Compact density for small panels (project sheet preview, drawers). */
  compact?: boolean;
}

export function Markdown({ source, className, compact = false }: MarkdownProps) {
  const blocks = parseBlocks(source);
  return (
    <div className={`md ${compact ? "md-compact" : ""} ${className ?? ""}`.trim()}>
      {blocks.map((block, index) => renderBlock(block, `b${index}`))}
    </div>
  );
}

function renderBlock(block: Block, key: string): ReactNode {
  switch (block.kind) {
    case "heading": {
      const content = renderInline(block.text, key);
      if (block.level === 1) return <h1 key={key}>{content}</h1>;
      if (block.level === 2) return <h2 key={key}>{content}</h2>;
      if (block.level === 3) return <h3 key={key}>{content}</h3>;
      return <h4 key={key}>{content}</h4>;
    }
    case "paragraph": {
      // Line breaks inside a paragraph are kept (intake sheets rely on them: "**Porteur :** …").
      const lines = block.text.split("\n");
      return (
        <p key={key}>
          {lines.map((line, n) => (
            <Fragment key={n}>
              {n > 0 ? <br /> : null}
              {renderInline(line, `${key}l${n}`)}
            </Fragment>
          ))}
        </p>
      );
    }
    case "hr":
      return <hr key={key} />;
    case "quote":
      return <blockquote key={key}>{renderInline(block.text, key)}</blockquote>;
    case "table":
      return (
        <div key={key} className="md-table">
          <table>
            <thead>
              <tr>
                {block.header.map((cell, c) => (
                  <th key={c} scope="col">
                    {renderInline(cell, `${key}h${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {block.header.map((_, c) => (
                    <td key={c}>{renderInline(row[c] ?? "", `${key}r${r}c${c}`)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "list": {
      const items = block.items.map((item, n) => (
        <li key={n}>
          {renderInline(item.text, `${key}-${n}`)}
          {item.children ? renderSubList(item.children, `${key}-${n}s`) : null}
        </li>
      ));
      return block.ordered ? (
        <ol key={key} start={block.start !== 1 ? block.start : undefined}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      );
    }
  }
}

function renderSubList(list: { ordered: boolean; items: string[] }, key: string): ReactNode {
  const items = list.items.map((text, n) => <li key={n}>{renderInline(text, `${key}-${n}`)}</li>);
  return list.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
}
