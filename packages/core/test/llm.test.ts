import { describe, expect, it } from 'vitest';
import {
  anthropicProvider,
  extractJson,
  openaiCompatibleProvider,
  priceFor,
  ProviderHttpError,
  validateJsonSchema,
  withRetry,
  type RtFetch,
} from '../src/index.js';

function capture(reply: unknown, status = 200) {
  const seen: { url: string; body: any; headers: Record<string, string> }[] = [];
  const fetch: RtFetch = async (url, init) => {
    seen.push({ url, body: JSON.parse(init!.body!), headers: init!.headers! });
    return {
      ok: status < 400,
      status,
      headers: { get: () => null },
      text: async () => JSON.stringify(reply),
    };
  };
  return { fetch, seen };
}

const req = { model: 'claude-haiku-4-5', prompt: 'hi', params: { temperature: 0, max_tokens: 10 } };
const msg = (text: string, extra = {}) => ({
  content: [{ type: 'text', text }],
  usage: { input_tokens: 3, output_tokens: 2 },
  stop_reason: 'end_turn',
  ...extra,
});

describe('json schema', () => {
  const schema = {
    type: 'object',
    properties: {
      category: { type: 'string', enum: ['a', 'b'] },
      n: { type: 'integer', minimum: 1, maximum: 5 },
    },
    required: ['category', 'n'],
  };
  it('validates values', () => {
    expect(validateJsonSchema({ category: 'a', n: 3 }, schema)).toEqual([]);
    expect(validateJsonSchema({ category: 'c', n: 3 }, schema).join()).toMatch(/category/);
    expect(validateJsonSchema({ category: 'a', n: 9 }, schema).join()).toMatch(/n/);
    expect(validateJsonSchema({ category: 'a' }, schema).join()).toMatch(/n/);
    expect(validateJsonSchema({ category: 'a', n: 1.5 }, schema).length).toBeGreaterThan(0);
  });
  it('extracts JSON from fenced or chatty text', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ ok: true, value: { a: 1 } });
    expect(extractJson('Sure! {"a": 2} hope that helps')).toEqual({ ok: true, value: { a: 2 } });
    expect(extractJson('nope').ok).toBe(false);
  });
});

describe('providers', () => {
  it('anthropic drops sampling params on the current API version and keeps them on older ones', async () => {
    const a = capture(msg('x'));
    const r = await anthropicProvider.complete(req, { apiKey: 'k', config: {}, fetch: a.fetch });
    expect(r).toMatchObject({
      text: 'x',
      usage: { input_tokens: 3, output_tokens: 2 },
      raw_status: 200,
    });
    expect(a.seen[0]!.body.temperature).toBeUndefined();
    expect(a.seen[0]!.body.max_tokens).toBe(10);
    const b = capture(msg('x'));
    await anthropicProvider.complete(req, {
      apiKey: 'k',
      config: { api_version: '2023-06-01' },
      fetch: b.fetch,
    });
    expect(b.seen[0]!.body.temperature).toBe(0);
    expect(b.seen[0]!.headers['anthropic-version']).toBe('2023-06-01');
  });

  it('anthropic surfaces refusals as errors', async () => {
    const a = capture(msg('', { stop_reason: 'refusal' }));
    await expect(
      anthropicProvider.complete(req, { apiKey: 'k', config: {}, fetch: a.fetch }),
    ).rejects.toThrow(/refusal/);
  });

  it('HTTP errors become ProviderHttpError with the status', async () => {
    const a = capture({ error: { message: 'bad key' } }, 401);
    const err = await anthropicProvider
      .complete(req, { apiKey: 'k', config: {}, fetch: a.fetch })
      .catch((e) => e);
    expect(err).toBeInstanceOf(ProviderHttpError);
    expect(err.status).toBe(401);
    expect(String(err.message)).not.toContain('k"');
  });

  it('openai-compatible defaults to a local server and puts the schema in the prompt', async () => {
    const a = capture({
      choices: [{ message: { content: '{"a":1}' } }],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    });
    const r = await openaiCompatibleProvider.complete(
      {
        model: 'llama3',
        prompt: 'go',
        params: {},
        jsonSchema: { type: 'object', properties: { a: { type: 'integer' } } },
      },
      { config: {}, fetch: a.fetch },
    );
    expect(a.seen[0]!.url).toBe('http://localhost:11434/v1/chat/completions');
    expect(a.seen[0]!.headers.authorization).toBeUndefined();
    expect(a.seen[0]!.body.response_format).toEqual({ type: 'json_object' });
    expect(a.seen[0]!.body.messages[0].content).toContain('JSON Schema');
    expect(r.json).toEqual({ a: 1 });
  });

  it('prices known models and returns null for unknown ones', () => {
    expect(priceFor('claude-haiku-4-5', { input_tokens: 1_000_000, output_tokens: 0 })).toBe(1);
    expect(priceFor('some-new-model', { input_tokens: 10, output_tokens: 10 })).toBeNull();
  });
});

describe('retry', () => {
  it('backs off exponentially on retryable errors and gives up after the limit', async () => {
    const delays: number[] = [];
    let n = 0;
    const result = await withRetry(
      async () => {
        if (n++ < 2) throw new ProviderHttpError('busy', 503);
        return 'done';
      },
      { retries: 4, baseDelayMs: 100, maxDelayMs: 1000, sleep: async (ms) => void delays.push(ms) },
    );
    expect(result).toBe('done');
    expect(delays).toHaveLength(2);
    expect(delays[1]!).toBeGreaterThan(delays[0]!);
    await expect(
      withRetry(
        async () => {
          throw new ProviderHttpError('bad request', 400);
        },
        { retries: 3, baseDelayMs: 1, maxDelayMs: 1, sleep: async () => {} },
      ),
    ).rejects.toThrow('bad request');
  });
});
