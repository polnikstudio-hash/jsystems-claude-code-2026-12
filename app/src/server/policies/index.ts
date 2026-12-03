import fs from 'node:fs';
import path from 'node:path';

export class PolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PolicyError';
  }
}

export interface Policies {
  returnsText: string;
  complaintsText: string;
  ruleIds: Set<string>;
}

const REQUIRED_IDS = ['RET-1', 'RET-2', 'RET-3', 'RET-4', 'RET-5', 'CMP-1', 'CMP-2', 'CMP-3', 'CMP-4', 'CMP-5', 'CMP-6'];

function read(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new PolicyError(`Cannot read policy file ${file}: ${(e as Error).message}`);
  }
}

/** Loads both policy files and parses rule IDs from heading lines such as `### RET-1 — …`. */
export function loadPolicies(dir: string): Policies {
  const returnsText = read(path.join(dir, 'returns-policy.md'));
  const complaintsText = read(path.join(dir, 'complaints-policy.md'));
  const ruleIds = new Set<string>();
  for (const m of `${returnsText}\n${complaintsText}`.matchAll(/^#{1,6}\s+((?:RET|CMP)-\d+)\b/gm)) ruleIds.add(m[1]);
  const missing = REQUIRED_IDS.filter((id) => !ruleIds.has(id));
  if (missing.length > 0) throw new PolicyError(`Policy documents in ${dir} are missing rule IDs: ${missing.join(', ')}`);
  return { returnsText, complaintsText, ruleIds };
}
