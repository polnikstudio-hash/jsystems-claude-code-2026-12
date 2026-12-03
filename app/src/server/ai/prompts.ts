import fs from 'node:fs';
import path from 'node:path';

/** Prompt files live in app/prompts (ADR-000 D-10); the server runs with cwd = app/. */
export function promptsDir(): string {
  return process.env.PROMPTS_DIR ?? path.resolve(process.cwd(), 'prompts');
}

const cache = new Map<string, string>();

export function readPrompt(name: string): string {
  const file = path.join(promptsDir(), name);
  let text = cache.get(file);
  if (text === undefined) {
    text = fs.readFileSync(file, 'utf8');
    cache.set(file, text);
  }
  return text;
}

/** Replaces {{key}} placeholders; throws on an unknown or unfilled placeholder. */
export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => {
    if (!(key in values)) throw new Error(`Missing prompt value: ${key}`);
    return values[key];
  });
}
