import files from 'virtual:rowtrace-demo';

/** The demo project (examples/support-tickets) as project files. */
export async function loadDemoFiles(): Promise<Record<string, Uint8Array>> {
  const entries = Object.entries(files as Record<string, string>);
  if (!entries.length) throw new Error('This build does not include the demo project.');
  return Object.fromEntries(
    entries.map(([path, b64]) => [path, Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]),
  );
}
