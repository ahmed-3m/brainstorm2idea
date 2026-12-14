#!/usr/bin/env node
import { readFileSync, writeFileSync, unlinkSync, existsSync, mkdirSync, realpathSync, statSync, readdirSync, linkSync, copyFileSync, constants as fsConstants } from 'node:fs';
import { resolve, join, basename, dirname, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter, parseSections, extractListItems, extractTopLevelListItems, quoteFrontmatterValue, sanitizeInlineText } from './parser.mjs';
import { SCHEMA_VERSION, VALID_TEMPLATES } from './constants.mjs';
import { SPARK_CATEGORIES, SPARK_CATALOG, generateBriefFromSpark } from './sparks.mjs';

// Re-export for backward compatibility (tests and external consumers import from engine)
export { parseFrontmatter, parseSections, extractListItems, extractTopLevelListItems, quoteFrontmatterValue, sanitizeInlineText };
export { SCHEMA_VERSION, VALID_TEMPLATES } from './constants.mjs';
export { SPARK_CATEGORIES, SPARK_CATALOG, generateBriefFromSpark } from './sparks.mjs';

export const VERSION = '0.6.0';

// Every CLI command the router accepts. Kept in sync with the router switch
// and asserted against SKILL.md / AGENTS.md by the consistency test suite.
export const CLI_COMMANDS = ['check', 'score', 'spark', 'init', 'dump', 'export', 'handoff', 'list'];

export const HELP = {
  check: `Usage: b2i check [brief|-] [--fix] [--json]\n\nRun 7 hard lint checks on brief.md or stdin (compact verdict, max 3 failure notes).`,
  score: `Usage: b2i score [brief|-] [--json]\n\nCompute 0–100 Doability & Rabbit-Hole score with per-category breakdown.`,
  spark: `Usage: b2i spark [category] [--seed <id>] [--output <path>] [--force] [--json]\n\nBrowse 40 curated prototype archetypes or seed a complete brief.md (--output creates missing parent directories).`,
  init: `Usage: b2i init <name> [--template web|api|cli|worker|library|none] [--output <path>] [--force] [--json]\n\nScaffold a starter brief.md with TODO sections (--output creates missing parent directories; an existing brief is never overwritten unless --force).`,
  dump: `Usage: b2i dump [file|-] [--template web|api|cli|worker|library|none] [--output <path>] [--force] [--json]\n\nDe-noise a raw transcript or dump into a draft brief skeleton (--output creates missing parent directories).`,
  export: `Usage: b2i export [brief|-] [--format prompt|issues|prd|json] [--output <path>] [--json]\n\nExport approved brief to kickoff prompt, GitHub issues, PRD, or JSON.`,
  handoff: `Usage: b2i handoff <dir> [--target i2p|raw] [--brief <path>] [--i2p <path>] [--dry-run] [--json]\n\nPre-flight check and scaffold project into idea2prototype or raw PROTOTYPE.md.`,
  list: `Usage: b2i list [dir] [--json]\n\nPrint schema version (b2i-brief@1) and supported templates, then list briefs found in ./brief.md and ./ideas/*.md (or <dir>/*.md, not recursive): status (ready/draft), score, name, distilled, path — sorted ready first, then score, then name.`,
};

// ANSI terminal colors (strictly disabled in non-TTY or when NO_COLOR is set)
export const useColor = () => {
  if (process.env.NO_COLOR) return false;
  if (process.env.FORCE_COLOR) return true;
  return Boolean(process.stdout && process.stdout.isTTY);
};

export const c = {
  green: (s) => (useColor() ? `\x1b[32m${s}\x1b[0m` : String(s)),
  red: (s) => (useColor() ? `\x1b[31m${s}\x1b[0m` : String(s)),
  yellow: (s) => (useColor() ? `\x1b[33m${s}\x1b[0m` : String(s)),
  cyan: (s) => (useColor() ? `\x1b[36m${s}\x1b[0m` : String(s)),
  dim: (s) => (useColor() ? `\x1b[2m${s}\x1b[0m` : String(s)),
  bold: (s) => (useColor() ? `\x1b[1m${s}\x1b[0m` : String(s)),
};

export const RABBIT_HOLES = [
  { pattern: /\b(oauth2?|oidc|saml|sso|auth(?:entication|orization)?)\b/i, label: 'OAuth/SSO', fix: 'use auth-local or mocked session context for v0' },
  { pattern: /\b(stripe|paypal|payment gateway|billing|payment)\b/i, label: 'Payment gateway', fix: 'stub checkout with a local mock webhook' },
  { pattern: /\b(kubernetes|k8s|microservices?|multi-region|kafka)\b/i, label: 'Distributed infra', fix: 'run single-process with local JSON/SQLite storage' },
  { pattern: /\b(webrtc|blockchain|fine-tun(?:e|ing)|custom neural net)\b/i, label: 'Heavy/niche tech', fix: 'mock pipeline with deterministic fixtures' },
  { pattern: /\b(full-text search|elasticsearch|fuzzy search|semantic search)\b/i, label: 'Complex search', fix: 'use simple case-insensitive substring matching' },
  { pattern: /\b(multi.?tenant|multitenant|cross.?tenant|per.?tenant)\b/i, label: 'Multi-tenancy', fix: 'single-tenant prototype with hard-coded org context' },
  { pattern: /\b(native app|mobile app|ios|android)\b/i, label: 'Native app', fix: 'web or CLI prototype first; mobile is v1' },
  { pattern: /\b(real.?time (video|audio)|live stream|video call|video chat)\b/i, label: 'Real-time media', fix: 'mock media with static fixtures or text-only fallback' },
  // Modern traps, still phrase-shaped so everyday words stay quiet: bare
  // "sync", "map", "notification(s)", "collaborate", "realtime" and "offline"
  // ("sync my calendar", "map the data", "an email notification") never fire.
  { pattern: /\b(offline-first|conflict resolution|(?:two|2)[ -]way syncs?|sync(?:s|ed|ing)? across devices|CRDTs?|operational transforms?|operational transformations?)\b/i, label: 'Offline sync', fix: 'single device with last-write-wins; no sync in v0' },
  { pattern: /\b(real[- ]?time collaborations?|real[- ]?time collaborative|collaborative editing|collaborative editors?|co-editing|live cursors?|multiplayer editing)\b/i, label: 'Real-time collaboration', fix: 'one editor at a time; refresh to see others\' changes' },
  { pattern: /\b(push notifications?|web push|APNs|FCM)\b/i, label: 'Push notifications', fix: 'show an in-app badge or a log line instead' },
  { pattern: /\b(geocod(?:e|es|ed|ing)|geofenc(?:e|es|ed|ing)|marker clustering|clustered markers|map tiles|turn[- ]by[- ]turn|routing engines?)\b/i, label: 'Maps/geo', fix: 'a list sorted by distance, or a static map image' },
];

// Scope that crosses a trust boundary: something acts with a credential on
// input it did not write. Matched against active scope (name, distilled, Goal,
// flows); a hit asks for TRUST: lines, never a score deduction. Word-bounded and
// phrase-shaped so "push notifications" or "token counts" stay quiet.
export const TRUST_TRIGGERS = [
  // "merges it" counts only after a PR in the same clause ("merges it with defaults" is
  // config), and never "into" anything but a branch ("merge them into a digest" is data).
  { pattern: /\b(?:auto[- ]?merg(?:e|es|ed|ing)|merg(?:e|es|ed|ing)\s+(?:the\s+|a\s+|its\s+|their\s+)?(?:PRs?|pull\s+requests?|MRs?|merge\s+requests?)|(?:PRs?|pull\s+requests?|MRs?)\b[^.\n;]{0,40}\bmerg(?:e|es|ed|ing)\s+(?:it|them)(?!\s+into\s+(?!(?:main|master|(?:the\s+)?(?:default\s+|main\s+)?branch)\b))|land(?:s|ed|ing)?\s+(?:the\s+|a\s+|its\s+|their\s+)?(?:PRs?|pull\s+requests?|MRs?)|(?:git|force)[- ]push(?:es|ed|ing)?|push(?:es|ed|ing)?\s+(?:[\w'-]+\s+){0,3}to\s+(?:main|master|origin|remote|prod(?:uction)?|(?:(?:a|the|its|their|our)\s+)?(?:[\w-]+(?:'s?)?\s+)?branch)|commit(?:s|ted|ting)?\b[^.\n;]{0,30}\bto\s+(?:main|master|the\s+(?:default|main)\s+branch)|ship(?:s|ped|ping)?\b[^.\n;]{0,30}\bto\s+(?:prod(?:uction)?|main|master)|deploy(?:s|ed|ing|ments?)?|releas(?:e|es|ed|ing)\s+(?:it\s+)?to\s+(?:npm|pypi|prod(?:uction)?|users)|publish(?:es|ed|ing)?\s+(?:it\s+|the\s+package\s+)?to\s+(?:npm|pypi|the\s+registry))\b/i, label: 'merge/deploy' },
  { pattern: /\b(?:credentials?|api[ _-]?keys?|(?:access|auth|bearer|refresh|personal\s+access|deploy|bot|github|npm)[ _-]?tokens?|client\s+secrets?|private\s+keys?|ssh\s+keys?|secrets?\s+(?:managers?|stores?|vaults?)|(?:their\s+own|your\s+own|bring[- ]your[- ]own|BYO)[\s-]+(?:API[\s-]+)?keys?|(?:OpenAI|Anthropic|Gemini|LLM)[\s-]+(?:API[\s-]+)?keys?)\b/i, label: 'credentials' },
  // Env-var names and PATs are matched case-sensitively, so "next_token" cursors and "pat" stay quiet;
  // "PAT testing" is appliance safety testing, not a token.
  { pattern: /\b(?:[A-Z][A-Z0-9_]*_(?:TOKEN|API_KEY|SECRET)|PATs?(?![\s-]+test))\b/, label: 'credentials' },
  // Up to 3 words may sit between the verb and what runs ("runs only the new tests"),
  // but never a clause break or "of" ("a running count of failed tests").
  { pattern: /\b(?:run|runs|running|ran|execut(?:e|es|ed|ing))\s+(?:(?!(?:and|or|but|then|than|not|without|against|of|on|in|at|for|with)\b)[\w'-]+\s+){0,3}(?:tests|test\s+(?:suites?|commands?)|code(?![\s-]+(?:formatt\w*|style\w*|review\w*|lint\w*|coverage|search\w*|quality|snippets?|blocks?|highlight\w*)\b)|scripts?|patch(?:es)?|shell(?:\s+commands?)?|arbitrary\s+commands?)\b/i, label: 'runs code' },
  // Software agents only: "travel agent" or "booking agent" is not a trust boundary.
  { pattern: /\b(?:agentic|(?:AI|LLM|coding|code|autonomous|software|dev|chat|GPT|Claude|Codex|browser|computer[- ]use|MCP|sub|multi)[\s-]*agents?(?![\s-]+(?:outputs?|responses?|payloads?|transcripts?|logs?|evals?)\b)|agents?\s+(?:loop|runtime|framework|harness|SDK|tools?))\b/i, label: 'agent' },
  { pattern: /\bwebhooks?\b/i, label: 'webhook' },
  { pattern: /\b(?:CI(?:\/CD)?|continuous\s+integration|GitHub\s+Actions?|(?:CI|GitHub|Actions)\s+workflows?|\.github\/workflows|workflow\s+(?:runs?|files?|jobs?|dispatch))\b/i, label: 'CI/workflow' },
  { pattern: /\b(?:payments?|payouts?|billing|stripe|paypal|refunds?|charg(?:e|es|ing)\s+(?:the\s+)?(?:cards?|customers?|users?))\b/i, label: 'payment' },
];

// An Out-of-scope bullet naming one of these is cutting a safety control, not a feature.
const SAFETY_CONTROL = /\b(?:sandbox(?:ed|es|ing)?|isolat(?:e|ed|es|ing|ion)|containers?|containeri[sz](?:e|ed|ation)|untrusted\s+(?:code|input)|least[- ]privilege|permissions?|secrets?)\b/i;

// Phrases that justify merging two products into one ("doing both jobs"). Kept
// narrow: "handles both CSV and JSON" or "an all-in-one HTML file" is one product.
const MERGED_PRODUCTS = /\b(?:both\s+(?:jobs|halves|products)|two\s+(?:tools|products|apps)\s+in\s+one|all[- ]in[- ]one\s+(?:tool|app|platform|suite|solution)|one\s+(?:tool|app|cli|product)\s+(?:that|which|to)\s+(?:does|do|handles?)\s+(?:both|everything))\b/i;

// The brief's own words saying the idea is offline, not a software prototype.
// "a social problem, not software" or "tickets for a physical event" is not that.
const PHYSICAL_IDEA = /\bnot\s+(?:a\s+)?software[- ]prototype(?:able)?\b|\bnot\s+a\s+software\s+(?:idea|project|product)\b|\bnon[- ]software\s+(?:idea|project|product)\b/i;

// Active scope as the rabbit-hole and trust matchers should read it: sample data
// (quoted strings inside code spans such as `parse('svc=payments')`, key=value
// tokens) and "no"/"zero" mentions ("zero API keys", "no auth") name things the
// prototype does not do. Code spans themselves stay: `deploy(target)` is scope.
// Only "no"/"zero" negate: "never merges PRs without CI" and "does not deploy
// until tests pass" still merge, deploy and run CI. A negation ends at the clause
// ("No auth. Stripe checkout" keeps Stripe), and "zero trust" is affirmative.
const NEGATED = /\b(?:no|zero(?![ \t]+trust\b))\b(?:[ \t]+(?!(?:and|or|but|then|except|only|just|until|unless)\b)[\w'-]+){1,2}/gi;
export function scrubScope(text) {
  return String(text || '')
    .replace(/`[^`\n]*`/g, (span) => span.replace(/"[^"\n]*"|'[^'\n]*'/g, ' '))
    .replace(/\b[\w.-]+=(?:"[^"\n]*"|'[^'\n]*'|\S+)/g, ' ')
    .replace(NEGATED, ' ');
}

// An Out-of-scope bullet that cuts only the real version of something the active
// scope still mocks ("Real payments — represented by a mock ledger"). The bullet
// must name the substitute; "real" alone is too common to count.
const MOCK_MARKER = /\b(?:mock(?:s|ed|ing)?|simulat(?:e|es|ed|ion|or)|stub(?:s|bed)?|fake|dummy)\b/i;
const SUBSTITUTE = /\b(?:mock(?:s|ed|ing)?|simulat(?:e|es|ed|ion|or)|stub(?:s|bed)?|fake|dummy|(?:represented|replaced)\s+by|stand-?ins?)\b/i;
const SUBSTITUTE_FILLER = /^(?:with|that|this|from|only|local|real|data|calls?|instead)$/i;
// The substitute the bullet names ("a mock ledger") must be the one Goal/flows
// build: a mock JSON server does not make "Auth: replaced by a fake header" mocked.
const mocksTheCut = (bullet, activeScope) => {
  const m = SUBSTITUTE.exec(bullet);
  if (!m || !MOCK_MARKER.test(activeScope)) return false;
  // Words of 4+ letters, plus short acronyms such as API or UI.
  const words = (bullet.slice(m.index + m[0].length).match(/\b(?:[a-z]{4,}|[A-Z]{2,3})\b/gi) || [])
    .filter((w) => !MOCK_MARKER.test(w) && !SUBSTITUTE_FILLER.test(w));
  return words.some((w) => new RegExp(`\\b${w}`, 'i').test(activeScope));
};

// A TODO scaffold item (init/dump drafts): never content. Same rule
// filledItems applies to Alternatives/Invariants.
// The scaffold form is "TODO:" (or a bare "TODO"); real content that starts
// with the word ("Todo list for a team") is not a placeholder.
const isTodoPlaceholder = (item) => /^TODO(?::|$)/i.test(String(item || '').trim());

// The hard errors validateBrief emits for TODO placeholders in Goal, flows,
// Out of scope or distilled: a draft may fail check, but only on these.
const PLACEHOLDER_ERROR = /TODO placeholder/;

// Words an item is worth; a backtick code span (`deploy(target)`) is one word.
const countWords = (text) => {
  let codeSpans = 0;
  const rest = String(text || '').replace(/`[^`\n]*`/g, () => {
    codeSpans += 1;
    return ' ';
  });
  return codeSpans + (rest.match(/\S+/g) || []).length;
};

// Items of a section as its own check reads them: marker stripped, text kept.
// Only TOP-LEVEL items count — a deeper-indented bullet or numbered line is a
// sub-note of the item above it, ignored by counting and never an error — and
// the top level is the smallest indentation among the section's list lines,
// so a list indented as a whole still works. extractTopLevelListItems is the
// one place that knows this rule.
const BULLET_LINE = /^[-*+]\s+/;
const NUMBERED_LINE = /^\d+[.)]\s+/;
const sectionItems = (content, marker) => extractTopLevelListItems(content, marker);

const placeholderError = (check, count) =>
  `${check}: ${count} TODO placeholder${count === 1 ? '' : 's'} left (fill it in or delete it)`;

// ---------------------------------------------------------------------------
// 7 Hard Checks Validator
// ---------------------------------------------------------------------------

export function validateBrief(content, options = {}) {
  const errors = [];
  const warnings = [];

  const { meta, body } = parseFrontmatter(content);
  const { title, sections, duplicates } = parseSections(body);
  // A duplicated heading is ambiguous: only the last copy would be checked.
  const duplicateOf = (pattern) => duplicates.find((d) => pattern.test(d));
  // Frontmatter must open on line 1; after blank lines it is read as body text.
  const frontmatterNotOnLine1 =
    Object.keys(meta).length === 0 && /^﻿?(?:[ \t]*\r?\n)+---\r?\n/.test(String(content || ''));

  // Helper to find section case-insensitively
  function getSection(pattern) {
    const key = Object.keys(sections).find((k) => pattern.test(k));
    return key ? { key, content: sections[key] } : null;
  }

  // 1. schema
  if (frontmatterNotOnLine1) {
    errors.push('schema: frontmatter must start on line 1 (blank lines precede the opening ---; check --fix removes them)');
  } else if (!meta.schema) {
    errors.push('schema: missing frontmatter schema (expected b2i-brief@1)');
  } else if (meta.schema !== SCHEMA_VERSION) {
    warnings.push(`schema drift: "${meta.schema}" differs from engine schema "${SCHEMA_VERSION}"`);
  }

  // 2. name (first H1)
  if (!title) {
    errors.push('name: missing H1 title (# Title)');
  }

  // 3. template
  const allowedTemplates = options?.templates ? options.templates : VALID_TEMPLATES;
  if (!meta.template) {
    errors.push(`template: missing template (must be one of: ${allowedTemplates.join(', ')})`);
  } else if (!allowedTemplates.includes(meta.template.toLowerCase())) {
    errors.push(`template: invalid "${meta.template}" (must be one of: ${allowedTemplates.join(', ')})`);
  }

  // 4. goal (1-3 bullets; TODO placeholders never count toward the minimum)
  const goalSec = getSection(/^Goal$/i);
  const goalItems = sectionItems(goalSec?.content, BULLET_LINE);
  const goalTodos = goalItems.filter(isTodoPlaceholder);
  if (!goalSec) {
    errors.push('goal: missing ## Goal section');
  } else if (duplicateOf(/^Goal$/i)) {
    errors.push('goal: duplicate ## Goal sections (merge them into one)');
  } else if (goalTodos.length > 0) {
    errors.push(placeholderError('goal', goalTodos.length));
  } else if (goalItems.length === 0) {
    errors.push('goal: 0 bullets found (expected 1-3)');
  } else if (goalItems.length > 3) {
    errors.push(`goal: ${goalItems.length} bullets, max 3`);
  }

  // 5. core flows (1-3 numbered items, allows 'Public API' for library template)
  const flowsSec = getSection(/^(Core flows|Public API)$/i);
  const flowItems = sectionItems(flowsSec?.content, NUMBERED_LINE);
  const flowTodos = flowItems.filter(isTodoPlaceholder);
  if (!flowsSec) {
    errors.push('flows: missing ## Core flows section');
  } else if (duplicateOf(/^(Core flows|Public API)$/i)) {
    errors.push(`flows: duplicate ## ${flowsSec.key} sections (merge them into one)`);
  } else if (Object.keys(sections).filter((k) => /^(Core flows|Public API)$/i.test(k)).length > 1) {
    // Consumers read one flows section, so the other would be silently dropped.
    errors.push('flows: both ## Core flows and ## Public API present (keep one)');
  } else if (flowTodos.length > 0) {
    errors.push(placeholderError('flows', flowTodos.length));
  } else if (flowItems.length === 0) {
    errors.push('flows: 0 numbered flows found (expected 1-3 numbered items, e.g. "1. ..." or "1) ...")');
  } else if (flowItems.length > 3) {
    errors.push(`flows: ${flowItems.length} flows, max 3`);
  }

  // 6. out of scope (>= 1 non-empty bullet; TODO placeholders never count)
  const outOfScopeSec = getSection(/^Out of scope$/i);
  const oosItems = sectionItems(outOfScopeSec?.content, BULLET_LINE);
  const oosTodos = oosItems.filter(isTodoPlaceholder);
  if (!outOfScopeSec) {
    errors.push('out-of-scope: missing ## Out of scope section');
  } else if (duplicateOf(/^Out of scope$/i)) {
    errors.push('out-of-scope: duplicate ## Out of scope sections (merge them into one)');
  } else if (oosTodos.length > 0) {
    errors.push(placeholderError('out-of-scope', oosTodos.length));
  } else if (oosItems.length === 0) {
    errors.push('out-of-scope: at least 1 bullet required');
  }

  // 7. distilled (non-empty, <= 200 chars — code points, so one emoji is one char)
  const distilledValue = String(meta.distilled || '').trim();
  const distilledLen = [...distilledValue].length;
  if (distilledLen === 0) {
    errors.push('distilled: missing or empty distilled one-liner in frontmatter');
  } else if (isTodoPlaceholder(distilledValue)) {
    errors.push('distilled: still a TODO placeholder');
  } else if (distilledLen > 200) {
    errors.push(`distilled: ${distilledLen} chars, max 200`);
  }

  // Thin content: an item too short to build from (or to cut anything with)
  // is a warning, never a failure. TODO placeholders are already an error
  // above; only real items warn.
  for (const item of goalItems) {
    if (!isTodoPlaceholder(item) && countWords(item) < 3) {
      warnings.push(`thin: "${snip(item)}" is too short to build from; say who does what`);
    }
  }
  for (const item of flowItems) {
    if (!isTodoPlaceholder(item) && countWords(item) < 3) {
      warnings.push(`thin: "${snip(item)}" is too short to build from; say who does what`);
    }
  }
  for (const item of oosItems) {
    if (!isTodoPlaceholder(item) && countWords(item) < 2) {
      warnings.push(`thin: "${snip(item)}" is too short to cut scope; say what is excluded`);
    }
  }

  // Soft Warnings
  for (const d of duplicates) {
    if (!/^(Goal|Core flows|Public API|Out of scope)$/i.test(d)) {
      warnings.push(`duplicate ## ${d} section: only the last one is used`);
    }
  }
  const risksSec = getSection(/^(Risks & assumptions|Risks and assumptions)$/i);
  if (risksSec && risksSec.content) {
    const lines = risksSec.content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^[-*+]\s+/.test(l));
    for (const l of lines) {
      if (!/^[-*+]\s+(RISK:|ASSUMPTION:|TRUST:)/i.test(l)) {
        warnings.push(`risks & assumptions: bullet "${l.slice(0, 40)}..." should prefix with RISK:, ASSUMPTION: or TRUST:`);
        break;
      }
    }
  }

  const notesSec = getSection(/^Notes$/i);
  if (notesSec && notesSec.content) {
    const noteBullets = notesSec.content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^[-*+]\s+.+/.test(l));
    if (noteBullets.length > 6) {
      warnings.push(`notes: ${noteBullets.length} bullets, recommended max 6`);
    }
  }

  // Invariants: rules every flow must obey. Optional, and never counted toward the 3-flow cap.
  const invariantCount = filledItems(getSection(/^Invariants$/i)?.content).length;
  if (invariantCount > 5) {
    warnings.push(`invariants: ${invariantCount} bullets, recommended max 5`);
  }

  // Demo / First test: optional "done when" and kill-criterion sections (1-2
  // bullets each). Neither is required and TODO placeholders never count, so
  // only an over-long filled section warns; there is no "missing" warning.
  for (const [label, pattern] of [['demo', /^Demo$/i], ['first test', /^First test$/i]]) {
    const count = filledItems(getSection(pattern)?.content).length;
    if (count > 2) {
      warnings.push(`${label}: ${count} bullets, keep it to 1-2`);
    }
  }

  // Two-product smell soft warning (advisory only)
  const goalBullets = goalItems;
  const twoProductCandidates = [...goalBullets, (meta.distilled || '').trim()].filter(Boolean);
  // A merged idea is often justified rather than joined: "one CLI doing both jobs".
  // Alternatives count only after "Differs by:", where the brief describes itself.
  const mergeCandidates = [
    title,
    meta.distilled,
    ...extractListItems(getSection(/^(Core flows|Public API)$/i)?.content),
    ...extractListItems(getSection(/^Notes$/i)?.content),
    ...extractListItems(getSection(/^Alternatives$/i)?.content).map((b) => b.split(/\bDiffers by:/i)[1]),
  ].filter(Boolean);
  const mergeHit = [...goalBullets, ...mergeCandidates].map((t) => MERGED_PRODUCTS.exec(t)).find(Boolean);
  const smellCandidate =
    twoProductCandidates.find(
      (t) => /\b(?:and also|but also|as well as)\b/i.test(t) || /\bboth\b[^.]{0,60}\band\b/i.test(t)
    ) || (mergeHit && mergeHit.input.slice(mergeHit.input.lastIndexOf(' ', mergeHit.index - 2) + 1));
  if (smellCandidate) {
    const snippet = smellCandidate.trim().slice(0, 40);
    warnings.push(`two-product smell: "${snippet}…" joins two deliverables — brief one product and park the other in ## Out of scope`);
  }

  // A brief that itself says the idea is physical but still picks a software template.
  if ((meta.template || '').toLowerCase() !== 'none') {
    // Out of scope and Alternatives are left out: "Physical store sync" there is a cut, not the idea.
    const ownWords = [meta.distilled, ...[/^Goal$/i, /^Risks/i, /^Notes$/i].map((re) => getSection(re)?.content)];
    if (ownWords.some((t) => PHYSICAL_IDEA.test(t || ''))) {
      warnings.push('physical idea: the brief says the idea itself is not software; template: none (brief-only) is the default, and a software reframe needs the human\'s yes');
    }
  }

  // Judgment checks: warnings beside the 7 hard checks, never failures.
  const judgment = judgeBrief({ getSection, title, distilled: meta.distilled }, warnings);

  const passed = 7 - errors.length;
  const ok = errors.length === 0;

  return {
    ok,
    passed,
    total: 7,
    errors,
    warnings,
    meta: {
      schema: meta.schema ?? '',
      template: (meta.template ?? '').toLowerCase(),
      name: title,
      distilled: (meta.distilled ?? '').trim(),
    },
    sections,
    judgment,
  };
}

// List items that carry content: init/dump scaffold TODO placeholders don't
// count, and a sub-note under a TODO item does not make that item filled (the
// top-level rule again — one place, extractTopLevelListItems).
const filledItems = (text) => extractTopLevelListItems(text).filter((b) => !isTodoPlaceholder(b));

const snip = (s, n = 40) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * What the doability score cannot see. `b2i score` measures shape only, so a
 * well-formed clone of an existing tool scores 100. These checks push their
 * findings onto `warnings` and return a compact verdict per check.
 */
function judgeBrief({ getSection, title, distilled }, warnings) {
  // Prior art: the nearest existing tools, and how this brief differs from each.
  let alternatives = 'ok';
  const altSec = getSection(/^Alternatives$/i);
  if (!altSec) {
    alternatives = 'missing';
    warnings.push('alternatives: no ## Alternatives section; the score checks shape, not whether this already exists');
  } else {
    const alts = filledItems(altSec.content);
    const undiffered = alts.find((b) => !/\bDiffers by:/i.test(b));
    if (alts.length < 2) {
      alternatives = 'thin';
      warnings.push(`alternatives: ${alts.length} bullet${alts.length === 1 ? '' : 's'}, name the 2-3 nearest existing tools as "- <Name>: <what it does>. Differs by: <how this differs>"`);
    } else if (undiffered) {
      alternatives = 'thin';
      warnings.push(`alternatives: "${snip(undiffered)}" has no "Differs by:"; say how this brief differs`);
    }
  }

  // Trust boundaries: scope that merges, deploys, holds credentials or runs code
  // needs TRUST: lines saying who acts on what, and why that is safe.
  const activeScope = scrubScope(
    [title, distilled, getSection(/^Goal$/i)?.content, getSection(/^(Core flows|Public API)$/i)?.content]
      .filter(Boolean)
      .join('\n')
  );
  const trustTriggers = [...new Set(TRUST_TRIGGERS.filter((t) => t.pattern.test(activeScope)).map((t) => t.label))];
  // Same heading match as score and export, so a plain "## Risks" counts too.
  const trustLines = filledItems(getSection(/^Risks/i)?.content).filter((b) => /^TRUST:/i.test(b));
  let trust = 'n/a';
  const scopedOutSafety = [];
  if (trustTriggers.length > 0) {
    trust = trustLines.length > 0 ? 'ok' : 'missing';
    if (trust === 'missing') {
      warnings.push(`trust: ${trustTriggers.join(', ')} in scope, no TRUST: line; say who acts with which credential, what untrusted input reaches it, what crosses a process boundary, and who configures it`);
    }
    // A cut control is answered only by a TRUST: line naming that same control.
    const answered = new Set(trustLines.flatMap(safetyControlsIn));
    for (const b of safetyBulletsOf(getSection(/^Out of scope/i)?.content)) {
      if (safetyControlsIn(b).some((k) => answered.has(k))) continue;
      scopedOutSafety.push(b);
      warnings.push(`out-of-scope safety: "${b}" is a safety control, not a feature; keep it or add a TRUST: line saying how v0 is safe without it`);
    }
  }

  // Demo / First test: the observable "done when" outcome and the cheapest
  // test of the riskiest assumption. Optional sections; a missing one never
  // warns or fails — it only reports 'missing' so score can tip it.
  const demo = filledItems(getSection(/^Demo$/i)?.content);
  const firstTest = filledItems(getSection(/^First test$/i)?.content);

  return { alternatives, trust, trustTriggers, scopedOutSafety, demo: demo.length > 0 ? 'ok' : 'missing', firstTest: firstTest.length > 0 ? 'ok' : 'missing' };
}

const safetyBulletsOf = (outOfScope) => extractListItems(outOfScope).filter((b) => SAFETY_CONTROL.test(b));

// The safety controls a line names, folded to one key per family
// ("Sandboxed" and "sandbox" -> "sandb", "containers" -> "conta").
const safetyControlsIn = (line) =>
  [...line.matchAll(new RegExp(SAFETY_CONTROL.source, 'gi'))].map((m) => m[0].toLowerCase().slice(0, 5));

// ---------------------------------------------------------------------------
// Doability & Rabbit-Hole Scorer (b2i score)
// ---------------------------------------------------------------------------

export function scoreBrief(content) {
  const emptyCategories = {
    scope: { score: 0, max: 30, outOfScopeBullets: 0, thinOutOfScope: 0 },
    rabbitHoles: { score: 0, max: 40, detected: [], acknowledged: [], mitigated: [], mocked: [] },
    alignment: { score: 0, max: 30, risksTagged: false, notesLean: false, templateMismatch: null, thinItems: false },
  };

  const valid = validateBrief(content);
  if (!valid.ok) {
    return {
      ok: false,
      score: 0,
      grade: 'INVALID',
      notes: valid.errors,
      breakdown: { scope: 0, rabbitHoles: 0, alignment: 0 },
      categories: emptyCategories,
      warnings: valid.warnings,
      tips: ['Fix the 7 check errors first before scoring doability.'],
      meta: valid.meta,
      judgment: valid.judgment,
    };
  }

  const { sections, meta } = valid;
  const getSec = (pattern) => {
    const k = Object.keys(sections).find((key) => pattern.test(key));
    return k ? sections[k] : '';
  };
  const outOfScope = getSec(/^Out of scope/i);
  const goal = getSec(/^Goal/i);
  const flows = getSec(/^(Core flows|Public API)/i);

  // 1. Scope Cut Score (30 pts max) — thin one-word bullets cut nothing, so
  // only non-thin Out of scope bullets count toward the boundary.
  const oosItems = sectionItems(outOfScope, BULLET_LINE);
  const oosBullets = oosItems.length;
  const thinOutOfScope = oosItems.filter((item) => !isTodoPlaceholder(item) && countWords(item) < 2);
  const solidOosBullets = oosBullets - thinOutOfScope.length;
  let scopeScore = 0;
  if (solidOosBullets >= 2) scopeScore = 30;
  else if (solidOosBullets === 1) scopeScore = 15;

  // 2. Rabbit-Hole Immunity (40 pts max)
  // Top-level Goal and flow items only: an indented sub-note ("- Consider
  // push notifications" under a Goal) is a note, as in check, not scope.
  const activeScope = scrubScope(
    [meta.name, ...sectionItems(goal, BULLET_LINE), ...sectionItems(flows, NUMBERED_LINE)].join('\n')
  );
  const detectedRabbitHoles = [];
  const acknowledgedRabbitHoles = [];
  const mitigatedRabbitHoles = [];
  const mockedRabbitHoles = [];
  // An acknowledged rabbit hole: a RISK:/ASSUMPTION: line in Risks &
  // assumptions matches the same RABBIT_HOLES pattern, so the author has
  // already named it (usually to call the match a false alarm). Naming it
  // costs 5 points instead of 15 — cutting it in Out of scope is still the
  // full-credit answer. A TRUST: line is about who acts, not about the hit.
  const risksContent = getSec(/^Risks/i);
  const ackLines = risksContent
    ? risksContent
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => /^[-*+]\s+(RISK:|ASSUMPTION:)/i.test(l))
    : [];
  // With a trust boundary in scope, a scoped-out safety control is a gap, not a
  // mitigation: those bullets never credit a rabbit hole as quarantined.
  const safetyCut = new Set(valid.judgment.trustTriggers.length > 0 ? safetyBulletsOf(outOfScope) : []);
  const mitigatingLines = outOfScope
    .split(/\r?\n/)
    .filter((l) => l.trim() && !safetyCut.has(extractListItems(l)[0]));

  // Active scope wins: "Stripe checkout" in Core flows is a live rabbit hole even
  // when "PayPal" is listed in Out of scope (both match the payments pattern).
  // A cut of only the real thing while Goal/flows keep a mock is not a cut: the
  // mock is still built, so it is reported as mocked (no deduction, no credit).
  for (const rh of RABBIT_HOLES) {
    if (rh.pattern.test(activeScope)) {
      detectedRabbitHoles.push(rh);
      if (ackLines.some((l) => rh.pattern.test(l))) acknowledgedRabbitHoles.push(rh);
      continue;
    }
    const cuts = mitigatingLines.filter((l) => rh.pattern.test(l));
    if (cuts.length === 0) continue;
    if (cuts.every((l) => mocksTheCut(l, activeScope))) mockedRabbitHoles.push(rh);
    else mitigatedRabbitHoles.push(rh);
  }

  // 5 points per acknowledged hit, 15 per unacknowledged one, floored at 0.
  const unacknowledgedCount = detectedRabbitHoles.length - acknowledgedRabbitHoles.length;
  const penalty = acknowledgedRabbitHoles.length * 5 + unacknowledgedCount * 15;
  const rabbitHoleScore = Math.max(0, 40 - penalty);

  // 3. Template-Flow Alignment & Risk Awareness (30 pts max)
  let alignmentScore = 15; // base for valid template
  const risksTagged = Boolean(risksContent) && /[-*+]\s+(ASSUMPTION:|RISK:)/i.test(risksContent);
  if (risksTagged) alignmentScore += 10;
  const notesContent = getSec(/^Notes$/i);
  const notesBulletCount = notesContent
    ? notesContent.split(/\r?\n/).filter((l) => /^[-*+]\s+.+/.test(l.trim())).length
    : 0;
  const notesLean = !notesContent || notesBulletCount <= 6;
  if (notesLean) alignmentScore += 5;

  // Template mismatch heuristic
  let templateMismatch = null;
  if (meta.template === 'cli' && /\b(browser|html|css|dom|react|component)\b/i.test(flows)) {
    templateMismatch = 'template "cli" describes browser/DOM elements in flows';
    alignmentScore = Math.max(0, alignmentScore - 10);
  } else if (meta.template === 'library') {
    const hasApiSection = Object.keys(sections).some((k) => /^Public API$/i.test(k));
    const hasApiKeywords = /\b(function|export|api|method|class|module)\b/i.test(flows);
    const hasFunctionSignatures = /\w+\s*\([^)]*\)/.test(flows);
    if (!hasApiSection && !hasApiKeywords && !hasFunctionSignatures) {
      templateMismatch = 'template "library" should describe exported functions/API in flows';
      alignmentScore = Math.max(0, alignmentScore - 5);
    }
  }

  // Thin Goal/flow items: too few words to build from, so the brief does not
  // yet say who does what. Sub-notes are not items, so only top-level items
  // are checked (the same items the caps count).
  const thinItems = [...sectionItems(goal, BULLET_LINE), ...sectionItems(flows, NUMBERED_LINE)].some(
    (item) => !isTodoPlaceholder(item) && countWords(item) < 3
  );
  if (thinItems) alignmentScore = Math.max(0, alignmentScore - 10);

  const totalScore = Math.min(100, Math.max(0, scopeScore + rabbitHoleScore + alignmentScore));

  let letterGrade = 'F';
  if (totalScore >= 90) letterGrade = 'A';
  else if (totalScore >= 80) letterGrade = 'B';
  else if (totalScore >= 70) letterGrade = 'C';
  else if (totalScore >= 60) letterGrade = 'D';

  let grade = 'HIGH RISK';
  // The word follows the letter, so a 75 reads C, not "GOOD": A (>=90)
  // EXCELLENT, B (>=80) GOOD, C and D (>=60) MODERATE, F (<60) HIGH RISK.
  if (totalScore >= 90) grade = 'EXCELLENT';
  else if (totalScore >= 80) grade = 'GOOD';
  else if (totalScore >= 60) grade = 'MODERATE';

  const tips = [];
  for (const drh of detectedRabbitHoles) {
    if (acknowledgedRabbitHoles.includes(drh)) {
      tips.push(`◑ Acknowledged ${drh.label}: named in Risks (-5 pts)`);
    } else {
      tips.push(`⚠️ Detected ${drh.label}: ${drh.fix} (-15 pts); or name it in a RISK: line if it is a false alarm (-5)`);
    }
  }
  for (const mrh of mitigatedRabbitHoles) {
    tips.push(`✓ Mitigated ${mrh.label}: explicitly marked in Out of scope`);
  }
  for (const krh of mockedRabbitHoles) {
    tips.push(`◐ Mocked ${krh.label}: Out of scope cuts only the real one, Goal/flows still build a mock; it costs a flow, keep it only if it is the demo (score unchanged)`);
  }
  if (solidOosBullets < 2) {
    tips.push('💡 Add ≥2 non-goals to ## Out of scope to strengthen the prototype boundary.');
  }
  if (thinItems) {
    tips.push('💡 Thin Goal/flow items (under 3 words): say who does what so it can be built (-10 pts).');
  }
  if (templateMismatch) {
    tips.push(`💡 Alignment notice: ${templateMismatch}`);
  }
  const twoProductWarn = valid.warnings.find((w) => w.startsWith('two-product smell: '));
  if (twoProductWarn) {
    tips.push(`💡 Two-product smell: ${twoProductWarn.slice('two-product smell: '.length)}`);
  }
  const physicalWarn = valid.warnings.find((w) => w.startsWith('physical idea: '));
  if (physicalWarn) {
    tips.push(`💡 Physical idea: ${physicalWarn.slice('physical idea: '.length)}`);
  }
  for (const cut of valid.judgment.scopedOutSafety) {
    tips.push(`⚠️ Out-of-scope safety: "${snip(cut)}" is a safety control; keep it or add a TRUST: line (score unchanged)`);
  }
  if (valid.judgment.trustTriggers.length > 0 && filledItems(getSec(/^Invariants$/i)).length === 0) {
    tips.push('💡 Trust boundary in scope: add ## Invariants (≤5 rules every flow must obey, e.g. "the change being judged never edits its own gate").');
  }
  if (valid.judgment.demo === 'missing') {
    tips.push('💡 Add ## Demo: one observable "done when" line, so you know when the prototype works.');
  }

  return {
    ok: true,
    score: totalScore,
    grade,
    letterGrade,
    breakdown: {
      scope: scopeScore,
      rabbitHoles: rabbitHoleScore,
      alignment: alignmentScore,
    },
    // Structured per-category detail: same numbers as `breakdown` plus the
    // evidence they were derived from, so agents can act on sub-scores
    // without re-parsing human-readable tips.
    categories: {
      scope: {
        score: scopeScore,
        max: 30,
        outOfScopeBullets: oosBullets,
        thinOutOfScope: thinOutOfScope.length,
      },
      rabbitHoles: {
        score: rabbitHoleScore,
        max: 40,
        // detected keeps ALL hits (acknowledged included) so existing
        // consumers keep working; acknowledged is the subset named in Risks.
        detected: detectedRabbitHoles.map((rh) => ({ label: rh.label, fix: rh.fix })),
        acknowledged: acknowledgedRabbitHoles.map((rh) => rh.label),
        mitigated: mitigatedRabbitHoles.map((rh) => rh.label),
        mocked: mockedRabbitHoles.map((rh) => rh.label),
      },
      alignment: {
        score: alignmentScore,
        max: 30,
        risksTagged,
        notesLean,
        templateMismatch,
        thinItems,
      },
    },
    warnings: valid.warnings,
    tips,
    meta: valid.meta,
    // What the score cannot see (prior art, trust boundaries); never part of the number.
    judgment: valid.judgment,
  };
}

// ---------------------------------------------------------------------------
// Mechanical Auto-Fixer (b2i check --fix)
// ---------------------------------------------------------------------------

/**
 * Repair mechanically broken briefs WITHOUT touching meaning.
 *
 * Fixers (all shape-only, never content-inventing):
 *  - frontmatter schema/template/distilled values that truncate on read-back
 *    (an opening quote with an earlier interior quote, or an unquoted value
 *    cut short by an inline `#`) are re-emitted so they round-trip;
 *  - a missing or empty `schema:` key is healed to the only valid schema;
 *  - trailing whitespace is stripped, trailing blank lines collapsed, and a
 *    single final newline ensured. Line endings (CRLF/LF) are preserved.
 *
 * Returns { content, fixes }: `content` is the repaired text or null when
 * nothing changed; `fixes` lists human-readable notes (uncapped — callers
 * enforce the ≤3 display discipline).
 */
export function fixBrief(content) {
  const fixes = [];
  const hadBom = String(content ?? '').startsWith('\uFEFF');
  if (hadBom) fixes.push('stripped UTF-8 BOM');
  const safe = String(content ?? '').replace(/^\uFEFF/, '');
  const eol = safe.includes('\r\n') ? '\r\n' : '\n';
  let text = safe;

  // Frontmatter after blank lines is read as body text, so nothing parses.
  const leading = text.match(/^(?:[ \t]*\r?\n)+(?=---\r?\n)/);
  if (leading) {
    text = text.slice(leading[0].length);
    fixes.push('frontmatter: removed blank lines before the opening --- (it must start on line 1)');
  }

  const fmMatch = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fmMatch) {
    const meta = parseFrontmatter(text).meta;
    const lines = fmMatch[1].split(/\r?\n/);
    const out = [];
    let touchedSchema = false;

    for (const line of lines) {
      const m = line.match(/^(\s*)(schema|template|distilled)\s*:\s*(.*)$/);
      if (!m) {
        out.push(line);
        continue;
      }
      const [, indent, key, rawRaw] = m;
      const raw = rawRaw.trim();

      if (key === 'schema') {
        touchedSchema = true;
        if (!meta.schema) {
          out.push(`${indent}schema: ${SCHEMA_VERSION}`);
          fixes.push('schema: filled missing/empty schema key (b2i-brief@1)');
        } else {
          out.push(line);
        }
        continue;
      }

      // Detect values that do not survive a parse/read-back round-trip.
      const q = raw[0];
      let inner = raw;
      let lossy = false;
      if (q === '"' || q === "'") {
        inner = raw.endsWith(q) && raw.length > 1 ? raw.slice(1, -1) : raw.slice(1);
        lossy = inner.includes(q);
      } else if (raw.includes('#')) {
        lossy = true; // unquoted `#` is treated as a comment start by the parser
      }

      if (!lossy) {
        out.push(line);
        continue;
      }

      out.push(`${indent}${key}: "${quoteFrontmatterValue(inner)}"`);
      fixes.push(`frontmatter: re-quoted ${key} value so it round-trips (interior quote/#)`);
    }

    if (!meta.schema && !touchedSchema) {
      out.unshift(`schema: ${SCHEMA_VERSION}`);
      fixes.push('schema: injected missing schema key (b2i-brief@1)');
    }

    text = `---${eol}${out.join(eol)}${eol}---${text.slice(fmMatch[0].length)}`;
  }

  // Whitespace pass: rstrip lines, collapse trailing blank lines, final \n.
  const before = text;
  const stripped = text.split(/\r?\n/).map((l) => l.replace(/[ \t]+$/, ''));
  while (stripped.length > 1 && stripped[stripped.length - 1] === '') stripped.pop();
  const fixedText = stripped.join(eol) + eol;
  if (fixedText !== before) {
    const kinds = [];
    if (before.split(/\r?\n/).some((l) => /[ \t]+$/.test(l))) kinds.push('stripped trailing whitespace');
    if (!before.endsWith('\n')) kinds.push('ensured final newline');
    if (before.split(/\r?\n/).slice(-2).join('') === '' ) kinds.push('collapsed trailing blank lines');
    fixes.push(`whitespace: ${kinds.length ? kinds.join(', ') : 'normalized'}`);
  }

  if (fixedText === String(content ?? '')) {
    return { content: null, fixes: [] };
  }
  return { content: fixedText, fixes };
}

// ---------------------------------------------------------------------------
// Commands: check, score, list, handoff
// ---------------------------------------------------------------------------

export function cmdCheck(args) {
  const isJson = args.includes('--json');
  const isFix = args.includes('--fix');
  const briefPath = args.find((a) => !a.startsWith('--')) ?? './brief.md';

  if (isFix && briefPath === '-') {
    const err = 'check --fix requires a file path: stdin cannot be rewritten in place';
    if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
    else console.error(`Brainstorm2idea check — FAIL\n  ${err}`);
    return 1;
  }

  let content;

  if (briefPath === '-') {
    try {
      content = readFileSync(0, 'utf8');
    } catch (err) {
      if (isJson) console.log(JSON.stringify({ ok: false, error: `failed to read stdin: ${err.message}` }, null, 2));
      else console.error(`Brainstorm2idea check — FAIL (0/7)\n  failed to read stdin: ${err.message}`);
      return 1;
    }
  } else {
    const resolved = resolve(process.cwd(), briefPath);
    if (!existsSync(resolved)) {
      if (isJson) {
        console.log(JSON.stringify({ ok: false, error: `file not found: ${briefPath}` }, null, 2));
      } else {
        console.error(`Brainstorm2idea check — FAIL (0/7)\n  file not found: ${briefPath}`);
      }
      return 1;
    }
    content = readFileSync(resolved, 'utf8');
  }

  let result = validateBrief(content);
  let appliedFixes = [];

  // Mechanical repair pass: only on a failing brief, only shape-level fixes.
  if (isFix && !result.ok) {
    const fix = fixBrief(content);
    if (fix.content !== null) {
      const resolved = resolve(process.cwd(), briefPath);
      writeFileSync(resolved, fix.content, 'utf8');
      appliedFixes = fix.fixes;
      result = validateBrief(fix.content);
    }
  }

  if (isJson) {
    console.log(JSON.stringify({ ...result, ...(isFix ? { appliedFixes } : {}) }, null, 2));
  } else {
    if (result.ok) {
      console.log(`Brainstorm2idea check — ${c.green('PASS')} (7/7)`);
    } else {
      console.log(`Brainstorm2idea check — ${c.red('FAIL')} (${result.passed}/7)`);
    }
    for (const f of appliedFixes.slice(0, 3)) {
      console.log(`  ${c.cyan('fixed:')} ${f}`);
    }
    if (appliedFixes.length > 3) {
      console.log(`  ${c.dim(`(+${appliedFixes.length - 3} more mechanical fixes applied)`)}`);
    }
    // At most 3 notes per run, failures first; warnings fill the slots left.
    const notes = [
      ...(result.ok ? [] : result.errors.map((err) => c.red(err))),
      ...result.warnings.map((w) => `${c.yellow('note:')} ${w}`),
    ];
    for (const note of notes.slice(0, 3)) {
      console.log(`  ${note}`);
    }
    if (notes.length > 3) {
      const more = notes.length - 3;
      console.log(`  ${c.dim(`(+${more} more note${more === 1 ? '' : 's'}; b2i check --json lists all)`)}`);
    }
  }

  return result.ok ? 0 : 1;
}

export function cmdScore(args) {
  const isJson = args.includes('--json');
  const briefPath = args.find((a) => !a.startsWith('--')) ?? './brief.md';
  let content;

  if (briefPath === '-') {
    try {
      content = readFileSync(0, 'utf8');
    } catch (err) {
      if (isJson) console.log(JSON.stringify({ ok: false, error: `failed to read stdin: ${err.message}` }, null, 2));
      else console.error(`Brainstorm2idea score — ${c.red('FAIL')}\n  failed to read stdin: ${err.message}`);
      return 1;
    }
  } else {
    const resolved = resolve(process.cwd(), briefPath);
    if (!existsSync(resolved)) {
      if (isJson) {
        console.log(JSON.stringify({ ok: false, error: `file not found: ${briefPath}` }, null, 2));
      } else {
        console.error(`Brainstorm2idea score — ${c.red('FAIL')}\n  file not found: ${briefPath}`);
      }
      return 1;
    }
    content = readFileSync(resolved, 'utf8');
  }

  const result = scoreBrief(content);

  if (isJson) {
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  } else {
    if (!result.ok) {
      console.error(`Brainstorm2idea score — ${c.red('INVALID')} (0/100)`);
      for (const err of result.notes.slice(0, 3)) console.error(`  ${c.red(err)}`);
      return 1;
    }
    const colorFn = result.score >= 80 ? c.green : (result.score >= 70 ? c.yellow : c.red);
    console.log(`Brainstorm2idea score — Doability ${colorFn(`${result.score}/100`)} (${colorFn(`Grade ${result.letterGrade}`)} - ${colorFn(result.grade)})`);
    const notChecked = describeNotChecked(result.judgment);
    if (notChecked) console.log(`  ${c.yellow(notChecked)}`);
    console.log(`  breakdown: scope=${result.breakdown.scope}/30, infra=${result.breakdown.rabbitHoles}/40, alignment=${result.breakdown.alignment}/30`);
    for (const tip of result.tips) {
      console.log(`  ${tip}`);
    }
    for (const line of describeNextStep(content, briefPath)) console.log(`  ${line}`);
  }
  return 0;
}

export const I2P_URL = 'https://github.com/ahmed-3m/idea2prototype';

/** Directory-safe slug from a brief name ('Plant Pulse!' → 'plant-pulse'). */
export function projectSlug(name) {
  return String(name ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'prototype';
}

/** Quote a path for a copy-pasteable command: bare when it is shell-safe,
 *  else double-quoted so sh reads it back unchanged (and PowerShell/cmd keep
 *  it one argument). A backslash is never left bare; inside the quotes it is
 *  doubled only where sh would treat it as an escape (before \ " $ ` or the
 *  closing quote), so a Windows path like "C:\x y\b.md" stays readable. */
export function shellArg(p) {
  const str = String(p);
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(str)) return str;
  return `"${str.replace(/\\(?=[\\"$`]|$)/g, '\\\\').replace(/(["$`])/g, '\\$1')}"`;
}

/** Optional next step after a passing score: a recommendation, never a requirement. */
export function describeNextStep(content, briefPath) {
  const meta = validateBrief(content).meta;
  const slug = projectSlug(meta.name);
  // Scored from stdin: there is no file to point at, and ./brief.md may hold a
  // different idea, so ask for the brief to be saved first and name that file.
  const fromStdin = !briefPath || briefPath === '-';
  const file = fromStdin ? `ideas/${slug}.md` : briefPath;
  const save = fromStdin ? `save this brief to ${file}, then ` : '';
  const isDefault = !fromStdin && resolve(process.cwd(), file) === resolve(process.cwd(), 'brief.md');
  if (meta.template === 'none') {
    return [`${c.cyan('next (optional):')} ${save}b2i export ${shellArg(file)} --format prd — or keep the brief as is.`];
  }
  return [
    `${c.cyan('next (optional):')} ${save}b2i handoff ./${slug}${isDefault ? '' : ` --brief ${shellArg(file)}`} — scaffold with idea2prototype (${I2P_URL})`,
    `  ${c.dim('or --target raw (zero-dep PROTOTYPE.md), b2i export, or keep the brief as is.')}`,
  ];
}

// One line naming what a doability number does not cover; '' when nothing is open.
function describeNotChecked(judgment) {
  const open = [];
  if (judgment.alternatives === 'missing') open.push('prior art (no ## Alternatives)');
  else if (judgment.alternatives === 'thin') open.push('prior art (## Alternatives is thin)');
  if (judgment.trust === 'missing') open.push(`trust boundaries (${judgment.trustTriggers.join(', ')} in scope, no TRUST: lines)`);
  return open.length ? `Not checked: ${open.join(', ')}.` : '';
}

// A markdown file is a brief only when its frontmatter names our schema
// family (b2i-brief@1 today, b2i-brief@N tomorrow).
const isBriefContent = (content) => String(parseFrontmatter(content).meta.schema || '').startsWith('b2i-brief@');

/** Candidate brief paths: ./brief.md and ./ideas/*.md (no dir), or <dir>/*.md
 *  (with a dir). Never recursive; a missing or unreadable directory is empty. */
export function collectBriefFiles(dirArg) {
  const candidates = [];
  const addMarkdown = (dir) => {
    try {
      for (const name of readdirSync(dir).sort()) {
        if (name.toLowerCase().endsWith('.md')) candidates.push(join(dir, name));
      }
    } catch {
      // missing or unreadable directory: nothing to list there
    }
  };
  if (dirArg) {
    addMarkdown(resolve(process.cwd(), dirArg));
  } else {
    const root = resolve(process.cwd(), 'brief.md');
    if (existsSync(root)) candidates.push(root);
    addMarkdown(resolve(process.cwd(), 'ideas'));
  }
  return candidates;
}

/** One row of the ideas inbox: everything `list` reports about a brief file. */
function briefRow(absPath, content) {
  const valid = validateBrief(content);
  const scored = valid.ok ? scoreBrief(content) : null;
  // Only the platform separator becomes '/': on POSIX a backslash is part of
  // a file name (ideas/team\\notes.md) and must round-trip into `check`.
  const displayPath = relative(process.cwd(), absPath).split(sep).join('/');
  return {
    path: displayPath,
    name: valid.meta.name || basename(absPath, '.md'),
    status: valid.ok ? 'ready' : 'draft',
    score: scored ? scored.score : null,
    letterGrade: scored ? scored.letterGrade : null,
    distilled: snip(valid.meta.distilled || '', 60),
    errors: valid.errors,
  };
}

// Ready briefs first, then the higher score, then the name (A < Z).
const byInboxRank = (a, b) =>
  (a.status === 'ready' ? 0 : 1) - (b.status === 'ready' ? 0 : 1) ||
  (b.score ?? -1) - (a.score ?? -1) ||
  (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

export function cmdList(args) {
  const isJson = args.includes('--json');
  const dirArg = args.find((a) => !a.startsWith('--')) || null;
  const info = {
    tool: 'brainstorm2idea',
    version: VERSION,
    schema: SCHEMA_VERSION,
    templates: VALID_TEMPLATES,
  };

  // Scan the inbox: a file that is not a brief, or cannot be read, is skipped
  // — the inbox never crashes on a stray note.
  const briefs = [];
  for (const file of collectBriefFiles(dirArg)) {
    try {
      // Regular files only (symlinks to one are followed): a FIFO or device
      // named *.md would block readFileSync and hang the whole inbox.
      if (!statSync(file).isFile()) continue;
      const content = readFileSync(file, 'utf8');
      if (!isBriefContent(content)) continue;
      briefs.push(briefRow(file, content));
    } catch {
      // unreadable file (or a directory named *.md): skip it
    }
  }
  briefs.sort(byInboxRank);

  if (isJson) {
    console.log(JSON.stringify({ ok: true, ...info, briefs }, null, 2));
  } else {
    console.log(`${c.bold('brainstorm2idea')} ${c.dim(`v${VERSION}`)}`);
    console.log(`  schema:    ${c.cyan(SCHEMA_VERSION)}`);
    console.log(`  templates: ${c.cyan(VALID_TEMPLATES.join(', '))}`);
    if (briefs.length === 0) {
      console.log(`\n${c.dim('No briefs found. Start one: b2i init <name> --output ideas/<name>.md')}`);
    } else {
      console.log(`\n  briefs (${briefs.length}):`);
      // Briefs in ./ideas may come from anywhere: strip C0/C1 control
      // characters so a crafted name or pitch cannot inject terminal escapes.
      const safe = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
      for (const b of briefs) {
        const status = b.status === 'ready' ? c.green('ready') : c.yellow('draft');
        const score = b.status === 'ready' ? `${b.score}/${b.letterGrade}` : '-';
        console.log(`  ${status.padEnd(5)}  ${score.padEnd(5)}  ${safe(b.name)} — ${safe(b.distilled)}  ${c.dim(safe(b.path))}`);
      }
    }
  }
  return 0;
}

/** Resolve an --output path; an existing directory means `<dir>/brief.md`. */
export function resolveBriefOutput(outputPath) {
  const resolved = resolve(process.cwd(), outputPath);
  try {
    if (statSync(resolved).isDirectory()) return join(resolved, 'brief.md');
  } catch {
    // does not exist yet: it is the file path itself
  }
  return resolved;
}

/**
 * spark and dump, like init, never clobber an existing brief unless --force.
 * A missing parent directory (e.g. --output ideas/x.md in a fresh folder) is
 * created first, so the ideas inbox works without a manual mkdir.
 * `wx` makes the no-overwrite create atomic, so two concurrent writers can't
 * both pass an existence check. Returns an error message, or null once written.
 */
function writeBriefNoClobber(path, content, force) {
  // The parent directory is its own step: EEXIST here means a FILE sits where
  // the folder should be, which --force cannot fix.
  try {
    mkdirSync(dirname(path), { recursive: true });
  } catch (e) {
    if (e.code === 'EEXIST' || e.code === 'ENOTDIR') return `cannot create folder ${dirname(path)}: a file with that name is in the way (rename it or choose another --output)`;
    throw e;
  }
  try {
    writeFileSync(path, content, { encoding: 'utf8', flag: force ? 'w' : 'wx' });
    return null;
  } catch (e) {
    if (e.code === 'EEXIST') return `brief already exists at ${path} (pass --force to overwrite it)`;
    throw e;
  }
}

export function cmdSpark(args) {
  const isJson = args.includes('--json');
  let category = null;
  let seedId = null;
  let outputPath = null;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--seed' && args[i + 1]) {
      seedId = args[++i];
    } else if (a === '--output' && args[i + 1]) {
      outputPath = args[++i];
    } else if (!a.startsWith('--') && !category) {
      category = a.toLowerCase();
    }
  }

  // 1. Seed Mode: output a complete prototype brief for an archetype
  if (seedId) {
    const spark = SPARK_CATALOG.find((s) => s.id.toLowerCase() === seedId.toLowerCase());
    if (!spark) {
      const err = `spark archetype "${seedId}" not found. Run "b2i spark" to view available sparks.`;
      if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
      else console.error(`Brainstorm2idea spark — FAIL\n  ${err}`);
      return 1;
    }

    const briefMd = generateBriefFromSpark(spark);

    if (outputPath) {
      const resolved = resolveBriefOutput(outputPath);
      const exists = writeBriefNoClobber(resolved, briefMd, args.includes('--force'));
      if (exists) {
        if (isJson) console.log(JSON.stringify({ ok: false, error: exists }, null, 2));
        else console.error(`Brainstorm2idea spark — ${c.red('FAIL')}\n  ${exists}`);
        return 1;
      }
      if (isJson) {
        console.log(JSON.stringify({ ok: true, spark, path: resolved, content: briefMd }, null, 2));
      } else {
        console.log(`Brainstorm2idea spark — ${c.green('SEED CREATED')}`);
        console.log(`  id:       ${c.cyan(spark.id)}`);
        console.log(`  template: ${c.cyan(spark.template)}`);
        console.log(`  file:     ${resolved}`);
        console.log(`\nNext step:\n  b2i check ${resolved} && b2i score ${resolved}`);
      }
    } else {
      if (isJson) {
        console.log(JSON.stringify({ ok: true, spark, content: briefMd }, null, 2));
      } else {
        console.log(briefMd);
      }
    }
    return 0;
  }

  // Filter by category if requested
  let filtered = SPARK_CATALOG;
  if (category && category !== 'all' && category !== 'help') {
    filtered = SPARK_CATALOG.filter((s) => s.category.toLowerCase() === category);
    if (filtered.length === 0) {
      const err = `unknown category "${category}". Available: ${SPARK_CATEGORIES.join(', ')}`;
      if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
      else {
        console.error(`Brainstorm2idea spark — ${err}`);
        console.log(`Run "b2i spark" to see all available ideation categories.`);
      }
      return 1;
    }
  }

  if (isJson) {
    console.log(JSON.stringify({
      ok: true,
      categories: SPARK_CATEGORIES,
      total: SPARK_CATALOG.length,
      filtered: filtered.length,
      sparks: filtered,
    }, null, 2));
    return 0;
  }

  console.log(`Brainstorm2idea spark — ${c.green(String(filtered.length))} curated prototype archetypes`);
  if (!category || category === 'all') {
    console.log(`Categories: ${c.cyan(SPARK_CATEGORIES.join(', '))}\n`);
  } else {
    console.log(`Category: ${c.cyan(category)}\n`);
  }

  for (const s of filtered) {
    console.log(`  • ${c.bold(s.id.padEnd(20))} [${c.cyan(s.template.padEnd(7))}] ${s.distilled}`);
  }

  console.log(`\nUsage tips:`);
  console.log(`  b2i spark <category>                filter by category (e.g. b2i spark devtools)`);
  console.log(`  b2i spark --seed <id>               print complete b2i-brief@1 markdown`);
  console.log(`  b2i spark --seed <id> --output .    write to ./brief.md`);
  console.log(`  b2i spark --json                    machine-readable catalog for agents & UI`);

  return 0;
}

/**
 * Escape one argument for a `shell: true` spawn on Windows (cmd.exe /d /s /c).
 * Double quotes alone are not enough: cmd still expands %VAR% inside them, and
 * a trailing backslash escapes the closing quote for the child's argv parser.
 * So: replace interior `"` (as quoteFrontmatterValue does), double trailing
 * backslashes, quote, then caret-escape every cmd metacharacter — quotes and
 * % included — so cmd passes the whole argument through literally.
 */
export function quoteCmdArg(arg) {
  const quoted = `"${String(arg).replace(/"/g, "'").replace(/(\\+)$/, '$1$1')}"`;
  return quoted.replace(/([()\][%!^"`<>&|;, *?=])/g, '^$1');
}

/**
 * Escape the command itself (e.g. an --i2p path to a .cmd shim) for the same
 * spawn. cmd resolves the program name after caret processing, so escaping —
 * not quoting — keeps spaces and `&` in the path literal (as cross-spawn does).
 */
export function quoteCmdCommand(command) {
  return String(command).replace(/([()\][%!^"`<>&|;, *?=])/g, '^$1');
}

/**
 * i2p rejects `"`, `\` and control characters in --name/--idea (they land in its
 * JSON manifest), but check accepts them in a title or distilled line. Neutralise
 * them so a brief that passes check also hands off.
 */
export function toI2pArg(value) {
  return String(value).replace(/"/g, "'").replace(/\\/g, '/').replace(/[\u0000-\u001f]+/g, ' ').trim();
}

// Optional sections carried through handoff after Notes, in this order.
// Demo / First test come first: they tell the builder when the prototype is
// done and what to check before building more.
const JUDGMENT_SECTIONS = ['Demo', 'First test', 'Alternatives', 'Invariants'];
// An unfilled init/dump scaffold (only TODO items) is not carried downstream.
const isScaffoldOnly = (body) => extractListItems(body).length > 0 && filledItems(body).length === 0;

export function mergeSectionsIntoPrototype(prototypeContent, briefResult) {
  let text = prototypeContent;
  const sections = briefResult.sections;

  // Replace Goal
  const goalKey = Object.keys(sections).find((k) => /^Goal$/i.test(k));
  if (goalKey) {
    const goalRegex = /(##\s+Goal\r?\n)(?:<!--[\s\S]*?-->\r?\n)?(?:[-*][\s\S]*?)?(?=\r?\n## |\r?\n$|$)/i;
    // Function replacers: brief text containing `$&` or `$$` must land verbatim.
    text = text.replace(goalRegex, (_, head) => `${head}${sections[goalKey]}\n`);
  }

  // Replace Core flows (or Public API in library template)
  const flowsKey = Object.keys(sections).find((k) => /^(Core flows|Public API)$/i.test(k));
  if (flowsKey) {
    const flowsRegex = /(##\s+(?:Core flows|Public API)\r?\n)(?:<!--[\s\S]*?-->\r?\n)?(?:\d+\.[\s\S]*?)?(?=\r?\n## |\r?\n$|$)/i;
    text = text.replace(flowsRegex, (_, head) => `${head}${sections[flowsKey]}\n`);
  }

  // Replace Out of scope
  const oosKey = Object.keys(sections).find((k) => /^Out of scope$/i.test(k));
  if (oosKey) {
    const oosRegex = /(##\s+Out of scope\r?\n)(?:<!--[\s\S]*?-->\r?\n)?(?:[-*][\s\S]*?)?(?=\r?\n## |\r?\n$|$)/i;
    text = text.replace(oosRegex, (_, head) => `${head}${sections[oosKey]}\n`);
  }

  // Append Risks & assumptions if present
  const risksKey = Object.keys(sections).find((k) => /^Risks/i.test(k));
  if (risksKey && !/##\s+Risks/i.test(text)) {
    text = text.trimEnd() + `\n\n## Risks & assumptions\n${sections[risksKey]}\n`;
  }

  // Append Notes if present
  const notesKey = Object.keys(sections).find((k) => /^Notes$/i.test(k));
  if (notesKey && !/##\s+Notes/i.test(text)) {
    text = text.trimEnd() + `\n\n## Notes\n${sections[notesKey]}\n`;
  }

  // Append the judgment sections if present (prior art, then rules every flow must obey)
  for (const heading of JUDGMENT_SECTIONS) {
    const key = Object.keys(sections).find((k) => new RegExp(`^${heading}$`, 'i').test(k));
    if (key && sections[key] && !isScaffoldOnly(sections[key]) && !new RegExp(`##\\s+${heading}`, 'i').test(text)) {
      text = text.trimEnd() + `\n\n## ${heading}\n${sections[key]}\n`;
    }
  }

  return text.trimEnd() + '\n';
}

/**
 * Resolve the i2p invocation command and arguments (without subcommand).
 * Returns null if B2I_HANDOFF_CMD is set (do not introspect).
 * @param {string|null} i2pOverride
 * @returns {{ cmd: string, cmdArgs: string[] } | null}
 */
// The default i2p handoff tracks idea2prototype's current major, not @latest:
// 1.x minors (new templates included) arrive without a b2i release, while a
// breaking 2.0 cannot silently break every handoff. Bump with a b2i release.
export const I2P_PACKAGE = '@ahmed-3m/idea2prototype@1';

export function resolveI2pInvocation(i2pOverride) {
  if (process.env.B2I_HANDOFF_CMD) {
    return null;
  }
  if (i2pOverride) {
    if (i2pOverride.endsWith('.mjs') || i2pOverride.endsWith('.js')) {
      return { cmd: process.execPath, cmdArgs: [resolve(process.cwd(), i2pOverride)] };
    }
    return { cmd: i2pOverride, cmdArgs: [] };
  }
  if (process.platform === 'win32') {
    const npxCli = join(dirname(process.execPath), 'node_modules/npm/bin/npx-cli.js');
    if (existsSync(npxCli)) {
      return { cmd: process.execPath, cmdArgs: [npxCli, '-y', I2P_PACKAGE] };
    }
  }
  return { cmd: 'npx', cmdArgs: ['-y', I2P_PACKAGE] };
}

/**
 * Introspect idea2prototype templates from a live i2p invocation.
 * Queries `<invocation> list --json`. Never throws and never prints.
 * @param {{ cmd: string, cmdArgs: string[] } | null} i2pInvocation
 * @returns {{ source: 'live', templates: string[] } | { source: 'pinned', reason: 'offline'|'non-zero'|'invalid-json'|'timeout'|'custom-command', templates: string[] }}
 */
export function introspectI2pTemplates(i2pInvocation) {
  const pinnedTemplates = VALID_TEMPLATES.filter((t) => t !== 'none');

  if (!i2pInvocation || !i2pInvocation.cmd) {
    return { source: 'pinned', reason: 'custom-command', templates: pinnedTemplates };
  }

  try {
    const { cmd, cmdArgs = [] } = i2pInvocation;
    const fullArgs = [...cmdArgs, 'list', '--json'];

    // B2I_INTROSPECT_TIMEOUT_MS: test-only knob for introspection timeout
    // (default 45000ms — a cold `npx -y @latest` fetch on Windows can exceed
    // 15s, and timing out there needlessly downgrades the first handoff to
    // the pinned fallback; network errors like ENOTFOUND still fail fast).
    const timeoutEnv = process.env.B2I_INTROSPECT_TIMEOUT_MS;
    const timeout = (timeoutEnv !== undefined && Number.isFinite(Number(timeoutEnv)))
      ? Math.max(1, Number(timeoutEnv))
      : 45000;

    const useShell = process.platform === 'win32' && (cmd === 'npx' || /\.(cmd|bat)$/i.test(cmd));
    const spawnOpts = { encoding: 'utf8', timeout };

    const spawnRes = useShell
      ? spawnSync([quoteCmdCommand(cmd), ...fullArgs.map(quoteCmdArg)].join(' '), { ...spawnOpts, shell: true })
      : spawnSync(cmd, fullArgs, spawnOpts);

    // On Windows a spawnSync timeout kills the child without setting
    // error.code ETIMEDOUT — it leaves status null and a signal instead.
    if (spawnRes.error?.code === 'ETIMEDOUT' || (spawnOpts.timeout > 0 && spawnRes.status === null && spawnRes.signal)) {
      return { source: 'pinned', reason: 'timeout', templates: pinnedTemplates };
    }

    const combinedStderr = (spawnRes.stderr || spawnRes.stdout || spawnRes.error?.message || '').trim();
    const isOffline = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ERR_INTERNET_DISCONNECTED|FetchError/i.test(combinedStderr) || spawnRes.error?.code === 'ENOENT';
    if (isOffline) {
      return { source: 'pinned', reason: 'offline', templates: pinnedTemplates };
    }

    if (spawnRes.status !== 0 || spawnRes.error) {
      return { source: 'pinned', reason: 'non-zero', templates: pinnedTemplates };
    }

    let data;
    try {
      data = JSON.parse(spawnRes.stdout);
    } catch {
      return { source: 'pinned', reason: 'invalid-json', templates: pinnedTemplates };
    }

    if (
      data &&
      typeof data === 'object' &&
      data.ok === true &&
      Array.isArray(data.templates) &&
      data.templates.length > 0 &&
      data.templates.every((t) => typeof t === 'string' && t.trim().length > 0)
    ) {
      return { source: 'live', templates: data.templates.map((t) => t.trim()) };
    }

    return { source: 'pinned', reason: 'invalid-json', templates: pinnedTemplates };
  } catch {
    return { source: 'pinned', reason: 'offline', templates: pinnedTemplates };
  }
}

/**
 * Move the source brief into the scaffolded project as <dir>/brief.md, so it
 * survives handoff checkable, scoreable and refinable — PROTOTYPE.md alone
 * has no frontmatter to check. The copy is the exact bytes that were
 * validated and merged (`briefBytes`), never a re-read of the source.
 *
 * Publishing is staged: the bytes go to a temp file next to the destination,
 * which is hard-linked into place only once fully written, so a failed write
 * never leaves a partial brief.md. A link never replaces an existing file, so
 * <dir>/brief.md is never overwritten. Where hard links are unsupported the
 * temp file is copied instead, and since a copy is not atomic the source is
 * kept. The source is removed only if it still holds the handed-off bytes;
 * otherwise it stays, and so does any source we cannot delete. Returns { path, moved, reason } — path is where the
 * handed-off brief lives now; reason is moved | copied | source-changed |
 * exists | copy-failed.
 */
function moveBriefIntoProject(targetDir, resolvedBrief, briefBytes) {
  const dest = join(targetDir, 'brief.md');
  const tmp = join(targetDir, `.brief.md.${process.pid}.tmp`);
  let linked = false;
  try {
    writeFileSync(tmp, briefBytes, { flag: 'wx' });
    try {
      linkSync(tmp, dest);
      linked = true;
    } catch (e) {
      if (e.code === 'EEXIST') return { path: resolvedBrief, moved: false, reason: 'exists' };
      // No hard links on this filesystem: an exclusive copy of the complete
      // temp file, removed again if it fails part-way. A copy is not atomic,
      // so the source is kept as well (see below).
      try {
        copyFileSync(tmp, dest, fsConstants.COPYFILE_EXCL);
      } catch (copyErr) {
        if (copyErr.code === 'EEXIST') return { path: resolvedBrief, moved: false, reason: 'exists' };
        try { unlinkSync(dest); } catch { /* nothing was created */ }
        throw copyErr;
      }
    }
  } catch {
    return { path: resolvedBrief, moved: false, reason: 'copy-failed' };
  } finally {
    try { unlinkSync(tmp); } catch { /* never created */ }
  }
  // Without an atomic link the copy cannot be trusted to be whole, so the
  // source stays as the canonical brief.
  if (!linked) return { path: dest, moved: false, reason: 'copied' };
  let current = null;
  try {
    current = readFileSync(resolvedBrief);
  } catch {
    // gone already: nothing left to remove
  }
  if (current && !current.equals(briefBytes)) return { path: dest, moved: false, reason: 'source-changed' };
  if (current) {
    try {
      unlinkSync(resolvedBrief);
    } catch {
      return { path: dest, moved: false, reason: 'copied' };
    }
  }
  return { path: dest, moved: true, reason: 'moved' };
}

// One output line naming where the brief went: moved, or why it stayed put.
const briefOutcomeLine = (move, dir, briefPath) => {
  const dest = join(dir, 'brief.md');
  if (move.reason === 'exists') return `${dest} already exists — source brief left at ${briefPath}`;
  if (move.reason === 'copy-failed') return `could not copy to ${dest} — source brief left at ${briefPath}`;
  if (move.reason === 'copied') return `${dest} (copied; the source ${briefPath} was kept too)`;
  if (move.reason === 'source-changed') return `${dest} (the brief as handed off; ${briefPath} changed during handoff and was kept)`;
  return `${dest} (moved from ${briefPath})`;
};

export function cmdHandoff(args) {
  const isJson = args.includes('--json');
  const isDryRun = args.includes('--dry-run');

  // Parse flags
  let dir = null;
  let briefPath = './brief.md';
  let i2pOverride = null;
  let targetMode = 'i2p'; // 'i2p' | 'raw'

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--brief' && args[i + 1]) {
      briefPath = args[++i];
    } else if (a === '--i2p' && args[i + 1]) {
      i2pOverride = args[++i];
    } else if (a === '--target' && args[i + 1]) {
      targetMode = args[++i].toLowerCase();
    } else if (!a.startsWith('--') && !dir) {
      dir = a;
    }
  }

  if (!dir) {
    const err = 'usage: b2i handoff <dir> [--target i2p|raw] [--brief <path>] [--i2p <path>] [--dry-run] [--json] (prefer a fresh, empty directory)';
    if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
    else console.error(err);
    return 1;
  }

  if (targetMode !== 'i2p' && targetMode !== 'raw') {
    const err = `unknown --target "${targetMode}" (must be i2p or raw)`;
    if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
    else console.error(`Brainstorm2idea handoff — FAIL\n  ${err}`);
    return 1;
  }

  // Security & filesystem guards on target directory
  const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
  const baseDirName = basename(dir);
  if (WINDOWS_RESERVED.test(baseDirName)) {
    const err = `invalid directory name "${dir}": reserved system device name (${baseDirName.toUpperCase()})`;
    if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
    else console.error(`Brainstorm2idea handoff — FAIL\n  ${err}`);
    return 1;
  }

  if (/[<>:"|?*]/.test(baseDirName) && baseDirName !== '.') {
    const err = `invalid directory name "${dir}": contains illegal filesystem characters`;
    if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
    else console.error(`Brainstorm2idea handoff — FAIL\n  ${err}`);
    return 1;
  }

  const resolvedBrief = resolve(process.cwd(), briefPath);
  if (!existsSync(resolvedBrief)) {
    const msg = `file not found: ${briefPath}`;
    if (isJson) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
    else console.error(`Brainstorm2idea handoff — FAIL\n  ${msg}`);
    return 1;
  }

  // Read once: these exact bytes are validated, merged and copied into the
  // project, so <dir>/brief.md always matches PROTOTYPE.md.
  const briefBytes = readFileSync(resolvedBrief);
  const briefContent = briefBytes.toString('utf8');

  // i2p never scaffolds into a non-empty directory; say so before introspection
  // (which may run npx) or any i2p call, dry runs included, and name a fresh
  // subdirectory that is not the one just refused.
  const nonEmptyDir = (p) => {
    try {
      return statSync(p).isDirectory() && readdirSync(p).length > 0;
    } catch {
      return false; // missing or unreadable: let i2p report it
    }
  };
  const peek = validateBrief(briefContent).meta;
  const i2pDir = resolve(process.cwd(), dir);
  if (targetMode === 'i2p' && peek.template !== 'none' && !process.env.B2I_HANDOFF_CMD && nonEmptyDir(i2pDir)) {
    const base = projectSlug(peek.name);
    let slug = base;
    for (let n = 2; resolve(process.cwd(), slug) === i2pDir || nonEmptyDir(resolve(process.cwd(), slug)); n++) slug = `${base}-${n}`;
    const err = `"${dir}" is not empty and idea2prototype only scaffolds into a new or empty directory — run: b2i handoff ./${slug}`;
    if (isJson) console.log(JSON.stringify({ ok: false, error: err, suggestedDir: `./${slug}` }, null, 2));
    else console.error(`Brainstorm2idea handoff — FAIL\n  ${err}`);
    return 1;
  }

  let briefResult = validateBrief(briefContent);
  let liveTemplateAcceptedNote = null;

  // Introspection may run npx (a cold or offline fetch can take up to the 45s
  // timeout), so it only runs when its answer can change the outcome: a valid
  // brief, or one whose only errors are template-enum errors (a template a newer
  // i2p may know). A brief failing for any other reason, or template: none,
  // never waits on the network.
  const isTemplateEnumError = (e) => e.startsWith('template: invalid');
  const onlyTemplateErrors = briefResult.errors.length > 0 && briefResult.errors.every(isTemplateEnumError);
  const pinnedI2pTemplates = VALID_TEMPLATES.filter((t) => t !== 'none');
  let introspection;
  let i2pInvocation = null;
  if (targetMode === 'raw') {
    introspection = { source: 'pinned', reason: 'not-applied', templates: pinnedI2pTemplates };
  } else {
    i2pInvocation = resolveI2pInvocation(i2pOverride);
    const needsIntrospection = briefResult.meta.template !== 'none' && (briefResult.ok || onlyTemplateErrors);
    introspection = needsIntrospection
      ? introspectI2pTemplates(i2pInvocation)
      : { source: 'pinned', reason: 'skipped', templates: pinnedI2pTemplates };
  }

  // Two-step template validation:
  // If pinned validation failed, but every error is a template-enum error,
  // introspection is live, and the brief's template is in the live set:
  // re-validate with live templates.
  if (!briefResult.ok && targetMode === 'i2p' && introspection.source === 'live') {
    if (onlyTemplateErrors) {
      if (introspection.templates.includes(briefResult.meta.template)) {
        const liveAllowed = Array.from(new Set([...introspection.templates, 'none']));
        const liveRecheck = validateBrief(briefContent, { templates: liveAllowed });
        if (liveRecheck.ok) {
          briefResult = liveRecheck;
          liveTemplateAcceptedNote = 'template accepted via live i2p introspection — `b2i check` pins the shipped set until b2i is updated';
        }
      }
    }
  }

  // Pre-flight check: must pass 7/7
  if (!briefResult.ok) {
    if (isJson) {
      console.log(JSON.stringify({ ok: false, preflight: briefResult }, null, 2));
    } else {
      console.error(`Brainstorm2idea check — FAIL (${briefResult.passed}/7)`);
      for (const err of briefResult.errors.slice(0, 3)) console.error(`  ${err}`);
      console.error('Handoff aborted: fix brief before scaffolding.');
    }
    return 1;
  }

  // If pinned validation passed, but introspection is live and template is NOT in the live set:
  // fail early with an actionable error naming the live templates (exit 1).
  if (targetMode === 'i2p' && briefResult.meta.template !== 'none') {
    if (introspection.source === 'live' && !introspection.templates.includes(briefResult.meta.template)) {
      const err = `template "${briefResult.meta.template}" is not supported by the live idea2prototype generator (available: ${introspection.templates.join(', ')})`;
      if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
      else console.error(`Brainstorm2idea handoff — FAIL\n  ${err}`);
      return 1;
    }
  }

  // Brief-only mode
  if (briefResult.meta.template === 'none') {
    if (isJson) {
      console.log(JSON.stringify({ ok: true, status: 'brief_only', message: 'Brief-only mode (template: none) — handoff skipped.' }, null, 2));
    } else {
      console.log('Brief-only mode (template: none) — handoff skipped.');
    }
    return 0;
  }

  const { name, distilled, template } = briefResult.meta;

  // -------------------------------------------------------------------------
  // TARGET: RAW (Universal standalone handoff for Next.js, Vite, FastAPI, Go, etc.)
  // -------------------------------------------------------------------------
  if (targetMode === 'raw') {
    const targetDir = resolve(process.cwd(), dir);
    const targetPrototype = join(targetDir, 'PROTOTYPE.md');

    // Section headings are matched case-insensitively by `check`, so they must be
    // here too — an exact-key lookup wrote empty sections and then deleted the brief.
    const section = (pattern) => {
      const key = Object.keys(briefResult.sections).find((k) => pattern.test(k));
      return key ? briefResult.sections[key] : '';
    };
    const flowsHeader = `## ${template === 'library' ? 'Public API' : 'Core flows'}\n${section(/^(Core flows|Public API)$/i)}`;

    let content = `# Prototype spec — ${name}\n\n> Idea: ${distilled}\n\n## Goal\n${section(/^Goal$/i)}\n\n${flowsHeader}\n\n## Out of scope\n${section(/^Out of scope$/i)}\n`;

    const risksKey = Object.keys(briefResult.sections).find((k) => /^Risks/i.test(k));
    if (risksKey && briefResult.sections[risksKey]) {
      content += `\n## Risks & assumptions\n${briefResult.sections[risksKey]}\n`;
    }

    const notesKey = Object.keys(briefResult.sections).find((k) => /^Notes$/i.test(k));
    if (notesKey && briefResult.sections[notesKey]) {
      content += `\n## Notes\n${briefResult.sections[notesKey]}\n`;
    }

    for (const heading of JUDGMENT_SECTIONS) {
      const body = section(new RegExp(`^${heading}$`, 'i'));
      if (body && !isScaffoldOnly(body)) content += `\n## ${heading}\n${body}\n`;
    }

    if (isDryRun) {
      if (isJson) {
        console.log(JSON.stringify({
          ok: true,
          dryRun: true,
          target: 'raw',
          dir,
          prototypePreview: content,
          introspection: { source: 'pinned', reason: 'not-applied', templates: pinnedI2pTemplates },
        }, null, 2));
      } else {
        console.log('Brainstorm2idea handoff — DRY RUN (raw target)');
        console.log(`  target dir: ${dir}`);
        console.log(`  templates: pinned fallback (not-applied)`);
        console.log('\nPreview of PROTOTYPE.md:\n' + '-'.repeat(40) + '\n' + content + '-'.repeat(40));
      }
      return 0;
    }

    if (existsSync(targetPrototype)) {
      const err = `${join(dir, 'PROTOTYPE.md')} already exists — refusing to overwrite it (brief left intact). Remove it or choose another <dir>.`;
      if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
      else console.error(`Brainstorm2idea handoff — FAIL\n  ${err}`);
      return 1;
    }
    if (!existsSync(targetDir)) {
      mkdirSync(targetDir, { recursive: true });
    }
    writeFileSync(targetPrototype, content.trimEnd() + '\n', 'utf8');

    // The brief is MOVED into the project (verbatim, never overwritten), not
    // destroyed: <dir>/brief.md is what keeps it checkable after the merge.
    const briefMove = moveBriefIntoProject(targetDir, resolvedBrief, briefBytes);

    if (isJson) {
      console.log(JSON.stringify({
        ok: true,
        status: 'scaffolded',
        target: 'raw',
        dir,
        template,
        name,
        prototype: targetPrototype,
        briefPath: briefMove.path,
        briefOutcome: briefMove.reason,
        introspection: { source: 'pinned', reason: 'not-applied', templates: pinnedI2pTemplates },
      }, null, 2));
    } else {
      console.log('Brainstorm2idea handoff — SUCCESS (raw target)');
      console.log(`  project: ${dir} (${template} template)`);
      console.log(`  spec:    ${join(dir, 'PROTOTYPE.md')}`);
      console.log(`  brief:   ${briefOutcomeLine(briefMove, dir, briefPath)}`);
      console.log(`\nNext steps:`);
      console.log(`  cd ${dir}`);
      console.log(`  Implement flows according to ${join(dir, 'PROTOTYPE.md')}`);
    }
    return 0;
  }

  // -------------------------------------------------------------------------
  // TARGET: I2P (idea2prototype scaffold + merge)
  // -------------------------------------------------------------------------
  let cmd = '';
  let cmdArgs = [];
  const i2pName = toI2pArg(name);
  const i2pIdea = toI2pArg(distilled);

  if (process.env.B2I_HANDOFF_CMD) {
    const parts = process.env.B2I_HANDOFF_CMD.split(' ');
    cmd = parts[0];
    cmdArgs = [...parts.slice(1), dir, '--template', template, '--name', i2pName, '--idea', i2pIdea];
  } else if (i2pInvocation) {
    cmd = i2pInvocation.cmd;
    cmdArgs = [...i2pInvocation.cmdArgs, 'new', dir, '--template', template, '--name', i2pName, '--idea', i2pIdea];
  }

  const introspectionPayload = {
    source: introspection.source,
    templates: introspection.templates,
    ...(introspection.reason ? { reason: introspection.reason } : {}),
  };

  // Dry-run mode for i2p
  if (isDryRun) {
    const flowsHeader = template === 'library' ? '## Public API\n<!-- The 1-3 functions -->\n1.' : '## Core flows\n<!-- The 1-3 user flows -->\n1.';
    const syntheticPrototype = `# Prototype spec — ${i2pName}\n\n> Idea: ${i2pIdea}\n\n## Goal\n<!-- Goal -->\n-\n\n${flowsHeader}\n\n## Modules (optional)\n-\n\n## Out of scope\n-\n`;
    const mergedPreview = mergeSectionsIntoPrototype(syntheticPrototype, briefResult);

    if (isJson) {
      const dryRunJson = {
        ok: true,
        dryRun: true,
        target: 'i2p',
        command: [cmd, ...cmdArgs],
        prototypePreview: mergedPreview,
        introspection: introspectionPayload,
      };
      if (liveTemplateAcceptedNote) {
        dryRunJson.note = liveTemplateAcceptedNote;
      }
      console.log(JSON.stringify(dryRunJson, null, 2));
    } else {
      console.log('Brainstorm2idea handoff — DRY RUN');
      console.log(`  command: ${cmd} ${cmdArgs.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`);
      if (introspection.source === 'live') {
        console.log(`  templates: live (${introspection.templates.join(', ')})`);
      } else {
        console.log(`  templates: pinned fallback (${introspection.reason})`);
      }
      if (liveTemplateAcceptedNote) {
        console.log(`  note:    ${liveTemplateAcceptedNote}`);
      }
      console.log('\nPreview of merged PROTOTYPE.md:\n' + '-'.repeat(40) + '\n' + mergedPreview + '-'.repeat(40));
    }
    return 0;
  }

  // Execute scaffolding via child_process. On Windows, npx (and any --i2p
  // .cmd/.bat) is a batch shim that can only be spawned through cmd.exe; Node
  // then joins args unescaped, so brief text (name, distilled) must be escaped
  // or `&`/`|`/`%VAR%` would be interpreted by cmd.
  const useShell = process.platform === 'win32' && (cmd === 'npx' || /\.(cmd|bat)$/i.test(cmd));
  // One pre-escaped command line: Node 24 deprecates args alongside shell:true (DEP0190).
  const spawnRes = useShell
    ? spawnSync([quoteCmdCommand(cmd), ...cmdArgs.map(quoteCmdArg)].join(' '), { encoding: 'utf8', shell: true })
    : spawnSync(cmd, cmdArgs, { encoding: 'utf8' });

  if (spawnRes.status !== 0) {
    const stderr = (spawnRes.stderr || spawnRes.stdout || '').trim();
    // Check for offline/network failure
    const isOffline = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ERR_INTERNET_DISCONNECTED|FetchError/i.test(stderr) || spawnRes.error?.code === 'ENOENT';
    if (isOffline) {
      const retryCmd = `npx ${I2P_PACKAGE} new ${dir} --template ${template} --name "${i2pName}" --idea "${i2pIdea}"`;
      if (isJson) {
        console.log(JSON.stringify({ ok: false, status: 'degraded_offline', retryCommand: retryCmd, error: stderr }, null, 2));
      } else {
        console.warn(`Brainstorm2idea handoff — DEGRADED (network offline)`);
        console.warn(`  Could not reach npm registry to run idea2prototype.`);
        console.warn(`  Your brief remains intact at: ${briefPath}`);
        console.warn(`  Run manually when back online:\n    ${retryCmd}`);
      }
      return 2;
    }

    if (isJson) {
      console.log(JSON.stringify({ ok: false, error: stderr || 'i2p new failed' }, null, 2));
    } else {
      console.error(`Brainstorm2idea handoff — FAIL\n${stderr || 'i2p new failed'}`);
    }
    return 1;
  }

  // Merge sections into <dir>/PROTOTYPE.md
  const targetPrototype = resolve(process.cwd(), dir, 'PROTOTYPE.md');
  if (!existsSync(targetPrototype)) {
    const err = `scaffold succeeded but ${targetPrototype} was not found`;
    if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
    else console.error(`Brainstorm2idea handoff — FAIL: ${err}`);
    return 1;
  }

  const existingPrototype = readFileSync(targetPrototype, 'utf8');
  const merged = mergeSectionsIntoPrototype(existingPrototype, briefResult);
  writeFileSync(targetPrototype, merged, 'utf8');

  // Delete source brief only on full success — and only after a verbatim
  // copy landed in the project, so the brief is never lost.
  const briefMove = moveBriefIntoProject(resolve(process.cwd(), dir), resolvedBrief, briefBytes);

  if (isJson) {
    const successPayload = {
      ok: true,
      status: 'scaffolded',
      target: 'i2p',
      dir,
      template,
      name,
      prototype: targetPrototype,
      briefPath: briefMove.path,
      briefOutcome: briefMove.reason,
      introspection: introspectionPayload,
    };
    if (liveTemplateAcceptedNote) {
      successPayload.note = liveTemplateAcceptedNote;
    }
    console.log(JSON.stringify(successPayload, null, 2));
  } else {
    console.log(`Brainstorm2idea handoff — SUCCESS`);
    console.log(`  project: ${dir} (${template} template)`);
    if (liveTemplateAcceptedNote) {
      console.log(`  note:    ${liveTemplateAcceptedNote}`);
    }
    console.log(`  merged:  ${dir}/PROTOTYPE.md`);
    console.log(`  brief:   ${briefOutcomeLine(briefMove, dir, briefPath)}`);
    console.log(`\nNext steps:`);
    console.log(`  cd ${dir}`);
    console.log(`  npm run check`);
    // Only some i2p templates ship an AGENTS.md (cli on i2p 1.3.0 does not);
    // never point at a file the scaffold did not write.
    const guide = existsSync(resolve(process.cwd(), dir, 'AGENTS.md')) ? 'AGENTS.md' : 'PROTOTYPE.md';
    console.log(`  Read ${dir}/${guide} and start building Core Flow 1!`);
  }

  return 0;
}

// ---------------------------------------------------------------------------
// Export Engine: Prompt, GitHub Issues, PRD, JSON (b2i export)
// ---------------------------------------------------------------------------

// template: none is a brief-only, non-software brief: there is no prototype to
// kick an agent off on and no issue list to build, so those exports refuse
// rather than promise a build. PRD and JSON stay available.
const TEMPLATE_NONE_EXPORT_ERROR = 'export: template none is a non-software brief; use --format prd or --format json';

export function exportBrief(content, options = {}) {
  const format = (options.format || 'prompt').toLowerCase();
  const validFormats = ['prompt', 'issues', 'prd', 'json'];
  if (!validFormats.includes(format)) {
    throw new Error(`unknown export format "${format}". Supported formats: ${validFormats.join(', ')}`);
  }

  const { meta, body } = parseFrontmatter(content);
  const { title, sections } = parseSections(body);

  const valid = validateBrief(content);
  if (!valid.ok) {
    throw new Error(`cannot export invalid brief: ${valid.errors.join('; ')}`);
  }

  const name = title || 'Untitled Prototype';
  const template = meta.template || 'web';
  const distilled = meta.distilled || '';

  // A non-software brief cannot become a "build a prototype" prompt or an
  // issue checklist; the PRD (minus architecture) and the JSON payload can.
  if (template.toLowerCase() === 'none' && (format === 'prompt' || format === 'issues')) {
    throw new Error(TEMPLATE_NONE_EXPORT_ERROR);
  }

  const getSectionContent = (pattern) => {
    const key = Object.keys(sections).find((k) => pattern.test(k));
    return key ? sections[key] : '';
  };

  // Top-level items, as check counts them; an indented sub-note rides along
  // on its parent instead of becoming a Goal, flow or cut of its own.
  const withNotes = { withNotes: true };
  const goals = extractTopLevelListItems(getSectionContent(/^Goal/i), BULLET_LINE, withNotes);
  const flows = extractTopLevelListItems(getSectionContent(/^(Core flows|Public API)/i), NUMBERED_LINE, withNotes);
  const outOfScope = extractTopLevelListItems(getSectionContent(/^Out of scope/i), BULLET_LINE, withNotes);
  const risks = extractListItems(getSectionContent(/^Risks/i));
  const notes = extractListItems(getSectionContent(/^Notes/i));
  const alternatives = filledItems(getSectionContent(/^Alternatives$/i));
  const invariants = filledItems(getSectionContent(/^Invariants$/i));
  // Demo / First test: an unfilled (TODO-only) section is never exported,
  // same rule as Alternatives and Invariants.
  const demo = filledItems(getSectionContent(/^Demo$/i));
  const firstTest = filledItems(getSectionContent(/^First test$/i));
  // TRUST: lines stay in `risks` (unchanged) and are also lifted out as security requirements.
  const isTrust = (r) => /^TRUST:/i.test(r);
  const trust = risks.filter(isTrust).map((r) => r.replace(/^TRUST:\s*/i, ''));

  const scoreRes = scoreBrief(content);

  if (format === 'json') {
    return JSON.stringify({
      ok: true,
      schema: meta.schema || SCHEMA_VERSION,
      name,
      template,
      distilled,
      goals,
      flows,
      outOfScope,
      risks,
      notes,
      alternatives,
      invariants,
      trust,
      demo,
      firstTest,
      score: {
        total: scoreRes.score,
        grade: scoreRes.grade,
        letterGrade: scoreRes.letterGrade,
        breakdown: scoreRes.breakdown,
      },
      judgment: scoreRes.judgment,
    }, null, 2);
  }

  if (format === 'prompt') {
    let out = `# Agent Kickoff Prompt: ${name}\n\n`;
    out += `You are an expert full-stack developer and prototyping specialist. Your task is to build a minimal, working prototype for **${name}**.\n\n`;
    out += `## Prototype Brief\n`;
    out += `- **Idea**: ${distilled}\n`;
    out += `- **Template Archetype**: \`${template}\`\n\n`;
    out += `## Primary Goals\n`;
    out += goals.map((g) => `- ${g}`).join('\n') + '\n\n';
    out += `## Core User Flows / Implementation Scope\n`;
    out += flows.map((f, i) => `${i + 1}. ${f}`).join('\n') + '\n\n';
    if (demo.length > 0) {
      out += `## Definition of Done\n`;
      out += demo.map((d) => `- ${d}`).join('\n') + '\n\n';
    }
    if (firstTest.length > 0) {
      out += `## First Test (run before building more)\n`;
      out += firstTest.map((t) => `- ${t}`).join('\n') + '\n\n';
    }
    out += `## Strict Non-Goals (Out of Scope — DO NOT IMPLEMENT)\n`;
    out += outOfScope.map((o) => `- ❌ ${o}`).join('\n') + '\n';
    if (alternatives.length > 0) {
      out += `\n## Existing Alternatives (keep the stated difference; do not rebuild these)\n`;
      out += alternatives.map((a) => `- ${a}`).join('\n') + '\n';
    }
    if (invariants.length > 0) {
      out += `\n## Hard Constraints (Invariants — every flow must obey)\n`;
      out += invariants.map((v) => `- ${v}`).join('\n') + '\n';
    }
    if (trust.length > 0) {
      out += `\n## Security Requirements (Trust Boundaries)\n`;
      out += trust.map((t) => `- 🔒 ${t}`).join('\n') + '\n';
    }
    const plainRisks = risks.filter((r) => !isTrust(r));
    if (plainRisks.length > 0) {
      out += `\n## Key Assumptions & Risks\n`;
      out += plainRisks.map((r) => `- ⚠️ ${r}`).join('\n') + '\n';
    }
    if (notes.length > 0) {
      out += `\n## Development Notes\n`;
      out += notes.map((n) => `- ℹ️ ${n}`).join('\n') + '\n';
    }
    out += `\n## Implementation Instructions for AI Agent\n`;
    out += `1. **Template & Setup**: Use the standard minimal \`${template}\` architecture with zero external runtime dependencies where possible.\n`;
    out += `2. **Iterative Build**: Implement Flow 1 first end-to-end and test it before moving to Flow 2.\n`;
    out += `3. **Hard Scope Discipline**: Under no circumstances build features listed in Non-Goals. Stub any external integrations with mock data.\n`;
    out += `4. **Verification**: Verify that all core flows function with tests or a local runnable demo.\n`;
    return out;
  }

  if (format === 'issues') {
    let out = `# [Prototype] ${name}: ${distilled}\n\n`;
    out += `> **Template**: \`${template}\` | **Spec**: \`${SCHEMA_VERSION}\`\n\n`;
    out += `## Overview\n${distilled}\n\n`;
    out += `## Task Checklist\n\n`;
    out += `### Phase 1: Foundations & Scaffolding\n`;
    out += `- [ ] Initialize repository structure for \`${template}\` template\n`;
    out += `- [ ] Configure local build/run scripts and test runner\n`;
    out += `- [ ] Add basic smoke test ensuring harness runs cleanly\n`;
    if (firstTest.length > 0) {
      out += `- [ ] Run first test: ${firstTest.join(' ')}\n`;
    }
    out += `\n`;
    out += `### Phase 2: Core User Flows\n`;
    out += flows.map((f) => `- [ ] ${f}`).join('\n') + '\n\n';
    out += `### Phase 3: Scope Guard & Hardening\n`;
    out += outOfScope.map((o) => `- [ ] Confirm excluded: ${o}`).join('\n') + '\n';
    for (const v of invariants) out += `- [ ] Invariant holds in every flow: ${v}\n`;
    for (const t of trust) out += `- [ ] Security requirement: ${t}\n`;
    out += `- [ ] End-to-end verification of all core flows\n`;
    out += `- [ ] Document quickstart in README\n\n`;
    out += `## Acceptance Criteria\n`;
    if (demo.length > 0) {
      out += demo.map((d) => `- [ ] **Demo**: ${d}`).join('\n') + '\n';
    }
    out += goals.map((g) => `- [ ] **Goal Met**: ${g}`).join('\n') + '\n';
    out += flows.map((f) => `- [ ] **Flow Verified**: ${f}`).join('\n');
    return out.trimEnd() + '\n';
  }

  if (format === 'prd') {
    let out = `# Product Requirements Document (PRD)\n## Project: ${name}\n\n`;
    out += `| Field | Detail |\n`;
    out += `|---|---|\n`;
    out += `| **Status** | Approved Prototype Spec |\n`;
    out += `| **Template** | \`${template}\` |\n`;
    out += `| **Schema** | \`${SCHEMA_VERSION}\` |\n`;
    out += `| **Doability Score** | ${scoreRes.score}/100 (Grade ${scoreRes.letterGrade}) |\n`;
    out += `| **Summary** | ${distilled} |\n\n`;
    out += `---\n\n`;
    out += `### 1. Executive Summary & Problem\n${distilled}\n\n`;
    out += `### 2. Goals & Success Metrics\n`;
    out += goals.map((g) => `- **Goal**: ${g}`).join('\n') + '\n\n';
    out += `### 3. Non-Goals (Strictly Out of Scope)\n`;
    out += `The following are deliberately excluded from this prototype milestone to maintain velocity:\n`;
    out += outOfScope.map((o) => `- ⛔ **Non-Goal**: ${o}`).join('\n') + '\n\n';
    out += `### 4. Functional Requirements & Flows\n`;
    out += flows.map((f, i) => `${i + 1}. **Flow ${i + 1}**: ${f}`).join('\n') + '\n\n';
    // Invariants and TRUST: lines constrain every flow, so they sit with the
    // requirements (TRUST: lines also stay in Assumptions & Risks, as in json).
    if (invariants.length > 0) {
      out += `**Invariants (every flow must obey)**\n`;
      out += invariants.map((v) => `- ${v}`).join('\n') + '\n\n';
    }
    if (trust.length > 0) {
      out += `**Security Requirements (Trust Boundaries)**\n`;
      out += trust.map((t) => `- 🔒 ${t}`).join('\n') + '\n\n';
    }
    // template: none has no software stack to describe, so the PRD skips the
    // Technical Architecture section; the numbering continues without a gap.
    let next = 5;
    if (template.toLowerCase() !== 'none') {
      const dataState = template.toLowerCase() === 'library'
        ? 'No persistence: pure functions over caller-supplied input; file or network I/O stays at the edges, if any.'
        : 'Keep in-memory or single local file (JSON/SQLite). No external database clusters or cloud infrastructure for prototype.';
      out += `### 5. Technical Architecture (${template.toUpperCase()})\n`;
      out += `- **Template Archetype**: \`${template}\`\n`;
      out += `- **Data & State**: ${dataState}\n`;
      out += `- **Dependencies**: Keep runtime dependencies minimal or zero.\n\n`;
      next = 6;
    }
    if (risks.length > 0) {
      out += `### ${next++}. Assumptions & Risks\n`;
      out += risks.map((r) => `- ⚠️ ${r}`).join('\n') + '\n\n';
    }
    if (notes.length > 0) {
      out += `### ${next++}. Implementation Notes\n`;
      out += notes.map((n) => `- ℹ️ ${n}`).join('\n') + '\n\n';
    }
    if (alternatives.length > 0) {
      out += `### ${next++}. Alternatives (Prior Art)\n`;
      out += alternatives.map((a) => {
        const at = a.indexOf(': ');
        return at > 0 ? `- **${a.slice(0, at)}**: ${a.slice(at + 2)}` : `- ${a}`;
      }).join('\n') + '\n\n';
    }
    if (demo.length > 0) {
      out += `### ${next++}. Demo (Definition of Done)\n`;
      out += demo.map((d) => `- ${d}`).join('\n') + '\n\n';
    }
    if (firstTest.length > 0) {
      out += `### ${next++}. First Test & Kill Criteria\n`;
      out += firstTest.map((t) => `- ${t}`).join('\n') + '\n\n';
    }
    out += `---\n*Generated by [brainstorm2idea](https://github.com/Ahmed-3M/brainstorm2idea) v${VERSION}*\n`;
    return out;
  }

  throw new Error(`unhandled format "${format}"`);
}

// TODO scaffolds for init/dump: prior art always; invariants only for templates
// that serve requests or act unattended, where a cross-flow rule usually exists.
function judgmentScaffold(template) {
  let md = '## Alternatives\n- TODO: <Name>: <what it does>. Differs by: <how this brief differs> (name the 2-3 nearest existing tools)\n';
  if (template === 'api' || template === 'worker') {
    md += '\n## Invariants\n- TODO: A rule every flow must obey (≤5), or delete this section\n';
  }
  return md;
}

// Demo / First test scaffold shared by init and dump: the observable "done
// when" line and the cheapest kill-or-keep check. Both are TODO placeholders,
// so they never make check fail — only Goal/flows/Out of scope TODOs do.
const demoScaffold = '## Demo\n- TODO: Done when: <what you can see or run when the prototype works>\n\n## First test\n- TODO: Test: <cheapest check of the riskiest assumption>. Kill if: <result that ends the idea>';

// ---------------------------------------------------------------------------
// dump heuristics: classify a de-noised transcript into draft sections.
// All deterministic regex/heuristics — no dependencies, no network, no LLM.
// ---------------------------------------------------------------------------

// Leading conversational filler, stripped from the FRONT of each line and each
// sentence rather than dropping them — otherwise a single-line dump starting
// with "Um," loses the entire idea.
const FILLER_PREFIX = /^(?:(?:um|uh|er|like|you know|i mean|so|basically|actually|honestly|literally|hey|hi|hello|well|okay|ok|right|sure|yeah|yep|nope)\b[\s,:-]*)+/i;

// Deferral language parks a sentence in ## Out of scope.
const MAYBE = /\bmaybe\b/i;
const DEFERRAL_MARKERS = [
  MAYBE,
  /\beventually\b/i,
  /\bsomeday\b/i,
  /\blater\b/i,
  /\bv2\b/i,
  /\bwould be (?:cool|nice|great)\b/i,
  /\bnice to have\b/i,
  /\bnot needed\b/i,
  /\bcould also\b/i,
  /\bdown the road\b/i,
  /\bin the future\b/i,
];

// Want language pulls a sentence into ## Goal.
const WANT_MARKERS = [
  /\bI want\b/i,
  /\bI need\b/i,
  /\bjust want\b/i,
  /\bI wish\b/i,
  /\bit should\b/i,
  /\bso I can\b/i,
  /\blets me\b/i,
  /\bwould let\b/i,
  /\bone page that\b/i,
  /\ba tool that\b/i,
  /\ban app that\b/i,
];

// "Maybe" rescue: when "maybe" is the ONLY deferral marker, it often hedges a
// feature rather than deferring it. The sentence is not deferred when it also
// wants something, or when it matches "maybe + it/this/that + present-tense
// verb" ("Maybe it pulls GitHub stars and npm weekly downloads" proposes the
// core mechanism; "maybe it could suggest..." stays deferred — "could" is not
// present tense).
const HEDGED_FEATURE = /\bmaybe\s+(?:it|this|that)\s+(?:\w+\s+){0,2}\w+s\b/i;

// Template guess when --template is absent: the keyword mentioned earliest in
// the de-noised text wins (word-bounded), so "a CLI that also renders a web
// dashboard" guesses cli. Bare everyday words misfire, so the map uses
// phrases: "rest api", "web page", "npm package", "node module", "browser
// extension". "one page that" counts as web.
const TEMPLATE_GUESS_KEYWORDS = [
  { template: 'web', keywords: ['dashboard', 'web app', 'website', 'web page', 'landing page', 'browser', 'frontend', 'browser extension', 'chrome extension', 'one page that', 'just web', 'web only', 'web-only', 'web version', 'on the web', 'for the web'] },
  { template: 'cli', keywords: ['cli', 'command line', 'command-line', 'terminal'] },
  { template: 'api', keywords: ['api', 'endpoint', 'rest api', 'http server'] },
  { template: 'worker', keywords: ['bot', 'cron', 'scheduled', 'daily job', 'background job', 'worker', 'watcher'] },
  { template: 'library', keywords: ['library', 'npm package', 'python package', 'sdk', 'node module'] },
];

const guessTemplate = (denoised) => {
  let best = null;
  for (const { template, keywords } of TEMPLATE_GUESS_KEYWORDS) {
    for (const keyword of keywords) {
      const m = new RegExp(`\\b${keyword}\\b`, 'i').exec(denoised);
      if (m && (best === null || m.index < best.index)) best = { template, keyword, index: m.index };
    }
  }
  return best;
};

// A sentence ends at . ! ? followed by whitespace or end of line; a newline
// ends a sentence too. The punctuation stays attached to the sentence it ends.
const splitSentences = (text) => {
  const sentences = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    for (const piece of line.split(/(?<=[.!?])\s+/)) {
      const trimmed = piece.trim();
      if (trimmed) sentences.push(trimmed);
    }
  }
  return sentences;
};

const stripFiller = (s) => String(s || '').replace(FILLER_PREFIX, '').trim();
const dropTrailingPeriod = (s) => String(s || '').replace(/\.$/, '');

const isDeferredSentence = (sentence) => {
  const hits = DEFERRAL_MARKERS.filter((re) => re.test(sentence));
  if (hits.length === 0) return false;
  // "Maybe" alone can hedge a want ("I just want a CLI, maybe with colors"):
  // treat it as hedging, not deferring, when it is the only deferral marker
  // and the sentence wants something (or is a maybe-it-pulls hedged feature).
  if (hits.length === 1 && hits[0] === MAYBE) {
    if (WANT_MARKERS.some((re) => re.test(sentence)) || HEDGED_FEATURE.test(sentence)) return false;
  }
  return true;
};

const isWantSentence = (sentence) =>
  WANT_MARKERS.some((re) => re.test(sentence)) || HEDGED_FEATURE.test(sentence);

// Scope creep is quarantined: a rabbit-hole sentence goes to ## Out of scope,
// scrubbed the way the scorer scrubs active scope (sample data and "no"
// mentions do not name a rabbit hole).
const isRabbitHoleSentence = (sentence) =>
  RABBIT_HOLES.some((rh) => rh.pattern.test(scrubScope(sentence)));

// Hard-wrapped transcripts: join each paragraph's consecutive non-blank lines
// with a single space before splitting sentences. A blank line, or a line that
// starts a list item, stays a boundary. ## Source keeps the original line
// breaks; only sentence extraction reflows.
const LIST_ITEM_PREFIX = /^(?:[-*+]|\d+[.)])\s+/;

const joinWrappedLines = (lines) => {
  const out = [];
  let buf = '';
  const flush = () => {
    if (buf) {
      out.push(buf);
      buf = '';
    }
  };
  for (const line of lines) {
    if (!line) {
      flush();
      out.push('');
    } else if (LIST_ITEM_PREFIX.test(line)) {
      // A list item starts a new buffer, so the lines that wrap it join it.
      flush();
      buf = line;
    } else {
      buf = buf ? `${buf} ${line}` : line;
    }
  }
  flush();
  return out;
};

// A list-item line is its own boundary, so its marker ("1. ", "- ") is
// formatting, not sentence text.
const stripListMarker = (s) => String(s || '').replace(LIST_ITEM_PREFIX, '').trim();

// Clause breaks that may precede a want marker: the preamble before the want
// ("I have like eight repos … and honestly I just want …") is context, not the
// goal. Only a break that ENDS before the marker starts counts, so a " so "
// break never eats its own "so I can" want marker.
const CLAUSE_BREAKS = /(?:,\s|;\s|\s(?:and|but|so)\s)/gi;

const trimGoalClause = (sentence) => {
  let markerStart = -1;
  for (const re of [...WANT_MARKERS, HEDGED_FEATURE]) {
    const m = re.exec(sentence);
    if (m && (markerStart === -1 || m.index < markerStart)) markerStart = m.index;
  }
  if (markerStart <= 0) return sentence;
  let cut = -1;
  let m;
  while ((m = CLAUSE_BREAKS.exec(sentence)) !== null) {
    if (m.index + m[0].length <= markerStart) cut = m.index + m[0].length;
  }
  return cut < 0 ? sentence : sentence.slice(cut).trim();
};

// Leading connectives, stripped from Goal and Out of scope bullets
// ("And eventually…" -> "Eventually…"), capitalising the new first letter.
const CONNECTIVE_PREFIX = /^(?:and|but|so|also|plus|then)\b[\s,:-]*/i;

// After a clause trim the remainder can still start with a connective or
// filler ("and honestly I just want…"): strip both, repeatedly.
const stripFront = (s) => {
  let out = String(s || '').trim();
  for (;;) {
    const next = out.replace(CONNECTIVE_PREFIX, '').replace(FILLER_PREFIX, '').trim();
    if (next === out) return out;
    out = next;
  }
};

const capitalizeFirst = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// Goal bullet text: drop the preamble clause, strip connectives and filler
// again, then a leading "Maybe " (a hedged feature reads as a statement:
// "Maybe it pulls…" -> "It pulls…").
const goalText = (sentence) => {
  const trimmed = stripFront(trimGoalClause(sentence));
  const text = trimmed.replace(/^maybe\b[\s,:-]*/i, '').trim() || trimmed;
  return text === sentence ? text : capitalizeFirst(text);
};

// Out of scope bullet text: strip a leading connective, capitalise.
const oosText = (sentence) => {
  const stripped = stripFront(sentence);
  return stripped === sentence ? stripped : capitalizeFirst(stripped);
};

// distilled: the Goal text with a leading "I (just|really)? (want|need)( to)? "
// removed and the first letter capitalised; the un-stripped text is kept when
// that would leave under 10 characters.
const WANT_LEAD = /^i\s+(?:(?:just|really)\s+)?(?:want|need)(?:\s+to)?\s+/i;

const distilledFromGoal = (goal) => {
  const stripped = goal.replace(WANT_LEAD, '');
  if (stripped === goal || [...stripped].length < 10) return goal;
  return capitalizeFirst(stripped);
};

export function cmdDump(args) {
  const isJson = args.includes('--json');
  let outputPath = null;
  let inputPath = null;
  let template = null;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--output' && args[i + 1]) {
      outputPath = args[++i];
    } else if (a === '--template' && args[i + 1]) {
      template = args[++i].toLowerCase();
    } else if (!a.startsWith('--') && !inputPath) {
      inputPath = a;
    }
  }

  if (template && !VALID_TEMPLATES.includes(template)) {
    const err = `invalid template "${template}" (must be one of: ${VALID_TEMPLATES.join(', ')})`;
    if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
    else console.error(`Brainstorm2idea dump — ${c.red('FAIL')}\n  ${err}`);
    return 1;
  }

  let content;
  if (!inputPath || inputPath === '-') {
    try {
      content = readFileSync(0, 'utf8');
    } catch (err) {
      const msg = `failed to read stdin: ${err.message}`;
      if (isJson) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
      else console.error(`Brainstorm2idea dump — ${c.red('FAIL')}\n  ${msg}`);
      return 1;
    }
  } else {
    const resolved = resolve(process.cwd(), inputPath);
    if (!existsSync(resolved)) {
      const msg = `file not found: ${inputPath}`;
      if (isJson) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
      else console.error(`Brainstorm2idea dump — ${c.red('FAIL')}\n  ${msg}`);
      return 1;
    }
    content = readFileSync(resolved, 'utf8');
  }

  // De-noise: strip leading conversational filler and meta-commentary.
  // Filler is stripped only where a sentence starts (first line of a
  // paragraph, a list item, or a line after one ending in . ! ? :). This
  // de-noised text is only the fallback for `distilled`; ## Source quotes
  // the original lines.
  const lines = content.split(/\r?\n/);
  const kept = [];
  let prevLine = '';
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      kept.push(''); // preserve blank lines for paragraph structure
      prevLine = '';
      continue;
    }
    const startsSentence = !prevLine || /[.!?:]["')\]]*$/.test(prevLine) || LIST_ITEM_PREFIX.test(trimmed);
    prevLine = trimmed;
    if (!startsSentence) {
      kept.push(trimmed);
      continue;
    }
    const stripped = trimmed.replace(FILLER_PREFIX, '').trim();
    // Only drop the line if stripping left nothing meaningful behind.
    if (stripped.length > 0) kept.push(stripped);
  }

  const denoised = kept.join('\n').trim();
  // Hard-wrapped transcripts are reflowed per paragraph for sentence
  // extraction; ## Source below keeps the original line breaks. The reflow
  // reads the raw lines: stripping filler per line before joining would eat a
  // mid-sentence word ("…features\nlike exports") wherever a wrap falls.
  // Filler is stripped per sentence below instead.
  const rawLines = lines.map((l) => l.trim());
  const paragraphText = joinWrappedLines(rawLines).join('\n').trim();

  // Classify the sentences: deferrals and rabbit-hole sentences are
  // quarantined into ## Out of scope (trailing period removed, leading
  // connectives stripped), want sentences become ## Goal bullets (max 3, in
  // order, preamble clause trimmed, "Maybe " dropped).
  const sentences = splitSentences(paragraphText)
    .map((s) => stripFiller(stripListMarker(s)))
    .filter(Boolean);
  const goalSentences = [];
  const outOfScopeSentences = [];
  for (const sentence of sentences) {
    if (isDeferredSentence(sentence) || isRabbitHoleSentence(sentence)) {
      outOfScopeSentences.push(oosText(dropTrailingPeriod(sentence)));
    } else if (isWantSentence(sentence) && goalSentences.length < 3) {
      goalSentences.push(goalText(sentence));
    }
  }

  // distilled: the first want sentence's Goal text with its "I want " lead
  // removed (capitalised), else the first substantive sentence.
  const distilledSource = goalSentences[0]
    ? distilledFromGoal(goalSentences[0])
    : sentences.find((s) => s.length > 10) || sentences[0] || denoised.slice(0, 100);
  const distilled = [...quoteFrontmatterValue(distilledSource)].slice(0, 200).join('');

  // Template: an explicit --template wins; otherwise guess from the earliest
  // keyword mention in the reflowed text, falling back to none.
  let chosenTemplate = template;
  let templateGuess = null;
  if (!chosenTemplate) {
    templateGuess = guessTemplate(paragraphText);
    chosenTemplate = templateGuess ? templateGuess.template : 'none';
  }
  const flowsHeader = chosenTemplate === 'library' ? '## Public API' : '## Core flows';

  const goalSection = goalSentences.length > 0
    ? goalSentences.map((s) => `- ${s}`).join('\n')
    : '- TODO: Define the primary user problem and solution';
  const outOfScopeSection = outOfScopeSentences.length > 0
    ? outOfScopeSentences.map((s) => `- ${s}`).join('\n')
    : '- TODO: Non-goals to exclude from prototype';
  let risksSection = '- ASSUMPTION: Inferred from input dump; needs human confirmation';
  if (templateGuess) {
    risksSection += `\n- ASSUMPTION: template "${templateGuess.template}" guessed from "${templateGuess.keyword}"; change it if wrong`;
  }
  // Never lose input: the transcript rides along as a blockquote in
  // ## Source. It is a section the parser keeps to itself — check, score,
  // export and handoff read only their own headings, so it never counts as
  // Notes and never reaches the rabbit-hole, trust or smell matchers.
  // The quote keeps the original lines (only surrounding whitespace trimmed),
  // never the filler-stripped ones: no line-start heuristic can tell a
  // filler "like" from a wrapped "…exports:\nlike CSV", so none is applied.
  const sourceText = rawLines.join('\n').trim();
  const sourceQuote = sourceText
    ? sourceText
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>'))
        .join('\n')
    : '';

  const draft = `---
schema: ${SCHEMA_VERSION}
template: ${chosenTemplate}
distilled: "${distilled}"
---
# Draft Prototype

## Goal
${goalSection}

${flowsHeader}
1. TODO: Smallest demoable flow (1-3 numbered items)

## Out of scope
${outOfScopeSection}

${demoScaffold}

## Risks & assumptions
${risksSection}

## Notes
- Source: ${inputPath || 'stdin'}
- De-noised by b2i dump; fill in all TODO sections before running b2i check.

${judgmentScaffold(chosenTemplate)}
## Source
${sourceQuote}`;

  const output = draft.trimEnd() + '\n';

  if (outputPath) {
    const resolvedOut = resolveBriefOutput(outputPath);
    const exists = writeBriefNoClobber(resolvedOut, output, args.includes('--force'));
    if (exists) {
      if (isJson) console.log(JSON.stringify({ ok: false, error: exists }, null, 2));
      else console.error(`Brainstorm2idea dump — ${c.red('FAIL')}\n  ${exists}`);
      return 1;
    }
    if (isJson) {
      console.log(JSON.stringify({ ok: true, output: resolvedOut }, null, 2));
    } else {
      console.log(`Brainstorm2idea dump — ${c.green('SUCCESS')}`);
      console.log(`  output: ${resolvedOut}`);
      console.log(`  draft:  this is a TODO scaffold; b2i check fails until the TODOs are filled in`);
    }
  } else {
    process.stdout.write(output.endsWith('\n') ? output : output + '\n');
  }

  return 0;
}

export function cmdInit(args) {
  const isJson = args.includes('--json');
  let outputPath = null;
  let name = null;
  let template = null;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--output' && args[i + 1]) {
      outputPath = args[++i];
    } else if (a === '--template' && args[i + 1]) {
      template = args[++i].toLowerCase();
    } else if (!a.startsWith('--') && !name) {
      name = a;
    }
  }

  if (!name) {
    const err = 'usage: b2i init <name> [--template web|api|cli|worker|library|none] [--output <path>] [--force] [--json]';
    if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
    else console.error(`Brainstorm2idea init — ${c.red('FAIL')}\n  ${err}`);
    return 1;
  }

  if (template && !VALID_TEMPLATES.includes(template)) {
    const err = `invalid template "${template}" (must be one of: ${VALID_TEMPLATES.join(', ')})`;
    if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
    else console.error(`Brainstorm2idea init — ${c.red('FAIL')}\n  ${err}`);
    return 1;
  }

  const chosenTemplate = template || 'cli';
  const flowsHeader = chosenTemplate === 'library' ? '## Public API' : '## Core flows';
  // The H1 is parsed verbatim, so it keeps the user's quotes; only the
  // frontmatter value needs quote-escaping.
  const heading = sanitizeInlineText(name);
  if (!heading) {
    const err = 'name must contain at least one non-whitespace character';
    if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
    else console.error(`Brainstorm2idea init — ${c.red('FAIL')}\n  ${err}`);
    return 1;
  }
  const distilled = [...quoteFrontmatterValue(`TODO: one-line pitch for ${heading}`)].slice(0, 200).join('');
  const briefPath = outputPath || resolve(process.cwd(), 'brief.md');

  const briefMd = `---
schema: ${SCHEMA_VERSION}
template: ${chosenTemplate}
distilled: "${distilled}"
---
# ${heading}

## Goal
- TODO: Define the primary user problem this prototype solves

${flowsHeader}
1. TODO: Smallest demoable flow (1-3 numbered items)

## Out of scope
- TODO: Non-goals to exclude from the prototype milestone

${demoScaffold}

## Risks & assumptions
- ASSUMPTION: Inferred from project context; needs human confirmation

## Notes
- Created by \`b2i init\`; fill in all TODO sections before running \`b2i check\`.

${judgmentScaffold(chosenTemplate)}`;

  // Self-verify: the scaffold must stay schema-shaped. Failing check on TODO
  // placeholders is the point of a draft; any other error refuses the write.
  const selfCheck = validateBrief(briefMd);
  const structuralErrors = selfCheck.errors.filter((e) => !PLACEHOLDER_ERROR.test(e));
  if (structuralErrors.length > 0) {
    const err = `generated brief is invalid: ${structuralErrors.join('; ')}`;
    if (isJson) console.log(JSON.stringify({ ok: false, error: err }, null, 2));
    else console.error(`Brainstorm2idea init — ${c.red('FAIL')}\n  ${err}`);
    return 1;
  }

  const resolvedOut = outputPath ? resolveBriefOutput(outputPath) : briefPath;
  // Same no-clobber contract as spark and dump: an existing brief is never
  // overwritten unless --force says so, atomically (`wx`), with missing
  // parent directories created first.
  const clobber = writeBriefNoClobber(resolvedOut, briefMd.trimEnd() + '\n', args.includes('--force'));
  if (clobber) {
    if (isJson) console.log(JSON.stringify({ ok: false, error: clobber }, null, 2));
    else console.error(`Brainstorm2idea init — ${c.red('FAIL')}\n  ${clobber}`);
    return 1;
  }

  if (isJson) {
    console.log(JSON.stringify({ ok: true, path: resolvedOut, template: chosenTemplate }, null, 2));
  } else {
    console.log(`Brainstorm2idea init — ${c.green('SUCCESS')}`);
    console.log(`  brief:   ${resolvedOut}`);
    console.log(`  template: ${c.cyan(chosenTemplate)}`);
    console.log(`  draft:   this is a TODO scaffold; b2i check fails until the TODOs are filled in`);
    console.log(`\nNext steps:`);
    console.log(`  1. Edit ${resolvedOut} to fill in the TODO sections`);
    console.log(`  2. b2i check ${resolvedOut}`);
    console.log(`  3. b2i score ${resolvedOut}`);
    console.log(`  4. (optional) b2i handoff ./${projectSlug(heading)}${resolvedOut === resolve(process.cwd(), 'brief.md') ? '' : ` --brief ${shellArg(outputPath)}`} — scaffold with idea2prototype (${I2P_URL}), or keep the brief`);
  }

  return 0;
}

export function cmdExport(args) {
  const isJson = args.includes('--json');
  let format = isJson ? 'json' : 'prompt';
  let outputPath = null;
  let briefPath = null;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--format' && args[i + 1]) {
      format = args[++i].toLowerCase();
    } else if (a === '--output' && args[i + 1]) {
      outputPath = args[++i];
    } else if (a === '--json') {
      format = 'json';
    } else if (!a.startsWith('--') && !briefPath) {
      briefPath = a;
    }
  }

  briefPath = briefPath || './brief.md';
  let content;

  if (briefPath === '-') {
    try {
      content = readFileSync(0, 'utf8');
    } catch (err) {
      const msg = `failed to read stdin: ${err.message}`;
      if (isJson || format === 'json') console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
      else console.error(`Brainstorm2idea export — ${c.red('FAIL')}\n  ${msg}`);
      return 1;
    }
  } else {
    const resolved = resolve(process.cwd(), briefPath);
    if (!existsSync(resolved)) {
      const msg = `file not found: ${briefPath}`;
      if (isJson || format === 'json') console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
      else console.error(`Brainstorm2idea export — ${c.red('FAIL')}\n  ${msg}`);
      return 1;
    }
    content = readFileSync(resolved, 'utf8');
  }

  try {
    const rendered = exportBrief(content, { format });
    if (outputPath) {
      const resolvedOut = resolve(process.cwd(), outputPath);
      writeFileSync(resolvedOut, rendered, 'utf8');
      if (isJson) {
        console.log(JSON.stringify({ ok: true, format, output: resolvedOut }, null, 2));
      } else {
        console.log(`Brainstorm2idea export — ${c.green('SUCCESS')}`);
        console.log(`  format: ${c.cyan(format)}`);
        console.log(`  output: ${resolvedOut}`);
      }
    } else {
      if (format === 'json') {
        console.log(rendered);
      } else {
        process.stdout.write(rendered.endsWith('\n') ? rendered : rendered + '\n');
      }
    }
    return 0;
  } catch (err) {
    if (isJson || format === 'json') {
      console.log(JSON.stringify({ ok: false, error: err.message }, null, 2));
    } else {
      console.error(`Brainstorm2idea export — ${c.red('FAIL')}\n  ${err.message}`);
    }
    return 1;
  }
}

// ---------------------------------------------------------------------------
// Main CLI Router
// ---------------------------------------------------------------------------

/**
 * Turn a filesystem error into a one-line, agent-readable note.
 * Node's raw messages ("EISDIR: illegal operation on a directory, read") omit
 * which argument was wrong, and an uncaught one prints a stack trace.
 */
export function describeFsError(err) {
  const where = err?.path ? `: ${err.path}` : '';
  switch (err?.code) {
    case 'EISDIR': return `expected a file but got a directory${where}`;
    case 'ENOENT': return `no such file or directory${where}`;
    case 'ENOTDIR': return `a parent of this path is not a directory${where}`;
    case 'EACCES':
    case 'EPERM': return `permission denied${where}`;
    case 'EROFS': return `read-only file system${where}`;
    default: return err?.message || String(err);
  }
}

export function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  try {
    return route(command, rest);
  } catch (err) {
    const msg = describeFsError(err);
    if (rest.includes('--json')) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
    else console.error(`Brainstorm2idea ${command} — FAIL\n  ${msg}`);
    return 1;
  }
}

function route(command, rest = []) {
  if (command === 'help' && rest[0] && HELP[rest[0]]) {
    console.log(HELP[rest[0]]);
    return 0;
  }
  if (CLI_COMMANDS.includes(command) && (rest.includes('--help') || rest.includes('-h'))) {
    console.log(HELP[command]);
    return 0;
  }

  switch (command) {
    case 'check':
      return cmdCheck(rest);
    case 'score':
      return cmdScore(rest);
    case 'spark':
      return cmdSpark(rest);
    case 'export':
      return cmdExport(rest);
    case 'dump':
      return cmdDump(rest);
    case 'init':
      return cmdInit(rest);
    case 'list':
      return cmdList(rest);
    case 'handoff':
      return cmdHandoff(rest);
    case '--version':
    case '-v':
    case 'version':
      console.log(VERSION);
      return 0;
    case '--help':
    case '-h':
    case 'help':
    case undefined:
      console.log(`brainstorm2idea v${VERSION} — turn fuzzy ideas into linted prototype briefs`);
      console.log(`\nUsage:`);
      console.log(`  b2i check [brief] [--fix] [--json]`);
      console.log(`  b2i score [brief] [--json]`);
      console.log(`  b2i spark [category] [--seed <id>] [--output <path>] [--force] [--json]`);
      console.log(`  b2i export [brief] [--format prompt|issues|prd|json] [--output <path>] [--json]`);
      console.log(`  b2i dump [file|-] [--template web|api|cli|worker|library|none] [--output <path>] [--force] [--json]`);
      console.log(`  b2i init <name> [--template web|api|cli|worker|library|none] [--output <path>] [--force] [--json]`);
      console.log(`  b2i handoff <dir> [--target i2p|raw] [--brief <path>] [--i2p <path>] [--dry-run] [--json]`);
      console.log(`  b2i list [dir] [--json]`);
      console.log(`  b2i version`);
      return 0;
    default:
      console.error(`unknown command "${command}" — run: b2i help`);
      return 1;
  }
}

// Direct execution (`node .../brainstorm2idea.mjs <cmd>`, the path SKILL.md documents).
// Compare real paths rather than filename suffixes: npm's POSIX bin is a symlink
// named `b2i`, and bin/b2i.mjs calls main() itself.
export function isDirectRun(argv1 = process.argv[1], self = fileURLToPath(import.meta.url)) {
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(self);
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  // exitCode (not exit()) so piped stdout is fully flushed before the process ends.
  process.exitCode = main();
}
