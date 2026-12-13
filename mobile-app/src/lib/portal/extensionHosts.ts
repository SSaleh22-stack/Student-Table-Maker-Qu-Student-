/**
 * The portals a Safari extension manifest says it works on (its content scripts' and host
 * permissions' match patterns: "*://edugate.ksu.edu.sa/*", "https://stu-gate.qu.edu.sa/*").
 * Read by lib/portal/safariSupport.ts from the extension inside the installed app.
 *
 * No imports, so the tests can run it in Node.
 */
export function hostsInManifest(json: string): string[] {
  let manifest: unknown;
  try {
    manifest = JSON.parse(json);
  } catch {
    return [];
  }
  if (!manifest || typeof manifest !== 'object') return [];
  const m = manifest as { content_scripts?: unknown; host_permissions?: unknown };
  const patterns: unknown[] = [];
  if (Array.isArray(m.content_scripts)) {
    for (const script of m.content_scripts) {
      const matches = script && typeof script === 'object' ? (script as { matches?: unknown }).matches : undefined;
      if (Array.isArray(matches)) patterns.push(...matches);
    }
  }
  if (Array.isArray(m.host_permissions)) patterns.push(...m.host_permissions);
  const hosts = new Set<string>();
  for (const p of patterns) {
    const host = typeof p === 'string' ? p.match(/^(?:\*|https?):\/\/([a-z0-9.-]+)\//i)?.[1] : undefined;
    if (host) hosts.add(host.toLowerCase());
  }
  return [...hosts];
}
