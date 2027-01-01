import { testCounts } from './data.mjs';
import { benchmarkSection } from './benchmarks.mjs';
import { text, table, details, sectionHeading } from './markdown.mjs';

const metrics = ['lines', 'branches', 'functions', 'statements'];
const defaultMetrics = Object.fromEntries(
  ['firstDrawMs', 'drawMs', 'interactionMs'].map(key => [key, { unit: 'ms', direction: 'lower' }]),
);

function components(summary, group) {
  const totals = new Map();
  const prefix = '/' + group.replaceAll('\\', '/').replace(/^\.\/|^\/|\/$/g, '') + '/';
  for (const [file, counts] of Object.entries(summary)) {
    const path = '/' + file.replaceAll('\\', '/');
    const offset = path.lastIndexOf(prefix);
    if (offset < 0) continue;
    const [key] = path.slice(offset + prefix.length).split('/');
    if (!key) continue;
    if (!totals.has(key)) totals.set(key, { covered: 0, total: 0 });
    const item = totals.get(key);
    item.covered += counts.lines.covered;
    item.total += counts.lines.total;
  }
  return totals;
}

function rate(count) {
  return count?.total > 0 ? count.covered * 100 / count.total : null;
}

function compare(label, before, after) {
  const unit = '%';
  const digits = 2;
  const format = value => value == null ? '—' : value.toFixed(digits) + unit;
  let difference = '—';
  if (before != null && after != null) {
    const delta = Number((Number(after.toFixed(digits)) - Number(before.toFixed(digits))).toFixed(digits));
    const improved = delta > 0;
    const dot = improved ? '🟢' : '🔴';
    difference = delta === 0 ? delta.toFixed(digits) : `${dot} ${delta > 0 ? '+' : ''}${delta.toFixed(digits)}`;
  }
  return `| ${label} | ${format(before)} | ${format(after)} | ${difference} |`;
}

// Crop one 100-unit window so GitHub rounds only the two outer ends.
function progress(value, assets) {
  if (value == null) return '—';
  const y = value >= 90 ? 20 : value >= 70 ? 10 : 0;
  const x = (100 - value).toFixed(2);
  return `<img src="${assets}/progress.svg#svgView(viewBox(${x},${y},100,10))" width="100" height="10" alt="">`;
}

function coverageSection({ current, baseline, groups = {} }, base, assets) {
  const sections = [];
  if (current) {
    if (!current.total || (baseline && !baseline.total)) throw new Error('Expected Istanbul json-summary');
    if (!baseline) sections.push('Baseline unavailable. Changes are omitted.');
    sections.push(table('Coverage', text(base), metrics.filter(key => current.total[key] || baseline?.total[key]).map(key =>
      compare(key[0].toUpperCase() + key.slice(1), rate(baseline?.total[key]), rate(current.total[key])))));
    for (const [group, title] of Object.entries(groups)) {
      const before = components(baseline ?? {}, group);
      const after = components(current, group);
      const keys = [...new Set([...after.keys(), ...before.keys()])].sort();
      if (!keys.length) continue;
      const rows = keys.map(key => {
        const value = rate(after.get(key));
        const label = assets ? `${text(key)} | ${progress(value, assets)}` : text(key);
        return compare(label, rate(before.get(key)), value);
      });
      sections.push(details(`${text(title)} (${keys.length})`, table('Line coverage', text(base), rows, Boolean(assets))));
    }
  }
  return sections.join('\n\n');
}

function testSummary(t) {
  return [
    `${t.passed} tests passed`, t.failed && `${t.failed} failed`, t.skipped && `${t.skipped} skipped`,
    t.flaky && `${t.flaky} flaky`, t.files != null && `${t.files} test files`,
  ].filter(Boolean).join(' · ');
}

export function renderReport({
  current, baseline, tests, base = 'Baseline', groups = {}, assets, performance, stress,
  coverageDescription, performanceDescription, stressDescription,
  thresholdPercent, thresholdAbsolute,
  performanceLimit = 5, stressLimit = 5, showUnchanged = false,
  definitions = defaultMetrics, runUrl, downloadUrl, suites = [],
}) {
  if (!current && !tests && !performance && !stress && !suites.length) throw new Error('No report inputs');
  const alerts = [];
  const sections = [];
  const counts = testCounts(tests);
  if (counts) {
    sections.push(`${counts.error ? '❌' : '✅'} ${testSummary(counts)}`);
    if (counts.error) alerts.push('❌ Test run failed');
  }
  if (current) {
    sections.push(sectionHeading('🧪 Coverage', coverageDescription), coverageSection({ current, baseline, groups }, base, assets));
  }
  if (suites.length) {
    const rows = ['| Suite | Passed | Failed | Skipped | Lines | Branches |', '| :--- | ---: | ---: | ---: | ---: | ---: |'];
    const breakdown = [];
    for (const suite of suites) {
      const name = text(suite.name);
      const t = testCounts(suite.tests);
      const failed = t?.error || suite.status === 'failure';
      const missing = suite.missing || (!failed && suite.status && suite.status !== 'success');
      if (failed) alerts.push(`❌ ${name} failed`);
      if (missing) alerts.push(`⚠️ ${name} · ${suite.missing ? 'incomplete results' : text(suite.status)}`);
      if (t?.flaky) alerts.push(`⚠️ ${name} · ${t.flaky} flaky`);
      const percent = key => {
        const value = rate(suite.current?.total[key]);
        return value == null ? '—' : value.toFixed(2) + '%';
      };
      const status = failed ? '❌' : missing ? '⚠️' : t ? '✅' : '📊';
      rows.push(`| ${status} ${name} | ${t?.passed ?? '—'} | ${t?.failed ?? '—'} | ${t?.skipped ?? '—'} | ${percent('lines')} | ${percent('branches')} |`);
      if (suite.current) breakdown.push(details(name + ' · Coverage', coverageSection(suite, base, assets)));
    }
    sections.push(rows.join('\n'), ...breakdown);
  }
  for (const [data, stressMode, limit] of [[performance, false, performanceLimit], [stress, true, stressLimit]]) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Expected a positive integer row limit');
    if (data) sections.push(benchmarkSection({
      description: stressMode ? stressDescription : performanceDescription,
      data, thresholdPercent, thresholdAbsolute, stress: stressMode, limit, definitions, showUnchanged, base: text(base),
    }));
  }
  if (alerts.length) sections.unshift(alerts.map(a => '- ' + a).join('\n'));
  sections.unshift('## 📊 Test Report');
  sections.push([
    runUrl && `[📄 Workflow Summary](${runUrl})`,
    downloadUrl && `[📦 Download Report](${downloadUrl})`,
  ].filter(Boolean).join(' · '));
  return sections.filter(Boolean).join('\n\n');
}
