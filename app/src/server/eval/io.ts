import fs from 'node:fs';
import path from 'node:path';
import { thresholdsConfigSchema } from '@/domain/schemas/config';
import type { Thresholds } from '@/domain/types';
import { renderMarkdown, type EvalReport } from './report';

const pad = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM-DD-HHmm` in local time (ADR-004 §3.3). */
export function reportBaseName(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

/** Writes `<dir>/<name>.json` and `.md`; returns the base file name. */
export function writeReport(report: EvalReport, dir: string, when = new Date()): string {
  fs.mkdirSync(dir, { recursive: true });
  const base = reportBaseName(when);
  fs.writeFileSync(path.join(dir, `${base}.json`), `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(path.join(dir, `${base}.md`), `${renderMarkdown(report)}\n`);
  return base;
}

export function readReport(file: string): EvalReport {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<EvalReport>;
  if (!parsed || !Array.isArray(parsed.results) || !parsed.thresholds) throw new Error(`${file} is not an evaluation report (needs results[] and thresholds)`);
  return parsed as EvalReport;
}

/** Updates config/jev-thresholds.json with new values and the source report file name. */
export function writeThresholdsConfig(file: string, thresholds: Thresholds, sourceReport: string): void {
  const next = thresholdsConfigSchema.parse({ version: 1, sourceReport, thresholds });
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
}
