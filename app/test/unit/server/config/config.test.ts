import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadKnownIssues, loadThresholds } from '@/server/config';

function tmpFile(content: string): { file: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-test-'));
  const file = path.join(dir, 'c.json');
  fs.writeFileSync(file, content);
  return { file, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

describe('config loaders', () => {
  it('loads the thresholds from config/jev-thresholds.json', () => {
    const file = JSON.parse(fs.readFileSync(path.resolve('config/jev-thresholds.json'), 'utf8')) as { thresholds: unknown };
    expect(loadThresholds()).toEqual(file.thresholds);
  });

  it('loads the default known issues', () => {
    const entries = loadKnownIssues();
    expect(entries).toHaveLength(12);
    expect(entries.find((e) => e.productId === 12)?.classification).toBe('info');
  });

  it('throws a named error for invalid JSON, invalid content and a missing file', () => {
    const bad = tmpFile('{ nope');
    const invalid = tmpFile('{"version":1,"sourceReport":null,"thresholds":{"next_step":0.1}}');
    const dup = tmpFile(
      JSON.stringify([
        { productId: 1, entryId: 'a', classification: 'none', symptom: 's' },
        { productId: 1, entryId: 'b', classification: 'none', symptom: 's' },
      ]),
    );
    try {
      expect(() => loadThresholds(bad.file)).toThrow(ConfigError);
      expect(() => loadThresholds(invalid.file)).toThrow(/thresholds/);
      expect(() => loadKnownIssues(dup.file)).toThrow(/duplicate productId 1/);
      expect(() => loadKnownIssues(path.join(os.tmpdir(), 'does-not-exist.json'))).toThrow(ConfigError);
    } finally {
      bad.cleanup();
      invalid.cleanup();
      dup.cleanup();
    }
  });
});
