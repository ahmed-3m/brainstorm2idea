#!/usr/bin/env node
// b2i parser module — pure frontmatter and section extraction.
// Zero dependencies; Node >= 18.17 built-ins only.
// Exported for reuse by dogfood projects and external consumers.

import { readFileSync } from 'node:fs';

export function parseFrontmatter(content) {
  const safeContent = String(content || '').replace(/^\uFEFF/, '');
  const match = safeContent.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { meta: {}, body: safeContent };

  const rawMeta = match[1];
  const body = safeContent.slice(match[0].length);
  const meta = {};

  const lines = rawMeta.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;

    const key = trimmed.slice(0, colonIdx).trim();
    if (!key) continue;
    let val = trimmed.slice(colonIdx + 1).trim();

    // Strip inline comments only when outside quotes
    if (val.startsWith('"') || val.startsWith("'")) {
      const quoteChar = val[0];
      // The closing quote is the first one followed only by nothing or a
      // `# comment`, so `"Say "hi" now"` keeps its interior quotes and
      // `"x" # the "wc" tool` still drops the comment.
      let endQuoteIdx = -1;
      for (let i = val.indexOf(quoteChar, 1); i !== -1; i = val.indexOf(quoteChar, i + 1)) {
        const rest = val.slice(i + 1).trim();
        if (rest === '' || rest.startsWith('#')) { endQuoteIdx = i; break; }
      }
      if (endQuoteIdx === -1) endQuoteIdx = val.lastIndexOf(quoteChar);
      if (endQuoteIdx > 0) {
        val = val.slice(1, endQuoteIdx);
      } else {
        val = val.slice(1);
      }
    } else {
      const commentIdx = val.indexOf('#');
      if (commentIdx !== -1) {
        val = val.slice(0, commentIdx).trim();
      }
    }

    meta[key] = val;
  }

  return { meta, body };
}

// Any list marker at the start of a (trimmed) line: - * + bullets or 1. / 1)
// numbering. Shared by the item extractors.
const LIST_MARKER = /^(?:[-*+]|\d+[.)])\s+/;

// Section content normalization: leading blank lines and trailing whitespace
// are stripped, but the first line's own indentation is kept. List nesting is
// meaningful to the checks (a bullet indented under another is a sub-note of
// it; a list indented as a whole is still one list), so it must survive.
const normalizeSectionContent = (text) => text.replace(/^(?:[ \t]*\r?\n)+/, '').replace(/[ \t\r\n]+$/, '');

export function parseSections(body) {
  const safeBody = String(body || '');
  const lines = safeBody.split(/\r?\n/);
  let title = '';
  const sections = {};
  // Headings seen more than once (case-insensitive): the last one wins in
  // `sections`, so callers that care can reject the ambiguity.
  const duplicates = [];
  const seen = new Map(); // lower-cased heading -> the key it was stored under
  let currentSection = null;
  let currentContent = [];
  // A `## Goal` inside a fenced code block is example text, not a section.
  // CommonMark: a fence closes only on a bare marker of the same character, at
  // least as long; "```md" inside an open fence is content, not a closer.
  let fence = null;

  for (const line of lines) {
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const [, marker, rest] = fenceMatch;
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length && /^[ \t]*$/.test(rest)) fence = null;
    }
    if (fence || fenceMatch) {
      if (currentSection) currentContent.push(line);
      continue;
    }

    const h1Match = line.match(/^#\s+(.+)$/);
    if (h1Match && !title) {
      title = h1Match[1].trim();
      continue;
    }

    const h2Match = line.match(/^##\s+(.+)$/);
    if (h2Match) {
      if (currentSection) {
        sections[currentSection] = normalizeSectionContent(currentContent.join('\n'));
      }
      currentSection = h2Match[1].trim().replace(/:\s*$/, '');
      const norm = currentSection.toLowerCase();
      if (seen.has(norm)) {
        if (!duplicates.some((d) => d.toLowerCase() === norm)) duplicates.push(currentSection);
        // The last copy wins whatever its case, so drop the earlier key.
        delete sections[seen.get(norm)];
      }
      seen.set(norm, currentSection);
      currentContent = [];
      continue;
    }

    if (currentSection) {
      currentContent.push(line);
    }
  }

  if (currentSection) {
    sections[currentSection] = normalizeSectionContent(currentContent.join('\n'));
  }

  return { title, sections, duplicates };
}

export function extractListItems(text) {
  if (!text) return [];
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    // Same bullet set `check` accepts (- * +); anchored so prose like
    // "see step 2. below" is not mistaken for a numbered item.
    .filter((l) => LIST_MARKER.test(l))
    .map((l) => l.replace(LIST_MARKER, '').trim())
    .filter(Boolean);
}

/**
 * Top-level list items only. A list line indented deeper than the section's
 * smallest indentation is a sub-note of the item above it, not an item of its
 * own: humans nest clarifications under bullets, and those notes must never
 * count toward a cap, a minimum, the TODO-placeholder gate, a thin-item check
 * or a score. The top level is the SMALLEST indentation among the text's list
 * lines, so a list indented as a whole (under a quote or a parent bullet)
 * still works. An optional `marker` (e.g. a bullet-only or numbered-only
 * pattern) restricts which top-level lines are items, mirroring how
 * `sectionItems` reads Goal, flows and Out of scope. `withNotes` appends each
 * sub-note to its parent item instead of dropping it (export keeps context).
 */
export function extractTopLevelListItems(text, marker, { withNotes = false } = {}) {
  if (!text) return [];
  const rows = [];
  let top = Infinity;
  // Fenced example text is kept in the section for consumers that render it,
  // but its list lines are never items (same fence rules as parseSections).
  let fence = null;
  for (const line of String(text).split(/\r?\n/)) {
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const [, fm, rest] = fenceMatch;
      if (!fence) fence = fm;
      else if (fm[0] === fence[0] && fm.length >= fence.length && /^[ \t]*$/.test(rest)) fence = null;
      continue;
    }
    if (fence) continue;
    const body = line.trimStart();
    const indent = line.length - body.length;
    if (!LIST_MARKER.test(body)) continue;
    rows.push({ body, indent });
    // An empty marker ("- ") never sets the top level, or it would demote the
    // real items to sub-notes. Track the minimum in the loop: spreading a huge
    // array into Math.min overflows the call stack.
    if (body.replace(LIST_MARKER, '').trim() && indent < top) top = indent;
  }
  if (top === Infinity) return [];
  const items = [];
  let lastKept = false;
  for (const { body, indent } of rows) {
    // Deeper-indented bullets and numbered lines are sub-notes of the item
    // above them: ignored by counting, never errors. With `withNotes` (for
    // export) they ride along on their parent as "(note: …)".
    if (indent > top) {
      const note = body.replace(LIST_MARKER, '').trim();
      if (withNotes && lastKept && note) items[items.length - 1] += ` (note: ${note})`;
      continue;
    }
    // With a marker, only that kind of top-level line is an item (Goal
    // bullets, flow numbers); the other kind stays non-content, as before.
    lastKept = false;
    if (marker && !marker.test(body)) continue;
    const item = body.replace(marker || LIST_MARKER, '').trim();
    if (item) {
      items.push(item);
      lastKept = true;
    }
  }
  return items;
}

export function readBriefFile(path) {
  return readFileSync(path, 'utf8');
}

/**
 * Collapse a value onto a single line.
 *
 * A newline ends the current heading/list item, so any user-supplied text that
 * lands in a heading or a bullet must not contain one. Unlike
 * `quoteFrontmatterValue` this leaves quotes intact — headings are parsed
 * verbatim, so there is no need to mutate them.
 */
export function sanitizeInlineText(value) {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

/**
 * Make an arbitrary string safe to interpolate into a quoted frontmatter value.
 *
 * The frontmatter parser stops at the first interior quote and treats a newline
 * as a key/value boundary, so both must be neutralised before interpolation —
 * otherwise a value like `Tool called "x"` silently truncates on read-back.
 */
export function quoteFrontmatterValue(value) {
  return sanitizeInlineText(value).replace(/"/g, "'");
}

