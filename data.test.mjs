import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, loadSuite, testCounts } from './data.mjs';
import { renderReport } from './report.mjs';

test('Istanbul final maps count a line once and aggregate branch arms', () => {
  const file = {
    statementMap: [{ start: { line: 1 } }, { start: { line: 1 } }, { start: { line: 3 } }],
    s: [0, 1, 0], f: [1], b: [[1, 0]],
  };
  const map = coverage({ 'src/a.js': file, 'src/b.js': file });
  assert.deepEqual(map.total.lines, { covered: 2, total: 4 });
  assert.deepEqual(map.total.statements, { covered: 2, total: 6 });
  assert.deepEqual(map.total.branches, { covered: 2, total: 4 });
  assert.equal(coverage(map), map);
});

test('one report combines packages, Playwright, benchmark and stress failures', () => {
  const sample = { profile: { cpu: 'demo' }, scenarios: {
    render: { median: { drawMs: 12 }, regressions: ['drawMs'] },
  } };
  const report = renderReport({
    suites: [
      { name: 'Core', tests: { passed: 20, files: 2 } },
      { name: 'E2E', tests: { stats: { expected: 6, flaky: 1, skipped: 1, unexpected: 2 } } },
      loadSuite({ name: 'Client', tests: 'nonexistent.json' }),
    ],
    performance: { current: sample },
    stress: { current: { scenarios: { large: { error: 'timeout' } } } },
  });
  assert.equal(report.match(/^## /gm).length, 1);
  assert.match(report, /E2E \| 7 \| 2 \| 1/);
  assert.match(report, /Client · incomplete results/);
  assert.match(report, /🔥 Stress tests · 1 scenario · 1 failed/);
  assert.match(report, /regression in drawMs/);
  assert.ok(report.indexOf('E2E failed') < report.indexOf('| Suite'));
});

test('missing counts never turn into passes', () => {
  assert.throws(() => testCounts({ failed: 1 }));
  assert.throws(() => renderReport({}));
});
