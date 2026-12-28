import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepTextSha256, unpackProject } from '../app/localProject';
import { handoffAddress } from './solidworksHandoff';

describe('local SolidWorks handoff boundary', () => {
  const archive = process.env.HELIOS_SOLIDWORKS_ARCHIVE;
  it.runIf(archive)('opens a live add-in workspace with a pinned STEP and preserved original', async () => {
    const { root, documents } = unpackProject(new Uint8Array(readFileSync(archive!)));
    expect(root).toBe('part.firmament');
    expect(documents['solidworks-ap214.step']).toContain('ISO-10303-21');
    expect(documents['part.step']).toContain('AP242');
    const pin = await stepTextSha256(documents['part.step']);
    expect(documents[root]).toContain(`path: "part.step" textSha256: "${pin}"`);
  });
  const path = `/${'a'.repeat(64)}/workspace.helios.zip`;
  it('accepts the exporter capability on an explicit loopback port', () => {
    expect(handoffAddress(`http://127.0.0.1:49123${path}`).port).toBe('49123');
  });
  it('rejects remote URLs, credentials, redirects encoded in queries, and arbitrary local paths', () => {
    for (const url of [null, `https://example.com${path}`, `http://localhost:49123${path}`, `http://127.0.0.1${path}`,
      `http://user@127.0.0.1:49123${path}`, 'http://127.0.0.1:49123/private-file', `http://127.0.0.1:49123${path}?next=https://example.com`]) expect(() => handoffAddress(url)).toThrow();
  });
});
