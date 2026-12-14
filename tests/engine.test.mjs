import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync, existsSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, chmodSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extractTopLevelListItems } from '../skills/brainstorm2idea/scripts/parser.mjs';
import {
  parseFrontmatter,
  parseSections,
  extractListItems,
  validateBrief,
  mergeSectionsIntoPrototype,
  exportBrief,
  scoreBrief,
  fixBrief,
  introspectI2pTemplates,
  HELP,
  RABBIT_HOLES,
  TRUST_TRIGGERS,
  VALID_TEMPLATES,
  SCHEMA_VERSION,
  VERSION,
  SPARK_CATALOG,
  projectSlug,
  describeNextStep,
  shellArg,
  I2P_URL,
} from '../skills/brainstorm2idea/scripts/brainstorm2idea.mjs';

const B2I_CLI = resolve('bin/b2i.mjs');
const MOCK_I2P = resolve('tests/fixtures/mock-i2p.mjs');
const FIXTURES_DIR = resolve('tests/fixtures');
const TMP_DIR = resolve('tests/tmp-test-sandbox');

// CLI output is asserted as plain text: a FORCE_COLOR in the caller's
// environment would otherwise leak into every spawned b2i.
delete process.env.FORCE_COLOR;

function runB2i(args, env = {}, input = null, cwd = undefined) {
  const opts = {
    encoding: 'utf8',
    cwd,
    env: { ...process.env, ...env },
  };
  if (input !== null) opts.input = input;
  const res = spawnSync(process.execPath, [B2I_CLI, ...args], opts);
  return {
    code: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    all: (res.stdout || '') + (res.stderr || ''),
  };
}

// Fill an init TODO draft with minimal real content so it can pass check and
// be scored (distilled + the three scaffolded sections).
function fillInitDraft(md) {
  return md
    .replace(/^distilled: ".*"$/m, 'distilled: "Zero-config local utility prototype"')
    .replace('- TODO: Define the primary user problem this prototype solves', '- Parse markdown into titled sections')
    .replace('1. TODO: Smallest demoable flow (1-3 numbered items)', '1. parseSections(markdownText) splits the document into sections')
    .replace('- TODO: Non-goals to exclude from the prototype milestone', '- Full CommonMark rendering');
}

describe('1. Frontmatter Parser & Section Extraction', () => {
  test('parses frontmatter and handles colon inside quoted strings', () => {
    const raw = `---
schema: b2i-brief@1
template: cli # inline comment
distilled: "Tool: parse, convert: and run" # comment after quote
---
# My Tool
## Goal
- Build it
`;
    const { meta, body } = parseFrontmatter(raw);
    assert.equal(meta.schema, 'b2i-brief@1');
    assert.equal(meta.template, 'cli');
    assert.equal(meta.distilled, 'Tool: parse, convert: and run');

    const { title, sections } = parseSections(body);
    assert.equal(title, 'My Tool');
    assert.ok(sections.Goal);
    assert.match(sections.Goal, /Build it/);
  });

  test('handles missing frontmatter gracefully', () => {
    const raw = `# No Frontmatter\nJust body`;
    const { meta, body } = parseFrontmatter(raw);
    assert.deepEqual(meta, {});
    assert.equal(body, raw);
  });
});

describe('2. Hard Check Validations (b2i check)', () => {
  test('valid-brief.md passes all 7 checks (7/7)', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'valid-brief.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, true);
    assert.equal(result.passed, 7);
    assert.equal(result.errors.length, 0);
  });

  test('library-template.md passes and accepts Public API section', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'library-template.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, true);
    assert.equal(result.passed, 7);
  });

  test('none-template.md passes check', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'none-template.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, true);
    assert.equal(result.passed, 7);
    assert.equal(result.meta.template, 'none');
  });

  test('colon-in-distilled.md parses and passes', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'colon-in-distilled.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, true);
    assert.match(result.meta.distilled, /API tool: parse/);
  });

  test('fail-no-h1.md fails check 2 (name)', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'fail-no-h1.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('name: missing H1')));
  });

  test('fail-invalid-template.md fails check 3 (template)', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'fail-invalid-template.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('template: invalid "mobile"')));
  });

  test('fail-goal-4-bullets.md fails check 4 (goal)', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'fail-goal-4-bullets.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('goal: 4 bullets, max 3')));
  });

  test('fail-no-flows.md fails check 5 (flows)', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'fail-no-flows.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('flows: 0 numbered flows found')));
  });

  test('fail-unnumbered-flows.md fails check 5 (numbered items required)', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'fail-unnumbered-flows.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('flows: 0 numbered flows found')));
  });

  test('fail-no-out-of-scope.md fails check 6 (out-of-scope)', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'fail-no-out-of-scope.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('out-of-scope: at least 1 bullet required')));
  });

  test('fail-distilled-too-long.md fails check 7 (distilled > 200 chars)', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'fail-distilled-too-long.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('chars, max 200')));
  });

  test('fail-missing-schema.md fails check 1 (schema)', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'fail-missing-schema.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('schema: missing frontmatter schema')));
  });

  test('warn-notes-overflow.md passes check with warning', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'warn-notes-overflow.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, true);
    assert.equal(result.passed, 7);
    assert.ok(result.warnings.some((w) => w.includes('notes: 7 bullets, recommended max 6')));
  });

  test('warn-schema-drift.md passes check with drift warning', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'warn-schema-drift.md'), 'utf8');
    const result = validateBrief(content);
    assert.equal(result.ok, true);
    assert.equal(result.passed, 7);
    assert.ok(result.warnings.some((w) => w.includes('schema drift')));
  });
});

describe('3. CLI Commands: check, list', () => {
  test('b2i check exits 0 with compact PASS verdict', () => {
    const res = runB2i(['check', join(FIXTURES_DIR, 'valid-brief.md')]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Brainstorm2idea check — PASS \(7\/7\)/);
  });

  test('b2i check --json outputs machine-readable result', () => {
    const res = runB2i(['check', join(FIXTURES_DIR, 'valid-brief.md'), '--json']);
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.passed, 7);
    assert.equal(parsed.meta.name, 'Recipe Box');
  });

  test('b2i check on failing brief prints at most 3 failure notes', () => {
    const res = runB2i(['check', join(FIXTURES_DIR, 'fail-goal-4-bullets.md')]);
    assert.equal(res.code, 1);
    assert.match(res.all, /Brainstorm2idea check — FAIL \(6\/7\)/);
    const lines = res.all.trim().split('\n');
    assert.ok(lines.length <= 4); // verdict + max 3 notes
  });

  test('b2i check on non-existent file exits 1', () => {
    const res = runB2i(['check', 'non-existent-brief.md']);
    assert.equal(res.code, 1);
    assert.match(res.all, /file not found/);
  });

  test('b2i list outputs schema and templates', () => {
    const res = runB2i(['list']);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /b2i-brief@1/);
    assert.match(res.stdout, /web, api, cli, worker, library, none/);
  });

  test('b2i list --json outputs structured metadata', () => {
    const res = runB2i(['list', '--json']);
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.schema, 'b2i-brief@1');
    assert.deepEqual(parsed.templates, VALID_TEMPLATES);
  });
});

describe('4. CLI Command: handoff', () => {
  beforeEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('handoff blocks and exits 1 if brief fails preflight check', () => {
    const res = runB2i(['handoff', 'target-app', '--brief', join(FIXTURES_DIR, 'fail-goal-4-bullets.md')]);
    assert.equal(res.code, 1);
    assert.match(res.all, /Handoff aborted/);
    assert.equal(existsSync('target-app'), false);
  });

  test('handoff with template: none politely declines and exits 0', () => {
    const res = runB2i(['handoff', 'brand-app', '--brief', join(FIXTURES_DIR, 'none-template.md')]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Brief-only mode \(template: none\) — handoff skipped/);
    assert.equal(existsSync('brand-app'), false);
  });

  test('handoff --dry-run prints preview without touching filesystem', () => {
    const targetDir = join(TMP_DIR, 'dry-run-app');
    const res = runB2i(['handoff', targetDir, '--brief', join(FIXTURES_DIR, 'valid-brief.md'), '--dry-run']);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Brainstorm2idea handoff — DRY RUN/);
    assert.match(res.stdout, /Preview of merged PROTOTYPE\.md/);
    assert.equal(existsSync(targetDir), false);
  });

  test('handoff succeeds with mock-i2p, merges sections and moves brief', () => {
    const targetDir = join(TMP_DIR, 'scaffolded-app');
    const tempBrief = join(TMP_DIR, 'active-brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), tempBrief);

    const res = runB2i(['handoff', targetDir, '--brief', tempBrief, '--i2p', MOCK_I2P]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Brainstorm2idea handoff — SUCCESS/);

    // Source brief must be deleted (moved)
    assert.equal(existsSync(tempBrief), false);

    // Target PROTOTYPE.md must exist and contain merged sections
    const protoPath = join(targetDir, 'PROTOTYPE.md');
    assert.ok(existsSync(protoPath));
    const protoContent = readFileSync(protoPath, 'utf8');

    assert.match(protoContent, /# Prototype spec — Recipe Box/);
    assert.match(protoContent, /> Idea: Recipe box that lets cooks save recipes/);
    assert.match(protoContent, /## Goal\r?\n- Save recipes with tags/);
    assert.match(protoContent, /## Core flows\r?\n1\. Save recipe/);
    assert.match(protoContent, /## Modules \(optional\)/); // template section preserved
    assert.match(protoContent, /## Out of scope\r?\n- Cloud synchronization/);
    assert.match(protoContent, /## Risks & assumptions\r?\n- ASSUMPTION: browser local storage/);
    assert.match(protoContent, /## Notes\r?\n- Keep UI minimal/);
  });

  test('handoff merges properly into library template (Public API section)', () => {
    const targetDir = join(TMP_DIR, 'library-app');
    const tempBrief = join(TMP_DIR, 'lib-brief.md');
    copyFileSync(join(FIXTURES_DIR, 'library-template.md'), tempBrief);

    const res = runB2i(['handoff', targetDir, '--brief', tempBrief, '--i2p', MOCK_I2P]);
    assert.equal(res.code, 0);

    const protoContent = readFileSync(join(targetDir, 'PROTOTYPE.md'), 'utf8');
    assert.match(protoContent, /## Public API\r?\n1\. parseSections/);
    assert.match(protoContent, /## Out of scope\r?\n- Full CommonMark/);
  });

  test('handoff preserves brief if i2p new execution fails', () => {
    const targetDir = join(TMP_DIR, 'fail-app');
    const tempBrief = join(TMP_DIR, 'fail-brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), tempBrief);

    const res = runB2i(['handoff', targetDir, '--brief', tempBrief, '--i2p', MOCK_I2P], {
      MOCK_FAIL_NEW: '1',
    });
    assert.equal(res.code, 1);
    assert.match(res.all, /mock error: failed to create prototype/);
    assert.equal(existsSync(tempBrief), true); // brief is preserved
  });

  test('handoff handles special characters in name and distilled safely', () => {
    const targetDir = join(TMP_DIR, 'safe-app');
    const specialBrief = join(TMP_DIR, 'special-brief.md');
    const content = `---
schema: b2i-brief@1
template: cli
distilled: "CLI 'tool': test $VAR & pipe | redirect"
---
# Special & "Safe" $App

## Goal
- Handle $special & 'quotes' cleanly

## Core flows
1. Process input with special chars: <foo> & "bar"

## Out of scope
- Shell exploits
`;
    writeFileSync(specialBrief, content, 'utf8');

    const res = runB2i(['handoff', targetDir, '--brief', specialBrief, '--i2p', MOCK_I2P]);
    assert.equal(res.code, 0);

    const proto = readFileSync(join(targetDir, 'PROTOTYPE.md'), 'utf8');
    // i2p rejects `"` in --name, so handoff passes it as `'`.
    assert.match(proto, /Special & 'Safe' \$App/);
    assert.match(proto, /CLI 'tool': test \$VAR & pipe \| redirect/);
    assert.equal(existsSync(specialBrief), false);
  });

  test('handoff --target raw creates standalone PROTOTYPE.md without i2p dependency', () => {
    const targetDir = join(TMP_DIR, 'raw-app');
    const tempBrief = join(TMP_DIR, 'raw-brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), tempBrief);

    const res = runB2i(['handoff', targetDir, '--target', 'raw', '--brief', tempBrief]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Brainstorm2idea handoff — SUCCESS \(raw target\)/);
    assert.equal(existsSync(tempBrief), false, 'source brief is moved/removed');

    const protoPath = join(targetDir, 'PROTOTYPE.md');
    assert.ok(existsSync(protoPath), 'PROTOTYPE.md created');
    const protoContent = readFileSync(protoPath, 'utf8');
    assert.match(protoContent, /# Prototype spec — Recipe Box/);
    assert.match(protoContent, /## Goal/);
    assert.match(protoContent, /## Core flows/);
    assert.match(protoContent, /## Out of scope/);
  });

  test('handoff --target raw --dry-run previews scaffold without writing disk', () => {
    const targetDir = join(TMP_DIR, 'raw-dry-run-app');
    const tempBrief = join(TMP_DIR, 'raw-dry-brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), tempBrief);

    const res = runB2i(['handoff', targetDir, '--target', 'raw', '--brief', tempBrief, '--dry-run']);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Brainstorm2idea handoff — DRY RUN \(raw target\)/);
    assert.equal(existsSync(targetDir), false, 'target dir is not created on dry-run');
    assert.equal(existsSync(tempBrief), true, 'brief is untouched on dry-run');
  });

  test('handoff --target raw --json outputs structured payload', () => {
    const targetDir = join(TMP_DIR, 'raw-json-app');
    const tempBrief = join(TMP_DIR, 'raw-json-brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), tempBrief);

    const res = runB2i(['handoff', targetDir, '--target', 'raw', '--brief', tempBrief, '--json']);
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.target, 'raw');
    assert.equal(parsed.status, 'scaffolded');
  });

  test('introspectI2pTemplates engine function unit tests', () => {
    const custom = introspectI2pTemplates(null);
    assert.equal(custom.source, 'pinned');
    assert.equal(custom.reason, 'custom-command');
    assert.deepEqual(custom.templates, ['web', 'api', 'cli', 'worker', 'library']);

    const live = introspectI2pTemplates({ cmd: process.execPath, cmdArgs: [MOCK_I2P] });
    assert.equal(live.source, 'live');
    assert.deepEqual(live.templates, ['web', 'api', 'cli', 'worker', 'library']);
  });

  test('introspectI2pTemplates live hit: mock lists templates, handoff succeeds with live source', () => {
    const targetDir = join(TMP_DIR, 'live-hit-app');
    const tempBrief = join(TMP_DIR, 'live-hit-brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), tempBrief);

    const res = runB2i(['handoff', targetDir, '--brief', tempBrief, '--i2p', MOCK_I2P, '--json']);
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.introspection.source, 'live');
    assert.deepEqual(parsed.introspection.templates, ['web', 'api', 'cli', 'worker', 'library']);
    assert.equal(existsSync(join(targetDir, 'PROTOTYPE.md')), true);
  });

  test('future template: template not in pinned enum accepted via live introspection', () => {
    const targetDir = join(TMP_DIR, 'future-template-app');
    const tempBrief = join(TMP_DIR, 'future-brief.md');
    const briefContent = `---
schema: b2i-brief@1
template: plugin
distilled: "Plugin archetype for developer tools"
---
# Plugin System

## Goal
- Build modular plugin engine

## Core flows
1. Load plugin module from disk
2. Dispatch hook events to plugin

## Out of scope
- Plugin marketplace
`;
    writeFileSync(tempBrief, briefContent, 'utf8');

    // Plain b2i check must fail because 'plugin' is not in the pinned enum
    const checkRes = runB2i(['check', tempBrief]);
    assert.equal(checkRes.code, 1);
    assert.match(checkRes.all, /template: invalid "plugin"/);

    // Handoff with mock listing 'plugin' must succeed
    const res = runB2i(
      ['handoff', targetDir, '--brief', tempBrief, '--i2p', MOCK_I2P, '--json'],
      { MOCK_I2P_TEMPLATES: 'web,api,cli,worker,library,plugin' }
    );
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.introspection.source, 'live');
    assert.ok(parsed.introspection.templates.includes('plugin'));
    assert.match(parsed.note, /template accepted via live i2p introspection/);
    assert.equal(existsSync(join(targetDir, 'PROTOTYPE.md')), true);
  });

  test('early error: template not in live set fails early naming live templates', () => {
    const targetDir = join(TMP_DIR, 'early-err-app');
    const tempBrief = join(TMP_DIR, 'worker-brief.md');
    const briefContent = `---
schema: b2i-brief@1
template: worker
distilled: "Queue worker prototype"
---
# Queue Worker

## Goal
- Process background jobs

## Core flows
1. Fetch item from queue
2. Process job

## Out of scope
- Distributed locking
`;
    writeFileSync(tempBrief, briefContent, 'utf8');

    // Mock i2p only supports web and cli
    const res = runB2i(
      ['handoff', targetDir, '--brief', tempBrief, '--i2p', MOCK_I2P],
      { MOCK_I2P_TEMPLATES: 'web,cli' }
    );
    assert.equal(res.code, 1);
    assert.match(res.all, /template "worker" is not supported by the live idea2prototype generator/);
    assert.match(res.all, /available: web, cli/);
    assert.equal(existsSync(targetDir), false);
    assert.equal(existsSync(tempBrief), true);
  });

  test('fallback on garbage: invalid JSON falls back to pinned templates', () => {
    const targetDir = join(TMP_DIR, 'fallback-garbage-app');
    const tempBrief = join(TMP_DIR, 'garbage-brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), tempBrief);

    const res = runB2i(
      ['handoff', targetDir, '--brief', tempBrief, '--i2p', MOCK_I2P, '--json'],
      { MOCK_I2P_MODE: 'garbage' }
    );
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.introspection.source, 'pinned');
    assert.equal(parsed.introspection.reason, 'invalid-json');
    assert.equal(existsSync(join(targetDir, 'PROTOTYPE.md')), true);
  });

  test('fallback on exit-1: mock error falls back to pinned templates', () => {
    const targetDir = join(TMP_DIR, 'fallback-fail-app');
    const tempBrief = join(TMP_DIR, 'fail-brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), tempBrief);

    const res = runB2i(
      ['handoff', targetDir, '--brief', tempBrief, '--i2p', MOCK_I2P, '--json'],
      { MOCK_I2P_MODE: 'fail' }
    );
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.introspection.source, 'pinned');
    assert.equal(parsed.introspection.reason, 'non-zero');
    assert.equal(existsSync(join(targetDir, 'PROTOTYPE.md')), true);
  });

  test('fallback on hang: timeout falls back to pinned templates', () => {
    const targetDir = join(TMP_DIR, 'fallback-hang-app');
    const tempBrief = join(TMP_DIR, 'hang-brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), tempBrief);

    const res = runB2i(
      ['handoff', targetDir, '--brief', tempBrief, '--i2p', MOCK_I2P, '--json'],
      { MOCK_I2P_MODE: 'hang', B2I_INTROSPECT_TIMEOUT_MS: '300' }
    );
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.introspection.source, 'pinned');
    assert.equal(parsed.introspection.reason, 'timeout');
    assert.equal(existsSync(join(targetDir, 'PROTOTYPE.md')), true);
  });

  test('custom command: B2I_HANDOFF_CMD skips introspection with custom-command reason', () => {
    const res = runB2i(
      ['handoff', 'custom-app', '--brief', join(FIXTURES_DIR, 'valid-brief.md'), '--dry-run', '--json'],
      { B2I_HANDOFF_CMD: 'custom-scaffold-tool' }
    );
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.introspection.source, 'pinned');
    assert.equal(parsed.introspection.reason, 'custom-command');
  });
});

describe('5. Doability Scorer (scoreBrief & b2i score)', () => {
  test('scoreBrief awards high score to well-scoped brief', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'valid-brief.md'), 'utf8');
    const result = scoreBrief(content);
    assert.equal(result.ok, true);
    assert.ok(result.score >= 75);
    assert.ok(['GOOD', 'EXCELLENT'].includes(result.grade));
    assert.ok(result.breakdown.scope > 0);
  });

  test('scoreBrief identifies and mitigates rabbit holes in out-of-scope', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'rabbit-hole-brief.md'), 'utf8');
    const result = scoreBrief(content);
    assert.equal(result.ok, true);
    assert.equal(result.breakdown.rabbitHoles, 40, 'full rabbit holes score when all mitigated');
    assert.ok(result.tips.some((t) => t.includes('Mitigated OAuth/SSO')));
    assert.ok(result.tips.some((t) => t.includes('Mitigated Payment gateway')));
  });

  test('scoreBrief penalizes unmitigated rabbit holes in core flows', () => {
    const unmitigated = `---
schema: b2i-brief@1
template: web
distilled: Shopping app with real-time Stripe checkout and OAuth SSO
---
# Dangerous App

## Goal
- Build checkout and auth

## Core flows
1. User logs in using oauth sso
2. User pays with stripe checkout

## Out of scope
- Mobile apps
`;
    const result = scoreBrief(unmitigated);
    assert.equal(result.ok, true);
    // 2 rabbit holes in flows: OAuth and Stripe (-30 pts from 40 = 10 pts)
    assert.equal(result.breakdown.rabbitHoles, 10);
    assert.ok(result.tips.some((t) => t.includes('Detected OAuth/SSO')));
    assert.ok(result.tips.some((t) => t.includes('Detected Payment gateway')));
  });

  test('scoreBrief detects multi-tenancy rabbit hole in core flows', () => {
    const content = `---
schema: b2i-brief@1
template: web
distilled: Multi-tenant SaaS dashboard
---
# SaaS Dashboard

## Goal
- Serve multiple tenants

## Core flows
1. Multi-tenant onboarding with subdomain routing
2. Cross-tenant data isolation

## Out of scope
- Custom UI theming
- Email notification service
`;
    const result = scoreBrief(content);
    assert.equal(result.ok, true);
    assert.ok(result.tips.some((t) => t.includes('Detected Multi-tenancy')));
    assert.equal(result.breakdown.rabbitHoles, 25, 'one unmitigated rabbit hole: 40 - 15 = 25');
  });

  test('scoreBrief mitigates multi-tenancy when in out-of-scope', () => {
    const content = `---
schema: b2i-brief@1
template: web
distilled: Single-tenant dashboard
---
# Dashboard

## Goal
- Show metrics for one org

## Core flows
1. View metrics dashboard

## Out of scope
- Multi-tenant subdomain routing
- Cross-org data sharing
`;
    const result = scoreBrief(content);
    assert.equal(result.ok, true);
    assert.ok(result.tips.some((t) => t.includes('Mitigated Multi-tenancy')));
    assert.equal(result.breakdown.rabbitHoles, 40, 'all mitigated: full 40 pts');
  });

  test('scoreBrief detects native app rabbit hole in core flows', () => {
    const content = `---
schema: b2i-brief@1
template: web
distilled: Mobile-first task manager
---
# Task Manager

## Goal
- Track tasks on mobile

## Core flows
1. Build native iOS and Android app
2. Sync data over the local network

## Out of scope
- Web fallback
`;
    const result = scoreBrief(content);
    assert.equal(result.ok, true);
    assert.ok(result.tips.some((t) => t.includes('Detected Native app')));
    assert.equal(result.breakdown.rabbitHoles, 25, 'one unmitigated rabbit hole: 40 - 15 = 25');
  });

  test('scoreBrief mitigates native app when in out-of-scope', () => {
    const content = `---
schema: b2i-brief@1
template: cli
distilled: CLI task manager
---
# Task CLI

## Goal
- Track tasks in terminal

## Core flows
1. Add task via command line
2. List pending tasks

## Out of scope
- Native iOS/Android mobile app
- Push notification service
`;
    const result = scoreBrief(content);
    assert.equal(result.ok, true);
    assert.ok(result.tips.some((t) => t.includes('Mitigated Native app')));
    assert.equal(result.breakdown.rabbitHoles, 40, 'all mitigated: full 40 pts');
  });

  test('scoreBrief detects real-time media rabbit hole in core flows', () => {
    const content = `---
schema: b2i-brief@1
template: web
distilled: Video chat prototype
---
# Video Chat

## Goal
- Video call between users

## Core flows
1. Start real-time video call
2. Stream audio between peers

## Out of scope
- Call recording
`;
    const result = scoreBrief(content);
    assert.equal(result.ok, true);
    assert.ok(result.tips.some((t) => t.includes('Detected Real-time media')));
    assert.equal(result.breakdown.rabbitHoles, 25, 'one unmitigated rabbit hole: 40 - 15 = 25');
  });

  test('scoreBrief catches generic auth keyword beyond OAuth/SSO', () => {
    const content = `---
schema: b2i-brief@1
template: web
distilled: App with authentication
---
# Auth App

## Goal
- User login and registration

## Core flows
1. User authenticates with password
2. Session management

## Out of scope
- Social login providers
- Hardware security keys
`;
    const result = scoreBrief(content);
    assert.equal(result.ok, true);
    assert.ok(result.tips.some((t) => t.includes('Detected OAuth/SSO')));
    assert.equal(result.breakdown.rabbitHoles, 25, 'one unmitigated rabbit hole: 40 - 15 = 25');
  });

  test('scoreBrief catches generic payment keyword beyond Stripe', () => {
    const content = `---
schema: b2i-brief@1
template: web
distilled: Store with payment processing
---
# Store

## Goal
- Accept customer payments

## Core flows
1. Process payment at checkout
2. Handle refunds

## Out of scope
- Tax calculation engine
- Invoice PDF generation
`;
    const result = scoreBrief(content);
    assert.equal(result.ok, true);
    assert.ok(result.tips.some((t) => t.includes('Detected Payment gateway')));
    assert.equal(result.breakdown.rabbitHoles, 25, 'one unmitigated rabbit hole: 40 - 15 = 25');
  });

  test('scoreBrief returns 0 and INVALID grade for broken briefs', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'fail-no-h1.md'), 'utf8');
    const result = scoreBrief(content);
    assert.equal(result.ok, false);
    assert.equal(result.score, 0);
    assert.equal(result.grade, 'INVALID');
  });

  test('b2i score CLI outputs human verdict with grade', () => {
    const res = runB2i(['score', join(FIXTURES_DIR, 'valid-brief.md')]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Brainstorm2idea score — Doability \d+\/100 \(Grade/);
  });

  test('b2i score --json CLI outputs machine-readable breakdown', () => {
    const res = runB2i(['score', join(FIXTURES_DIR, 'rabbit-hole-brief.md'), '--json']);
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.ok(parsed.score >= 0);
    assert.ok(parsed.breakdown);
    assert.equal(parsed.breakdown.rabbitHoles, 40);
  });

  test('scoreBrief --json exposes structured per-category sub-scores', () => {
    const res = runB2i(['score', join(FIXTURES_DIR, 'rabbit-hole-brief.md'), '--json']);
    const parsed = JSON.parse(res.stdout);
    const { categories } = parsed;
    assert.ok(categories, 'categories object present');
    assert.equal(categories.scope.max, 30);
    assert.equal(categories.scope.outOfScopeBullets, 2);
    assert.equal(categories.rabbitHoles.max, 40);
    assert.deepEqual(categories.rabbitHoles.mitigated, ['OAuth/SSO', 'Payment gateway']);
    assert.deepEqual(categories.rabbitHoles.detected, []);
    assert.equal(categories.alignment.max, 30);
    assert.equal(typeof categories.alignment.risksTagged, 'boolean');
    assert.equal(categories.alignment.templateMismatch, null);
    // categories mirror breakdown — no drift between the two shapes
    assert.equal(categories.scope.score, parsed.breakdown.scope);
    assert.equal(categories.rabbitHoles.score, parsed.breakdown.rabbitHoles);
    assert.equal(categories.alignment.score, parsed.breakdown.alignment);
  });

  test('scoreBrief categories report detected rabbit holes with fixes', () => {
    const unmitigated = `---
schema: b2i-brief@1
template: web
distilled: Shopping app with real-time Stripe checkout and OAuth SSO
---
# Dangerous App

## Goal
- Build checkout and auth

## Core flows
1. User logs in using oauth sso
2. User pays with stripe checkout

## Out of scope
- Mobile apps
`;
    const result = scoreBrief(unmitigated);
    const labels = result.categories.rabbitHoles.detected.map((d) => d.label);
    assert.deepEqual(labels, ['OAuth/SSO', 'Payment gateway']);
    assert.ok(result.categories.rabbitHoles.detected.every((d) => d.fix.length > 0));
    assert.equal(result.categories.scope.outOfScopeBullets, 1);
  });

  test('scoreBrief INVALID result still carries a full categories shape', () => {
    const result = scoreBrief('not a brief at all');
    assert.equal(result.ok, false);
    assert.equal(result.categories.scope.score, 0);
    assert.deepEqual(result.categories.rabbitHoles.detected, []);
    assert.deepEqual(result.categories.rabbitHoles.mitigated, []);
    assert.equal(result.categories.alignment.templateMismatch, null);
  });
});

describe('5b. Mechanical Auto-Fixer (fixBrief & check --fix)', () => {
  test('fixBrief returns null content when nothing is broken', () => {
    const clean = readFileSync(join(FIXTURES_DIR, 'valid-brief.md'), 'utf8');
    const fix = fixBrief(clean);
    assert.equal(fix.content, null);
    assert.deepEqual(fix.fixes, []);
  });

  test('fixBrief re-quotes a distilled value that truncates on interior quotes', () => {
    const broken = `---
schema: b2i-brief@1
template: web
distilled: "Plant app "watering" tracker"
---
# Plant
`;
    const fix = fixBrief(broken);
    assert.ok(fix.content.includes('distilled: "Plant app \'watering\' tracker"'));
    const { meta } = parseFrontmatter(fix.content);
    assert.equal(meta.distilled, "Plant app 'watering' tracker");
  });

  test('fixBrief quotes an unquoted value cut short by an inline # comment', () => {
    const broken = `---
schema: b2i-brief@1
template: cli
distilled: Track #plant watering dates
---
# Plant
`;
    const fix = fixBrief(broken);
    const { meta } = parseFrontmatter(fix.content);
    assert.equal(meta.distilled, 'Track #plant watering dates');
  });

  test('fixBrief heals missing and empty schema keys', () => {
    const missing = fixBrief(`---\ntemplate: cli\ndistilled: "x"\n---\n# T\n`);
    assert.ok(missing.content.includes('schema: b2i-brief@1'));
    const emptied = fixBrief(`---\nschema:\ntemplate: cli\ndistilled: "x"\n---\n# T\n`);
    assert.ok(emptied.content.includes('schema: b2i-brief@1'));
    assert.ok(!emptied.content.includes('schema:\r\n'));
    for (const f of [...missing.fixes, ...emptied.fixes]) {
      assert.match(f, /^schema:/);
    }
  });

  test('fixBrief normalizes whitespace but preserves CRLF line endings', () => {
    const broken = '---\r\nschema: b2i-brief@1\r\ntemplate: cli\r\ndistilled: "x"\r\n---\r\n# T   \r\n\r\n\r\n';
    const fix = fixBrief(broken);
    assert.ok(fix.content.includes('\r\n'));
    assert.ok(!/[ \t]\r?\n/.test(fix.content), 'no trailing spaces remain');
    assert.ok(fix.content.endsWith('---\r\n# T\r\n'), 'trailing blank lines collapsed, single final newline');
    assert.ok(fix.fixes.some((f) => f.startsWith('whitespace:')));
  });

  test('b2i check --fix repairs a broken brief in place and exits 0', () => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
    const target = join(TMP_DIR, 'brief.md');
    writeFileSync(target, `---
schema:
template: web
distilled: "Plant app "watering" tracker"
---
# PlantPulse   

## Goal
- Track watering dates   

## Core flows
1. Tap watered to reset the interval timer

## Out of scope
- Push notifications
- User accounts and authentication
`);

    const before = runB2i(['check', target]);
    assert.equal(before.code, 1);
    const after = runB2i(['check', target, '--fix']);
    assert.equal(after.code, 0, `should pass after fix:\n${after.all}`);
    assert.match(after.stdout, /PASS \(7\/7\)/);
    assert.ok((after.stdout.match(/fixed:/g) || []).length >= 2);

    const fixed = readFileSync(target, 'utf8');
    assert.ok(fixed.includes('schema: b2i-brief@1'));
    assert.ok(fixed.includes("distilled: \"Plant app 'watering' tracker\""));

    // Idempotent: a second --fix run on the healthy brief is a clean no-op.
    const again = runB2i(['check', target, '--fix']);
    assert.equal(again.code, 0);
    assert.ok(!again.stdout.includes('fixed:'));
    rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('b2i check --fix on a passing brief rewrites nothing', () => {
    const target = join(FIXTURES_DIR, 'valid-brief.md');
    const before = readFileSync(target, 'utf8');
    const res = runB2i(['check', target, '--fix']);
    assert.equal(res.code, 0);
    assert.ok(!res.stdout.includes('fixed:'));
    assert.equal(readFileSync(target, 'utf8'), before, 'fixture untouched');
  });

  test('b2i check --fix rejects stdin because there is no file to rewrite', () => {
    const res = runB2i(['check', '-', '--fix'], {}, 'some brief');
    assert.equal(res.code, 1);
    assert.match(res.all, /--fix requires a file path/);
  });

  test('b2i check --fix --json reports appliedFixes and post-fix verdict', () => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
    const target = join(TMP_DIR, 'brief.md');
    writeFileSync(target, `---
schema:
template: cli
distilled: "d"
---
# T

## Goal
- G

## Core flows
1. F

## Out of scope
- A
- B
`);
    const res = runB2i(['check', target, '--fix', '--json']);
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.ok(Array.isArray(parsed.appliedFixes) && parsed.appliedFixes.length >= 1);
    rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('fixBrief never invents content: missing distilled stays missing', () => {
    const broken = `---
schema: b2i-brief@1
template: cli
---
# T
`;
    const fix = fixBrief(broken);
    const result = validateBrief(fix.content);
    assert.equal(result.ok, false, 'distilled still missing after mechanical fix');
    assert.ok(result.errors.some((e) => e.startsWith('distilled:')));
  });
});

describe('6. CLI Command: init', () => {
  beforeEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('b2i init generates a TODO draft that fails check only on placeholders', () => {
    const target = join(TMP_DIR, 'init-brief.md');
    const res = runB2i(['init', 'my-app', '--output', target]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Brainstorm2idea init — SUCCESS/);
    assert.match(res.stdout, /draft:\s+this is a TODO scaffold; b2i check fails until the TODOs are filled in/);
    assert.ok(existsSync(target), 'init writes the brief to disk');

    const content = readFileSync(target, 'utf8');
    const valid = validateBrief(content);
    assert.equal(valid.ok, false, 'a TODO draft must fail check');
    assert.equal(valid.total, 7, 'still 7 checks, no new one');
    assert.equal(valid.passed, 3, 'schema, name and template pass; goal, flows, out-of-scope and distilled fail');
    assert.ok(
      valid.errors.length > 0 && valid.errors.every((e) => /TODO placeholder/.test(e)),
      `only placeholder errors allowed (${valid.errors.join(', ')})`
    );
    assert.match(content, /distilled: "TODO: one-line pitch for my-app"/);
    assert.equal(valid.meta.template, 'cli');
    assert.equal(valid.meta.name, 'my-app');
  });

  test('b2i init --template library emits the Public API section', () => {
    const target = join(TMP_DIR, 'init-lib.md');
    const res = runB2i(['init', 'mylib', '--template', 'library', '--output', target]);
    assert.equal(res.code, 0);

    const content = readFileSync(target, 'utf8');
    assert.match(content, /## Public API/, 'library briefs use the Public API section');
    assert.doesNotMatch(content, /## Core flows/, 'library briefs must not use Core flows');

    const valid = validateBrief(content);
    assert.equal(valid.ok, false, 'library init output is a TODO draft too');
    assert.equal(valid.meta.template, 'library');
    assert.ok(
      valid.errors.length > 0 && valid.errors.every((e) => /TODO placeholder/.test(e)),
      `only placeholder errors allowed (${valid.errors.join(', ')})`
    );
  });

  test('b2i init library brief scores without an alignment penalty', () => {
    const target = join(TMP_DIR, 'init-lib-score.md');
    const res = runB2i(['init', 'mylib', '--template', 'library', '--output', target]);
    assert.equal(res.code, 0);

    const score = scoreBrief(fillInitDraft(readFileSync(target, 'utf8')));
    assert.equal(score.ok, true, `filled draft must pass check (${score.notes?.join(', ')})`);
    assert.equal(
      score.tips.some((t) => t.includes('should describe exported functions/API')),
      false,
      'library briefs must not trigger the library/API alignment notice'
    );
  });

  test('b2i init rejects an invalid template', () => {
    const res = runB2i(['init', 'my-app', '--template', 'mobile']);
    assert.equal(res.code, 1);
    assert.match(res.all, /invalid template "mobile"/);
  });

  test('b2i init requires a name', () => {
    const res = runB2i(['init']);
    assert.equal(res.code, 1);
    assert.match(res.all, /usage: b2i init <name>/);
  });

  test('b2i init refuses to overwrite an existing brief', () => {
    const target = join(TMP_DIR, 'existing-brief.md');
    writeFileSync(target, 'existing content', 'utf8');

    const res = runB2i(['init', 'my-app', '--output', target]);
    assert.equal(res.code, 1);
    assert.match(res.all, /brief already exists/);
    assert.equal(readFileSync(target, 'utf8'), 'existing content', 'existing file is untouched');
  });

  test('b2i init twice without --force fails and keeps the file; --force overwrites', () => {
    const target = join(TMP_DIR, 'force-brief.md');
    const first = runB2i(['init', 'my-app', '--output', target]);
    assert.equal(first.code, 0, first.all);
    const draft = readFileSync(target, 'utf8');

    // A second init without --force refuses — same wording as spark and dump —
    // and leaves the existing brief exactly as it was.
    const second = runB2i(['init', 'my-app', '--output', target]);
    assert.equal(second.code, 1);
    assert.match(second.all, /brief already exists.*pass --force to overwrite it/);
    assert.equal(readFileSync(target, 'utf8'), draft, 'the file is untouched without --force');

    // With --force the scaffold replaces the existing brief.
    const forced = runB2i(['init', 'other-app', '--output', target, '--force']);
    assert.equal(forced.code, 0, forced.all);
    const overwritten = readFileSync(target, 'utf8');
    assert.notEqual(overwritten, draft, 'the brief was overwritten');
    assert.match(overwritten, /^schema: b2i-brief@1/m);
    assert.match(overwritten, /# other-app/);
    const valid = validateBrief(overwritten);
    assert.equal(valid.ok, false, 'still a TODO draft');
    assert.ok(valid.errors.every((e) => /TODO placeholder/.test(e)), 'schema-shaped after --force');
  });

  test('b2i init --json outputs a machine-readable payload', () => {
    const target = join(TMP_DIR, 'init-json.md');
    const res = runB2i(['init', 'my-app', '--output', target, '--json']);
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.template, 'cli');
    assert.equal(parsed.path, resolve(target));
  });

  test('b2i init escapes quotes in the name so the frontmatter round-trips', () => {
    const target = join(TMP_DIR, 'init-quoted.md');
    const res = runB2i(['init', 'my "cool" app', '--output', target]);
    assert.equal(res.code, 0);

    const content = readFileSync(target, 'utf8');
    const { meta } = parseFrontmatter(content);
    assert.ok(
      meta.distilled.includes('cool'),
      `distilled must retain the full name, got "${meta.distilled}"`
    );
    const valid = validateBrief(content);
    assert.equal(valid.ok, false, 'quoted-name init output is still a TODO draft');
    assert.ok(
      valid.errors.length > 0 && valid.errors.every((e) => /TODO placeholder/.test(e)),
      `quoted names still produce a schema-shaped draft (${valid.errors.join(', ')})`
    );
  });

  test('b2i init preserves the H1 name verbatim (quotes included)', () => {
    const target = join(TMP_DIR, 'init-h1.md');
    const res = runB2i(['init', 'My "Great" App', '--output', target]);
    assert.equal(res.code, 0);

    const content = readFileSync(target, 'utf8');
    assert.equal(validateBrief(content).meta.name, 'My "Great" App', 'H1 keeps the user-supplied name');
  });

  test('b2i init rejects a whitespace-only name instead of writing an invalid brief', () => {
    const target = join(TMP_DIR, 'init-blank.md');
    const res = runB2i(['init', '   ', '--output', target]);
    assert.equal(res.code, 1);
    assert.match(res.all, /non-whitespace character/);
    assert.equal(existsSync(target), false, 'no brief is written for a rejected name');
  });

  test('b2i init output fails check only on TODO placeholders, for every template', () => {
    for (const template of VALID_TEMPLATES) {
      const target = join(TMP_DIR, `init-selfcheck-${template}.md`);
      const res = runB2i(['init', 'my-app', '--template', template, '--output', target]);
      assert.equal(res.code, 0, `init --template ${template} must succeed`);
      const valid = validateBrief(readFileSync(target, 'utf8'));
      assert.equal(valid.total, 7, `init --template ${template}: still 7 checks`);
      assert.equal(valid.ok, false, `init --template ${template} output is a TODO draft`);
      assert.ok(
        valid.errors.length > 0 && valid.errors.every((e) => /TODO placeholder/.test(e)),
        `init --template ${template} must fail only on placeholders (${valid.errors.join(', ')})`
      );
    }
  });
});

describe('7. CLI Command: dump', () => {
  beforeEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('b2i dump reads stdin and emits a draft brief that fails check on TODOs', () => {
    const res = runB2i(['dump', '-'], {}, 'Um, so I want to build a recipe box that saves recipes with tags and searches them offline.');
    assert.equal(res.code, 0);
    assert.match(res.stdout, /schema: b2i-brief@1/);
    assert.match(res.stdout, /# Draft Prototype/);

    const valid = validateBrief(res.stdout);
    assert.equal(valid.ok, false, 'dump output is a TODO draft');
    assert.ok(
      valid.errors.length > 0 && valid.errors.every((e) => /TODO placeholder/.test(e)),
      `only placeholder errors allowed (${valid.errors.join(', ')})`
    );
    // The distilled one-liner is real content extracted from the transcript.
    assert.ok(!valid.errors.some((e) => e.startsWith('distilled:')));
  });

  test('b2i dump strips conversational filler from the distilled line', () => {
    const res = runB2i(['dump', '-'], {}, 'Like, I was thinking about building a log parser for messy key value log lines.');
    const { meta } = parseFrontmatter(res.stdout);
    assert.ok(!/^like\b/i.test(meta.distilled), `filler should be stripped, got "${meta.distilled}"`);
    assert.match(meta.distilled, /log parser/i);
  });

  test('b2i dump escapes quotes so the distilled round-trips', () => {
    const res = runB2i(['dump', '-'], {}, 'Build a tool called "quoted" that parses messy log lines into JSON.');
    const { meta } = parseFrontmatter(res.stdout);
    assert.ok(
      meta.distilled.includes('quoted'),
      `distilled must retain the quoted phrase, got "${meta.distilled}"`
    );
  });

  test('b2i dump --output writes the draft to disk', () => {
    const target = join(TMP_DIR, 'dumped-brief.md');
    const res = runB2i(['dump', '-', '--output', target], {}, 'Build a tool that tallies lines of code per file extension.');
    assert.equal(res.code, 0);
    assert.ok(existsSync(target), 'dump writes the draft to disk');
    assert.match(res.stdout, /draft:\s+this is a TODO scaffold; b2i check fails until the TODOs are filled in/);
    const valid = validateBrief(readFileSync(target, 'utf8'));
    assert.equal(valid.ok, false, 'dump output is a TODO draft');
    assert.ok(
      valid.errors.length > 0 && valid.errors.every((e) => /TODO placeholder/.test(e)),
      `only placeholder errors allowed (${valid.errors.join(', ')})`
    );
  });

  test('b2i dump exits 1 on a missing input file', () => {
    const res = runB2i(['dump', 'no-such-transcript.md']);
    assert.equal(res.code, 1);
    assert.match(res.all, /file not found/);
  });

  test('b2i dump preserves paragraph structure between ideas', () => {
    const input = 'Um, first idea is a recipe box for saving recipes.\n\nLike, the second idea is a log parser for messy key value lines.';
    const res = runB2i(['dump', '-'], {}, input);
    assert.equal(res.code, 0);
    const { meta } = parseFrontmatter(res.stdout);
    assert.match(meta.distilled, /recipe box/i, 'distilled comes from the first substantive sentence');
  });

  test('b2i dump --template sets template in frontmatter and defaults to none', () => {
    const resCli = runB2i(['dump', '-', '--template', 'cli'], {}, 'Build a CLI tool that parses logs.');
    assert.equal(resCli.code, 0);
    const { meta: metaCli } = parseFrontmatter(resCli.stdout);
    assert.equal(metaCli.template, 'cli');
    assert.match(resCli.stdout, /## Core flows/);

    const resNone = runB2i(['dump', '-'], {}, 'Build a plain idea.');
    assert.equal(resNone.code, 0);
    const { meta: metaNone } = parseFrontmatter(resNone.stdout);
    assert.equal(metaNone.template, 'none');
  });

  test('b2i dump --template library emits Public API section like init', () => {
    const res = runB2i(['dump', '-', '--template', 'library'], {}, 'Build a zero-dependency log parsing library.');
    assert.equal(res.code, 0);
    assert.match(res.stdout, /## Public API/);
    assert.doesNotMatch(res.stdout, /## Core flows/);
    const { meta } = parseFrontmatter(res.stdout);
    assert.equal(meta.template, 'library');
  });

  test('b2i dump rejects invalid template with FAIL pattern matching init', () => {
    const res = runB2i(['dump', '-', '--template', 'quantum'], {}, 'Some idea');
    assert.equal(res.code, 1);
    assert.match(res.all, /Brainstorm2idea dump — /);
    assert.match(res.all, /invalid template "quantum" \(must be one of: web, api, cli, worker, library, none\)/);
  });
});

describe('8. Two-Product Smell Detection & Help Interception', () => {
  test('validateBrief emits exact soft warning on two-product smell in Goal bullet', () => {
    const brief = `---
schema: b2i-brief@1
template: web
distilled: Shared plant watering tracker
---
# PlantPulse

## Goal
- Build a web dashboard and also a mobile app for tracking plants.

## Core flows
1. Track watering dates

## Out of scope
- Push notifications
`;
    const res = validateBrief(brief);
    assert.equal(res.ok, true, 'soft warning does not fail validation');
    assert.equal(res.passed, 7);
    const expected = 'two-product smell: "Build a web dashboard and also a mobile …" joins two deliverables — brief one product and park the other in ## Out of scope';
    assert.ok(res.warnings.includes(expected), `expected warning "${expected}", got: ${JSON.stringify(res.warnings)}`);
  });

  test('validateBrief emits soft warning on two-product smell in distilled one-liner', () => {
    const brief = `---
schema: b2i-brief@1
template: cli
distilled: Build both a CLI tool and a web server for log analysis
---
# DualTool

## Goal
- Parse log files

## Core flows
1. Run parser

## Out of scope
- GUI
`;
    const res = validateBrief(brief);
    assert.equal(res.ok, true);
    assert.equal(res.passed, 7);
    const expected = 'two-product smell: "Build both a CLI tool and a web server f…" joins two deliverables — brief one product and park the other in ## Out of scope';
    assert.ok(res.warnings.includes(expected), `expected warning "${expected}", got: ${JSON.stringify(res.warnings)}`);
  });

  test('scoreBrief appends two-product smell tip with zero deduction', () => {
    const brief = `---
schema: b2i-brief@1
template: web
distilled: Plant tracker web app
---
# PlantPulse

## Goal
- Track plant watering as well as generate plant care calendars.

## Core flows
1. Tap the plant's watered button

## Out of scope
- Push notifications
- User accounts

## Risks & assumptions
- RISK: Users may forget
`;
    const scoreRes = scoreBrief(brief);
    assert.equal(scoreRes.ok, true);
    const expectedTip = '💡 Two-product smell: "Track plant watering as well as generate…" joins two deliverables — brief one product and park the other in ## Out of scope';
    assert.ok(scoreRes.tips.includes(expectedTip), `tips should include "${expectedTip}", got: ${JSON.stringify(scoreRes.tips)}`);
    // Assert zero deduction
    assert.equal(scoreRes.score, 100);
    assert.deepEqual(scoreRes.breakdown, { scope: 30, rabbitHoles: 40, alignment: 30 });
  });

  test('clean brief has no two-product smell warning or tip', () => {
    const brief = `---
schema: b2i-brief@1
template: web
distilled: Lightweight shared plant watering tracker showing days until next water
---
# PlantPulse

## Goal
- Track last watering date and next due date for household plants.
- Provide a single-tap button to mark a plant as watered.

## Core flows
1. View list of plants with status badge.

## Out of scope
- Push notifications
- User accounts
`;
    const val = validateBrief(brief);
    assert.ok(!val.warnings.some((w) => w.includes('two-product smell')));
    const sc = scoreBrief(brief);
    assert.ok(!sc.tips.some((t) => t.includes('Two-product smell')));
  });

  test('per-command help centrally intercepts --help and -h', () => {
    const handoffLong = runB2i(['handoff', '--help']);
    assert.equal(handoffLong.code, 0);
    assert.match(handoffLong.stdout, /Usage: b2i handoff/);

    const handoffShort = runB2i(['handoff', '-h']);
    assert.equal(handoffShort.code, 0);
    assert.match(handoffShort.stdout, /Usage: b2i handoff/);

    const checkShort = runB2i(['check', '-h']);
    assert.equal(checkShort.code, 0);
    assert.match(checkShort.stdout, /Usage: b2i check/);

    const helpCheck = runB2i(['help', 'check']);
    assert.equal(helpCheck.code, 0);
    assert.match(helpCheck.stdout, /Usage: b2i check/);
  });

  test('handoff missing <dir> prints usage message with directory preference', () => {
    const res = runB2i(['handoff']);
    assert.equal(res.code, 1);
    assert.match(res.all, /usage: b2i handoff <dir>.*\(prefer a fresh, empty directory\)/);
  });
});

// ---------------------------------------------------------------------------
// Judgment checks: prior art, trust boundaries, invariants. All are warnings or
// tips beside the 7 hard checks; the doability score stays a pure shape score.
// DevLoop is a real brief that scored 100/100 while cloning existing tools and
// auto-merging with tests run outside any sandbox.
// ---------------------------------------------------------------------------

// Fixtures check out with CRLF on Windows; the assertions below expect LF.
const DEVLOOP = readFileSync(join(FIXTURES_DIR, 'devloop-brief.md'), 'utf8').replace(/\r\n/g, '\n');
const DEVLOOP_FIXED = readFileSync(join(FIXTURES_DIR, 'devloop-fixed.md'), 'utf8').replace(/\r\n/g, '\n');
const ALTERNATIVES_MISSING = 'alternatives: no ## Alternatives section; the score checks shape, not whether this already exists';
const withAlternatives = (brief, bullets) => `${brief.trimEnd()}\n\n## Alternatives\n${bullets.join('\n')}\n`;

describe('9. Judgment: ## Alternatives (prior art)', () => {
  test('DevLoop still passes 7/7 but warns that prior art was never checked', () => {
    const res = validateBrief(DEVLOOP);
    assert.equal(res.ok, true);
    assert.equal(res.passed, 7);
    assert.equal(res.total, 7);
    assert.ok(res.warnings.includes(ALTERNATIVES_MISSING), JSON.stringify(res.warnings));
    assert.equal(res.judgment.alternatives, 'missing');
  });

  test('two bullets that each say how this differs satisfy the check', () => {
    const res = validateBrief(DEVLOOP_FIXED);
    assert.equal(res.ok, true);
    assert.ok(!res.warnings.some((w) => w.startsWith('alternatives:')), JSON.stringify(res.warnings));
    assert.equal(res.judgment.alternatives, 'ok');
  });

  test('one bullet is thin and names the count', () => {
    const res = validateBrief(withAlternatives(DEVLOOP, ['- OpenHands: open-source coding agent. Differs by: no agent runtime']));
    assert.equal(res.ok, true);
    assert.equal(res.judgment.alternatives, 'thin');
    assert.ok(res.warnings.some((w) => /^alternatives: 1 bullet\b/.test(w)), JSON.stringify(res.warnings));
  });

  test('a bullet without "Differs by:" is thin and names that bullet', () => {
    const res = validateBrief(withAlternatives(DEVLOOP, [
      '- OpenHands: open-source coding agent. Differs by: no agent runtime',
      '- Devin: hosted autonomous engineer',
    ]));
    assert.equal(res.judgment.alternatives, 'thin');
    assert.ok(res.warnings.some((w) => w.startsWith('alternatives: ') && w.includes('Devin') && w.includes('Differs by:')), JSON.stringify(res.warnings));
  });

  test('a TODO placeholder does not count as an alternative', () => {
    const res = validateBrief(withAlternatives(DEVLOOP, ['- TODO: <Name>: <what it does>. Differs by: <how this brief differs>']));
    assert.equal(res.judgment.alternatives, 'thin');
    assert.ok(res.warnings.some((w) => /^alternatives: 0 bullets\b/.test(w)), JSON.stringify(res.warnings));
  });

  test('check prints at most 3 notes, failures first', () => {
    // 5 failing checks plus a judgment warning: only 3 lines of notes.
    const res = runB2i(['check', '-'], {}, '---\nschema: b2i-brief@1\n---\n# Bare\n');
    assert.equal(res.code, 1);
    const notes = res.stdout.split(/\r?\n/).filter((l) => /^ {2}\S/.test(l) && !l.includes('more note'));
    assert.equal(notes.length, 3, res.stdout);
    assert.ok(!notes.some((l) => l.includes('note:')), 'failures fill the 3 slots before any warning');
    assert.match(res.stdout, /\(\+\d+ more notes?; b2i check --json lists all\)/);

    const ok = runB2i(['check', join(FIXTURES_DIR, 'devloop-brief.md')]);
    assert.equal(ok.code, 0);
    assert.match(ok.stdout, /Brainstorm2idea check — PASS \(7\/7\)/);
    assert.ok(ok.stdout.includes(`note: ${ALTERNATIVES_MISSING}`), ok.stdout);
  });
});

const SANDBOX_WARNING = 'out-of-scope safety: "Sandboxed execution of untrusted code in containers or VMs" is a safety control, not a feature; keep it or add a TRUST: line saying how v0 is safe without it';

describe('10. Judgment: trust boundaries', () => {
  test('TRUST_TRIGGERS is exported in the RABBIT_HOLES shape', () => {
    assert.ok(Array.isArray(TRUST_TRIGGERS) && TRUST_TRIGGERS.length > 0);
    for (const t of TRUST_TRIGGERS) {
      assert.ok(t.pattern instanceof RegExp, 'pattern is a RegExp');
      assert.equal(typeof t.label, 'string');
    }
  });

  test('DevLoop: merge + runs code in scope, no TRUST: line, sandbox scoped out', () => {
    const res = validateBrief(DEVLOOP);
    assert.equal(res.ok, true);
    assert.equal(res.passed, 7);
    assert.equal(res.judgment.trust, 'missing');
    assert.deepEqual(res.judgment.trustTriggers, ['merge/deploy', 'runs code']);
    const trust = res.warnings.find((w) => w.startsWith('trust: '));
    assert.ok(trust, JSON.stringify(res.warnings));
    for (const q of ['who acts', 'credential', 'untrusted input', 'boundary', 'configures']) {
      assert.ok(trust.includes(q), `trust warning names "${q}": ${trust}`);
    }
    assert.ok(res.warnings.includes(SANDBOX_WARNING), JSON.stringify(res.warnings));
    assert.deepEqual(res.judgment.scopedOutSafety, ['Sandboxed execution of untrusted code in containers or VMs']);
  });

  test('the fixed DevLoop variant has no judgment warnings at all', () => {
    const res = validateBrief(DEVLOOP_FIXED);
    assert.equal(res.ok, true);
    assert.deepEqual(res.warnings, []);
    assert.equal(res.judgment.trust, 'ok');
    assert.deepEqual(res.judgment.scopedOutSafety, []);
  });

  test('TRUST: lines satisfy the RISK:/ASSUMPTION: prefix rule', () => {
    const res = validateBrief(DEVLOOP_FIXED.replace(/- RISK: [^\n]*\n/g, '').replace(/- ASSUMPTION: [^\n]*\n/g, ''));
    assert.ok(!res.warnings.some((w) => w.startsWith('risks & assumptions:')), JSON.stringify(res.warnings));
  });

  test('a TRUST: line about the scoped-out control answers the safety warning', () => {
    const brief = DEVLOOP.replace(
      '- ASSUMPTION: Anthropic',
      '- TRUST: no sandbox in v0, so the loop only runs on a disposable VM with no credentials\n- ASSUMPTION: Anthropic'
    );
    const res = validateBrief(brief);
    assert.equal(res.judgment.trust, 'ok');
    assert.ok(!res.warnings.some((w) => w.startsWith('out-of-scope safety:')), JSON.stringify(res.warnings));
  });

  test('a scoped-out safety control is never reported as a mitigated rabbit hole', () => {
    const brief = `---
schema: b2i-brief@1
template: worker
distilled: Bot that deploys the main branch to staging when CI is green
---
# ShipBot

## Goal
- Deploy main to staging without a human

## Core flows
1. Poll CI for green builds on main and deploy that commit

## Out of scope
- Authorization scopes and least-privilege permissions for the deploy key
- A web dashboard

## Risks & assumptions
- RISK: a bad build reaches staging before anyone looks
`;
    const res = scoreBrief(brief);
    assert.equal(res.ok, true);
    assert.equal(res.score, 100, 'doability math is unchanged');
    assert.ok(!res.categories.rabbitHoles.mitigated.includes('OAuth/SSO'), JSON.stringify(res.categories.rabbitHoles));
    assert.ok(!res.tips.some((t) => t.includes('Mitigated OAuth/SSO')), JSON.stringify(res.tips));
    assert.ok(res.warnings.some((w) => w.startsWith('out-of-scope safety: "Authorization scopes')), JSON.stringify(res.warnings));
  });

  test('trigger patterns are word-bounded: push notifications, merged branches and token counts stay quiet', () => {
    const scope = [
      'Send push notifications when a plant needs water',
      'Identify fully merged branches ready for pruning',
      'Display side-by-side terminal diff showing token counts',
      'Running test inputs against 2 prompt variants',
      'Validate agent response payloads against structured assertions',
      'Release notes and a git checkout helper for the user-agent header',
    ].join('\n');
    const hits = TRUST_TRIGGERS.filter((t) => t.pattern.test(scope)).map((t) => t.label);
    assert.deepEqual(hits, []);
  });

  test('trigger patterns cover merge, credentials, code execution, agents, webhooks, CI and payments', () => {
    const cases = {
      'merge/deploy': ['open a PR and auto-merge it', 'merges the pull request', 'deploy to staging', 'git push to main', 'publish to npm'],
      credentials: ['store the GitHub token', 'reads OPENAI_API_KEY', 'uses AWS credentials', 'an API key per user'],
      'runs code': ['runs the test command', 'executes untrusted code', 'run user-supplied scripts'],
      agent: ['a coding agent opens PRs', 'agentic loop'],
      webhook: ['receives a webhook from GitHub'],
      'CI/workflow': ['a GitHub Actions workflow', 'waits for CI'],
      payment: ['charge customers monthly', 'Stripe checkout and refunds'],
    };
    for (const [label, phrases] of Object.entries(cases)) {
      const triggers = TRUST_TRIGGERS.filter((t) => t.label === label);
      assert.ok(triggers.length > 0, `trigger "${label}" exists`);
      for (const p of phrases) assert.ok(triggers.some((t) => t.pattern.test(p)), `"${p}" fires ${label}`);
    }
  });
});

const INVARIANTS = [
  '## Invariants',
  '- The judged PR never configures its own gate',
  '- Only the exact head SHA that passed tests is merged',
].join('\n');
const withInvariants = (brief, block = INVARIANTS) => `${brief.trimEnd()}\n\n${block}\n`;

describe('11. Judgment: ## Invariants', () => {
  test('invariants sit beside the 3-flow cap and never fail check', () => {
    const res = validateBrief(withInvariants(DEVLOOP_FIXED));
    assert.equal(res.ok, true);
    assert.equal(res.passed, 7);
    assert.deepEqual(res.warnings, []);
  });

  test('more than 5 invariants warns', () => {
    const six = ['## Invariants', ...Array.from({ length: 6 }, (_, i) => `- Rule ${i + 1} holds in every flow`)].join('\n');
    const res = validateBrief(withInvariants(DEVLOOP_FIXED, six));
    assert.equal(res.ok, true);
    assert.ok(res.warnings.includes('invariants: 6 bullets, recommended max 5'), JSON.stringify(res.warnings));
  });

  test('a trust trigger without ## Invariants earns a tip, not a warning', () => {
    const val = validateBrief(DEVLOOP_FIXED);
    assert.ok(!val.warnings.some((w) => w.startsWith('invariants')), JSON.stringify(val.warnings));
    const sc = scoreBrief(DEVLOOP_FIXED);
    assert.ok(sc.tips.some((t) => t.includes('## Invariants')), JSON.stringify(sc.tips));

    const withRules = scoreBrief(withInvariants(DEVLOOP_FIXED));
    assert.ok(!withRules.tips.some((t) => t.includes('## Invariants')), JSON.stringify(withRules.tips));
  });

  test('no trust trigger, no invariants tip', () => {
    const sc = scoreBrief(readFileSync(join(FIXTURES_DIR, 'valid-brief.md'), 'utf8'));
    assert.ok(!sc.tips.some((t) => t.includes('## Invariants')), JSON.stringify(sc.tips));
  });
});

describe('12. Judgment: honest score output', () => {
  test('DevLoop: doability stays 100 and judgment sits beside it in --json', () => {
    const sc = scoreBrief(DEVLOOP);
    assert.equal(sc.ok, true);
    assert.equal(sc.score, 100);
    assert.equal(sc.letterGrade, 'A');
    assert.equal(sc.grade, 'EXCELLENT');
    assert.deepEqual(sc.breakdown, { scope: 30, rabbitHoles: 40, alignment: 30 });
    assert.equal(sc.judgment.alternatives, 'missing');
    assert.equal(sc.judgment.trust, 'missing');
    assert.deepEqual(sc.judgment.scopedOutSafety, ['Sandboxed execution of untrusted code in containers or VMs']);

    const res = runB2i(['score', join(FIXTURES_DIR, 'devloop-brief.md'), '--json']);
    assert.equal(res.code, 0);
    const json = JSON.parse(res.stdout);
    for (const key of ['ok', 'score', 'grade', 'letterGrade', 'breakdown', 'categories', 'warnings', 'tips', 'meta']) {
      assert.ok(key in json, `existing key "${key}" is kept`);
    }
    assert.equal(json.judgment.alternatives, 'missing');
    assert.equal(json.judgment.trust, 'missing');
  });

  test('human output labels the number Doability and names what was not checked', () => {
    const res = runB2i(['score', join(FIXTURES_DIR, 'devloop-brief.md')]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Brainstorm2idea score — Doability 100\/100 \(Grade A - EXCELLENT\)/);
    assert.ok(
      res.stdout.includes('Not checked: prior art (no ## Alternatives), trust boundaries (merge/deploy, runs code in scope, no TRUST: lines).'),
      res.stdout
    );
  });

  test('nothing extra when both checks are satisfied', () => {
    const res = runB2i(['score', join(FIXTURES_DIR, 'devloop-fixed.md')]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Doability 100\/100/);
    assert.doesNotMatch(res.stdout, /Not checked/);
    const sc = scoreBrief(DEVLOOP_FIXED);
    assert.deepEqual(
      { alternatives: sc.judgment.alternatives, trust: sc.judgment.trust, scopedOutSafety: sc.judgment.scopedOutSafety },
      { alternatives: 'ok', trust: 'ok', scopedOutSafety: [] }
    );
  });

  test('a brief with no trust trigger only reports prior art', () => {
    const res = runB2i(['score', join(FIXTURES_DIR, 'valid-brief.md')]);
    assert.equal(res.code, 0);
    assert.ok(res.stdout.includes('Not checked: prior art (no ## Alternatives).'), res.stdout);
    assert.doesNotMatch(res.stdout, /trust boundaries/);
  });
});

describe('13. Judgment: new sections survive handoff and export', () => {
  const FULL = withInvariants(DEVLOOP_FIXED);

  beforeEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('mergeSectionsIntoPrototype appends Alternatives and Invariants', () => {
    const merged = mergeSectionsIntoPrototype('# Prototype spec — DevLoop\n\n## Goal\n-\n\n## Core flows\n1.\n\n## Out of scope\n-\n', validateBrief(FULL));
    assert.match(merged, /## Alternatives\n- GitHub Copilot coding agent: [^\n]*Differs by:/);
    assert.match(merged, /## Invariants\n- The judged PR never configures its own gate/);
  });

  test('handoff --target raw carries Alternatives and Invariants into PROTOTYPE.md', () => {
    const brief = join(TMP_DIR, 'devloop.md');
    writeFileSync(brief, FULL, 'utf8');
    const res = runB2i(['handoff', join(TMP_DIR, 'devloop'), '--target', 'raw', '--brief', brief]);
    assert.equal(res.code, 0, res.all);
    const proto = readFileSync(join(TMP_DIR, 'devloop', 'PROTOTYPE.md'), 'utf8');
    assert.match(proto, /## Alternatives\n- GitHub Copilot coding agent/);
    assert.match(proto, /## Invariants\n- The judged PR never configures its own gate/);
    assert.match(proto, /- TRUST: the loop merges with a fine-grained token/);
  });

  test('export prompt: invariants are hard constraints and TRUST lines are security requirements', () => {
    const res = runB2i(['export', '-', '--format', 'prompt'], {}, FULL);
    assert.equal(res.code, 0, res.all);
    assert.match(res.stdout, /## Hard Constraints \(Invariants — every flow must obey\)\n- The judged PR never configures its own gate/);
    assert.match(res.stdout, /## Security Requirements \(Trust Boundaries\)\n- 🔒 the loop merges with a fine-grained token/);
    const risks = res.stdout.split('## Key Assumptions & Risks')[1].split('\n## ')[0];
    assert.doesNotMatch(risks, /TRUST:/, 'TRUST lines move to the security section');
  });

  test('export prd adds Alternatives', () => {
    const res = runB2i(['export', '-', '--format', 'prd'], {}, FULL);
    assert.equal(res.code, 0, res.all);
    assert.match(res.stdout, /### \d+\. Alternatives \(Prior Art\)\n- \*\*GitHub Copilot coding agent\*\*: /);
  });

  test('export json includes alternatives, invariants and trust', () => {
    const res = runB2i(['export', '-', '--format', 'json'], {}, FULL);
    assert.equal(res.code, 0, res.all);
    const json = JSON.parse(res.stdout);
    assert.equal(json.alternatives.length, 2);
    assert.match(json.alternatives[0], /^GitHub Copilot coding agent: .*Differs by:/);
    assert.deepEqual(json.invariants, ['The judged PR never configures its own gate', 'Only the exact head SHA that passed tests is merged']);
    assert.equal(json.trust.length, 2);
    assert.match(json.trust[0], /^the loop merges with a fine-grained token/);
    assert.equal(json.risks.length, 7, 'existing risks key is unchanged');
  });

  test('init and dump scaffold an empty ## Alternatives with a TODO', () => {
    for (const template of VALID_TEMPLATES) {
      const out = join(TMP_DIR, `init-${template}.md`);
      const res = runB2i(['init', 'demo', '--template', template, '--output', out]);
      assert.equal(res.code, 0, res.all);
      const md = readFileSync(out, 'utf8');
      assert.match(md, /## Alternatives\n- TODO: /, `init --template ${template}`);
      const valid = validateBrief(md);
      assert.equal(valid.ok, false, 'init output is a TODO draft');
      assert.ok(
        valid.errors.length > 0 && valid.errors.every((e) => /TODO placeholder/.test(e)),
        `only placeholder errors allowed (${valid.errors.join(', ')})`
      );
      assert.equal(valid.judgment.alternatives, 'thin');
    }
    const dump = runB2i(['dump', '-'], {}, 'A tool that renames photos by the date they were taken.');
    assert.equal(dump.code, 0, dump.all);
    assert.match(dump.stdout, /## Alternatives\n- TODO: /);
  });

  test('init adds a TODO ## Invariants only for templates that act unattended or serve requests', () => {
    for (const template of VALID_TEMPLATES) {
      const out = join(TMP_DIR, `inv-${template}.md`);
      runB2i(['init', 'demo', '--template', template, '--output', out]);
      const md = readFileSync(out, 'utf8');
      const expected = template === 'api' || template === 'worker';
      assert.equal(/## Invariants\n- TODO: /.test(md), expected, `init --template ${template}`);
    }
  });
});

describe('14. Judgment: review fixes', () => {
  const firing = (text) => [...new Set(TRUST_TRIGGERS.filter((t) => t.pattern.test(text)).map((t) => t.label))];

  test('a TRUST: line about a different control does not answer a scoped-out sandbox', () => {
    const brief = DEVLOOP.replace(
      '- ASSUMPTION: Anthropic',
      '- TRUST: the deploy token lives in a secrets manager and never reaches the LLM\n- ASSUMPTION: Anthropic'
    );
    const res = validateBrief(brief);
    assert.equal(res.judgment.trust, 'ok');
    assert.ok(res.warnings.includes(SANDBOX_WARNING), JSON.stringify(res.warnings));
    assert.deepEqual(res.judgment.scopedOutSafety, ['Sandboxed execution of untrusted code in containers or VMs']);
  });

  test('TRUST: lines under a plain ## Risks heading count, as in score and export', () => {
    const brief = DEVLOOP_FIXED.replace('## Risks & assumptions', '## Risks');
    const res = validateBrief(brief);
    assert.equal(res.judgment.trust, 'ok', JSON.stringify(res.warnings));
    const json = JSON.parse(exportBrief(brief, { format: 'json' }));
    assert.equal(json.trust.length, 2);
  });

  test('a numbered Out of scope list still surfaces a scoped-out safety control', () => {
    const brief = DEVLOOP.replace('- Sandboxed execution of untrusted code in containers or VMs', '1. Sandboxed execution of untrusted code in containers or VMs');
    const res = validateBrief(brief);
    assert.deepEqual(res.judgment.scopedOutSafety, ['Sandboxed execution of untrusted code in containers or VMs']);
  });

  test('unfilled TODO scaffolds are not content: tip stays, exports and handoff skip them', () => {
    const scaffold = '## Invariants\n- TODO: A rule every flow must obey (≤5), or delete this section';
    const brief = withInvariants(DEVLOOP_FIXED, scaffold);
    assert.ok(scoreBrief(brief).tips.some((t) => t.includes('## Invariants')), 'TODO-only Invariants still earns the tip');
    const prompt = exportBrief(brief, { format: 'prompt' });
    assert.doesNotMatch(prompt, /Hard Constraints/);
    assert.deepEqual(JSON.parse(exportBrief(brief, { format: 'json' })).invariants, []);
    assert.doesNotMatch(mergeSectionsIntoPrototype('# Prototype spec\n\n## Goal\n-\n', validateBrief(brief)), /## Invariants/);

    const todoAlts = withAlternatives(DEVLOOP, ['- TODO: <Name>: <what it does>. Differs by: <how this brief differs>']);
    assert.doesNotMatch(exportBrief(todoAlts, { format: 'prd' }), /Alternatives \(Prior Art\)|\*\*TODO\*\*/);
  });

  test('credential env vars match case-sensitively; lowercase cursors stay quiet', () => {
    assert.deepEqual(firing('follow the next_token cursor and cap max_token per call'), []);
    assert.deepEqual(firing('reads GITHUB_TOKEN from the environment'), ['credentials']);
  });

  test('"run code formatting" and non-software agents raise no trust trigger', () => {
    assert.deepEqual(firing('Run code formatting on staged files'), []);
    assert.deepEqual(firing('Let a booking agent reserve tables; a travel agent quotes trips'), []);
    assert.deepEqual(firing('runs the generated code'), ['runs code']);
    assert.deepEqual(firing('an LLM agent proposes the fix'), ['agent']);
  });

  test('the trust warning stays compact', () => {
    const trust = validateBrief(DEVLOOP).warnings.find((w) => w.startsWith('trust: '));
    assert.ok(trust.length <= 200, `${trust.length} chars: ${trust}`);
  });

  test('issues export lists invariants and security requirements', () => {
    const out = exportBrief(withInvariants(DEVLOOP_FIXED), { format: 'issues' });
    assert.match(out, /- \[ \] Invariant holds in every flow: The judged PR never configures its own gate/);
    assert.match(out, /- \[ \] Security requirement: the loop merges with a fine-grained token/);
  });
});

// Cases from the 2026-10-26 A/B re-run (cells 2A, 4A, 5A, 7A, 8A).
describe('Re-run proposals', () => {
  const brief = ({ template = 'web', name = 'Swap Desk', distilled = 'Local swap desk for a book cafe', goal, flows, oos, risks = '- RISK: demo scale only', extra = '' }) => `---
schema: b2i-brief@1
template: ${template}
distilled: ${distilled}
---
# ${name}

## Goal
${goal}

## Core flows
${flows}

## Out of scope
${oos}

## Risks & assumptions
${risks}
${extra}`;

  beforeEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('score ignores sample data in a code span or key=value (4A)', () => {
    const md = brief({
      template: 'cli',
      goal: '- Tail a JSON log file and group errors by service',
      flows: "1. Parse a line such as `parseLogLine('ts=1 svc=payments msg=\"payment failed\"')` into fields\n2. Print counts for svc=billing and level=error lines",
      oos: '- Remote log shipping\n- Live dashboards and charts',
    });
    const res = scoreBrief(md);
    assert.deepEqual(res.categories.rabbitHoles.detected, []);
    assert.equal(res.score, 100);
    // A bare technology name in a code span is still scope.
    const live = brief({ template: 'cli', goal: '- Charge cards through `stripe`', flows: '1. Checkout', oos: '- Refund UI\n- Dashboards' });
    assert.deepEqual(scoreBrief(live).categories.rabbitHoles.detected.map((d) => d.label), ['Payment gateway']);
  });

  test('negated mentions raise no trust trigger or rabbit hole (7A)', () => {
    const md = brief({
      goal: '- Run 100% locally with zero API keys\n- Identify members by name, no authentication',
      flows: '1. Log a donated book\n2. Take a book with no payment',
      oos: '- Accounts\n- Multi-venue support',
    });
    const res = scoreBrief(md);
    assert.deepEqual(res.judgment.trustTriggers, []);
    assert.deepEqual(res.categories.rabbitHoles.detected, []);
    // A negation stops at a conjunction, so a live mention after it still counts.
    const mixed = brief({ goal: '- No dashboards and Stripe checkout for members', flows: '1. Checkout', oos: '- Refunds\n- Accounts' });
    assert.deepEqual(scoreBrief(mixed).categories.rabbitHoles.detected.map((d) => d.label), ['Payment gateway']);
    assert.deepEqual(scoreBrief(mixed).judgment.trustTriggers, ['payment']);
  });

  test('a real-only cut with a mock in scope is mocked, not mitigated (2A)', () => {
    const md = brief({
      goal: '- Owners book a groomer slot',
      flows: '1. Book the slot and check out through a mock ledger',
      oos: '- Real money movement: Stripe is represented by a mock ledger\n- Auth and real groomer certification',
    });
    const res = scoreBrief(md);
    assert.deepEqual(res.categories.rabbitHoles.mocked, ['Payment gateway']);
    assert.deepEqual(res.categories.rabbitHoles.mitigated, ['OAuth/SSO']);
    assert.equal(res.score, 100);
    assert.ok(res.tips.some((t) => t.startsWith('◐ Mocked Payment gateway')), JSON.stringify(res.tips));
    assert.ok(!res.tips.some((t) => t.startsWith('✓ Mitigated Payment gateway')));
    // Without a mock in scope the same cut is a plain mitigation.
    const cut = brief({ goal: '- Owners book a groomer slot', flows: '1. Book the slot', oos: '- Payments: Stripe is represented by a mock ledger later\n- Auth' });
    assert.deepEqual(scoreBrief(cut).categories.rabbitHoles.mocked, []);
    assert.deepEqual(scoreBrief(cut).categories.rabbitHoles.mitigated, ['OAuth/SSO', 'Payment gateway']);
  });

  test('a merge justification is a two-product smell, wherever the brief makes it (8A)', () => {
    const md = brief({
      template: 'cli',
      name: 'dotstreak',
      distilled: 'one CLI that saves dotfiles into a git vault, restores them, and renders a streak heatmap page',
      goal: '- Back up and restore dotfiles\n- Render a public streak heatmap',
      flows: '1. save\n2. restore\n3. streak',
      oos: '- Cloud push\n- Private contributions',
      extra: '\n## Alternatives\n- chezmoi: Blossom-style all-in-one dotfile manager. Differs by: no streak page\n- yadm: git wrapper. Differs by: this brief is one tool doing both jobs\n',
    });
    const res = validateBrief(md);
    assert.equal(res.ok, true);
    assert.ok(res.warnings.includes('two-product smell: "doing both jobs…" joins two deliverables — brief one product and park the other in ## Out of scope'), JSON.stringify(res.warnings));
    // "all-in-one" describing a competitor (before "Differs by:") is not this brief's claim.
    const clean = md.replace('this brief is one tool doing both jobs', 'dotfiles only');
    assert.ok(!validateBrief(clean).warnings.some((w) => w.startsWith('two-product smell')));
  });

  test('a brief that calls its idea physical but picks a software template warns (5A)', () => {
    const md = brief({
      goal: '- Run bring-one-take-one swaps',
      flows: '1. Donate a book',
      oos: '- Coffee point-of-sale\n- Loyalty accounts and stamps',
      risks: '- ASSUMPTION: the physical café itself is not software-prototypeable; v0 targets its swap desk',
    });
    const res = scoreBrief(md);
    assert.ok(res.warnings.some((w) => w.startsWith('physical idea: ')), JSON.stringify(res.warnings));
    assert.ok(res.tips.some((t) => t.startsWith('💡 Physical idea: ')));
    assert.equal(res.score, 100);
    assert.ok(!validateBrief(md.replace('template: web', 'template: none')).warnings.some((w) => w.startsWith('physical idea')));
    // A physical thing cut in Out of scope is not the idea.
    const shop = brief({ goal: '- Sell prints online', flows: '1. Browse prints', oos: '- Physical store inventory sync\n- Accounts' });
    assert.ok(!validateBrief(shop).warnings.some((w) => w.startsWith('physical idea')));
  });

  test('review probes: double negatives, API code spans and one-product phrasing stay as before', () => {
    const fired = (b) => scoreBrief(brief({ goal: '- Do one thing', flows: '1. Do it', oos: '- Other\n- More', ...b }));
    // "never"/"not"/"without" do not negate: these still merge, deploy and run CI.
    assert.deepEqual(fired({ flows: '1. The bot never merges PRs without CI passing' }).judgment.trustTriggers, ['merge/deploy', 'CI/workflow']);
    assert.deepEqual(fired({ flows: '1. It does not deploy until the tests pass' }).judgment.trustTriggers, ['merge/deploy']);
    // A code span is scope; only the quoted sample data inside it is dropped.
    assert.deepEqual(fired({ template: 'library', flows: '1. `deploy(target)` ships the build' }).judgment.trustTriggers, ['merge/deploy']);
    // An unrelated mock in scope does not turn a cut into "mocked".
    const auth = fired({ flows: '1. Serve mock JSON responses', oos: '- Auth: replaced by a fake session header\n- Other' });
    assert.deepEqual(auth.categories.rabbitHoles.mocked, []);
    assert.deepEqual(auth.categories.rabbitHoles.mitigated, ['OAuth/SSO']);
    // One product described with "both" or "all-in-one", and a software brief saying "not software".
    for (const extra of [
      '\n## Notes\n- Import handles both CSV and JSON files\n- Covers both macOS and Linux shells\n- Ships as a single all-in-one HTML file\n- Both tools read the same config file\n',
    ]) {
      assert.ok(!fired({ extra }).warnings.some((w) => w.startsWith('two-product smell')));
    }
    assert.ok(!fired({ risks: '- RISK: adoption is a social problem, not software' }).warnings.some((w) => w.startsWith('physical idea')));
    assert.ok(!fired({ goal: '- Let customers pre-order online to complement the physical store' }).warnings.some((w) => w.startsWith('physical idea')));
  });

  test('PR review: clause-bounded negation, zero trust, physical events, short substitute names', () => {
    const fired = (b) => scoreBrief(brief({ goal: '- Do one thing', flows: '1. Do it', oos: '- Other\n- More', ...b }));
    const noAuth = fired({ goal: '- No auth. Stripe checkout for members' });
    assert.deepEqual(noAuth.categories.rabbitHoles.detected.map((d) => d.label), ['Payment gateway']);
    assert.deepEqual(noAuth.judgment.trustTriggers, ['payment']);
    assert.deepEqual(fired({ goal: '- Implement zero trust API keys' }).judgment.trustTriggers, ['credentials']);
    assert.ok(!fired({ goal: '- Sell online tickets for a physical event' }).warnings.some((w) => w.startsWith('physical idea')));
    const api = fired({ flows: '1. Check out against the mock API', oos: '- Payment: represented by a mock API\n- Other' });
    assert.deepEqual(api.categories.rabbitHoles.mocked, ['Payment gateway']);
  });

  test('handoff refusal skips i2p introspection and never suggests the refused dir', () => {
    const tempBrief = join(TMP_DIR, 'brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), tempBrief);
    const slug = JSON.parse(runB2i(['handoff', TMP_DIR, '--brief', tempBrief, '--i2p', MOCK_I2P, '--json']).stdout).suggestedDir.slice(2);
    // The suggested dir exists and is not empty: the next suggestion moves on.
    const taken = join(TMP_DIR, slug);
    mkdirSync(taken);
    writeFileSync(join(taken, 'x.txt'), 'x');
    const res = runB2i(['handoff', taken, '--brief', tempBrief, '--i2p', MOCK_I2P, '--json'], {}, null, TMP_DIR);
    assert.equal(res.code, 1);
    assert.notEqual(JSON.parse(res.stdout).suggestedDir, `./${slug}`);
    // Refused before introspection: a hanging i2p list would time out the call otherwise.
    const quick = runB2i(['handoff', TMP_DIR, '--brief', tempBrief, '--i2p', MOCK_I2P, '--dry-run', '--json'], { MOCK_I2P_MODE: 'hang' });
    assert.equal(quick.code, 1);
    assert.match(JSON.parse(quick.stdout).error, /is not empty/);
  });

  test('handoff refuses a non-empty dir before calling i2p and names a fresh one', () => {
    const tempBrief = join(TMP_DIR, 'brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), tempBrief);
    for (const extra of [[], ['--dry-run']]) {
      const res = runB2i(['handoff', TMP_DIR, '--brief', tempBrief, '--i2p', MOCK_I2P, '--json', ...extra]);
      assert.equal(res.code, 1);
      const out = JSON.parse(res.stdout);
      assert.match(out.error, /is not empty and idea2prototype only scaffolds into a new or empty directory — run: b2i handoff \.\/[a-z0-9-]+$/);
      assert.match(out.suggestedDir, /^\.\/[a-z0-9-]+$/);
    }
    assert.ok(existsSync(tempBrief), 'brief left intact');
    // An empty existing dir passes the guard (the mock i2p itself refuses any existing dir, so dry-run).
    const empty = join(TMP_DIR, 'empty');
    mkdirSync(empty);
    assert.equal(runB2i(['handoff', empty, '--brief', tempBrief, '--i2p', MOCK_I2P, '--dry-run']).code, 0);
  });
});

describe('15. Judgment: trust-trigger phrase table', () => {
  const firing = (text) => [...new Set(TRUST_TRIGGERS.filter((t) => t.pattern.test(text)).map((t) => t.label))];

  // Agent-loop wording seen in real briefs; each phrase must fire exactly these labels.
  const FIRES = [
    ["runs the repo's tests on every PR", ['runs code']],
    ['runs only the new tests on base and head', ['runs code']],
    ['run the full test suite on base and head', ['runs code']],
    ['executes the generated patch', ['runs code']],
    ['opens a PR and merges it when CI is green', ['merge/deploy', 'CI/workflow']],
    ['lands the PR automatically when checks pass', ['merge/deploy']],
    ['ships the change to production', ['merge/deploy']],
    ['an LLM rewrites files and commits them to main', ['merge/deploy']],
    ["pushes the fix to the agent's branch", ['merge/deploy']],
    ["calls the model with the user's OpenAI key", ['credentials']],
    ['Lists open PRs and lets you merge them with one click', ['merge/deploy']],
    ['opens a PR and merges it into main', ['merge/deploy']],
    ["uses the bot's PAT to comment", ['credentials']],
    ['bring your own key for the model provider', ['credentials']],
  ];

  // Look-alikes that cross no trust boundary.
  const QUIET = [
    'parses the config and merges it with defaults',
    'merge two CSV files into one',
    'ships orders to customers',
    'commit messages follow Conventional Commits',
    'run a quick code review',
    'send push notifications to the phone',
    'lands on the pricing page',
    'a piano trainer that shows which keys to press',
    'shows a running count of failed tests',
    'Summarize PR comments and merge them into a digest',
    'remaps each user key press to a macro',
    'shows user keys and hotkeys in a cheat sheet',
    'the model keys off the timestamp',
    'group results by provider keys',
    'PAT testing schedule for office appliances',
  ];

  for (const [phrase, labels] of FIRES) {
    test(`fires ${labels.join(' + ')}: "${phrase}"`, () => {
      assert.deepEqual(firing(phrase), labels);
    });
  }

  for (const phrase of QUIET) {
    test(`stays quiet: "${phrase}"`, () => {
      assert.deepEqual(firing(phrase), []);
    });
  }
});

// ---------------------------------------------------------------------------
// The check gate: a TODO scaffold is a draft, not a brief. Placeholders in
// Goal, flows, Out of scope or distilled fail check, so init/dump output,
// export and handoff all refuse until the TODOs are filled in.
// ---------------------------------------------------------------------------

const draftWith = ({ goal, flows, oos, distilled } = {}) => `---
schema: b2i-brief@1
template: cli
distilled: ${distilled ?? 'A real one-line pitch'}
---
# Placeholder Tests

## Goal
${goal ?? '- Track plant watering dates reliably'}

## Core flows
${flows ?? '1. Tap the watered button and see the next due date'}

## Out of scope
${oos ?? '- User accounts and authentication'}
`;

describe('16. TODO placeholder gate', () => {
  beforeEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('a TODO placeholder in Goal, flows or Out of scope is a hard error', () => {
    const cases = [
      [{ goal: '- TODO: Define the primary user problem' }, 'goal: 1 TODO placeholder left (fill it in or delete it)'],
      [{ flows: '1. TODO: Smallest demoable flow' }, 'flows: 1 TODO placeholder left (fill it in or delete it)'],
      [{ oos: '- TODO: Non-goals to exclude' }, 'out-of-scope: 1 TODO placeholder left (fill it in or delete it)'],
    ];
    for (const [patch, expected] of cases) {
      const res = validateBrief(draftWith(patch));
      assert.equal(res.ok, false, JSON.stringify(patch));
      assert.deepEqual(res.errors, [expected]);
      assert.equal(res.total, 7, 'still 7 checks, no new one');
      assert.equal(res.passed, 6);
    }
  });

  test('multiple TODO placeholders are counted per section', () => {
    const res = validateBrief(draftWith({ oos: '- TODO: Non-goal one\n- TODO: Non-goal two' }));
    assert.deepEqual(res.errors, ['out-of-scope: 2 TODO placeholders left (fill it in or delete it)']);
  });

  test('a distilled one-liner starting with TODO fails check 7', () => {
    const res = validateBrief(draftWith({ distilled: 'TODO: one-line pitch for the app' }));
    assert.equal(res.ok, false);
    assert.deepEqual(res.errors, ['distilled: still a TODO placeholder']);
  });

  test('one real goal plus one TODO goal still fails', () => {
    const res = validateBrief(draftWith({ goal: '- Track plant watering dates reliably\n- TODO: Define the secondary goal' }));
    assert.equal(res.ok, false, 'a leftover placeholder fails the check even beside real content');
    assert.deepEqual(res.errors, ['goal: 1 TODO placeholder left (fill it in or delete it)']);
  });

  test('TODO placeholders never count toward the bullet minimums', () => {
    // Three TODO flows would pass the old "1-3 numbered items" rule.
    const res = validateBrief(draftWith({ flows: '1. TODO: Flow one\n2. TODO: Flow two\n3. TODO: Flow three' }));
    assert.deepEqual(res.errors, ['flows: 3 TODO placeholders left (fill it in or delete it)']);
  });

  test('export refuses a TODO draft in every format', () => {
    const target = join(TMP_DIR, 'export-draft.md');
    const init = runB2i(['init', 'demo-app', '--output', target]);
    assert.equal(init.code, 0);
    const draft = readFileSync(target, 'utf8');

    for (const format of ['prompt', 'issues', 'prd', 'json']) {
      const res = runB2i(['export', target, '--format', format]);
      assert.equal(res.code, 1, `--format ${format} must refuse a TODO draft`);
      assert.match(res.all, /cannot export invalid brief/);
      assert.match(res.all, /TODO placeholder/);
    }
    assert.throws(() => exportBrief(draft, { format: 'prompt' }), /TODO placeholder/);
    assert.equal(existsSync(target), true, 'the draft is not consumed');
  });

  test('handoff refuses a TODO draft for both targets, dry runs included', () => {
    const draft = join(TMP_DIR, 'handoff-draft.md');
    const init = runB2i(['init', 'demo-app', '--output', draft]);
    assert.equal(init.code, 0);

    for (const target of ['i2p', 'raw']) {
      for (const flags of [[], ['--dry-run']]) {
        const res = runB2i(['handoff', join(TMP_DIR, 'refused'), '--target', target, '--brief', draft, '--i2p', MOCK_I2P, ...flags]);
        assert.equal(res.code, 1, `--target ${target} ${flags.join(' ')} must refuse the draft`);
        assert.match(res.all, /TODO placeholder/);
        assert.match(res.all, /Handoff aborted/);
      }
    }
    assert.ok(existsSync(draft), 'the draft is never consumed');
    assert.equal(existsSync(join(TMP_DIR, 'refused')), false, 'nothing is scaffolded');
  });
});

describe('17. Thin content', () => {
  const NONSENSE = `---
schema: b2i-brief@1
template: cli
distilled: Nonsense brief with real words
---
# Nonsense

## Goal
- things

## Core flows
1. do it

## Out of scope
- a
- b

## Risks & assumptions
- RISK: c
`;

  test('thin items warn but never fail check', () => {
    const res = validateBrief(NONSENSE);
    assert.equal(res.ok, true, 'thin content is a warning, not an error');
    assert.equal(res.passed, 7);
    assert.ok(res.warnings.includes('thin: "things" is too short to build from; say who does what'));
    assert.ok(res.warnings.includes('thin: "do it" is too short to build from; say who does what'));
    assert.ok(res.warnings.includes('thin: "a" is too short to cut scope; say what is excluded'));
    assert.ok(res.warnings.includes('thin: "b" is too short to cut scope; say what is excluded'));
  });

  test('a backtick code span counts as one word, so a bare span is thin', () => {
    const res = validateBrief(draftWith({ flows: '1. `deploy(target)`' }));
    assert.ok(res.warnings.some((w) => w.startsWith('thin: "`deploy(target)`" is too short to build from')));
    // A code span beside real words is not thin.
    const ok = validateBrief(draftWith({ flows: '1. Run `deploy(target)` against the staging build' }));
    assert.ok(!ok.warnings.some((w) => w.startsWith('thin:')));
  });

  test('the nonsense brief scores at most 60', () => {
    const res = scoreBrief(NONSENSE);
    assert.equal(res.ok, true);
    assert.ok(res.score <= 60, `nonsense brief scored ${res.score}`);
    assert.equal(res.breakdown.scope, 0, 'thin Out of scope bullets never count toward the scope score');
    assert.equal(res.categories.scope.thinOutOfScope, 2);
    assert.equal(res.categories.scope.outOfScopeBullets, 2, 'existing key keeps the raw bullet count');
    assert.equal(res.categories.alignment.thinItems, true);
  });

  test('a solid brief has no thin warnings and full categories keys', () => {
    const res = scoreBrief(readFileSync(join(FIXTURES_DIR, 'devloop-fixed.md'), 'utf8'));
    assert.equal(res.score, 100);
    assert.equal(res.categories.alignment.thinItems, false);
    assert.equal(res.categories.scope.thinOutOfScope, 0);
  });
});

describe('18. Handoff moves the brief into the project', () => {
  beforeEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('the brief lands in <dir>/brief.md byte-identical, for both targets', () => {
    for (const target of ['i2p', 'raw']) {
      const dir = join(TMP_DIR, `moved-${target}`);
      const brief = join(TMP_DIR, `brief-${target}.md`);
      copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), brief);
      const original = readFileSync(brief);

      const res = runB2i(['handoff', dir, '--target', target, '--brief', brief, '--i2p', MOCK_I2P]);
      assert.equal(res.code, 0, `${target}: ${res.all}`);
      assert.equal(existsSync(brief), false, `${target}: the source is removed after the move`);
      const moved = join(dir, 'brief.md');
      assert.ok(existsSync(moved), `${target}: <dir>/brief.md is written`);
      assert.ok(readFileSync(moved).equals(original), `${target}: the copy is byte-identical, frontmatter included`);
      assert.equal(validateBrief(readFileSync(moved, 'utf8')).ok, true, `${target}: the moved brief still passes check`);
      assert.match(res.stdout, /brief:\s+[^\n]*brief\.md \(moved from /, `${target}: the output names the destination`);
    }
  });

  test('handoff --json reports briefPath with the new location', () => {
    const dir = join(TMP_DIR, 'json-moved');
    const brief = join(TMP_DIR, 'json-brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), brief);
    const res = runB2i(['handoff', dir, '--target', 'raw', '--brief', brief, '--json']);
    assert.equal(res.code, 0, res.all);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.briefPath, join(dir, 'brief.md'));
    assert.equal(existsSync(parsed.briefPath), true);
  });

  test('an existing <dir>/brief.md is never overwritten and the source stays', () => {
    // Raw target
    const dir = join(TMP_DIR, 'occupied-raw');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'brief.md'), 'a pre-existing brief\n');
    const brief = join(TMP_DIR, 'occupied-brief.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), brief);
    const original = readFileSync(brief);

    const res = runB2i(['handoff', dir, '--target', 'raw', '--brief', brief]);
    assert.equal(res.code, 0, res.all);
    assert.ok(existsSync(brief), 'the source brief is left in place');
    assert.ok(readFileSync(brief).equals(original), 'the source brief is untouched');
    assert.equal(readFileSync(join(dir, 'brief.md'), 'utf8'), 'a pre-existing brief\n', 'never overwritten');
    assert.ok(existsSync(join(dir, 'PROTOTYPE.md')), 'the rest of the handoff still succeeded');
    assert.match(res.stdout, /brief\.md already exists — source brief left at/);

    // i2p target via a custom command (the only i2p path allowed into a
    // non-empty dir): same rule, and --json points at the untouched source.
    const i2pDir = join(TMP_DIR, 'occupied-i2p');
    mkdirSync(i2pDir, { recursive: true });
    writeFileSync(join(i2pDir, 'brief.md'), 'a pre-existing brief\n');
    const shim = join(TMP_DIR, 'scaffold-shim.mjs');
    writeFileSync(shim, `import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
const dir = resolve(process.cwd(), process.argv[2]);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'PROTOTYPE.md'), '# Prototype spec\\n\\n## Goal\\n-\\n\\n## Core flows\\n1.\\n\\n## Out of scope\\n-\\n');
`);
    const i2pBrief = join(TMP_DIR, 'occupied-brief-i2p.md');
    copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), i2pBrief);
    // A relative, space-free shim path with the sandbox as cwd: B2I_HANDOFF_CMD
    // is split on spaces, so an absolute path under a checkout with a space in
    // it would reach node truncated.
    const resI2p = runB2i(['handoff', i2pDir, '--brief', i2pBrief, '--json'], { B2I_HANDOFF_CMD: 'node scaffold-shim.mjs' }, null, TMP_DIR);
    assert.equal(resI2p.code, 0, resI2p.all);
    assert.ok(existsSync(i2pBrief), 'i2p: the source brief is left in place');
    assert.equal(readFileSync(join(i2pDir, 'brief.md'), 'utf8'), 'a pre-existing brief\n');
    assert.equal(JSON.parse(resI2p.stdout).briefPath, i2pBrief, '--json points at the untouched source');
  });

  test('dry runs never move the brief', () => {
    for (const target of ['i2p', 'raw']) {
      const brief = join(TMP_DIR, `dry-brief-${target}.md`);
      copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), brief);
      const res = runB2i(['handoff', join(TMP_DIR, `dry-${target}`), '--target', target, '--brief', brief, '--i2p', MOCK_I2P, '--dry-run']);
      assert.equal(res.code, 0, res.all);
      assert.ok(existsSync(brief), `${target}: the brief is untouched by a dry run`);
    }
  });
});

// ---------------------------------------------------------------------------
// b2i dump: sentence classification, template guess, ## Source transcript.
// Deterministic heuristics only; the draft still fails check on the flows TODO.
// ---------------------------------------------------------------------------

const dumpResult = (input, extraArgs = []) => {
  const res = runB2i(['dump', '-', ...extraArgs], {}, input);
  assert.equal(res.code, 0, res.all);
  const { meta, body } = parseFrontmatter(res.stdout);
  const { sections } = parseSections(body);
  return { meta, sections, stdout: res.stdout };
};

describe('19. dump: transcript classification', () => {
  test('the memo fixture: wants/hedges/deferrals split, web guess, ## Source, flows-only TODO', () => {
    const res = runB2i(['dump', join(FIXTURES_DIR, 'dump-memo.txt')]);
    assert.equal(res.code, 0, res.all);
    const { meta } = parseFrontmatter(res.stdout);
    const { sections } = parseSections(parseFrontmatter(res.stdout).body);

    // Template guessed from the earliest keyword mention ("one page that" < "dashboard")
    assert.equal(meta.template, 'web');
    assert.match(res.stdout, /- ASSUMPTION: template "web" guessed from "one page that"; change it if wrong/);

    // distilled: the want clause with its "I just want " lead removed, capitalised
    assert.equal(meta.distilled, 'One page that shows me which ones are alive.');

    // Goal: the want clause (preamble trimmed) plus the de-hedged feature
    assert.deepEqual(extractListItems(sections['Goal']), [
      'I just want one page that shows me which ones are alive.',
      'It pulls GitHub stars and npm weekly downloads.',
    ]);

    // Out of scope: weekly email, kill suggestions, GitHub login (periods and
    // leading connectives removed, new first letter capitalised)
    assert.deepEqual(extractListItems(sections['Out of scope']), [
      'It would be cool if it also emailed me weekly',
      'Eventually maybe it could suggest which project to kill',
      'Login with GitHub would be nice but not needed',
    ]);

    // ## Source keeps the whole original transcript as a blockquote
    assert.ok(sections.Source, '## Source parses as its own section');
    for (const fragment of [
      'I keep losing track of which of my side projects actually have users',
      'just want one page that shows me which ones are alive',
      'Maybe it pulls GitHub stars and npm weekly downloads',
      'It would be cool if it also emailed me weekly',
      'little web dashboard',
      'Login with GitHub would be nice but not needed',
    ]) {
      assert.ok(sections.Source.includes(`> `) && sections.Source.includes(fragment), `## Source keeps "${fragment}"`);
    }

    // Still a draft: fails check ONLY on the flows TODO
    const valid = validateBrief(res.stdout);
    assert.equal(valid.ok, false, 'a dump draft still fails check');
    assert.deepEqual(
      valid.errors,
      ['flows: 1 TODO placeholder left (fill it in or delete it)'],
      `only the flows TODO may fail (${valid.errors.join(', ')})`
    );
  });

  test('a hard-wrapped memo yields the same Goal, Out of scope, template and distilled', () => {
    const read = (fixture) => {
      const res = runB2i(['dump', join(FIXTURES_DIR, fixture)]);
      assert.equal(res.code, 0, res.all);
      const { meta } = parseFrontmatter(res.stdout);
      const { sections } = parseSections(parseFrontmatter(res.stdout).body);
      return { meta, sections };
    };
    const oneLine = read('dump-memo.txt');
    const wrapped = read('dump-memo-wrapped.txt');

    assert.equal(wrapped.meta.template, oneLine.meta.template, 'template: web, guessed the same way');
    assert.equal(wrapped.meta.distilled, oneLine.meta.distilled);
    assert.deepEqual(extractListItems(wrapped.sections['Goal']), extractListItems(oneLine.sections['Goal']));
    assert.deepEqual(extractListItems(wrapped.sections['Out of scope']), extractListItems(oneLine.sections['Out of scope']));

    // ## Source keeps the original hard-wrapped line breaks (not reflowed)
    const sourceLines = wrapped.sections.Source.split(/\r?\n/);
    assert.ok(sourceLines.length > 1, 'the wrapped transcript keeps its line breaks');
    assert.ok(sourceLines.every((l) => l.startsWith('> ')), JSON.stringify(sourceLines.slice(0, 2)));
  });

  test('hard-wrapped input: lines join mid-sentence and bare "rest" no longer guesses api', () => {
    const input = 'So the rest of the team keeps asking me who paid for the pitch.\nI want a page where the captain posts the\ncost and everyone marks themselves paid.\nMaybe later it could send reminders.';
    const { meta, sections } = dumpResult(input);
    assert.equal(meta.template, 'none', 'no api guess from bare "rest"');
    // the want sentence joins across the line break, whole
    assert.deepEqual(extractListItems(sections['Goal']), [
      'I want a page where the captain posts the cost and everyone marks themselves paid.',
    ]);
    assert.deepEqual(extractListItems(sections['Out of scope']), ['Maybe later it could send reminders']);
    assert.equal(meta.distilled, 'A page where the captain posts the cost and everyone marks themselves paid.');
  });

  test('blank lines and list-item lines stay paragraph boundaries', () => {
    const para = dumpResult('I want a page that lists my repos\nand their stars.\n\nMaybe it could email weekly.');
    assert.deepEqual(extractListItems(para.sections['Goal']), ['I want a page that lists my repos and their stars.']);
    assert.ok(extractListItems(para.sections['Out of scope']).includes('Maybe it could email weekly'));

    const listy = dumpResult('I want a page that lists my repos\nand their stars.\n- maybe email weekly');
    assert.deepEqual(extractListItems(listy.sections['Goal']), ['I want a page that lists my repos and their stars.']);
    // the list item stays its own boundary, and its marker is formatting
    assert.ok(extractListItems(listy.sections['Out of scope']).includes('maybe email weekly'));
  });

  test('every deferral marker parks its sentence in ## Out of scope', () => {
    const cases = [
      ['Maybe we add team workspaces.', 'Maybe we add team workspaces'],
      ['Eventually it suggests which projects to kill.', 'Eventually it suggests which projects to kill'],
      ['Someday it syncs with the cloud.', 'Someday it syncs with the cloud'],
      ['Full theming lands later.', 'Full theming lands later'],
      ['Offline mode arrives in v2.', 'Offline mode arrives in v2'],
      ['It would be cool if it also emailed me.', 'It would be cool if it also emailed me'],
      ['Dark mode would be nice.', 'Dark mode would be nice'],
      ['Keyboard shortcuts are nice to have.', 'Keyboard shortcuts are nice to have'],
      ['Login with GitHub is not needed.', 'Login with GitHub is not needed'],
      ['It could also generate invoices.', 'It could also generate invoices'],
      ['Translations come down the road.', 'Translations come down the road'],
      ['Real-time chat arrives in the future.', 'Real-time chat arrives in the future'],
    ];
    for (const [sentence, item] of cases) {
      const { sections } = dumpResult(`I want a page that lists my repos. ${sentence}`);
      const oos = extractListItems(sections['Out of scope']);
      assert.ok(oos.includes(item), `"${sentence}" -> Out of scope, got ${JSON.stringify(oos)}`);
      const goal = extractListItems(sections['Goal']);
      assert.ok(!goal.some((g) => g.includes(item)), `"${sentence}" must not land in Goal`);
    }
  });

  test('a maybe-only want or hedged feature is hedging, not deferring', () => {
    // want marker + "maybe" and nothing else: hedging
    const want = dumpResult('I just want a CLI, maybe with colors.');
    assert.deepEqual(extractListItems(want.sections['Goal']), ['I just want a CLI, maybe with colors.']);
    assert.match(want.sections['Out of scope'], /^- TODO:/);
    // distilled drops the "I just want " lead and capitalises
    assert.equal(want.meta.distilled, 'A CLI, maybe with colors.');

    // "maybe + it/this + present-tense verb" proposes the mechanism; a Goal
    // bullet reads as a statement, so its leading "Maybe " is stripped
    const hedged = dumpResult('Maybe it pulls GitHub stars and npm weekly downloads.');
    assert.deepEqual(extractListItems(hedged.sections['Goal']), ['It pulls GitHub stars and npm weekly downloads.']);
    assert.match(hedged.sections['Out of scope'], /^- TODO:/);

    // "maybe it could suggest" has no present-tense verb: still a deferral
    const could = dumpResult('Maybe it could suggest which project to kill.');
    assert.ok(extractListItems(could.sections['Out of scope']).includes('Maybe it could suggest which project to kill'));
    assert.match(could.sections['Goal'], /^- TODO:/);

    // a deferral marker beside "maybe" defers even a want
    const eventually = dumpResult('Eventually I want a mobile app.');
    assert.ok(extractListItems(eventually.sections['Out of scope']).includes('Eventually I want a mobile app'));
  });

  test('a want marker after a clause break trims the preamble', () => {
    const trimmed = dumpResult('I have eight repos and I just want a page that shows stars.');
    assert.deepEqual(extractListItems(trimmed.sections['Goal']), ['I just want a page that shows stars.']);
    assert.equal(trimmed.meta.distilled, 'A page that shows stars.');

    // a break that only ends AT the marker never eats it: " so I can " is
    // itself the want marker
    const soThat = dumpResult('It reads my notes so I can search them.');
    assert.deepEqual(extractListItems(soThat.sections['Goal']), ['It reads my notes so I can search them.']);

    // the want marker at the start of the sentence: nothing to trim
    const whole = dumpResult('I want a page where the captain posts the cost.');
    assert.deepEqual(extractListItems(whole.sections['Goal']), ['I want a page where the captain posts the cost.']);

    // an un-stripped lead under 10 characters keeps the full Goal text
    const short = dumpResult('I want it.');
    assert.equal(short.meta.distilled, 'I want it.');
  });

  test('leading connectives are stripped and capitalised; "Maybe " only from Goal', () => {
    const oos = dumpResult('I want a local page. But login with GitHub is not needed.');
    assert.ok(extractListItems(oos.sections['Out of scope']).includes('Login with GitHub is not needed'));

    const goal = dumpResult('And maybe it pulls GitHub stars.');
    assert.deepEqual(extractListItems(goal.sections['Goal']), ['It pulls GitHub stars.']);

    // "Maybe" in an Out of scope bullet stays (it is the deferral word there)
    const oosMaybe = dumpResult('I want a local page. Maybe it could email weekly.');
    assert.ok(extractListItems(oosMaybe.sections['Out of scope']).includes('Maybe it could email weekly'));
  });

  test('a rabbit-hole sentence is quarantined into ## Out of scope', () => {
    const { sections } = dumpResult('I want a page that shows my open PRs. It also handles OAuth login for the whole team.');
    assert.deepEqual(extractListItems(sections['Goal']), ['I want a page that shows my open PRs.']);
    assert.ok(
      extractListItems(sections['Out of scope']).includes('It also handles OAuth login for the whole team'),
      JSON.stringify(extractListItems(sections['Out of scope']))
    );

    // deferred AND a rabbit hole: one bullet, not two
    const both = dumpResult('I want a local page. Maybe it supports Stripe payments eventually.');
    const stripeBullets = extractListItems(both.sections['Out of scope']).filter((i) => /Stripe/.test(i));
    assert.deepEqual(stripeBullets, ['Maybe it supports Stripe payments eventually']);
  });

  test('template guess: the earliest keyword mention in the text wins', () => {
    const web = dumpResult('I want a web dashboard for my repos. I also live in the terminal.');
    assert.equal(web.meta.template, 'web', 'web beats the later terminal mention');

    const cli = dumpResult('I live in the terminal, so I want a CLI that also renders a web dashboard.');
    assert.equal(cli.meta.template, 'cli', 'terminal beats the later dashboard mention');
    assert.match(cli.stdout, /- ASSUMPTION: template "cli" guessed from "terminal"/);

    assert.equal(dumpResult('It is a cron job that emails me.').meta.template, 'worker');
    assert.equal(dumpResult('It exposes one JSON endpoint.').meta.template, 'api');
    assert.equal(dumpResult('It ships as an npm package.').meta.template, 'library');

    const none = dumpResult('I want a thing that tallies numbers.');
    assert.equal(none.meta.template, 'none', 'no keyword: fall back to none');
    assert.ok(!none.stdout.includes('guessed from'), 'no ASSUMPTION line without a guess');
  });

  test('everyday words no longer guess a template; phrases do', () => {
    // bare "page", "rest", "extension" and "module" stay quiet
    assert.equal(dumpResult('I want a page that lists my repos.').meta.template, 'none', 'bare "page" is not web');
    assert.equal(dumpResult('It shows the rest of the backlog.').meta.template, 'none', 'bare "rest" is not api');
    assert.equal(dumpResult('It tallies lines of code per file extension.').meta.template, 'none', 'bare "extension" is not web');
    assert.equal(dumpResult('It loads one module per file.').meta.template, 'none', 'bare "module" is not library');

    // the phrase forms still fire
    assert.equal(dumpResult('It is a landing page for the cafe.').meta.template, 'web');
    assert.equal(dumpResult('It is a web page for the cafe.').meta.template, 'web');
    assert.equal(dumpResult('It is a browser extension that blocks ads.').meta.template, 'web');
    assert.equal(dumpResult('It is a chrome extension that blocks ads.').meta.template, 'web');
    assert.equal(dumpResult('It calls a rest api.').meta.template, 'api');
    assert.equal(dumpResult('It ships as a python package.').meta.template, 'library');
    assert.equal(dumpResult('It is a node module.').meta.template, 'library');
  });

  test('--template overrides the guess and adds no ASSUMPTION line', () => {
    const res = dumpResult('I want a web dashboard for my repos.', ['--template', 'cli']);
    assert.equal(res.meta.template, 'cli');
    assert.ok(!res.stdout.includes('guessed from'), 'an explicit template is never reported as a guess');
    assert.match(res.stdout, /## Core flows/);
  });
});

// ---------------------------------------------------------------------------
// ## Source: the transcript a dump preserves. Every consumer reads only its
// own headings, so the quoted text never counts as Notes and never reaches
// the rabbit-hole, trust or smell matchers.
// ---------------------------------------------------------------------------

const SOURCE_BRIEF = `---
schema: b2i-brief@1
template: web
distilled: Page that lists my repos
---
# Repo Page

## Goal
- Show my repositories on one page

## Core flows
1. Open the page and see the repo list

## Out of scope
- User accounts
- Custom themes

## Risks & assumptions
- RISK: sample data only

## Notes
- Static JSON data file

## Alternatives
- GitHub profile page: lists repos. Differs by: adds npm download counts
- star-history: charts stars over time. Differs by: adds alive or dead status

## Source
> It would be nice if it also accepted Stripe payments and deployed to production on every push. Maybe multi-tenant billing someday. Login with GitHub would be nice but not needed.
`;

describe('20. ## Source is inert', () => {
  beforeEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('check and score ignore ## Source: no rabbit hole, no trust trigger, no warnings', () => {
    // "payments", "deploy", "multi-tenant" and "Login with GitHub" live ONLY
    // inside ## Source; none of them may fire.
    const valid = validateBrief(SOURCE_BRIEF);
    assert.equal(valid.ok, true, JSON.stringify(valid.errors));
    assert.deepEqual(valid.warnings, [], JSON.stringify(valid.warnings));
    assert.deepEqual(valid.judgment.trustTriggers, []);

    const score = scoreBrief(SOURCE_BRIEF);
    assert.deepEqual(score.categories.rabbitHoles.detected, []);
    assert.deepEqual(score.categories.rabbitHoles.acknowledged, []);
    assert.deepEqual(score.judgment.trustTriggers, []);
    assert.equal(score.score, 100);
  });

  test('export ignores ## Source in every format', () => {
    for (const format of ['prompt', 'issues', 'prd', 'json']) {
      const out = exportBrief(SOURCE_BRIEF, { format });
      assert.ok(!out.includes('Stripe'), `${format} must not carry ## Source text`);
      assert.ok(!out.includes('someday'), `${format} must not carry ## Source text`);
      assert.ok(!out.includes('## Source'), `${format} has no ## Source section`);
    }
  });

  test('handoff --target raw never copies ## Source into PROTOTYPE.md', () => {
    const brief = join(TMP_DIR, 'source-brief.md');
    writeFileSync(brief, SOURCE_BRIEF);
    const res = runB2i(['handoff', join(TMP_DIR, 'source-proj'), '--target', 'raw', '--brief', brief, '--dry-run']);
    assert.equal(res.code, 0, res.all);
    assert.ok(!res.stdout.includes('Stripe'), 'the PROTOTYPE preview must not contain ## Source text');
    assert.ok(!res.stdout.includes('## Source'), 'PROTOTYPE.md has no ## Source section');
    assert.ok(existsSync(brief), 'a dry run never moves the brief');
  });
});

// ---------------------------------------------------------------------------
// Acknowledged rabbit holes: a RISK:/ASSUMPTION: line naming the same pattern
// costs 5 points instead of 15, so a false alarm can be answered rather than
// built around.
// ---------------------------------------------------------------------------

const ratingsDashboard = (risks) => `---
schema: b2i-brief@1
template: web
distilled: Dashboard of App Store ratings for my iOS apps and gh token expiry
---
# Ratings Radar

## Goal
- Show App Store ratings for my iOS apps and whether the gh CLI authentication token is expired

## Core flows
1. List my iOS apps with their App Store ratings
2. Show whether the gh CLI authentication token is expired

## Out of scope
- Desktop apps
- Custom themes

## Risks & assumptions
${risks}
`;

describe('21. Score: acknowledged rabbit holes', () => {
  test('unacknowledged hits keep costing 15 each and advertise the RISK: escape', () => {
    const res = scoreBrief(ratingsDashboard('- RISK: sample data only'));
    assert.deepEqual(res.categories.rabbitHoles.detected.map((d) => d.label), ['OAuth/SSO', 'Native app']);
    assert.deepEqual(res.categories.rabbitHoles.acknowledged, []);
    assert.equal(res.breakdown.rabbitHoles, 10, '40 - 2 x 15');
    for (const label of ['OAuth/SSO', 'Native app']) {
      assert.ok(
        res.tips.some((t) => t.startsWith(`⚠️ Detected ${label}:`) && t.endsWith('; or name it in a RISK: line if it is a false alarm (-5)')),
        JSON.stringify(res.tips)
      );
    }
    assert.ok(!res.tips.some((t) => t.startsWith('◑ Acknowledged')));
  });

  test('a RISK:/ASSUMPTION: line naming the hit acknowledges it: -5, not -15', () => {
    const res = scoreBrief(ratingsDashboard([
      '- RISK: the "iOS apps" hit is a false alarm — a web dashboard about my iOS apps is not a native app',
      '- ASSUMPTION: the gh CLI authentication token hit is a false alarm — the prototype only reads the expiry',
    ].join('\n')));
    // detected keeps ALL hits (acknowledged included) for existing consumers
    assert.deepEqual(res.categories.rabbitHoles.detected.map((d) => d.label), ['OAuth/SSO', 'Native app']);
    assert.deepEqual(res.categories.rabbitHoles.acknowledged, ['OAuth/SSO', 'Native app']);
    assert.equal(res.breakdown.rabbitHoles, 30, '40 - 2 x 5');
    assert.equal(res.score, 90);
    assert.ok(res.tips.includes('◑ Acknowledged OAuth/SSO: named in Risks (-5 pts)'), JSON.stringify(res.tips));
    assert.ok(res.tips.includes('◑ Acknowledged Native app: named in Risks (-5 pts)'), JSON.stringify(res.tips));
    assert.ok(!res.tips.some((t) => t.startsWith('⚠️ Detected')), 'acknowledged hits are not re-reported as detected');
  });

  test('one acknowledged and one unacknowledged hit: 5 + 15', () => {
    const res = scoreBrief(ratingsDashboard('- RISK: the "iOS apps" hit is a false alarm — a web dashboard about my iOS apps is not a native app'));
    assert.deepEqual(res.categories.rabbitHoles.acknowledged, ['Native app']);
    assert.equal(res.breakdown.rabbitHoles, 20, '40 - 5 - 15');
    assert.ok(res.tips.includes('◑ Acknowledged Native app: named in Risks (-5 pts)'), JSON.stringify(res.tips));
    assert.ok(res.tips.some((t) => t.startsWith('⚠️ Detected OAuth/SSO:')), JSON.stringify(res.tips));
  });

  test('a TRUST: line does not acknowledge a rabbit hole', () => {
    const res = scoreBrief(ratingsDashboard('- TRUST: the gh CLI token stays on the local machine'));
    assert.deepEqual(res.categories.rabbitHoles.acknowledged, []);
    assert.equal(res.breakdown.rabbitHoles, 10, 'only RISK:/ASSUMPTION: lines acknowledge');
  });
});

// ---------------------------------------------------------------------------
// ## Demo and ## First test: the brief answers "how do I know the prototype
// worked" and "what would make me drop the idea". Both optional; neither is
// required, neither moves the score, and TODO placeholders in them are never
// content (same rule as Alternatives/Invariants).
// ---------------------------------------------------------------------------

const repoRank = (sections = '') => `---
schema: b2i-brief@1
template: cli
distilled: CLI that ranks my repos by weekly npm downloads
---
# Repo Rank

## Goal
- Rank my repos by weekly npm downloads in one table

## Core flows
1. Fetch weekly downloads for each repo and print a sorted table

## Out of scope
- GitHub stars and other metrics
- Publishing anything to npm

${sections}## Risks & assumptions
- ASSUMPTION: the npm registry API needs no auth for weekly download counts
`;

const DEMO_SECTIONS = `## Demo
- Done when: I open the page and see all 8 repos sorted by weekly downloads

## First test
- Test: check the npm API returns weekly downloads for all 8 packages
- Kill if: fewer than 3 of my repos have any downloads

`;

const TODO_SECTIONS = `## Demo
- TODO: Done when: <what you can see or run when the prototype works>

## First test
- TODO: Test: <cheapest check of the riskiest assumption>. Kill if: <result that ends the idea>

`;

describe('22. ## Demo and ## First test: check, score, judgment', () => {
  test('neither section is required: a brief without them passes 7/7', () => {
    const res = validateBrief(repoRank());
    assert.equal(res.ok, true);
    assert.equal(res.passed, 7);
    assert.equal(res.total, 7, 'still 7 checks, no new one');
    assert.equal(res.judgment.demo, 'missing');
    assert.equal(res.judgment.firstTest, 'missing');
  });

  test('TODO bullets are placeholders: never errors, no warnings, judgment missing', () => {
    const res = validateBrief(repoRank(TODO_SECTIONS));
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.equal(res.judgment.demo, 'missing');
    assert.equal(res.judgment.firstTest, 'missing');
    assert.ok(
      !res.warnings.some((w) => w.startsWith('demo:') || w.startsWith('first test:')),
      JSON.stringify(res.warnings)
    );
  });

  test('filled sections report judgment ok, with no warning at 2 bullets', () => {
    const res = validateBrief(repoRank(DEMO_SECTIONS));
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.equal(res.judgment.demo, 'ok');
    assert.equal(res.judgment.firstTest, 'ok');
    assert.ok(
      !res.warnings.some((w) => w.startsWith('demo:') || w.startsWith('first test:')),
      JSON.stringify(res.warnings)
    );
  });

  test('more than 2 filled bullets warns, once per section', () => {
    const res = validateBrief(repoRank('## Demo\n- Done when: a\n- Done when: b\n- Done when: c\n\n## First test\n- Test: t1\n- Test: t2\n- Test: t3\n\n'));
    assert.equal(res.ok, true, 'a long section is a warning, never a failure');
    assert.ok(res.warnings.includes('demo: 3 bullets, keep it to 1-2'), JSON.stringify(res.warnings));
    assert.ok(res.warnings.includes('first test: 3 bullets, keep it to 1-2'), JSON.stringify(res.warnings));
  });

  test('the score number never moves; a missing Demo earns exactly one tip', () => {
    const bare = scoreBrief(repoRank());
    const full = scoreBrief(repoRank(DEMO_SECTIONS));
    assert.equal(full.score, bare.score, 'the sections do not change the number');
    assert.equal(full.score, 100);
    assert.ok(
      bare.tips.some((t) => t === '💡 Add ## Demo: one observable "done when" line, so you know when the prototype works.'),
      JSON.stringify(bare.tips)
    );
    assert.ok(!full.tips.some((t) => t.startsWith('💡 Add ## Demo')), JSON.stringify(full.tips));
    // judgment keys ride along on the score object, filled or missing
    assert.equal(full.judgment.demo, 'ok');
    assert.equal(full.judgment.firstTest, 'ok');
    assert.equal(bare.judgment.demo, 'missing');
    assert.equal(bare.judgment.firstTest, 'missing');
  });

  test('the judgment keys survive on a failing brief too', () => {
    const res = scoreBrief(draftWith({ flows: '1. TODO: Smallest demoable flow' }));
    assert.equal(res.ok, false);
    assert.equal(res.judgment.demo, 'missing');
    assert.equal(res.judgment.firstTest, 'missing');
  });
});

describe('22b. ## Demo and ## First test: every export format', () => {
  test('prompt: Definition of Done right after the flows, then First Test', () => {
    const out = exportBrief(repoRank(DEMO_SECTIONS), { format: 'prompt' });
    assert.match(out, /## Definition of Done\n- Done when: I open the page and see all 8 repos sorted by weekly downloads/);
    assert.match(out, /## First Test \(run before building more\)\n- Test: check the npm API returns weekly downloads for all 8 packages\n- Kill if: fewer than 3 of my repos have any downloads/);
    const flowsIdx = out.indexOf('## Core User Flows / Implementation Scope');
    const dodIdx = out.indexOf('## Definition of Done');
    const ftIdx = out.indexOf('## First Test (run before building more)');
    const ngIdx = out.indexOf('## Strict Non-Goals');
    assert.ok(flowsIdx < dodIdx && dodIdx < ftIdx && ftIdx < ngIdx, 'Demo/First test sit between flows and non-goals');
  });

  test('issues: Demo bullets first in Acceptance Criteria, first test in Phase 1', () => {
    const out = exportBrief(repoRank(DEMO_SECTIONS), { format: 'issues' });
    assert.match(out, /- \[ \] Run first test: Test: check the npm API returns weekly downloads for all 8 packages Kill if: fewer than 3 of my repos have any downloads/);
    const phase1 = out.split('### Phase 2')[0];
    assert.match(phase1, /- \[ \] Run first test: /, 'the first test line belongs to Phase 1');
    assert.match(out, /## Acceptance Criteria\n- \[ \] \*\*Demo\*\*: Done when: I open the page/);
    assert.ok(out.indexOf('- [ ] **Demo**:') < out.indexOf('- [ ] **Goal Met**:'), 'Demo criteria come first');
    assert.ok(out.indexOf('- [ ] **Demo**:') < out.indexOf('- [ ] **Flow Verified**:'), 'Demo criteria come first');
  });

  test('prd: Demo (Definition of Done) and First Test & Kill Criteria sections', () => {
    const out = exportBrief(repoRank(DEMO_SECTIONS), { format: 'prd' });
    assert.match(out, /### \d+\. Demo \(Definition of Done\)\n- Done when: I open the page/);
    assert.match(out, /### \d+\. First Test & Kill Criteria\n- Test: check the npm API returns weekly downloads for all 8 packages\n- Kill if: fewer than 3 of my repos have any downloads/);
  });

  test('json: demo and firstTest arrays', () => {
    const json = JSON.parse(exportBrief(repoRank(DEMO_SECTIONS), { format: 'json' }));
    assert.deepEqual(json.demo, ['Done when: I open the page and see all 8 repos sorted by weekly downloads']);
    assert.deepEqual(json.firstTest, [
      'Test: check the npm API returns weekly downloads for all 8 packages',
      'Kill if: fewer than 3 of my repos have any downloads',
    ]);
    for (const key of ['ok', 'name', 'goals', 'flows', 'outOfScope', 'risks', 'alternatives', 'invariants', 'trust', 'score']) {
      assert.ok(key in json, `existing key "${key}" is kept`);
    }
  });

  test('an unfilled (TODO-only) section is never exported, in any format', () => {
    for (const format of ['prompt', 'issues', 'prd', 'json']) {
      const out = exportBrief(repoRank(TODO_SECTIONS), { format });
      assert.ok(!out.includes('## Definition of Done'), `${format} skips a TODO-only Demo`);
      assert.ok(!out.includes('First Test'), `${format} skips a TODO-only First test`);
      assert.ok(!out.includes('Done when: <'), `${format} carries no TODO text`);
    }
    assert.deepEqual(JSON.parse(exportBrief(repoRank(), { format: 'json' })).demo, []);
    assert.deepEqual(JSON.parse(exportBrief(repoRank(), { format: 'json' })).firstTest, []);
  });
});

describe('22c. ## Demo and ## First test: handoff and scaffolds', () => {
  beforeEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('mergeSectionsIntoPrototype carries both; a TODO-only one is skipped', () => {
    const skeleton = '# Prototype spec — Repo Rank\n\n## Goal\n-\n\n## Core flows\n1.\n\n## Out of scope\n-\n';
    const merged = mergeSectionsIntoPrototype(skeleton, validateBrief(repoRank(DEMO_SECTIONS)));
    assert.match(merged, /## Demo\n- Done when: I open the page/);
    assert.match(merged, /## First test\n- Test: check the npm API/);

    const todoMerged = mergeSectionsIntoPrototype(skeleton, validateBrief(repoRank(TODO_SECTIONS)));
    assert.ok(!todoMerged.includes('## Demo'), 'a TODO-only Demo never reaches PROTOTYPE.md');
    assert.ok(!todoMerged.includes('## First test'), 'a TODO-only First test never reaches PROTOTYPE.md');
  });

  test('handoff --target raw carries both into PROTOTYPE.md', () => {
    const brief = join(TMP_DIR, 'repo-rank.md');
    writeFileSync(brief, repoRank(DEMO_SECTIONS), 'utf8');
    const res = runB2i(['handoff', join(TMP_DIR, 'repo-rank'), '--target', 'raw', '--brief', brief]);
    assert.equal(res.code, 0, res.all);
    const proto = readFileSync(join(TMP_DIR, 'repo-rank', 'PROTOTYPE.md'), 'utf8');
    assert.match(proto, /## Demo\n- Done when: I open the page/);
    assert.match(proto, /## First test\n- Test: check the npm API/);
  });

  test('init scaffolds both sections; only Goal/flows/Out of scope TODOs fail check', () => {
    const target = join(TMP_DIR, 'init-demo.md');
    const res = runB2i(['init', 'demo-app', '--output', target]);
    assert.equal(res.code, 0, res.all);
    const md = readFileSync(target, 'utf8');
    assert.match(md, /## Demo\n- TODO: Done when: <what you can see or run when the prototype works>/);
    assert.match(md, /## First test\n- TODO: Test: <cheapest check of the riskiest assumption>\. Kill if: <result that ends the idea>/);

    const valid = validateBrief(md);
    assert.equal(valid.ok, false, 'init output is a TODO draft');
    assert.ok(
      valid.errors.length > 0 && valid.errors.every((e) => /TODO placeholder/.test(e)),
      `only placeholder errors allowed (${valid.errors.join(', ')})`
    );
    assert.ok(!valid.errors.some((e) => /^demo/.test(e) || /^first test/.test(e)), 'Demo/First test TODOs never fail');
    assert.equal(valid.judgment.demo, 'missing');
    assert.equal(valid.judgment.firstTest, 'missing');
  });

  test('dump scaffolds both sections and still fails check only on placeholders', () => {
    const res = runB2i(['dump', '-'], {}, 'I want a tool that counts words in a file.');
    assert.equal(res.code, 0, res.all);
    assert.match(res.stdout, /## Demo\n- TODO: Done when: <what you can see or run when the prototype works>/);
    assert.match(res.stdout, /## First test\n- TODO: Test: <cheapest check of the riskiest assumption>\. Kill if: <result that ends the idea>/);
    const valid = validateBrief(res.stdout);
    assert.equal(valid.ok, false, 'dump output is a TODO draft');
    assert.ok(
      valid.errors.length > 0 && valid.errors.every((e) => /TODO placeholder/.test(e)),
      `only placeholder errors allowed (${valid.errors.join(', ')})`
    );
  });
});

// ---------------------------------------------------------------------------
// The ideas inbox: b2i list scans ./brief.md + ./ideas/*.md (or <dir>/*.md),
// ranks ready before draft, then score, then name — and never crashes on a
// stray non-brief or unreadable file.
// ---------------------------------------------------------------------------

describe('23. ideas inbox: b2i list', () => {
  beforeEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('ranks ready briefs by score, then drafts; non-brief and unreadable .md files are skipped', () => {
    // Two ready briefs with different scores (2 vs 1 solid Out of scope bullets).
    const high = repoRank(DEMO_SECTIONS).replace('# Repo Rank', '# Alpha Rank');
    const lower = repoRank(DEMO_SECTIONS)
      .replace('# Repo Rank', '# Beta Rank')
      .replace('- Publishing anything to npm\n', '');
    mkdirSync(join(TMP_DIR, 'ideas'));
    writeFileSync(join(TMP_DIR, 'ideas', 'alpha.md'), high, 'utf8');
    writeFileSync(join(TMP_DIR, 'ideas', 'beta.md'), lower, 'utf8');
    // One draft (init output) and one file that is not a brief at all.
    runB2i(['init', 'my-draft', '--output', join(TMP_DIR, 'ideas', 'my-draft.md')], {}, null, TMP_DIR);
    writeFileSync(join(TMP_DIR, 'ideas', 'not-a-brief.md'), '# Scratchpad\n\nJust notes, not a brief.\n', 'utf8');
    // A directory whose name ends in .md is unreadable as a file: skipped.
    mkdirSync(join(TMP_DIR, 'ideas', 'subdir.md'));

    const scoreHigh = scoreBrief(high);
    const scoreLower = scoreBrief(lower);
    assert.ok(scoreHigh.score > scoreLower.score, 'the fixtures must differ in score');

    const res = runB2i(['list'], {}, null, TMP_DIR);
    assert.equal(res.code, 0, res.all);
    assert.match(res.stdout, /b2i-brief@1/);
    assert.match(res.stdout, /templates: web, api, cli, worker, library, none/);
    const alphaIdx = res.stdout.indexOf('Alpha Rank —');
    const betaIdx = res.stdout.indexOf('Beta Rank —');
    const draftIdx = res.stdout.indexOf('my-draft —');
    assert.ok(alphaIdx !== -1 && betaIdx !== -1 && draftIdx !== -1, res.stdout);
    assert.ok(alphaIdx < betaIdx, 'higher score first');
    assert.ok(betaIdx < draftIdx, 'ready before draft');
    assert.match(res.stdout.slice(alphaIdx - 20, alphaIdx), /ready\s+100\/A/);
    assert.match(res.stdout.slice(betaIdx - 20, betaIdx), /ready\s+85\/B/);
    assert.match(res.stdout.slice(draftIdx - 20, draftIdx), /draft\s+-/);
    assert.ok(!res.stdout.includes('not-a-brief.md'), 'non-brief .md files are not listed');
    assert.ok(!res.stdout.includes('Scratchpad'));
    assert.ok(!res.stdout.includes('subdir.md'), 'unreadable entries are skipped');

    const json = JSON.parse(runB2i(['list', '--json'], {}, null, TMP_DIR).stdout);
    assert.deepEqual(json.briefs.map((b) => b.name), ['Alpha Rank', 'Beta Rank', 'my-draft']);
  });

  test('list --json keeps the info keys and shapes each brief row', () => {
    mkdirSync(join(TMP_DIR, 'ideas'));
    writeFileSync(join(TMP_DIR, 'ideas', 'alpha.md'), repoRank(DEMO_SECTIONS).replace('# Repo Rank', '# Alpha Rank'), 'utf8');
    runB2i(['init', 'my-draft', '--output', join(TMP_DIR, 'ideas', 'my-draft.md')], {}, null, TMP_DIR);

    const parsed = JSON.parse(runB2i(['list', '--json'], {}, null, TMP_DIR).stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.tool, 'brainstorm2idea');
    assert.equal(parsed.version, VERSION);
    assert.equal(parsed.schema, SCHEMA_VERSION);
    assert.deepEqual(parsed.templates, VALID_TEMPLATES);

    const ready = parsed.briefs.find((b) => b.name === 'Alpha Rank');
    assert.equal(ready.status, 'ready');
    assert.equal(ready.score, 100);
    assert.equal(ready.letterGrade, 'A');
    assert.deepEqual(ready.errors, []);
    assert.equal(ready.path, 'ideas/alpha.md');
    assert.match(ready.distilled, /^CLI that ranks my repos/);

    const draft = parsed.briefs.find((b) => b.name === 'my-draft');
    assert.equal(draft.status, 'draft');
    assert.equal(draft.score, null);
    assert.equal(draft.letterGrade, null);
    assert.ok(Array.isArray(draft.errors) && draft.errors.length > 0);
    assert.ok(draft.errors.every((e) => /TODO placeholder/.test(e)));
  });

  test('with a dir, list scans only <dir>/*.md, not recursive', () => {
    mkdirSync(join(TMP_DIR, 'other'));
    mkdirSync(join(TMP_DIR, 'other', 'nested'));
    writeFileSync(join(TMP_DIR, 'other', 'x.md'), repoRank(DEMO_SECTIONS), 'utf8');
    writeFileSync(join(TMP_DIR, 'other', 'nested', 'deep.md'), repoRank(DEMO_SECTIONS), 'utf8');
    writeFileSync(join(TMP_DIR, 'brief.md'), repoRank(DEMO_SECTIONS), 'utf8');

    const res = runB2i(['list', 'other'], {}, null, TMP_DIR);
    assert.equal(res.code, 0, res.all);
    assert.ok(res.stdout.includes('other/x.md'), res.stdout);
    assert.ok(!res.stdout.includes('brief.md'), 'the cwd brief.md is not scanned when a dir is given');
    assert.ok(!res.stdout.includes('deep.md'), 'not recursive');
  });

  test('with no dir, ./brief.md joins ./ideas/*.md', () => {
    writeFileSync(join(TMP_DIR, 'brief.md'), repoRank(DEMO_SECTIONS), 'utf8');
    mkdirSync(join(TMP_DIR, 'ideas'));
    writeFileSync(join(TMP_DIR, 'ideas', 'beta.md'), repoRank(DEMO_SECTIONS).replace('# Repo Rank', '# Beta Rank'), 'utf8');

    const res = runB2i(['list'], {}, null, TMP_DIR);
    assert.ok(res.stdout.includes('brief.md'), res.stdout);
    assert.ok(res.stdout.includes('ideas/beta.md'), res.stdout);
  });

  test('no briefs found prints one dim hint; --json emits an empty inbox', () => {
    const empty = join(TMP_DIR, 'empty');
    mkdirSync(empty);
    const res = runB2i(['list'], {}, null, empty);
    assert.equal(res.code, 0, res.all);
    assert.match(res.stdout, /No briefs found\. Start one: b2i init <name> --output ideas\/<name>\.md/);
    const json = JSON.parse(runB2i(['list', '--json'], {}, null, empty).stdout);
    assert.equal(json.ok, true);
    assert.deepEqual(json.briefs, []);
  });
});

describe('24. --output creates missing parent directories', () => {
  beforeEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true });
  });

  test('init --output ideas/x.md works in a fresh folder', () => {
    const target = join(TMP_DIR, 'fresh', 'ideas', 'demo.md');
    const res = runB2i(['init', 'demo', '--output', target]);
    assert.equal(res.code, 0, res.all);
    assert.ok(existsSync(target), 'init created the parent directory chain');
  });

  test('dump --output creates the parent directory', () => {
    const target = join(TMP_DIR, 'dump-nested', 'ideas', 'draft.md');
    const res = runB2i(['dump', '-', '--output', target], {}, 'I want a tool that counts words in a file.');
    assert.equal(res.code, 0, res.all);
    assert.ok(existsSync(target), 'dump created the parent directory chain');
  });

  test('spark --seed --output creates the parent directory', () => {
    const spark = SPARK_CATALOG[0];
    const target = join(TMP_DIR, 'spark-nested', 'ideas', `${spark.id}.md`);
    const res = runB2i(['spark', '--seed', spark.id, '--output', target]);
    assert.equal(res.code, 0, res.all);
    assert.ok(existsSync(target), 'spark created the parent directory chain');
  });

  test('creating parents never weakens the no-clobber refusal', () => {
    const target = join(TMP_DIR, 'clobber', 'ideas', 'demo.md');
    assert.equal(runB2i(['init', 'demo', '--output', target]).code, 0);
    const res = runB2i(['init', 'demo', '--output', target]);
    assert.equal(res.code, 1);
    assert.match(res.all, /brief already exists/);
    const dumpRes = runB2i(['dump', '-', '--output', target], {}, 'I want a tool that counts words in a file.');
    assert.equal(dumpRes.code, 1);
    assert.match(dumpRes.all, /brief already exists/);
  });
});

// ---------------------------------------------------------------------------
// Nested sub-bullets: in Goal, Core flows and Out of scope, only TOP-LEVEL
// items are items. A deeper-indented bullet or numbered line is a sub-note of
// the item above it — ignored by counting (caps, minimums, TODO gate, thin
// checks, score) and never an error. The top level is the smallest
// indentation among the section's list lines, so a list indented as a whole
// still works.
// ---------------------------------------------------------------------------

describe('25. Nested sub-bullets are sub-notes, not items', () => {
  test('pass-nested-subbullets.md: 3 goals and 2 flows, each with a sub-note, pass 7/7 and score', () => {
    const content = readFileSync(join(FIXTURES_DIR, 'pass-nested-subbullets.md'), 'utf8');
    const res = validateBrief(content);
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.equal(res.passed, 7);
    // Sub-notes are never errors or thin items; only the optional-section
    // judgment notices (no ## Alternatives here) may warn.
    assert.ok(
      !res.warnings.some((w) => w.startsWith('thin:') || /^demo:|^first test:|^goal:|^flows:|^out-of-scope:/.test(w)),
      JSON.stringify(res.warnings)
    );

    const sc = scoreBrief(content);
    assert.equal(sc.ok, true);
    assert.equal(sc.score, 100, JSON.stringify(sc));
    assert.equal(sc.categories.alignment.thinItems, false, 'sub-notes are never thin items');
  });

  test('a whole-list-indented Goal still counts correctly', () => {
    const three = validateBrief(draftWith({ goal: '  - One goal line\n  - Two goal line\n  - Three goal line' }));
    assert.equal(three.ok, true, JSON.stringify(three.errors));

    // Four top-level goals still fail, indented or not.
    const four = validateBrief(draftWith({ goal: '  - One goal line\n  - Two goal line\n  - Three goal line\n  - Four goal line' }));
    assert.equal(four.ok, false);
    assert.ok(four.errors.some((e) => e.includes('goal: 4 bullets, max 3')), four.errors.join('; '));
  });

  test('sub-notes under Goal, flows and Out of scope never count toward the caps', () => {
    const res = validateBrief(draftWith({
      goal: '- Track watering dates for my plants\n  - one line per plant',
      flows: '1. Tap the watered button\n   - resets the interval timer\n2. View the list of plants\n   - badges for overdue plants\n3. Add a plant\n   - name and interval in days',
      oos: '- User accounts and auth\n  - of every kind\n- Cloud storage\n  - of every kind',
    }));
    assert.equal(res.ok, true, JSON.stringify(res.errors));

    const sc = scoreBrief(draftWith({
      goal: '- Track watering dates for my plants',
      oos: '- User accounts and auth\n  - detail\n- Cloud storage\n  - detail\n- Native mobile apps\n- Push delivery',
    }));
    assert.equal(sc.categories.scope.outOfScopeBullets, 4, 'only top-level bullets are non-goals');
  });

  test('a deeper-indented numbered line under a Goal bullet is a sub-note too', () => {
    const res = validateBrief(draftWith({ goal: '- Track watering dates\n  1. shown as a total\n- See the next due date' }));
    assert.equal(res.ok, true, JSON.stringify(res.errors));
  });

  test('thin checks skip sub-notes: only top-level items are checked', () => {
    const res = validateBrief(draftWith({
      goal: '- Track watering dates for my plants\n  - x',
      flows: '1. Tap the watered button\n   - y',
      oos: '- User accounts and auth\n  - z',
    }));
    assert.equal(res.ok, true);
    assert.ok(!res.warnings.some((w) => w.startsWith('thin:')), JSON.stringify(res.warnings));
  });

  test('a sub-note under a TODO item does not make that item filled', () => {
    const md = repoRank('## Demo\n- TODO: Done when: <what you can see when the prototype works>\n  - I can see the sorted table\n\n');
    const res = validateBrief(md);
    assert.equal(res.judgment.demo, 'missing');
    assert.ok(!res.warnings.some((w) => w.startsWith('demo:')), JSON.stringify(res.warnings));
    // An unfilled section is never exported, sub-note included.
    assert.ok(!exportBrief(md, { format: 'prompt' }).includes('I can see the sorted table'));
    assert.deepEqual(JSON.parse(exportBrief(md, { format: 'json' })).demo, []);
  });

  test('a TODO sub-note under a real Goal item is not a placeholder error', () => {
    const res = validateBrief(draftWith({ goal: '- Track watering dates\n  - TODO: refine wording later' }));
    assert.equal(res.ok, true, JSON.stringify(res.errors));
  });
});

// ---------------------------------------------------------------------------
// template: none is a non-software brief: --format prompt and --format issues
// refuse it (one line, exit 1); the PRD omits Technical Architecture and keeps
// gapless numbering; JSON is unchanged.
// ---------------------------------------------------------------------------

const RICH_NONE = `---
schema: b2i-brief@1
template: none
distilled: Concept for a neighborhood book swap cafe with weekly events
---
# Book Swap Cafe

## Goal
- Define the membership and swap-token model for the cafe
- Outline the weekly event schedule

## Core flows
1. Visitor swaps a book for a token
2. Visitor browses shelves and takes a book home

## Out of scope
- Point-of-sale hardware and payment processing
- A custom mobile app

## Risks & assumptions
- ASSUMPTION: a paper stamp card suffices for tokens
- RISK: commercial lease terms in Berlin

## Notes
- Brief-only mode: no software to build

## Alternatives
- Book club: meets monthly. Differs by: no swapping, no cafe
- Public library: lends books. Differs by: no tokens, no events

## Demo
- Done when: the swap-token rules fit one page

## First test
- Test: ask 10 neighbors if they would swap books monthly. Kill if: fewer than 3 say yes
`;

describe('26. template: none export routing', () => {
  const REFUSAL = 'export: template none is a non-software brief; use --format prd or --format json';

  test('prompt and issues refuse a non-software brief with one line', () => {
    for (const format of ['prompt', 'issues']) {
      assert.throws(() => exportBrief(RICH_NONE, { format }), new RegExp(REFUSAL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      const res = runB2i(['export', join(FIXTURES_DIR, 'none-template.md'), '--format', format]);
      assert.equal(res.code, 1, `--format ${format} exits 1`);
      assert.equal(res.stderr.trim(), `Brainstorm2idea export — FAIL\n  ${REFUSAL}`);
    }
  });

  test('--json refusal reports the same error key as other export failures', () => {
    // --json before --format keeps the requested format and the JSON error path.
    const res = runB2i(['export', join(FIXTURES_DIR, 'none-template.md'), '--json', '--format', 'prompt']);
    assert.equal(res.code, 1);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.error, REFUSAL);
  });

  test('prd omits Technical Architecture and renumbers without a gap', () => {
    const out = exportBrief(RICH_NONE, { format: 'prd' });
    assert.ok(!out.includes('Technical Architecture'), 'a non-software brief has no architecture section');
    assert.match(out, /### 1\. Executive Summary & Problem/);
    assert.match(out, /### 2\. Goals & Success Metrics/);
    assert.match(out, /### 3\. Non-Goals \(Strictly Out of Scope\)/);
    assert.match(out, /### 4\. Functional Requirements & Flows/);
    assert.match(out, /### 5\. Assumptions & Risks/);
    assert.match(out, /### 6\. Implementation Notes/);
    assert.match(out, /### 7\. Alternatives \(Prior Art\)/);
    assert.match(out, /### 8\. Demo \(Definition of Done\)/);
    assert.match(out, /### 9\. First Test & Kill Criteria/);
    assert.doesNotMatch(out, /### 10\./, 'numbering has no gap');
    // A software brief keeps the architecture section at 5 (regression guard).
    const web = exportBrief(repoRank(DEMO_SECTIONS), { format: 'prd' });
    assert.match(web, /### 5\. Technical Architecture \(CLI\)/);
    assert.match(web, /### 6\. Assumptions & Risks/);
  });

  test('json is unchanged for a non-software brief', () => {
    const json = JSON.parse(exportBrief(RICH_NONE, { format: 'json' }));
    assert.equal(json.ok, true);
    assert.equal(json.template, 'none');
    assert.equal(json.goals.length, 2);
    assert.equal(json.flows.length, 2);
    assert.equal(json.outOfScope.length, 2);
    for (const key of ['ok', 'name', 'goals', 'flows', 'outOfScope', 'risks', 'notes', 'alternatives', 'invariants', 'trust', 'demo', 'firstTest', 'score']) {
      assert.ok(key in json, `existing key "${key}" is kept`);
    }
  });
});

// ---------------------------------------------------------------------------
// Rabbit-hole phrase table for the modern traps: offline sync, real-time
// collaboration, push notifications, maps/geo. Phrase-shaped and
// word-bounded, so the everyday words stay quiet.
// ---------------------------------------------------------------------------

describe('27. Rabbit-hole phrase table: modern traps', () => {
  const firing = (text) => [...new Set(RABBIT_HOLES.filter((rh) => rh.pattern.test(text)).map((rh) => rh.label))];

  const FIRES = [
    ['works offline-first with sync and conflict resolution', ['Offline sync']],
    ['notes that sync across devices', ['Offline sync']],
    ['two-way sync between phone and laptop', ['Offline sync']],
    ['the shared document state is a CRDT', ['Offline sync']],
    ['merging edits with operational transforms', ['Offline sync']],
    ['a multi-user live collaborative editor', ['Real-time collaboration']],
    ['real-time collaboration inside the team doc', ['Real-time collaboration']],
    ['collaborative editing in one shared file', ['Real-time collaboration']],
    ['live cursors for every participant', ['Real-time collaboration']],
    ['multiplayer editing in the browser', ['Real-time collaboration']],
    ['send push notifications when a task is due', ['Push notifications']],
    ['a web push subscription prompt', ['Push notifications']],
    ['APNs certificates expire yearly', ['Push notifications']],
    ['FCM tokens for each device', ['Push notifications']],
    ['geocoding the addresses into coordinates', ['Maps/geo']],
    ['geofencing the delivery zone', ['Maps/geo']],
    ['marker clustering at low zoom levels', ['Maps/geo']],
    ['clustered markers on a city map', ['Maps/geo']],
    ['serving map tiles from a CDN', ['Maps/geo']],
    ['turn-by-turn navigation for cyclists', ['Maps/geo']],
    ['a routing engine for bike paths', ['Maps/geo']],
  ];

  // Look-alikes built on the everyday words: bare "sync", "map",
  // "notification(s)", "collaborate", "realtime" and "offline".
  const QUIET = [
    'sync my calendar with the config file',
    'works offline as a CLI',
    'an offline reading mode for the docs',
    'map the data by category',
    'a heatmap of the results',
    'an email notification when the build breaks',
    'a Slack notification for each release',
    'the team likes to collaborate in the comments',
    'a realtime latency dashboard',
    'a real-time price chart',
    'pushes the button for the user',
    'route the requests to the right shard',
    'edit the document alone',
  ];

  for (const [phrase, labels] of FIRES) {
    test(`fires ${labels.join(' + ')}: "${phrase}"`, () => {
      assert.deepEqual(firing(phrase), labels);
    });
  }

  for (const phrase of QUIET) {
    test(`stays quiet: "${phrase}"`, () => {
      assert.deepEqual(firing(phrase), []);
    });
  }

  test('a Goal bullet with offline-first and conflict resolution costs 15 and carries the tip', () => {
    const sc = scoreBrief(draftWith({ goal: '- works offline-first with sync and conflict resolution' }));
    assert.equal(sc.ok, true);
    assert.deepEqual(sc.categories.rabbitHoles.detected.map((d) => d.label), ['Offline sync']);
    assert.equal(sc.breakdown.rabbitHoles, 25, '40 - 15');
    assert.ok(
      sc.tips.some((t) => t.startsWith('⚠️ Detected Offline sync: single device with last-write-wins; no sync in v0 (-15 pts)')),
      JSON.stringify(sc.tips)
    );
  });

  test('an Out of scope bullet naming offline sync credits it as mitigated', () => {
    const sc = scoreBrief(draftWith({
      goal: '- Keep notes on one device with last-write-wins',
      oos: '- Offline sync: no conflict resolution and no two-way sync in v0\n- Team features',
    }));
    assert.equal(sc.ok, true);
    assert.equal(sc.breakdown.rabbitHoles, 40, 'a cut rabbit hole costs nothing');
    assert.deepEqual(sc.categories.rabbitHoles.detected, []);
    assert.deepEqual(sc.categories.rabbitHoles.mitigated, ['Offline sync']);
    assert.ok(
      sc.tips.some((t) => t === '✓ Mitigated Offline sync: explicitly marked in Out of scope'),
      JSON.stringify(sc.tips)
    );
  });
});

// ---------------------------------------------------------------------------
// Grade words follow the letters: A (>=90) EXCELLENT, B (>=80) GOOD,
// C and D (>=60) MODERATE, F (<60) HIGH RISK. Only the word changed; the
// letter and the number are as before.
// ---------------------------------------------------------------------------

describe('28. Grade words agree with letters', () => {
  test('75/100 reads Grade C - MODERATE, not GOOD', () => {
    // one solid non-goal (15) + no rabbit holes (40) + no risks, lean notes (20)
    const brief = `---
schema: b2i-brief@1
template: cli
distilled: CLI that ranks my repos in one table
---
# Repo Rank

## Goal
- Rank my repos by weekly downloads in one table

## Core flows
1. Fetch downloads for each repo and print a sorted table

## Out of scope
- GitHub stars and other metrics
`;
    const sc = scoreBrief(brief);
    assert.equal(sc.score, 75, JSON.stringify(sc.breakdown));
    assert.equal(sc.letterGrade, 'C');
    assert.equal(sc.grade, 'MODERATE');

    const res = runB2i(['score', '-'], {}, brief);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /Doability 75\/100 \(Grade C - MODERATE\)/);
  });

  test('the word banding tracks the letters at every band', () => {
    const cases = [
      [repoRank(DEMO_SECTIONS), 100, 'A', 'EXCELLENT'],
      [repoRank(DEMO_SECTIONS).replace('- Publishing anything to npm\n', ''), 85, 'B', 'GOOD'],
      [`---
schema: b2i-brief@1
template: cli
distilled: CLI that ranks my repos in one table
---
# Repo Rank

## Goal
- Rank my repos by weekly downloads in one table

## Core flows
1. Fetch downloads for each repo and print a sorted table

## Out of scope
- GitHub stars and other metrics
`, 75, 'C', 'MODERATE'],
      [`---
schema: b2i-brief@1
template: web
distilled: Run tracker with a native app
---
# Run Tracker

## Goal
- Track my runs

## Core flows
1. Build the native iOS app

## Out of scope
- Web version

## Risks & assumptions
- RISK: battery drain on long runs

## Notes
- One
- Two
- Three
- Four
- Five
- Six
- Seven
`, 65, 'D', 'MODERATE'],
      [`---
schema: b2i-brief@1
template: web
distilled: Store with thin items and a payment rabbit hole
---
# Store

## Goal
- things

## Core flows
1. Charge customers through Stripe checkout

## Out of scope
- a
- b
`, 35, 'F', 'HIGH RISK'],
    ];
    for (const [brief, score, letter, word] of cases) {
      const sc = scoreBrief(brief);
      assert.equal(sc.score, score, `expected ${score}, got ${sc.score} (${JSON.stringify(sc.breakdown)})`);
      assert.equal(sc.letterGrade, letter);
      assert.equal(sc.grade, word);
    }
  });
});

describe('29. v0.6.0 release review fixes', () => {
  const LIB_BRIEF = `---
schema: b2i-brief@1
template: library
distilled: Parse key=value log lines into plain objects
---
# kvlog

## Goal
- Parse key=value log lines into plain objects

## Public API
1. parseLine(line) returns an object of keys and values
2. parseFile(path) returns an array of parsed lines

## Invariants
- Never throws on malformed input lines

## Out of scope
- Streaming parsers over sockets
- Schema validation of values

## Risks & assumptions
- ASSUMPTION: values contain no embedded newlines
- TRUST: parses untrusted log text only, never evaluates it

## Alternatives
- logfmt: parses logfmt lines. Differs by: zero deps and tolerant of junk
- A hand-rolled regex split: quick to write. Differs by: tested edge cases
`;

  beforeEach(() => {
    rmSync(TMP_DIR, { recursive: true, force: true });
    mkdirSync(TMP_DIR, { recursive: true });
  });
  afterEach(() => rmSync(TMP_DIR, { recursive: true, force: true }));

  test('the default i2p spec tracks a major version, never @latest', async () => {
    const { I2P_PACKAGE, resolveI2pInvocation } = await import('../skills/brainstorm2idea/scripts/brainstorm2idea.mjs');
    assert.match(I2P_PACKAGE, /^@ahmed-3m\/idea2prototype@\d+$/);
    const inv = resolveI2pInvocation(null);
    if (inv) assert.ok(inv.cmdArgs.includes(I2P_PACKAGE), 'the default invocation uses I2P_PACKAGE');
    const engine = readFileSync(resolve('skills/brainstorm2idea/scripts/brainstorm2idea.mjs'), 'utf8');
    assert.ok(!engine.includes('idea2prototype@latest'), 'no @latest left in the engine');
  });

  test('handoff skips the i2p lookup for a brief it will refuse, and for template: none', () => {
    const log = join(TMP_DIR, 'list.log');
    const env = { MOCK_I2P_LIST_LOG: log };

    const bad = join(TMP_DIR, 'bad.md');
    writeFileSync(bad, '---\nschema: b2i-brief@1\ntemplate: cli\n---\n# bad\n');
    const r1 = runB2i(['handoff', join(TMP_DIR, 'p1'), '--brief', bad, '--i2p', MOCK_I2P], env);
    assert.equal(r1.code, 1);
    assert.match(r1.all, /Handoff aborted/);

    const none = join(TMP_DIR, 'none.md');
    writeFileSync(none, LIB_BRIEF.replace('template: library', 'template: none'));
    const r2 = runB2i(['handoff', join(TMP_DIR, 'p2'), '--brief', none, '--i2p', MOCK_I2P, '--dry-run'], env);
    assert.equal(r2.code, 0, r2.all);
    assert.ok(!existsSync(log), 'no `i2p list` call for either brief');

    // a valid brief still introspects, and a template-only error still can
    const ok = join(TMP_DIR, 'ok.md');
    writeFileSync(ok, LIB_BRIEF);
    assert.equal(runB2i(['handoff', join(TMP_DIR, 'p3'), '--brief', ok, '--i2p', MOCK_I2P, '--dry-run'], env).code, 0);
    const newTpl = join(TMP_DIR, 'new-tpl.md');
    writeFileSync(newTpl, LIB_BRIEF.replace('template: library', 'template: mobile'));
    const r4 = runB2i(['handoff', join(TMP_DIR, 'p4'), '--brief', newTpl, '--i2p', MOCK_I2P, '--dry-run', '--json'],
      { ...env, MOCK_I2P_TEMPLATES: 'web,api,cli,worker,library,mobile' });
    assert.equal(r4.code, 0, r4.all);
    assert.match(r4.stdout, /template accepted via live i2p introspection/);
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 2, 'exactly the two lookups that can change the outcome');
  });

  test('the next-step line names AGENTS.md only when the scaffold wrote one', () => {
    const run = (sub, env) => {
      const brief = join(TMP_DIR, `${sub}.md`);
      copyFileSync(join(FIXTURES_DIR, 'valid-brief.md'), brief);
      const dir = join(TMP_DIR, sub);
      const res = runB2i(['handoff', dir, '--brief', brief, '--i2p', MOCK_I2P], env);
      assert.equal(res.code, 0, res.all);
      return { res, dir };
    };
    const withAgents = run('with-agents', {});
    assert.match(withAgents.res.stdout, /Read .*AGENTS\.md and start building Core Flow 1!/);

    const without = run('no-agents', { MOCK_I2P_NO_AGENTS: '1' });
    assert.ok(!existsSync(join(without.dir, 'AGENTS.md')));
    assert.match(without.res.stdout, /Read .*PROTOTYPE\.md and start building Core Flow 1!/);
    assert.doesNotMatch(without.res.stdout, /AGENTS\.md/);
  });

  test('raw dry-run reports the introspection reason without the old typo', () => {
    const brief = join(TMP_DIR, 'raw.md');
    writeFileSync(brief, LIB_BRIEF);
    const res = runB2i(['handoff', join(TMP_DIR, 'raw'), '--brief', brief, '--target', 'raw', '--dry-run', '--json']);
    assert.equal(res.code, 0, res.all);
    assert.equal(JSON.parse(res.stdout).introspection.reason, 'not-applied');
  });

  test('export prompt carries Alternatives; prd carries Invariants and TRUST lines', () => {
    const prompt = exportBrief(LIB_BRIEF, { format: 'prompt' });
    assert.match(prompt, /## Existing Alternatives/);
    assert.match(prompt, /- logfmt: parses logfmt lines\. Differs by: zero deps/);

    const prd = exportBrief(LIB_BRIEF, { format: 'prd' });
    assert.match(prd, /\*\*Invariants \(every flow must obey\)\*\*\n- Never throws on malformed input lines/);
    assert.match(prd, /\*\*Security Requirements \(Trust Boundaries\)\*\*\n- 🔒 parses untrusted log text only/);
    assert.match(prd, /- ⚠️ TRUST: parses untrusted log text only/, 'TRUST lines stay under risks too');
  });

  test('prd architecture is template-aware: no JSON/SQLite store for a library', () => {
    const lib = exportBrief(LIB_BRIEF, { format: 'prd' });
    assert.doesNotMatch(lib, /SQLite/);
    assert.match(lib, /\*\*Data & State\*\*: No persistence: pure functions/);

    const cli = exportBrief(LIB_BRIEF.replace('template: library', 'template: cli').replace('## Public API', '## Core flows'), { format: 'prd' });
    assert.match(cli, /single local file \(JSON\/SQLite\)/);
  });

  test('dump guesses web from "just web" phrasings, not from a bare "web"', () => {
    assert.equal(dumpResult('I want to track my plants. Just web for now.').meta.template, 'web');
    assert.equal(dumpResult('A web-only tracker for my plants.').meta.template, 'web');
    assert.equal(dumpResult('Put my reading list on the web.').meta.template, 'web');
    assert.equal(dumpResult('I want a spider web counter.').meta.template, 'none', 'bare "web" guesses nothing');
  });
});

describe('optional next step (idea2prototype is recommended, never required)', () => {
  test('projectSlug makes a directory-safe slug', () => {
    assert.equal(projectSlug('Plant Pulse!'), 'plant-pulse');
    assert.equal(projectSlug('Café Résumé'), 'cafe-resume');
    assert.equal(projectSlug('!!!'), 'prototype');
  });

  test('score recommends idea2prototype as optional, with the alternatives', () => {
    const res = runB2i(['score', resolve(FIXTURES_DIR, 'valid-brief.md')]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /next \(optional\): b2i handoff \.\/[a-z0-9-]+ --brief /);
    assert.ok(res.stdout.includes(I2P_URL), 'links idea2prototype');
    assert.match(res.stdout, /--target raw/);
    assert.match(res.stdout, /keep the brief as is/);
  });

  test('template none recommends export, not handoff', () => {
    const lines = describeNextStep(readFileSync(resolve(FIXTURES_DIR, 'none-template.md'), 'utf8'), 'x.md');
    assert.equal(lines.length, 1);
    assert.match(lines[0], /b2i export x\.md --format prd/);
    assert.doesNotMatch(lines[0], /handoff/);
  });

  test('score --json output is unchanged (no next-step text)', () => {
    const res = runB2i(['score', resolve(FIXTURES_DIR, 'valid-brief.md'), '--json']);
    const json = JSON.parse(res.stdout);
    assert.equal(json.ok, true);
    assert.ok(!res.stdout.includes('next (optional)'));
  });

  test('host guides and SKILL.md present idea2prototype as optional and ask for efficiency recommendations', () => {
    for (const f of ['skills/brainstorm2idea/SKILL.md', 'hosts/CLAUDE.md', 'hosts/AGENTS.md', 'commands/b2i.md']) {
      const text = readFileSync(resolve(f), 'utf8');
      assert.ok(text.includes(I2P_URL), `${f} links idea2prototype`);
      assert.match(text, /never require/i, `${f} says the handoff is optional`);
      assert.match(text, /efficiency recommendations/i, `${f} asks for efficiency recommendations`);
    }
  });
});

describe('next-step hints are copy-pasteable', () => {
  test('shellArg leaves safe paths bare and quotes the rest', () => {
    assert.equal(shellArg('ideas/a.md'), 'ideas/a.md');
    assert.equal(shellArg('ideas/my idea.md'), '"ideas/my idea.md"');
    assert.equal(shellArg('a"b$c.md'), '"a\\"b\\$c.md"');
    assert.equal(shellArg('ideas/my\\idea.md'), '"ideas/my\\idea.md"', 'a backslash is never left bare');
  });

  test('sh reads every shellArg output back as the original single argument', (t) => {
    const probe = spawnSync('sh', ['-c', 'printf ok'], { encoding: 'utf8' });
    if (probe.error || probe.stdout !== 'ok') return t.skip('no POSIX sh on this machine');
    const paths = [
      'ideas/a.md', 'ideas/my idea.md', 'ideas/my\\idea.md', 'C:\\x y\\b.md', 'ends\\', 'two\\\\slashes',
      'a"b$c.md', 'tick`x.md', 'back\\"quote', 'back\\$dollar', "it's.md", 'semi;colon&amp.md',
    ];
    for (const p of paths) {
      // The script goes in on stdin: a -c argument would first pass through
      // Windows argv quoting, which rewrites backslash runs before sh sees them.
      const res = spawnSync('sh', [], { encoding: 'utf8', input: `set -- ${shellArg(p)}; printf '%s\\n' "$#" "$1"\n` });
      assert.equal(res.stdout, `1\n${p}\n`, `${JSON.stringify(p)} → ${shellArg(p)}`);
    }
  });

  test('a brief path with spaces stays one argument in the score and init hints', () => {
    const brief = readFileSync(resolve(FIXTURES_DIR, 'valid-brief.md'), 'utf8');
    assert.match(describeNextStep(brief, 'ideas/my idea.md')[0], /--brief "ideas\/my idea\.md"/);
    const none = readFileSync(resolve(FIXTURES_DIR, 'none-template.md'), 'utf8');
    assert.match(describeNextStep(none, 'my idea.md')[0], /b2i export "my idea\.md" --format prd/);
  });

  test('score - never points the hint at ./brief.md', () => {
    const res = runB2i(['score', '-'], {}, readFileSync(resolve(FIXTURES_DIR, 'valid-brief.md'), 'utf8'));
    assert.equal(res.code, 0);
    assert.match(res.stdout, /save this brief to ideas\/recipe-box\.md, then b2i handoff \.\/recipe-box --brief ideas\/recipe-box\.md/);
    const none = runB2i(['score', '-'], {}, readFileSync(resolve(FIXTURES_DIR, 'none-template.md'), 'utf8'));
    assert.match(none.stdout, /save this brief to ideas\/[a-z0-9-]+\.md, then b2i export ideas\/[a-z0-9-]+\.md --format prd/);
  });
});

describe('PR #14 review fixes', () => {
  const VALID = readFileSync(resolve(FIXTURES_DIR, 'valid-brief.md'), 'utf8').replace(/\r\n/g, '\n');
  const sandbox = () => mkdtempSync(join(tmpdir(), 'b2i-review-'));

  test('an empty "- " row does not demote the real items to sub-notes', () => {
    assert.deepEqual(extractTopLevelListItems('- \n\n  - Save tagged recipes\n  - Search them'), ['Save tagged recipes', 'Search them']);
    const brief = VALID.replace('## Goal\n- Save recipes with tags\n- Search and filter recipes offline', '## Goal\n- \n\n  - Save recipes with tags');
    assert.equal(validateBrief(brief).ok, true, validateBrief(brief).errors.join('; '));
  });

  test('fenced example lines are never list items', () => {
    const text = '  - Save recipes with tags\n\n```md\n- example\n```\n';
    assert.deepEqual(extractTopLevelListItems(text), ['Save recipes with tags']);
  });

  test('a very long list does not overflow the stack', () => {
    const text = Array.from({ length: 200000 }, (_, i) => `- cut ${i}`).join('\n');
    assert.equal(extractTopLevelListItems(text).length, 200000);
  });

  test('content that starts with the word "Todo" is not a placeholder', () => {
    const brief = VALID
      .replace(/^distilled: .*$/m, 'distilled: Todo list for a team')
      .replace('- Save recipes with tags', '- Todo items sync locally between tabs');
    const res = validateBrief(brief);
    assert.equal(res.ok, true, res.errors.join('; '));
    const scaffold = VALID.replace('- Save recipes with tags', '- TODO: Define the primary user problem');
    assert.equal(validateBrief(scaffold).ok, false, 'a TODO: scaffold item still fails check');
  });

  test('a rabbit hole only in a Goal sub-note costs nothing; at top level it still does', () => {
    const base = scoreBrief(VALID).score;
    const subNote = VALID.replace('- Save recipes with tags', '- Save recipes with tags\n  - Consider push notifications later');
    assert.equal(scoreBrief(subNote).score, base);
    const topLevel = VALID.replace('- Save recipes with tags', '- Send push notifications for new recipes');
    assert.ok(scoreBrief(topLevel).score < base, 'top-level push notifications still deduct');
  });

  test('dump keeps a wrapped continuation word in ## Source and joins wrapped list items', () => {
    const res = runB2i(['dump', '-'], {}, 'I want a tool that exports formats such as\nlike JSON exports and CSV.\n\n- I want a page that\n  lists my books.\n');
    assert.equal(res.code, 0, res.all);
    assert.match(res.stdout, /^> like JSON exports and CSV\.$/m, 'the wrapped "like" survives in ## Source');
    assert.match(res.stdout, /^- I want a page that lists my books\.$/m, 'the wrapped list item is one Goal');

    // ## Source quotes the original lines verbatim, even after a colon and
    // even where a line opens with real filler.
    const colon = runB2i(['dump', '-'], {}, 'Exports:\nlike CSV for reviews\n\num so I want a tool.\n');
    assert.equal(colon.code, 0, colon.all);
    assert.match(colon.stdout, /^> Exports:\n> like CSV for reviews$/m, 'the "like" after a colon survives in ## Source');
    assert.match(colon.stdout, /^> um so I want a tool\.$/m, 'filler stays in the quoted original');
  });

  test('export attaches sub-notes to their parent instead of splitting them out', () => {
    const json = JSON.parse(exportBrief(readFileSync(resolve(FIXTURES_DIR, 'pass-nested-subbullets.md'), 'utf8'), { format: 'json' }));
    assert.equal(json.goals.length, 3);
    assert.match(json.goals[0], /\(note: the header shows a running total\)$/);
  });

  test('a file where the output folder should be is reported as such, not as "pass --force"', () => {
    const dir = sandbox();
    writeFileSync(join(dir, 'ideas'), 'not a folder\n');
    const res = runB2i(['init', 'Demo', '--output', 'ideas/demo.md'], {}, null, dir);
    assert.equal(res.code, 1);
    assert.match(res.all, /a file with that name is in the way/);
    assert.doesNotMatch(res.all, /--force/);
    rmSync(dir, { recursive: true, force: true });
  });

  test('list skips entries that are not regular files and keeps backslashes in POSIX names', { skip: process.platform === 'win32' && 'POSIX-only file names and FIFOs' }, () => {
    const dir = sandbox();
    mkdirSync(join(dir, 'ideas'));
    writeFileSync(join(dir, 'ideas', 'team\\notes.md'), VALID);
    const fifo = spawnSync('mkfifo', [join(dir, 'ideas', 'pipe.md')]);
    const res = runB2i(['list', '--json'], {}, null, dir);
    assert.equal(res.code, 0, res.all);
    const briefs = JSON.parse(res.stdout).briefs;
    assert.deepEqual(briefs.map((b) => b.path), ['ideas/team\\notes.md'], fifo.error ? 'mkfifo missing' : 'FIFO skipped');
    rmSync(dir, { recursive: true, force: true });
  });

  test('handoff keeps the source when it changes mid-handoff, and copies the validated bytes', () => {
    const dir = sandbox();
    writeFileSync(join(dir, 'brief.md'), VALID);
    // The scaffold step rewrites the source brief while handoff is running.
    writeFileSync(join(dir, 'shim.mjs'), `import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
const d = resolve(process.cwd(), process.argv[2]);
mkdirSync(d, { recursive: true });
writeFileSync(join(d, 'PROTOTYPE.md'), '# Prototype spec\\n\\n## Goal\\n-\\n\\n## Core flows\\n1.\\n\\n## Out of scope\\n-\\n');
appendFileSync(resolve(process.cwd(), 'brief.md'), '\\n- edited during handoff\\n');
`);
    const res = runB2i(['handoff', 'proj', '--json'], { B2I_HANDOFF_CMD: 'node shim.mjs' }, null, dir);
    assert.equal(res.code, 0, res.all);
    const out = JSON.parse(res.stdout);
    assert.equal(out.briefOutcome, 'source-changed');
    assert.equal(readFileSync(join(dir, 'proj', 'brief.md'), 'utf8'), VALID, 'the project gets the brief as validated');
    assert.match(readFileSync(join(dir, 'brief.md'), 'utf8'), /edited during handoff/, 'the edited source is kept');
    assert.deepEqual(readdirSync(join(dir, 'proj')).filter((n) => n.endsWith('.tmp')), [], 'no staging file is left');
    rmSync(dir, { recursive: true, force: true });
  });

  test('handoff says "copied" when the source cannot be removed', { skip: (process.platform === 'win32' || process.getuid?.() === 0) && 'needs POSIX permissions as non-root' }, () => {
    const dir = sandbox();
    const inbox = join(dir, 'locked');
    mkdirSync(inbox);
    writeFileSync(join(inbox, 'b.md'), VALID);
    chmodSync(inbox, 0o555);
    try {
      const res = runB2i(['handoff', 'proj', '--target', 'raw', '--brief', 'locked/b.md'], {}, null, dir);
      assert.equal(res.code, 0, res.all);
      assert.match(res.stdout, /copied; could not remove the source/);
      assert.ok(existsSync(join(inbox, 'b.md')));
    } finally {
      chmodSync(inbox, 0o755);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
