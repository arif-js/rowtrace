/**
 * Small JSON Schema validator for LLM structured output. Supports the keywords people use in
 * output schemas: type, properties, required, additionalProperties, items, enum, const,
 * minimum, maximum, minLength, maxLength, minItems, maxItems, anyOf, nullable types.
 */
export function validateJsonSchema(
  value: unknown,
  schema: Record<string, any>,
  path = '$',
): string[] {
  const errors: string[] = [];
  if (!schema || typeof schema !== 'object') return errors;
  if (Array.isArray(schema.anyOf)) {
    const ok = schema.anyOf.some(
      (s: Record<string, any>) => validateJsonSchema(value, s, path).length === 0,
    );
    if (!ok) errors.push(`${path} does not match any allowed schema`);
    return errors;
  }
  const types: string[] | undefined =
    schema.type === undefined
      ? undefined
      : Array.isArray(schema.type)
        ? schema.type
        : [schema.type];
  if (types && !types.some((t) => matchesType(value, t))) {
    errors.push(`${path} should be ${types.join(' or ')}`);
    return errors;
  }
  if (
    schema.enum &&
    !schema.enum.some((e: unknown) => JSON.stringify(e) === JSON.stringify(value))
  ) {
    errors.push(
      `${path} should be one of ${schema.enum.map((e: unknown) => JSON.stringify(e)).join(', ')}`,
    );
  }
  if ('const' in schema && JSON.stringify(schema.const) !== JSON.stringify(value))
    errors.push(`${path} should be ${JSON.stringify(schema.const)}`);
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum)
      errors.push(`${path} should be >= ${schema.minimum}`);
    if (typeof schema.maximum === 'number' && value > schema.maximum)
      errors.push(`${path} should be <= ${schema.maximum}`);
  }
  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength)
      errors.push(`${path} is shorter than ${schema.minLength}`);
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength)
      errors.push(`${path} is longer than ${schema.maxLength}`);
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems)
      errors.push(`${path} needs at least ${schema.minItems} items`);
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems)
      errors.push(`${path} allows at most ${schema.maxItems} items`);
    if (schema.items)
      value.forEach((v, i) => errors.push(...validateJsonSchema(v, schema.items, `${path}[${i}]`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    for (const r of schema.required ?? []) if (!(r in obj)) errors.push(`${path}.${r} is required`);
    const props: Record<string, any> = schema.properties ?? {};
    for (const [k, v] of Object.entries(obj)) {
      if (props[k]) errors.push(...validateJsonSchema(v, props[k], `${path}.${k}`));
      else if (schema.additionalProperties === false) errors.push(`${path}.${k} is not allowed`);
    }
  }
  return errors;
}

function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return Array.isArray(value);
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'null':
      return value === null;
    default:
      return true;
  }
}

/** Extracts a JSON value from model text, tolerating code fences and surrounding prose. */
export function extractJson(
  text: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  const trimmed = text.trim();
  const candidates = [trimmed];
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) candidates.push(fence[1]!.trim());
  const first = trimmed.search(/[{[]/);
  const last = Math.max(trimmed.lastIndexOf('}'), trimmed.lastIndexOf(']'));
  if (first >= 0 && last > first) candidates.push(trimmed.slice(first, last + 1));
  let lastError = 'no JSON found';
  for (const c of candidates) {
    try {
      return { ok: true, value: JSON.parse(c) };
    } catch (e) {
      lastError = (e as Error).message;
    }
  }
  return { ok: false, error: `invalid JSON: ${lastError}` };
}

/**
 * Prepares a schema for providers' structured output modes, which accept a subset of JSON
 * Schema: closes objects (additionalProperties: false) and drops numeric/length constraints.
 * The full schema is still enforced locally after the response arrives.
 */
export function providerSchema(schema: Record<string, any>): Record<string, any> {
  const DROP = new Set([
    'minimum',
    'maximum',
    'exclusiveMinimum',
    'exclusiveMaximum',
    'minLength',
    'maxLength',
    'pattern',
    'format',
    'minItems',
    'maxItems',
    'multipleOf',
  ]);
  const walk = (s: any): any => {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return s;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(s)) {
      if (DROP.has(k)) continue;
      if (k === 'properties' && v && typeof v === 'object') {
        out.properties = Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, walk(pv)]));
      } else if (k === 'items' || k === 'additionalProperties') out[k] = walk(v);
      else if (k === 'anyOf' && Array.isArray(v)) out.anyOf = v.map(walk);
      else out[k] = v;
    }
    if (out.type === 'object' && out.additionalProperties === undefined)
      out.additionalProperties = false;
    return out;
  };
  return walk(schema);
}
