// Regenerates the bundled demo project: data/tickets.csv, the approved pipeline.yaml and the
// pre-run .rowtrace/ state (call log, row cache, run history, approval snapshots and parquet
// table snapshots). Everything is produced by running the real engine against a mock provider,
// so the demo opens in the browser with a finished run and needs no API key.
//
// Usage (from the repo root):
//   pnpm --filter @rowtrace/core build && pnpm --filter rowtrace build
//   node examples/support-tickets/generate.mjs
//
// This file is excluded from the demo bundle (see packages/web/demo-plugin.ts).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  approveStep,
  computeSignature,
  createDefaultRegistry,
  FileProjectStore,
  governingSnapshot,
  parsePipeline,
  runPipeline,
  serializePipeline,
} from '../../packages/core/dist/index.js';
import { NodeEngine } from '../../packages/cli/dist/engine.js';
import { hashFile, NodeFileAdapter } from '../../packages/cli/dist/node-fs.js';

const dir = fileURLToPath(new URL('.', import.meta.url));
const ROWS = 500;
const FIXED_APPROVAL_AT = '2026-12-01T09:00:00Z';

// ---------------------------------------------------------------------------
// deterministic synthetic tickets

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = [
  'Ada',
  'Grace',
  'Alan',
  'Linus',
  'Margaret',
  'Ken',
  'Barbara',
  'Tim',
  'Radia',
  'Vint',
  'Katherine',
  'Donald',
];
const LAST = [
  'Lovelace',
  'Hopper',
  'Turing',
  'Torvalds',
  'Hamilton',
  'Thompson',
  'Liskov',
  'Berners-Lee',
  'Perlman',
  'Cerf',
  'Johnson',
  'Knuth',
];
const DOMAINS = ['example.com', 'mail.test', 'inbox.example', 'corp.example'];
const CHANNELS = ['email', 'chat', 'phone', 'web'];

const TEMPLATES = {
  billing: [
    'I was charged twice for my order and need a refund',
    'My invoice shows the wrong amount, please correct the billing',
    'The subscription payment failed but I was still charged a fee',
    'We were billed for a plan we cancelled last month',
  ],
  bug: [
    'The app crashes every time I open the settings screen',
    'Getting an error 500 when I try to save my profile',
    'The dashboard is blank after the latest update, this is a real bug',
    'Uploads fail silently and the file never appears',
  ],
  shipping: [
    'My parcel has not arrived after two weeks',
    'The tracking number for my delivery does not work',
    'Order shipped to the wrong address, please help',
    'The package arrived damaged and the box was open',
  ],
  account: [
    'I cannot log into my account after resetting the password',
    'My account was locked and I need access restored',
    'Two-factor authentication codes are not being accepted',
    'Please help me update the email on my login',
  ],
  other: [
    'How do I export all of my data as a spreadsheet?',
    'Is there a way to invite more teammates to the workspace?',
    'I would like to know if you offer a nonprofit discount',
    'Where can I find documentation for the public API?',
  ],
};
const CATS = Object.keys(TEMPLATES);

function pick(rand, list) {
  return list[Math.floor(rand() * list.length)];
}

function csvCell(value) {
  const s = String(value ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function makeTickets() {
  const rand = mulberry32(20261201);
  const rows = [['id', 'created_at', 'channel', 'subject', 'body', 'email', 'phone']];
  for (let i = 1; i <= ROWS; i++) {
    const cat = pick(rand, CATS);
    const subject = pick(rand, TEMPLATES[cat]);
    const name = `${pick(rand, FIRST)} ${pick(rand, LAST)}`;
    const email = `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@${pick(rand, DOMAINS)}`;
    const phone = `+1 (${200 + Math.floor(rand() * 700)}) ${100 + Math.floor(rand() * 899)}-${1000 + Math.floor(rand() * 8999)}`;
    const createdAt = new Date(Date.UTC(2026, 10, 1, 8) + i * 37 * 60 * 1000)
      .toISOString()
      .replace('.000Z', 'Z');
    // Some bodies repeat contact details so PII masking has something to do.
    const body =
      rand() < 0.35
        ? `${subject}. You can reach me at ${email} or ${phone}.`
        : `${subject}. This is about my ${cat === 'billing' ? 'last invoice' : 'account'} and it is still not resolved.`;
    rows.push([i, createdAt, pick(rand, CHANNELS), subject, body, email, phone]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// the pipeline (written, then approved and serialized so the signature is correct)

const PIPELINE = `version: 1
name: support-ticket-triage
description: Triage incoming support tickets. Clean, classify with an LLM, then summarise by category.
datasets:
  tickets_raw:
    source: file
    path: data/tickets.csv
    format: csv
    description: Synthetic support tickets with contact details.
steps:
  - id: clean
    type: sql
    description: Drop empty bodies and keep the columns the prompt needs.
    inputs: [tickets_raw]
    output: tickets_clean
    sql: |
      SELECT id, created_at, channel, subject, body, email
      FROM tickets_raw
      WHERE body IS NOT NULL AND length(body) > 10
  - id: classify
    type: llm
    description: Classify each ticket and score its urgency.
    inputs: [tickets_clean]
    output: tickets_tagged
    row_key: id
    provider: anthropic
    model: claude-haiku-4-5
    params: { temperature: 0, max_tokens: 200 }
    system: You are a support triage assistant. Return only the requested JSON.
    prompt: |
      Categorise this support ticket and rate its urgency from 1 (low) to 5 (urgent).
      Subject: {{subject}}
      Body: {{body}}
      Customer: {{email}}
    output_schema:
      type: object
      properties:
        category: { type: string, enum: [billing, bug, shipping, account, other] }
        urgency: { type: integer, minimum: 1, maximum: 5 }
      required: [category, urgency]
    batch_size: 10
  - id: summary
    type: transform
    description: Ticket count and average urgency per category.
    inputs: [tickets_tagged]
    output: category_summary
    ops:
      - group_by: [category]
        aggregate:
          tickets: { count: "*" }
          avg_urgency: { avg: urgency }
policies:
  models_allowed: [claude-haiku-4-5]
  pii: { mode: mask, detect: [email, phone] }
  budget_usd_per_run: 2
  max_rows_per_llm_step: 1000
settings:
  preview_sample_size: 25
`;

// ---------------------------------------------------------------------------
// mock provider: deterministic, Anthropic-shaped responses

function mockReply(body) {
  const text = String(body.messages?.[0]?.content ?? '').toLowerCase();
  const category = /refund|invoice|billing|charged|price/.test(text)
    ? 'billing'
    : /crash|error|bug|blank|fail/.test(text)
      ? 'bug'
      : /parcel|delivery|ship|tracking|package/.test(text)
        ? 'shipping'
        : /log in|login|password|account|authentication/.test(text)
          ? 'account'
          : 'other';
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const urgency = 1 + (h % 5);
  return {
    id: 'msg_demo',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text: JSON.stringify({ category, urgency }) }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 120, output_tokens: 12 },
  };
}

const mockFetch = async (_url, init) => {
  const body = JSON.parse(init?.body ?? '{}');
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () => JSON.stringify(mockReply(body)),
  };
};

// ---------------------------------------------------------------------------

async function main() {
  rmSync(join(dir, '.rowtrace'), { recursive: true, force: true });
  rmSync(join(dir, 'tables'), { recursive: true, force: true });
  rmSync(join(dir, 'exports'), { recursive: true, force: true });
  mkdirSync(join(dir, 'data'), { recursive: true });

  writeFileSync(join(dir, 'data/tickets.csv'), makeTickets());

  const registry = createDefaultRegistry();
  const parsed = parsePipeline(PIPELINE, registry);
  const approved = approveStep(
    parsed,
    'classify',
    {
      by: 'rowtrace demo',
      note: 'Bundled demo prompt: reviewed on 500 synthetic tickets.',
      at: FIXED_APPROVAL_AT,
    },
    registry,
  );
  writeFileSync(join(dir, 'pipeline.yaml'), serializePipeline(approved));

  const engine = new NodeEngine(':memory:');
  const store = new FileProjectStore(new NodeFileAdapter(dir), '.rowtrace');
  const step = approved.steps.find((s) => s.id === 'classify');
  const signature = computeSignature(step, registry);
  await store.saveApprovalSnapshot(signature, governingSnapshot(step, registry));

  const outcome = await runPipeline({
    pipeline: approved,
    registry,
    engine,
    store,
    resolveFile: async (p) => ({ kind: 'path', path: join(dir, p) }),
    hashFile: (p) => hashFile(join(dir, p)),
    writeArtifact: async () => {
      throw new Error('the demo has no export steps');
    },
    getApiKey: () => 'demo-generator',
    fetch: mockFetch,
  });
  if (outcome.run.status !== 'ok') {
    throw new Error(
      `demo generation failed (${outcome.run.status}): ${outcome.blockedReasons.join('; ') || outcome.steps.find((s) => s.error)?.error}`,
    );
  }

  // Snapshot every output table as parquet so the browser opens instantly; if parquet is
  // unavailable it re-runs from data + cache instead (no API key needed).
  mkdirSync(join(dir, 'tables'), { recursive: true });
  for (const { id } of outcome.steps) {
    const node = outcome.plan.graph.nodes.get(id);
    if (!node?.output) continue;
    const bytes = await engine.exportTable(node.output, 'parquet');
    writeFileSync(join(dir, 'tables', `${node.output}.parquet`), bytes);
  }

  // The demo's .rowtrace/ is committed on purpose (it is what makes the demo open with no API
  // key). Keep only the machine specific, regenerable pieces out of git.
  writeFileSync(join(dir, '.rowtrace', '.gitignore'), 'tables.duckdb\nreports/\n');

  await engine.close();
  const totals = JSON.parse(outcome.run.totals_json);
  console.log(
    `demo written: ${ROWS} tickets, ${totals.llm_calls} LLM calls, ${totals.cache_hits} cache hits, cost $${totals.cost_usd}`,
  );
}

await main();
