import fs from 'node:fs';
import path from 'node:path';
import { handleAnalyticsChat, handleCreateSession } from '../../ai/analytics/handler';
import type { AnalyticsDeps } from '../../ai/analytics/types';
import { analyticsMessagesRepo, sqlAuditRepo } from '../../db';
import { reportBaseName } from '../io';
import { gateFailures, scoreTurn, type QuestionResult, type TurnOutcome } from './score';
import type { AnalyticsQuestion } from './schema';

interface Part {
  type: string;
  text?: string;
  data?: { columns?: string[]; rows?: unknown[][]; sqlExecuted?: string | null };
}

/** Runs one question through the real analytics handler in a fresh session and reads the stored result. */
export async function runQuestion(q: AnalyticsQuestion, deps: AnalyticsDeps): Promise<{ outcome: TurnOutcome; sqlExecuted: string[]; latencyMs: number }> {
  const started = Date.now();
  const { sessionId } = (await handleCreateSession(deps).json()) as { sessionId: string };
  let error: string | null = null;
  try {
    const res = await handleAnalyticsChat(
      new Request('http://localhost/api/analytics/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, message: { id: 'eval', role: 'user', parts: [{ type: 'text', text: q.question }] } }),
      }),
      deps,
    );
    const body = await res.text();
    if (res.status !== 200) error = `HTTP ${res.status}`;
    else if (body.includes('"type":"error"')) error = 'stream error chunk';
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const assistant = analyticsMessagesRepo.list(deps.db, sessionId).findLast((m) => m.role === 'assistant');
  const parts = ((assistant?.uiMessage as { parts?: Part[] } | undefined)?.parts ?? []) as Part[];
  const dataParts = parts.filter((p) => p.type === 'data-sql-result');
  const outcome: TurnOutcome = {
    // The final text part is the summary (earlier text parts can precede tool calls).
    text: parts.filter((p) => p.type === 'text' && p.text).map((p) => p.text as string).join('\n').trim(),
    tables: dataParts.map((p) => ({ columns: p.data?.columns ?? [], rows: p.data?.rows ?? [] })),
    hasClarification: parts.some((p) => p.type === 'data-clarification'),
    auditOk: sqlAuditRepo.listBySession(deps.db, sessionId).filter((a) => a.status === 'ok').length,
    error,
  };
  return { outcome, sqlExecuted: dataParts.map((p) => p.data?.sqlExecuted ?? '').filter(Boolean), latencyMs: Date.now() - started };
}

export async function runAnalyticsEval(questions: AnalyticsQuestion[], deps: AnalyticsDeps, log: (line: string) => void = () => {}): Promise<QuestionResult[]> {
  const results: QuestionResult[] = [];
  for (const q of questions) {
    const { outcome, sqlExecuted, latencyMs } = await runQuestion(q, deps);
    const score = scoreTurn(q, outcome);
    results.push({
      id: q.id,
      kind: q.kind,
      question: q.question,
      pass: score.pass,
      failures: score.failures,
      sentences: score.sentences,
      executedWhenAmbiguous: score.executedWhenAmbiguous,
      answer: outcome.text,
      sqlExecuted,
      tableRows: outcome.tables.map((t) => t.rows.length),
      hasClarification: outcome.hasClarification,
      auditOk: outcome.auditOk,
      latencyMs,
    });
    log(`${score.pass ? 'PASS' : 'FAIL'} ${q.id} (${latencyMs} ms)${score.pass ? '' : `: ${score.failures.join('; ')}`}`);
  }
  return results;
}

export interface AnalyticsReport {
  startedAt: string;
  gitCommit: string;
  model: string;
  businessDate: string;
  summary: { total: number; passed: number; gateFailures: string[] };
  results: QuestionResult[];
}

export function buildAnalyticsReport(o: { startedAt: string; gitCommit: string; model: string; businessDate: string; results: QuestionResult[] }): AnalyticsReport {
  return {
    startedAt: o.startedAt,
    gitCommit: o.gitCommit,
    model: o.model,
    businessDate: o.businessDate,
    summary: { total: o.results.length, passed: o.results.filter((r) => r.pass).length, gateFailures: gateFailures(o.results) },
    results: o.results,
  };
}

/** Writes `<dir>/analytics-<yyyy-mm-dd-HHmm>.json`; returns the file name. */
export function writeAnalyticsReport(report: AnalyticsReport, dir: string, when = new Date()): string {
  fs.mkdirSync(dir, { recursive: true });
  const name = `analytics-${reportBaseName(when)}.json`;
  fs.writeFileSync(path.join(dir, name), `${JSON.stringify(report, null, 2)}\n`);
  return name;
}
