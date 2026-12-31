import { readFileSync, existsSync } from 'node:fs';

export const read = path => path ? JSON.parse(readFileSync(path, 'utf8')) : undefined;
export const optional = path => path && existsSync(path) ? read(path) : undefined;

function count(values) {
  return { total: values.length, covered: values.filter(n => n > 0).length };
}

// Istanbul counts a line once, even if it contains several statements.
export function coverage(data) {
  if (!data || data.total) return data;
  const result = { total: {} };
  if (!Object.keys(data).length) throw new Error('Empty coverage map');
  for (const [path, file] of Object.entries(data)) {
    const lines = new Map();
    for (const [id, statement] of Object.entries(file.statementMap)) {
      const n = statement.start.line;
      lines.set(n, Math.max(lines.get(n) ?? 0, file.s[id]));
    }
    const summary = {
      lines: count([...lines.values()]), statements: count(Object.values(file.s)),
      functions: count(Object.values(file.f)), branches: count(Object.values(file.b).flat()),
    };
    result[path] = summary;
    for (const [key, counts] of Object.entries(summary)) {
      const metric = result.total[key] ??= { covered: 0, total: 0 };
      metric.covered += counts.covered;
      metric.total += counts.total;
    }
  }
  return result;
}

export function testCounts(data) {
  if (!data) return;
  const stats = data.stats;
  const passed = stats ? stats.expected + stats.flaky : data.numPassedTests ?? data.passed;
  const failed = stats ? stats.unexpected : data.numFailedTests ?? data.failed ?? 0;
  const skipped = stats ? stats.skipped : (data.numPendingTests ?? data.skipped ?? 0) + (data.numTodoTests ?? 0);
  const files = data.testResults?.length ?? data.files;
  if (![passed, failed, skipped, files ?? 0, stats?.flaky ?? 0].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error('Invalid test summary');
  }
  return { passed, failed, files, skipped, flaky: stats?.flaky ?? 0,
    error: Boolean(failed || data.success === false || data.errors?.length) };
}

export function loadSuite({ name, tests, coverage: path, baseline, groups, status }) {
  if (!name) throw new Error('A suite needs a name');
  const missing = [tests, path].some(file => file && !existsSync(file));
  return {
    name, groups, status: status || (missing || (!tests && !path) ? 'missing' : 'success'),
    missing, tests: optional(tests), current: coverage(optional(path)), baseline: coverage(optional(baseline)),
  };
}
