import { testCounts } from './data.mjs';
import { isDeepStrictEqual } from 'node:util';

const metrics = ['lines', 'branches', 'functions', 'statements'];
const defaultMetrics = Object.fromEntries(
  ['firstDrawMs', 'drawMs', 'interactionMs'].map(key => [key, { unit: 'ms', direction: 'lower' }]),
);

function text(value) {
  return String(value).replace(/[\r\n]+/g, ' ').replace(/[&<>|`*_\[\]@\\]/g, c => `&#${c.charCodeAt(0)};`);
}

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

function compare(label, before, after, metric) {
  const unit = metric ? ' ' + text(metric.unit) : '%';
  const digits = metric && Math.max(Math.abs(before ?? 0), Math.abs(after ?? 0)) < 1 ? 4 : 2;
  const format = value => value == null ? '—' : value.toFixed(digits) + unit;
  let difference = '—';
  if (before != null && after != null) {
    const delta = Number((Number(after.toFixed(digits)) - Number(before.toFixed(digits))).toFixed(digits));
    const improved = metric?.direction === 'lower' ? delta < 0 : delta > 0;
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

function table(label, base, rows, withProgress = false) {
  const first = withProgress ? `${label} | Progress` : label;
  const align = withProgress ? ':--- | :---' : ':---';
  return [`| ${first} | ${base} | Current | Change |`, `| ${align} | ---: | ---: | ---: |`, ...rows].join('\n');
}

function details(title, rows) {
  return `<details>\n<summary>${title}</summary>\n\n${rows}\n\n</details>`;
}

function performanceSection(title, { baseline, current }, definitions, alerts) {
  if (!current?.scenarios) throw new Error('Missing performance.current.scenarios');
  const comparable = current.profile && Object.keys(current.profile).length > 0
    && isDeepStrictEqual(baseline?.profile, current.profile);
  const rows = [];
  let failed = 0;
  let regressed = 0;
  for (const [id, result] of Object.entries(current.scenarios)) {
    const previous = comparable ? baseline.scenarios?.[id]?.median : null;
    if (result.error) {
      failed++;
      alerts.push(`❌ ${title} · ${text(id)} failed`);
      rows.push(`| ${text(id)} | — | ❌ Failed | — |`);
      continue;
    }
    if (result.regressions?.length) {
      regressed++;
      alerts.push(`⚠️ ${title} · ${text(id)} · regression in ${result.regressions.map(text).join(', ')}`);
    }
    const start = rows.length;
    for (const [key, metric] of Object.entries(definitions)) {
      if (!['higher', 'lower'].includes(metric.direction) || !metric.unit) throw new Error('Invalid metric definition');
      const value = result.median?.[key];
      if (!Number.isFinite(value)) continue;
      const before = Number.isFinite(previous?.[key]) ? previous[key] : null;
      rows.push(compare(`${text(id)} · ${text(key)}`, before, value, metric));
    }
    if (rows.length === start) {
      rows.push(`| ${text(id)} | — | No matching metrics | — |`);
      alerts.push(`⚠️ ${title} · ${text(id)} has no matching metrics`);
    }
  }
  if (!rows.length) throw new Error('No matching performance metrics');
  const note = comparable ? '' : 'No matching baseline profile.\n\n';
  const count = Object.keys(current.scenarios).length;
  const summary = [count + (count === 1 ? ' scenario' : ' scenarios'),
    failed && failed + ' failed', regressed && regressed + ' regressed',
    !comparable && 'no matching baseline'].filter(Boolean).join(' · ');
  return details(`${title} · ${summary}`, note + table('Scenario · median', 'Baseline', rows));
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
  if (current) sections.push(coverageSection({ current, baseline, groups }, base, assets));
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
  if (current || suites.some(s => s.current)) sections.push('_Coverage change in percentage points (pp)._');
  if (performance) sections.push(performanceSection('⏱️ Performance', performance, definitions, alerts));
  if (stress) sections.push(performanceSection('🔥 Stress tests', stress, definitions, alerts));
  if (alerts.length) sections.unshift(alerts.map(a => '- ' + a).join('\n'));
  sections.unshift('## 📊 Test Report');
  sections.push([
    runUrl && `[📄 Workflow Summary](${runUrl})`,
    downloadUrl && `[📦 Download Report](${downloadUrl})`,
  ].filter(Boolean).join(' · '));
  return sections.filter(Boolean).join('\n\n');
}
