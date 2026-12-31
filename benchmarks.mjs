import { isDeepStrictEqual } from 'node:util';
import { text, table, details } from './markdown.mjs';

function measurement(key, metric, value, before, regression) {
  const { direction, unit } = metric;
  if (!['higher', 'lower'].includes(direction) || !unit) throw new Error('Invalid metric definition');
  const digits = Math.max(Math.abs(before ?? 0), Math.abs(value)) < 1 ? 4 : 2;
  const format = n => n == null ? '—' : n.toFixed(digits) + ' ' + text(unit);
  const cells = format(before) + ' | ' + format(value);
  const base = before == null ? null : Number(before.toFixed(digits));
  const delta = base == null ? null : Number((Number(value.toFixed(digits)) - base).toFixed(digits));
  const percent = base ? delta / Math.abs(base) * 100 : null;
  const gain = (direction === 'lower' ? -1 : 1) * (percent ?? 0);
  const change = percent == null ? '—' : (gain > 0 ? '🟢 ' : gain < 0 ? '🔴 ' : '') +
    (percent > 0 ? '+' : '') + percent.toFixed(2) + '%';
  return { key, cells, gain, change, regression, unchanged: delta === 0 };
}

export function benchmarkSection({ stress, data, definitions, limit, showUnchanged, base }) {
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
    const metrics = [];
    for (const [key, metric] of Object.entries(definitions)) {
      const value = result.median?.[key];
      if (!Number.isFinite(value)) continue;
      const before = Number.isFinite(previous?.[key]) ? previous[key] : null;
      metrics.push(measurement(key, metric, value, before, regressions.includes(key)));
    }
    const record = status => counts.set(status, (counts.get(status) ?? 0) + 1);
    if (result.error || !metrics.length) {
      const timeout = /timeout|timed out/i.test(result.error);
      const status = !result.error ? '⚠️ No matching metrics' : timeout ? '❌ Timeout' :
        /\boom\b|out of memory/i.test(result.error) ? '❌ OOM' : '❌ Failed';
      record(!result.error ? 'incomplete' : timeout ? 'timeout' : 'failed');
      const row = stress ? `| ${name} | — | — | ${status} |` : `| ${name} | — | ${status} | — |`;
      all.push(`| ${name} | — | ${status} | — |`);
      candidates.push({ row, priority: 0, load, gain: 0 });
      continue;
    }
    const regressed = regressions.length > 0;
    const better = metrics.some(m => m.gain > 0);
    const worse = metrics.some(m => m.gain < 0);
    const unchanged = metrics.every(m => m.unchanged);
    if (regressed) record('regressed');
    else if (stress) record('passed');
    else if (unchanged) record('unchanged');
    else if (better && worse) record('mixed');
    else if (better) record('improved');
    else if (worse) record('worse');
    else record('uncompared');
    // A stress summary has one row per workload. Prefer the affected metric.
    const primary = metrics.find(m => m.regression) ?? metrics[0];
    for (const m of metrics) {
      const flagged = m.regression || (regressed && m === primary);
      const label = name + ' · ' + text(m.key);
      const note = flagged ? ' ⚠️ regression in ' + regressions.map(text).join(', ') : '';
      const row = `| ${label} | ${m.cells} | ${m.change}${note} |`;
      all.push(row);
      if (stress && m !== primary) continue;
      if (!flagged && !showUnchanged && (stress ? unchanged : m.unchanged)) continue;
      const status = flagged ? '🔴 Regression' : '✅ Pass';
      candidates.push({
        row: stress ? `| ${label} | ${m.cells} | ${status} |` : row,
        priority: flagged ? 1 : 2, load, gain: m.gain,
      });
    }
  }
  candidates.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (stress) return b.load - a.load;
    if (a.priority === 1 || (a.gain < 0 && b.gain < 0)) return a.gain - b.gain;
    return b.gain - a.gain;
  });
  const hidden = candidates.slice(limit).filter(item => item.priority < 2).length;
  const title = stress ? '🔥 Stress tests' : '⏱️ Performance';
  const count = scenarios.length;
  const summary = [count + (count === 1 ? ' scenario' : ' scenarios'),
    ...Array.from(counts, ([status, n]) => n + ' ' + status)].join(' · ');
  return [
    '### ' + title, summary,
    !comparable && 'No matching baseline profile.',
    hidden && `⚠️ ${hidden} more flagged rows in the full report.`,
    candidates.length && table('Scenario · median', base, candidates.slice(0, limit).map(item => item.row),
      false, stress ? 'Status' : 'Change'),
    details(`View all ${stress ? 'stress' : 'performance'} results (${all.length})`,
      table('Scenario · median', base, all, false, 'Change')),
  ].filter(Boolean).join('\n\n');
}
