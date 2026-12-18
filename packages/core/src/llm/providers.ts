import type { LlmProviderDefinition, LlmRequest, LlmResponse, ProviderContext } from './types.js';
import { ProviderHttpError } from './types.js';
import { extractJson, providerSchema } from './json-schema.js';
import { modelsFor, priceFor } from './models.js';
import { parseRetryAfter } from './retry.js';

function now(): number {
  return Date.now();
}

async function postJson(
  ctx: ProviderContext,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal?: AbortSignal,
) {
  const started = now();
  const res = await ctx.fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });
  const text = await res.text();
  const latency = now() - started;
  if (!res.ok) {
    let message = text.slice(0, 500);
    try {
      const parsed = JSON.parse(text);
      message = parsed?.error?.message ?? parsed?.message ?? message;
    } catch {
      /* keep raw text */
    }
    throw new ProviderHttpError(
      `HTTP ${res.status}: ${message}`,
      res.status,
      parseRetryAfter(res.headers.get('retry-after')),
      text.slice(0, 2000),
    );
  }
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ProviderHttpError(
      'provider returned a non-JSON body',
      res.status,
      undefined,
      text.slice(0, 2000),
    );
  }
  return { json, status: res.status, latency };
}

function parseStructured(text: string, request: LlmRequest): unknown {
  if (!request.jsonSchema) return undefined;
  const r = extractJson(text);
  return r.ok ? r.value : undefined;
}

/**
 * Anthropic Messages API. Called directly from the browser with the user's key, which requires
 * the anthropic-dangerous-direct-browser-access header. Structured output uses
 * output_config.format with a JSON schema.
 */
export const anthropicProvider: LlmProviderDefinition = {
  id: 'anthropic',
  label: 'Anthropic',
  requiresApiKey: true,
  models: modelsFor('anthropic'),
  configFields: [
    { key: 'base_url', label: 'Base URL', placeholder: 'https://api.anthropic.com' },
    { key: 'api_version', label: 'API version header', placeholder: '2026-10-21' },
  ],
  async complete(request, ctx) {
    const base = String(ctx.config.base_url || 'https://api.anthropic.com').replace(/\/$/, '');
    const apiVersion = String(ctx.config.api_version || '2026-10-21');
    const { max_tokens, temperature, top_p, top_k, ...extra } = request.params as Record<
      string,
      unknown
    >;
    const body: Record<string, unknown> = {
      model: request.model,
      max_tokens: max_tokens ?? 1024,
      messages: [{ role: 'user', content: request.prompt }],
      ...extra,
    };
    // API version 2026-10-21 rejects sampling parameters; older versions accept them.
    if (apiVersion < '2026-10-21')
      Object.assign(body, stripUndefined({ temperature, top_p, top_k }));
    if (request.system) body.system = request.system;
    if (request.jsonSchema)
      body.output_config = {
        format: { type: 'json_schema', schema: providerSchema(request.jsonSchema) },
      };
    const { json, status, latency } = await postJson(
      ctx,
      `${base}/v1/messages`,
      {
        'x-api-key': ctx.apiKey ?? '',
        'anthropic-version': apiVersion,
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body,
      request.signal,
    );
    if (json.stop_reason === 'refusal')
      throw new ProviderHttpError('the model declined this request (refusal)', status);
    const text = (json.content ?? [])
      .filter((b: any) => b.type === 'text')
      .map((b: any) => b.text)
      .join('');
    const out: LlmResponse = {
      text,
      usage: {
        input_tokens: json.usage?.input_tokens ?? 0,
        output_tokens: json.usage?.output_tokens ?? 0,
      },
      raw_status: status,
      latency_ms: latency,
    };
    const parsed = parseStructured(text, request);
    if (parsed !== undefined) out.json = parsed;
    return out;
  },
  estimateCost(model, usage) {
    return priceFor(model, usage, 'anthropic');
  },
};

function stripUndefined(o: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}

function openAiBody(request: LlmRequest, mode: 'json_schema' | 'json_object') {
  const messages: { role: string; content: string }[] = [];
  let prompt = request.prompt;
  if (request.jsonSchema && mode === 'json_object') {
    prompt += `\n\nRespond with only a JSON object that matches this JSON Schema:\n${JSON.stringify(request.jsonSchema)}`;
  }
  if (request.system) messages.push({ role: 'system', content: request.system });
  messages.push({ role: 'user', content: prompt });
  const body: Record<string, unknown> = { model: request.model, messages, ...request.params };
  if (request.jsonSchema) {
    body.response_format =
      mode === 'json_schema'
        ? {
            type: 'json_schema',
            json_schema: {
              name: 'output',
              schema: providerSchema(request.jsonSchema),
              strict: false,
            },
          }
        : { type: 'json_object' };
  }
  return body;
}

async function openAiComplete(
  request: LlmRequest,
  ctx: ProviderContext,
  baseUrl: string,
  mode: 'json_schema' | 'json_object',
): Promise<LlmResponse> {
  const headers: Record<string, string> = {};
  if (ctx.apiKey) headers.authorization = `Bearer ${ctx.apiKey}`;
  const { json, status, latency } = await postJson(
    ctx,
    `${baseUrl.replace(/\/$/, '')}/chat/completions`,
    headers,
    openAiBody(request, mode),
    request.signal,
  );
  const text: string = json.choices?.[0]?.message?.content ?? '';
  const out: LlmResponse = {
    text,
    usage: {
      input_tokens: json.usage?.prompt_tokens ?? 0,
      output_tokens: json.usage?.completion_tokens ?? 0,
    },
    raw_status: status,
    latency_ms: latency,
  };
  const parsed = parseStructured(text, request);
  if (parsed !== undefined) out.json = parsed;
  return out;
}

export const openaiProvider: LlmProviderDefinition = {
  id: 'openai',
  label: 'OpenAI',
  requiresApiKey: true,
  models: modelsFor('openai'),
  configFields: [{ key: 'base_url', label: 'Base URL', placeholder: 'https://api.openai.com/v1' }],
  complete(request, ctx) {
    return openAiComplete(
      request,
      ctx,
      String(ctx.config.base_url || 'https://api.openai.com/v1'),
      'json_schema',
    );
  },
  estimateCost(model, usage) {
    return priceFor(model, usage, 'openai');
  },
};

/**
 * Any OpenAI compatible chat completions endpoint: a local model server such as Ollama, or a
 * self hosted gateway. Ollama needs OLLAMA_ORIGINS set to allow calls from the browser.
 */
export const openaiCompatibleProvider: LlmProviderDefinition = {
  id: 'openai-compatible',
  label: 'OpenAI compatible (Ollama and other local servers)',
  requiresApiKey: false,
  models: [],
  configFields: [{ key: 'base_url', label: 'Base URL', placeholder: 'http://localhost:11434/v1' }],
  complete(request, ctx) {
    const base = String(ctx.config.base_url || 'http://localhost:11434/v1');
    return openAiComplete(request, ctx, base, 'json_object');
  },
  estimateCost(model, usage) {
    return priceFor(model, usage, 'openai-compatible');
  },
};

export const builtinProviders = [anthropicProvider, openaiProvider, openaiCompatibleProvider];
