import { isDeepStrictEqual } from 'node:util';
import { text, table, details, sectionHeading } from './markdown.mjs';

function measurement(key, metric, value, before, confirmed, disputed, thresholds) {
  const { direction, unit } = metric;
  if (!['higher', 'lower'].includes(direction) || !unit) throw new Error('Invalid metric definition');
  const digits = Math.max(Math.abs(before ?? 0), Math.abs(value)) < 1 ? 4 : 2;
  const format = n => n == null ? '—' : n.toFixed(digits) + ' ' + text(unit);
  const cells = format(before) + ' | ' + format(value);
  const base = before == null ? null : Number(before.toFixed(digits));
  const delta = base == null ? null : Number((Number(value.toFixed(digits)) - base).toFixed(digits));
  const percent = base ? delta / Math.abs(base) * 100 : null;
  // Use the raw medians for the same strict comparisons as the collector.
  const gain = (direction === 'lower' ? -1 : 1) * (percent ?? 0);
  const significant = percent != null && Math.abs(value - before) > thresholds.absolute
    && Math.abs(value - before) > Math.abs(before) * thresholds.ratio;
  const regression = significant && gain < 0 && confirmed;
  const unstable = percent != null && disputed && !regression;
  const improved = significant && gain > 0 && !unstable;
  const icon = regression ? '🔴' : unstable ? '🟡' : improved ? '🟢' : '⚪';
  const change = percent == null ? '—' : icon + ' ' + (percent > 0 ? '+' : '') + percent.toFixed(2) + '%';
  return { key, cells, gain, change, regression, unstable, improved, comparable: percent != null };
}

export function benchmarkSection({
  stress, description, data, definitions, limit, showUnchanged, base, thresholdPercent, thresholdAbsolute,
}) {
  const thresholds = {
    ratio: thresholdPercent == null ? data.threshold?.ratio ?? 0.15 : thresholdPercent / 100,
    absolute: thresholdAbsolute ?? data.threshold?.milliseconds ?? 5,
  };
  if (!Object.values(thresholds).every(n => Number.isFinite(n) && n >= 0)) {
    throw new Error('Benchmark thresholds must be non-negative finite numbers');
  }
  const { baseline, current } = data;
  if (!current?.scenarios) throw new Error('Missing performance.current.scenarios');
  const comparable = current.profile && Object.keys(current.profile).length > 0
    && isDeepStrictEqual(baseline?.profile, current.profile);
  const candidates = [];
  const all = [];
  const counts = new Map();
  const scenarios = Object.entries(current.scenarios);
  if (!scenarios.length) throw new Error('No matching performance metrics');
  for (const [id, result] of scenarios) {
    const name = text(id);
    const previous = comparable ? baseline.scenarios?.[id]?.median : null;
    const load = Number.isFinite(result.load) ? result.load : 0;
    const regressions = result.regressions ?? [];
    if (!Array.isArray(regressions)) throw new Error('Expected an array of confirmed regressions');
    const unstable = result.unstable ?? [];
    if (!Array.isArray(unstable) || unstable.some(key => typeof key !== 'string')) {
      throw new Error('Expected an array of unstable metric names');
    }
    const metrics = [];
    for (const [key, metric] of Object.entries(definitions)) {
      const value = result.median?.[key];
      if (!Number.isFinite(value)) continue;
      const before = Number.isFinite(previous?.[key]) ? previous[key] : null;
      metrics.push(measurement(key, metric, value, before, regressions.includes(key), unstable.includes(key), thresholds));
    }
    const record = status => counts.set(status, (counts.get(status) ?? 0) + 1);
    if (result.error || !metrics.length) {
      const timeout = /timeout|timed out/i.test(result.error);
      const status = !result.error ? '⚠️ No matching metrics' : timeout ? '❌ Timeout' :
        /\boom\b|out of memory/i.test(result.error) ? '❌ OOM' : '❌ Failed';
      record(!result.error ? 'incomplete' : timeout ? 'timeout' : 'failed');
      const row = stress ? `| ${name} | — | — | ${status} |` : `| ${name} | — | ${status} | — |`;
      all.push(row);
      candidates.push({ row, priority: 0, load, gain: 0 });
      continue;
    }
    const ranked = metrics.toSorted((a, b) => {
      if (a.regression !== b.regression) return a.regression || a.unstable ? -1 : 1;
      if (a.unstable !== b.unstable) return a.unstable ? -1 : 1;
      if (a.improved !== b.improved) return a.improved ? -1 : 1;
      if (a.comparable !== b.comparable) return a.comparable ? -1 : 1;
      return a.regression || a.unstable ? a.gain - b.gain : b.gain - a.gain;
    });
    const primary = ranked[0];
    if (primary.regression) record('regressed');
    else if (!metrics.some(m => m.comparable)) record('uncompared');
    else if (primary.unstable) record('unstable');
    else if (primary.improved) record('improved');
    else record('stable');

    // Keep complete details in configured order and only one summary row per scenario.
    for (const m of metrics) {
      const label = name + ' · ' + text(m.key);
      const row = `| ${label} | ${m.cells} | ${m.change}${m.regression ? ' Regression' : m.unstable ? ' Unstable' : ''} |`;
      all.push(row);
      if (m !== primary || (!m.regression && !m.unstable && !m.improved && !showUnchanged)) continue;
      candidates.push({ row, priority: m.regression ? 1 : m.unstable ? 2 : m.improved ? 3 : 4, load, gain: m.gain });
    }
  }
  candidates.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (stress && a.priority !== 1) return b.load - a.load;
    if (a.priority === 1 || a.priority === 2) return a.gain - b.gain;
    return b.gain - a.gain;
  });
  const hidden = candidates.slice(limit).filter(item => item.priority < 3).length;
  const title = stress ? '🔥 Stress tests' : '⏱️ Performance';
  const count = scenarios.length;
  const summary = [count + (count === 1 ? ' scenario' : ' scenarios'),
    ...['failed', 'timeout', 'incomplete', 'regressed', 'unstable', 'improved', 'stable', 'uncompared']
      .filter(status => counts.has(status)).map(status => counts.get(status) + ' ' + status)].join(' · ');
  return [
    sectionHeading(title, description), summary,
    !comparable && 'No matching baseline profile.',
    !candidates.length && counts.size === 1 && counts.has('stable') && '✅ No significant changes',
    hidden && `⚠️ ${hidden} more flagged rows in the full report.`,
    candidates.length && table('Scenario · median', base, candidates.slice(0, limit).map(item => item.row),
      false, 'Change'),
    details(`View all ${stress ? 'stress' : 'performance'} results (${all.length})`,
      table('Scenario · median', base, all, false, 'Change')),
  ].filter(Boolean).join('\n\n');
}
