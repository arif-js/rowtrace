import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ROWTRACE_VERSION } from '@rowtrace/core';

const read = (p: string) =>
  JSON.parse(readFileSync(p, 'utf8')) as { version: string; name: string };
const pkg = (name: string) =>
  read(fileURLToPath(new URL(`../../${name}/package.json`, import.meta.url)));

describe('version', () => {
  // `rowtrace --version` and the audit report print ROWTRACE_VERSION, which is a constant in
  // core. Guard it against drift from the package versions the release is tagged with.
  it('ROWTRACE_VERSION matches the core and cli package.json versions', () => {
    expect(ROWTRACE_VERSION).toBe(pkg('core').version);
    expect(ROWTRACE_VERSION).toBe(pkg('cli').version);
  });
});
