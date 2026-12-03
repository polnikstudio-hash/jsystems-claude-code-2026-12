import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PolicyError, loadPolicies } from '@/server/policies';

const realDir = path.resolve(process.cwd(), '../docs/policies');

function copyPolicies(transform: (name: string, text: string) => string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pol-test-'));
  for (const name of ['returns-policy.md', 'complaints-policy.md']) {
    fs.writeFileSync(path.join(dir, name), transform(name, fs.readFileSync(path.join(realDir, name), 'utf8')));
  }
  return dir;
}

describe('loadPolicies', () => {
  it('loads both files and all rule IDs', () => {
    const p = loadPolicies(realDir);
    for (const id of ['RET-1', 'RET-2', 'RET-3', 'RET-4', 'RET-5', 'CMP-1', 'CMP-2', 'CMP-3', 'CMP-4', 'CMP-5', 'CMP-6']) {
      expect(p.ruleIds.has(id)).toBe(true);
    }
    expect(p.returnsText).toContain('RET-1');
    expect(p.complaintsText).toContain('CMP-5');
  });

  it('throws naming a missing CMP-5', () => {
    const dir = copyPolicies((n, t) => (n.startsWith('complaints') ? t.replace('### CMP-5', '### Transport') : t));
    try {
      expect(() => loadPolicies(dir)).toThrow(PolicyError);
      expect(() => loadPolicies(dir)).toThrow(/CMP-5/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('names every missing ID and allows extra IDs', () => {
    const dir = copyPolicies((n, t) =>
      n.startsWith('returns') ? t.replace('### RET-2', '### X').replace('### RET-4', '### Y') + '\n### RET-9 — extra\n' : t,
    );
    try {
      expect(() => loadPolicies(dir)).toThrow(/RET-2.*RET-4/);
      fs.writeFileSync(path.join(dir, 'returns-policy.md'), fs.readFileSync(path.join(realDir, 'returns-policy.md'), 'utf8') + '\n### RET-9 — extra\n');
      expect(loadPolicies(dir).ruleIds.has('RET-9')).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('throws a PolicyError when a file is missing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pol-test-'));
    try {
      expect(() => loadPolicies(dir)).toThrow(PolicyError);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
