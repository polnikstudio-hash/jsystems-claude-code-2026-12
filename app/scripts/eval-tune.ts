import path from 'node:path';
import { loadPolicies } from '../src/server/policies';
import { loadThresholds } from '../src/server/config';
import { readReport, writeThresholdsConfig } from '../src/server/eval/io';
import { renderTuneTable, tune } from '../src/server/eval/tune';

// Usage: npm run eval:tune -- --report eval/reports/<name>.json [--write] [--policies <dir>]
// A bare path argument is accepted as the report too.
const appDir = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const write = args.includes('--write');
const reportArg = flag('--report') ?? args.find((a) => !a.startsWith('--') && a.endsWith('.json'));
if (!reportArg) {
  console.error('Usage: npm run eval:tune -- --report <report.json> [--write] [--policies <dir>]');
  process.exit(1);
}
const reportFile = path.resolve(process.cwd(), reportArg);
const policiesDir = path.resolve(process.cwd(), flag('--policies') ?? '../docs/policies');

const report = readReport(reportFile);
const policies = loadPolicies(policiesDir);
const result = tune(report.results, policies.ruleIds, report.thresholds);

console.log(`Report: ${path.basename(reportFile)}`);
console.log(renderTuneTable(result));

if (result.status === 'no_safe_thresholds') {
  if (write) console.error('\n--write ignored: no safe thresholds, config left unchanged.');
  process.exit(0);
}

console.log(`\nRecommended: ${JSON.stringify(result.best.thresholds)}`);
if (write) {
  const configFile = path.join(appDir, 'config/jev-thresholds.json');
  // ADR-000: sourceReport is "eval/reports/<file>.json", relative to app/.
  const sourceReport = `eval/reports/${path.basename(reportFile)}`;
  writeThresholdsConfig(configFile, result.best.thresholds, sourceReport);
  console.log(`Updated ${configFile} (sourceReport: ${sourceReport}). Commit it together with the report.`);
  // Informational: loadThresholds validates the file we just wrote.
  loadThresholds(configFile);
} else {
  console.log('Dry run. Add --write to update config/jev-thresholds.json.');
}
