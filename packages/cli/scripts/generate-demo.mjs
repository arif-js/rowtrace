// Generates examples/support-tickets: synthetic tickets, pipeline.yaml and a pre-run call log.
//
// Everything is synthetic. Names, emails (example.com/org/net) and phone numbers (555-01xx) are
// made up. The bundled call log was produced by a deterministic keyword classifier standing in
// for the model, so the demo can be explored without an API key. Its responses are marked in
// the pipeline description; run the step with your own key to get real model output.
//
// Usage: pnpm build && node packages/cli/scripts/generate-demo.mjs
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  approveStep,
  computeSignature,
  governingSnapshot,
  parsePipeline,
  runPipeline,
  createDefaultRegistry,
  FileProjectStore,
} from '@rowtrace/core';
import { NodeEngine, NodeFileAdapter, hashFile } from '../dist/index.js';

const dir = fileURLToPath(new URL('../../../examples/support-tickets/', import.meta.url));

// ---------- deterministic random ----------
let seed = 20261204;
const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = (a) => a[Math.floor(rand() * a.length)];

const FIRST = [
  'Ana',
  'Ben',
  'Chloe',
  'Dev',
  'Elif',
  'Femi',
  'Greta',
  'Hiro',
  'Ines',
  'Jon',
  'Kemal',
  'Lena',
  'Mateo',
  'Nia',
  'Omar',
  'Priya',
  'Quinn',
  'Rosa',
  'Sven',
  'Tara',
  'Uma',
  'Viktor',
  'Wen',
  'Yusuf',
  'Zoe',
];
const LAST = [
  'Adler',
  'Brooks',
  'Costa',
  'Diaz',
  'Eriksen',
  'Fischer',
  'Garcia',
  'Haddad',
  'Ito',
  'Jensen',
  'Kowalski',
  'Larsen',
  'Moreau',
  'Novak',
  'Okafor',
  'Petrov',
  'Rossi',
  'Silva',
  'Tanaka',
  'Weber',
];
const DOMAINS = ['example.com', 'example.org', 'example.net'];

const TOPICS = {
  billing: {
    subjects: [
      'Charged twice',
      'Refund request',
      'Invoice is wrong',
      'Unexpected charge',
      'Cancel my subscription',
      'Promo code not applied',
    ],
    bodies: [
      'I was charged twice for order #{order} this month. Please refund the duplicate payment.',
      'My invoice for order #{order} shows the wrong amount. I expected the discounted price.',
      'There is a charge on my statement I do not recognise. Can you explain what it is for?',
      'I cancelled my subscription last week but I was billed again today.',
      'The promo code from your newsletter was not applied at checkout for order #{order}.',
    ],
  },
  bug: {
    subjects: [
      'App crashes on launch',
      'Cannot upload photos',
      'Checkout button does nothing',
      'Search returns nothing',
      'Dark mode broken',
    ],
    bodies: [
      'The app crashes every time I open it since the last update. I already tried reinstalling.',
      'Uploading a photo fails with an error at 90 percent. This happens on wifi and mobile data.',
      'When I press the checkout button nothing happens. The page just sits there.',
      'Search returns no results even for products I can see on the home page.',
      'In dark mode the text on the settings page is black on black and unreadable.',
    ],
  },
  shipping: {
    subjects: [
      'Where is my parcel',
      'Package arrived damaged',
      'Wrong item delivered',
      'Delivery address change',
      'Tracking not updating',
    ],
    bodies: [
      'My parcel for order #{order} has not arrived after two weeks. Tracking has not moved.',
      'The package arrived with the box crushed and the item inside is broken.',
      'I received a blue kettle but I ordered the red one (order #{order}).',
      'I need to change the delivery address for order #{order} before it ships.',
      'Tracking for order #{order} has said label created for six days now.',
    ],
  },
  account: {
    subjects: [
      'Cannot log in',
      'Password reset email missing',
      'Delete my account',
      'Two factor code not arriving',
      'Change email address',
    ],
    bodies: [
      'I cannot log into my account. It says my password is wrong but I just reset it.',
      'The password reset email never arrives, I checked spam as well.',
      'Please delete my account and all data associated with it.',
      'The two factor code SMS never arrives so I am locked out.',
      'I want to change the email address on my account to a new one.',
    ],
  },
  other: {
    subjects: [
      'Question about warranty',
      'Feedback',
      'Do you ship abroad',
      'Store opening hours',
      'Partnership inquiry',
    ],
    bodies: [
      'How long is the warranty on the coffee grinder and what does it cover?',
      'Just wanted to say the new design looks great, thanks to the team.',
      'Do you ship to Iceland and how long would delivery take?',
      'What are the opening hours of your city centre store on holidays?',
      'We run a small cafe and would like to discuss stocking your products.',
    ],
  },
};
const URGENT = ['This is urgent.', 'Please help asap.', 'I need this fixed immediately.', ''];

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function tickets(n) {
  const rows = [];
  for (let i = 1; i <= n; i++) {
    const cat = pick(Object.keys(TOPICS));
    const t = TOPICS[cat];
    const first = pick(FIRST);
    const last = pick(LAST);
    const email = `${first}.${last}${Math.floor(rand() * 90 + 10)}@${pick(DOMAINS)}`.toLowerCase();
    const phone = `+1 ${pick(['202', '415', '312', '617'])} 555 01${String(Math.floor(rand() * 100)).padStart(2, '0')}`;
    let body = pick(t.bodies).replace('{order}', String(10000 + Math.floor(rand() * 89999)));
    const r = rand();
    if (r < 0.2) body += ` You can reach me at ${email}.`;
    else if (r < 0.32) body += ` Call me on ${phone}.`;
    else if (r < 0.36) body += ` The card I used was 4111 1111 1111 1111.`;
    if (rand() < 0.25) body += ` ${pick(URGENT)}`;
    if (rand() < 0.03) body = rand() < 0.5 ? '' : 'help';
    const day = 1 + Math.floor(rand() * 300);
    const created = new Date(
      Date.UTC(2026, 0, day, Math.floor(rand() * 24), Math.floor(rand() * 60)),
    )
      .toISOString()
      .replace('.000Z', 'Z');
    rows.push({
      id: i,
      customer: `${first} ${last}`,
      customer_email: email,
      subject: pick(t.subjects),
      body: body.trim(),
      created_at: created,
    });
  }
  return rows;
}

// ---------- stand-in classifier for the bundled call log ----------
const RULES = [
  ['billing', /charg|refund|invoice|billed|promo|subscription|payment|card/i],
  ['shipping', /parcel|package|deliver|tracking|ship|address|kettle/i],
  ['account', /log ?in|password|account|two factor|email address/i],
  ['bug', /crash|upload|button|search|dark mode|error|broken/i],
];
function standIn(prompt) {
  const subject = /Subject: (.*)/.exec(prompt)?.[1] ?? '';
  const body = /Body: ([\s\S]*)/.exec(prompt)?.[1] ?? '';
  const text = `${subject} ${body}`;
  const category = RULES.find(([, re]) => re.test(text))?.[0] ?? 'other';
  let urgency = { billing: 3, bug: 3, shipping: 3, account: 4, other: 1 }[category];
  if (/urgent|asap|immediately|locked out/i.test(text)) urgency = 5;
  else if (/damaged|broken|twice|two weeks/i.test(text)) urgency = Math.max(urgency, 4);
  return { category, urgency };
}

const PIPELINE = `# Demo project for rowtrace: triage synthetic support tickets.
# All data is synthetic. The bundled call log (.rowtrace/) was generated by a deterministic
# keyword classifier standing in for the model, so the demo runs without an API key.
# Change the prompt and preview it with your own key to see real model output.
version: 1
name: support-ticket-triage
description: >-
  Demo. Classifies synthetic support tickets by category and urgency, masks emails and phone
  numbers before anything is sent, and summarises urgency per category. The pre-run call log
  comes from a stand-in classifier, not a real model.
datasets:
  tickets_raw:
    source: file
    path: data/tickets.csv
    format: csv
steps:
  - id: clean
    type: sql
    description: Drop empty or very short tickets
    inputs: [tickets_raw]
    output: tickets_clean
    sql: |
      SELECT id, subject, body, created_at
      FROM tickets_raw
      WHERE body IS NOT NULL AND length(body) > 10
  - id: classify
    type: llm
    description: Category and urgency for every ticket
    inputs: [tickets_clean]
    output: tickets_tagged
    row_key: id
    provider: anthropic
    model: claude-haiku-4-5
    params: { temperature: 0, max_tokens: 200 }
    prompt: |
      Classify this support ticket.
      Subject: {{subject}}
      Body: {{body}}
    output_schema:
      type: object
      properties:
        category: { type: string, enum: [billing, bug, shipping, account, other] }
        urgency: { type: integer, minimum: 1, maximum: 5 }
      required: [category, urgency]
    batch_size: 10
  - id: summary
    type: transform
    description: Ticket count and average urgency per category
    inputs: [tickets_tagged]
    output: category_summary
    ops:
      - filter: "classify_status = 'ok'"
      - group_by: [category]
        aggregate:
          tickets: { count: '*' }
          avg_urgency: { avg: urgency }
      - sort: [-tickets]
  - id: export_tagged
    type: export
    inputs: [tickets_tagged]
    format: csv
    path: tickets_tagged.csv
policies:
  pii:
    mode: mask
    detect: [email, phone, credit_card]
  budget_usd_per_run: 5
  models_allowed: [claude-haiku-4-5, claude-haiku-5-5, claude-sonnet-4-6]
  max_rows_per_llm_step: 100000
settings:
  preview_sample_size: 25
`;

// ---------- write the project ----------
rmSync(dir, { recursive: true, force: true });
mkdirSync(join(dir, 'data'), { recursive: true });
const rows = tickets(500);
const cols = Object.keys(rows[0]);
writeFileSync(
  join(dir, 'data/tickets.csv'),
  [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') + '\n',
);

const registry = createDefaultRegistry();
let pipeline = parsePipeline(PIPELINE, registry);
pipeline = approveStep(
  pipeline,
  'classify',
  {
    by: 'Demo Reviewer',
    note: 'Checked 25 preview rows (demo approval)',
    at: '2026-12-01T09:00:00Z',
  },
  registry,
);
const approval = pipeline.steps.find((s) => s.id === 'classify').approval;
const yaml = PIPELINE.replace(
  '    batch_size: 10\n',
  `    batch_size: 10\n    approval:\n      status: approved\n      by: ${approval.by}\n      at: "${approval.at}"\n      note: ${approval.note}\n      signature: "${approval.signature}"\n`,
);
writeFileSync(join(dir, 'pipeline.yaml'), yaml);
pipeline = parsePipeline(yaml, registry);

const store = new FileProjectStore(new NodeFileAdapter(dir), '.rowtrace');
const step = pipeline.steps.find((s) => s.id === 'classify');
await store.saveApprovalSnapshot(
  computeSignature(step, registry),
  governingSnapshot(step, registry),
);

const fetch = async (_url, init) => {
  const body = JSON.parse(init.body);
  const prompt = body.messages[0].content;
  const out = standIn(prompt);
  const input = Math.ceil(prompt.length / 4) + 40;
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () =>
      JSON.stringify({
        content: [{ type: 'text', text: JSON.stringify(out) }],
        stop_reason: 'end_turn',
        usage: { input_tokens: input, output_tokens: 12 },
      }),
  };
};

const engine = new NodeEngine();
const outcome = await runPipeline({
  pipeline,
  registry,
  engine,
  store,
  resolveFile: async (p) => ({ kind: 'path', path: join(dir, p) }),
  hashFile: (p) => hashFile(join(dir, p)),
  writeArtifact: async (name) => name, // exports are not part of the example
  getApiKey: () => 'stand-in',
  fetch,
});
await engine.close();
rmSync(join(dir, '.rowtrace/state.json'), { force: true });
console.log(
  `demo: ${rows.length} tickets, run ${outcome.run.run_id} ${outcome.run.status}`,
  JSON.parse(outcome.run.totals_json),
);
