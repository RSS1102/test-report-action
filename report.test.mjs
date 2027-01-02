import assert from 'node:assert/strict';
import test from 'node:test';
import { renderReport } from './report.mjs';
import groups from './examples/groups.json' with { type: 'json' };

const tests = { passed: 12, files: 3 };
function counts(covered, total) {
  const metric = { covered, total };
  return { lines: metric, functions: metric, statements: metric, branches: metric };
}
const root = '/project/packages/tvision-charts/src';
const current = {
  total: counts(7, 10),
  [`${root}/widget/chartLine/a.ts`]: counts(1, 1),
  [`${root}/widget/chartLine/sub/b.ts`]: counts(4, 7),
  [`${root}/component/legend/c.ts`]: counts(2, 2),
};
const baseline = {
  total: counts(5, 10),
  [`${root}/widget/chartLine/a.ts`]: counts(4, 5),
  [`${root}/widget/old/d.ts`]: counts(1, 5),
};

test('aggregates by line counts and preserves added and removed components', () => {
  const body = renderReport({ groups, tests, current, baseline, runUrl: 'run', downloadUrl: 'zip' });
  assert.match(body, /12 tests passed · 3 test files/);
  assert.ok(body.includes('| Lines | 50.00% | 70.00% | 🟢 +20.00 |'));
  assert.ok(body.includes('| chartLine | 80.00% | 62.50% | 🔴 -17.50 |'));
  assert.ok(body.includes('| old | 20.00% | — | — |'));
  assert.ok(body.includes('| legend | — | 100.00% | — |'));
  assert.match(body, /Chart Components \(2\)/);
  assert.match(body, /Shared Components \(1\)/);
  assert.match(body, /Workflow Summary\]\(run\).*Download Report\]\(zip\)/);
  assert.doesNotMatch(body, /Performance/);
});

test('missing baseline and empty counts are not zero coverage', () => {
  const body = renderReport({ groups, tests, current: { total: counts(0, 0) } });
  assert.match(body, /Baseline unavailable/);
  assert.ok(body.includes('| Branches | — | — | — |'));
  assert.doesNotMatch(body, /NaN|Infinity|<details>/);
});

test('elapsed time uses the opposite direction and requires a matching profile', () => {
  const sample = (cpu, firstDrawMs) => ({
    profile: { cpu, samples: 5 },
    scenarios: { line: { median: { firstDrawMs } }, map: { error: 'timeout' } },
  });
  const compare = cpu => renderReport({ groups, tests, current, baseline, performance: {
    baseline: sample('a', 12), current: sample(cpu, 10),
  } });
  assert.match(compare('a'), /12.00 ms \| 10.00 ms \| ⚪ -16.67%/);
  assert.match(compare('a'), /❌ Timeout/);
  assert.match(compare('b'), /No matching baseline profile/);
  assert.doesNotMatch(compare('b'), /12.00 ms/);
});

test('component bars use current line coverage and keep exact percentages in text', () => {
  const assets = 'https://example.org/scripts/testing';
  for (const [value, x, y] of [
    [0, '100.00', 0], [3.73, '96.27', 0], [69.99, '30.01', 0], [70, '30.00', 10],
    [89.99, '10.01', 10], [90, '10.00', 20], [99.99, '0.01', 20], [100, '0.00', 20],
  ]) {
    const metric = counts(Math.round(value * 100), 10000);
    const body = renderReport({ groups, tests, baseline, assets, current: {
      total: metric, [`${root}/widget/chartLine/a.ts`]: metric,
    } });
    const row = body.split('\n').find(line => line.startsWith('| chartLine |'));
    assert.equal(row.match(/<img /g).length, 1);
    assert.ok(row.includes(`${assets}/progress.svg#svgView(viewBox(${x},${y},100,10))" width="100" height="10"`));
    assert.ok(row.includes(`| ${value.toFixed(2)}% |`));
    assert.ok(body.includes('| old | — | 20.00% | — | — |'));
    assert.doesNotMatch(body.split('<details>')[0], /<img|Progress/);
  }
});

test('other projects can group Windows and Linux paths without a TVision dependency', () => {
  const body = renderReport({
    current: {
      total: counts(4, 5),
      'D:\\repo\\packages\\ui\\Button\\index.ts': counts(1, 2),
      '/runner/packages/ui/Button/style.ts': counts(3, 3),
    },
    groups: { 'packages/ui': 'UI library' },
  });
  assert.match(body, /UI library \(1\)/);
  assert.ok(body.includes('| Button | — | 80.00% | — |'));
});

test('a standalone benchmark can include throughput and durations', () => {
  const sample = fps => ({ profile: { samples: 5 }, scenarios: { render: { median: { fps } } } });
  const body = renderReport({
    performance: { current: sample(60), baseline: sample(50) },
    definitions: { fps: { direction: 'higher', unit: 'fps' } },
  });
  assert.match(body, /60.00 fps \| 🟢 \+20.00%/);
  assert.doesNotMatch(body, /Coverage|Progress/);
});

test('sub-millisecond timing changes agree with the displayed values', () => {
  const run = value => ({ profile: { cpu: 'a' }, scenarios: { chart: { median: { drawMs: value } } } });
  const body = renderReport({ performance: { baseline: run(0.034), current: run(0.026) } });
  assert.ok(body.includes('0.0340 ms | 0.0260 ms | ⚪ -23.53%'));
});

function pair(scenarios, value = 100) {
  const profile = { cpu: 'test' };
  return {
    current: { profile, scenarios },
    baseline: { profile, scenarios: Object.fromEntries(Object.keys(scenarios).map(id =>
      [id, { median: { drawMs: value, interactionMs: value } }])) },
  };
}

test('both summaries are bounded and keep complete details', () => {
  const data = pair(Object.fromEntries(Array.from({ length: 9 }, (_, i) =>
    ['size' + i, { load: i, median: { drawMs: 100 - i, interactionMs: 100 } }])));
  const body = renderReport({ performance: data, stress: data, current, baseline, thresholdPercent: 0, thresholdAbsolute: 0 });
  const visible = body.replace(/<details>[^]*?<\/details>/g, '');
  assert.match(visible, /Change \(pp\)/);
  assert.equal(visible.match(/^\| size/gm).length, 10);
  assert.doesNotMatch(visible, /size3|interactionMs/);
  assert.match(body, /View all stress results \(18\)/);
  assert.match(body, /size0 · interactionMs/);
  assert.match(visible, /size8.*-8.00%[^]*size7/);
  assert.match(visible, /9 scenarios · 8 improved · 1 stable/);
});

test('errors and explicit regressions take precedence, with hidden alerts counted', () => {
  const data = pair({
    good: { median: { drawMs: 1 } },
    slow: { median: { interactionMs: 90, drawMs: 140 }, regressions: ['drawMs'] },
    large: { error: 'OOM' }, late: { error: 'timeout' },
  });
  const body = renderReport({ performance: data, performanceLimit: 1, stress: data, stressLimit: 3 });
  const visible = body.replace(/<details>[^]*?<\/details>/g, '');
  assert.match(visible, /2 more flagged rows/);
  assert.match(visible, /OOM[^]*Timeout[^]*slow · drawMs .*🔴 \+40\.00% Regression/);
  assert.doesNotMatch(visible, /good ·/);
});

test('zero baseline, missing metrics, unchanged filter and limits', () => {
  const performance = pair({ same: { median: { drawMs: 0 } }, next: { median: { drawMs: 2 } }, missing: {} }, 0);
  const body = showUnchanged => renderReport({ performance, showUnchanged }).split('<details>')[0];
  assert.doesNotMatch(body(false), /same ·|NaN|Infinity/);
  assert.match(body(true), /same ·/);
  assert.match(body(false), /No matching metrics/);
  assert.throws(() => renderReport({ performance, stressLimit: 0 }), /positive integer/);
});

test('oversized reports retain the summary and links without dangling details', async () => {
  const { summaryOnly } = await import('./markdown.mjs');
  const stress = pair(Object.fromEntries(Array.from({ length: 1500 }, (_, load) =>
    ['scenario-' + load, { load, median: { drawMs: 70 } }])));
  const body = renderReport({ suites: [{ name: 'UI', current, groups }], stress, runUrl: 'run' });
  assert.ok(body.length > 65536);
  const short = summaryOnly(body);
  assert.ok(short.length < 65536);
  assert.doesNotMatch(short, /details>|scenario-1494/);
  assert.match(short, /1500 improved[^]*scenario-1499[^]*Workflow Summary/);
});

test('stress uses one change column for percentages, missing baselines and errors', () => {
  const stress = pair({
    faster: { median: { drawMs: 75 } },
    slower: { median: { drawMs: 110 } },
    fresh: { median: { drawMs: 50 } },
    late: { error: 'timeout' },
  });
  delete stress.baseline.scenarios.fresh;
  const body = renderReport({ stress, showUnchanged: true });
  assert.doesNotMatch(body, /Status|✅ Pass/);
  for (const section of body.split('<details>')) {
    assert.ok(section.includes('| Scenario · median | Baseline | Current | Change |'));
    assert.ok(section.includes('| faster · drawMs | 100.00 ms | 75.00 ms | 🟢 -25.00% |'));
    assert.ok(section.includes('| slower · drawMs | 100.00 ms | 110.00 ms | ⚪ +10.00% |'));
    assert.ok(section.includes('| fresh · drawMs | — | 50.00 ms | — |'));
    assert.ok(section.includes('| late | — | — | ❌ Timeout |'));
  }
});

test('stable reports fold both tables, including equality at either boundary', () => {
  const data = pair({
    equalRatio: { median: { drawMs: 85 } },
    notConfirmed: { median: { drawMs: 150 } },
    equalDelta: { median: { drawMs: 5 } },
  });
  data.baseline.scenarios.equalDelta.median.drawMs = 10;
  const body = renderReport({ performance: data, stress: data });
  const summary = body.replace(/<details>[^]*?<\/details>/g, '');
  assert.equal(summary.match(/No significant changes/g).length, 2);
  assert.doesNotMatch(summary, /\||🔴|🟢/);
  assert.match(body, /⚪ -50.00%/);
  assert.match(body, /⚪ \+50.00%/);
});

test('prioritize confirmed regressions and ignore large percentages on small values', () => {
  const data = pair({
    fast: { median: { drawMs: 1, interactionMs: 70 } },
    slow: { median: { drawMs: 125, interactionMs: 40 }, regressions: ['drawMs'] },
    late: { error: 'timeout' },
  });
  data.baseline.scenarios.fast.median.drawMs = 2;
  const body = renderReport({ performance: data, stress: data });
  const visible = body.replace(/<details>[^]*?<\/details>/g, '');
  assert.equal(visible.match(/late .*Timeout[^]*?slow · drawMs .*🔴[^]*?fast · interactionMs .*🟢/g).length, 2);
  assert.doesNotMatch(visible, /fast · drawMs|slow · interactionMs/);
  assert.match(body, /⚪ -50.00%/);
});

test('explicit thresholds override collector defaults and invalid values fail', () => {
  const performance = { ...pair({ x: { median: { drawMs: 90 } } }), threshold: { ratio: 0.05, milliseconds: 2 } };
  assert.match(renderReport({ performance }), /🟢 -10.00%/);
  assert.match(renderReport({ performance, thresholdPercent: 10 }), /⚪ -10.00%/);
  assert.match(renderReport({ performance, thresholdAbsolute: 10 }), /⚪ -10.00%/);
  for (const value of [-1, NaN, Infinity]) {
    assert.throws(() => renderReport({ performance, thresholdPercent: value }), /thresholds/);
    assert.throws(() => renderReport({ performance, thresholdAbsolute: value }), /thresholds/);
  }
  delete performance.baseline;
  assert.doesNotMatch(renderReport({ performance }), /No significant changes|🟢|🔴/);
});

test('confirmation also requires both thresholds, correct direction and matching profiles', () => {
  const performance = pair({
    exact: { median: { drawMs: 115 }, regressions: ['drawMs'] },
    absolute: { median: { drawMs: 15 }, regressions: ['drawMs'] },
  });
  performance.baseline.scenarios.absolute.median.drawMs = 10;
  assert.doesNotMatch(renderReport({ performance }), /🔴/);
  performance.current.scenarios.exact.median.drawMs = 116;
  assert.match(renderReport({ performance }), /🔴 \+16.00% Regression/);
  performance.current.profile = { cpu: 'other' };
  assert.doesNotMatch(renderReport({ performance }), /🔴|🟢|No significant changes/);
});

test('optional descriptions appear as quotes immediately under their own headings', () => {
  const data = { current: { scenarios: { sample: { median: { firstDrawMs: 12 } } } } };
  const report = { current, performance: data, stress: data };
  const body = renderReport({
    ...report, coverageDescription: '  覆盖率  ', performanceDescription: '首绘耗时', stressDescription: '大数据量',
  });
  assert.ok(body.includes('### 🧪 Coverage\n\n> 覆盖率\n\n'));
  assert.ok(body.includes('### ⏱️ Performance\n\n> 首绘耗时\n\n'));
  assert.ok(body.includes('### 🔥 Stress tests\n\n> 大数据量\n\n'));
  assert.equal(body.replace(/^> .*\n\n/gm, ''), renderReport(report));
});

test('blank notes and absent sections stay hidden, and newlines cannot create sections', () => {
  assert.equal(renderReport({ current, coverageDescription: ' \n ', stressDescription: 'unused' }), renderReport({ current }));
  assert.ok(renderReport({ current, coverageDescription: '# title' }).includes('> &#35; title'));
  const body = renderReport({ current, coverageDescription: '说明\r\n<details> @team' });
  assert.ok(body.includes('> 说明 &#60;details&#62; &#64;team'));
});

test('all three description inputs preserve zero and false and stringify numbers', () => {
  const data = { current: { scenarios: { sample: { median: { firstDrawMs: 12 } } } } };
  const body = renderReport({
    current, performance: data, stress: data,
    coverageDescription: 0, performanceDescription: false, stressDescription: 12.5,
  });
  assert.deepEqual(body.match(/^> .+$/gm), ['> 0', '> false', '> 12.5']);
});

test('unsupported values are ignored without calling user-defined conversions', () => {
  const invalid = { toString() { throw new Error('unexpected conversion'); } };
  const original = renderReport({ current });
  for (const value of [null, undefined, [], ['note'], invalid, {}, Symbol(), () => 'note']) {
    assert.equal(renderReport({ current, coverageDescription: value }), original);
  }
});

test('control characters and line separators cannot create extra quote lines', () => {
  const note = '\t中文\r\nEnglish\u0000说明\u0085A\u2028B\u2029C\u202eD\u2069';
  const body = renderReport({ current, coverageDescription: note });
  assert.deepEqual(body.match(/^> .+$/gm), ['> 中文 English 说明 A B C D']);
  assert.equal(renderReport({ current, coverageDescription: '\u0000\u202e\t' }), renderReport({ current }));
});

test('the 500 code point limit is applied before escaping and preserves complete emoji', () => {
  const prefix = '字'.repeat(498) + '&';
  const quote = value => renderReport({ current, coverageDescription: value }).match(/^> (.+)$/m)[1];
  const expected = '字'.repeat(498) + '&#38;📊';
  assert.equal(quote(prefix + '📊'), expected);
  assert.equal(quote('  ' + prefix + '📊' + '多'.repeat(1000)), expected);
  assert.equal(quote('👩‍💻'), '👩‍💻');
});

test('literal Markdown, HTML and mentions stay inside one plain-text quote', () => {
  const body = renderReport({ current, coverageDescription: '1. **粗体**\n@team <b>标题</b> [链接](url) | ~' });
  assert.ok(body.includes('> 1&#46; &#42;&#42;粗体&#42;&#42; &#64;team &#60;b&#62;标题&#60;/b&#62; &#91;链接&#93;(url) &#124; &#126;'));
});

test('unstable metrics outrank improvements but follow confirmed regressions in both summaries', () => {
  const data = pair({
    mixed: { median: { drawMs: 157, interactionMs: 40 }, unstable: ['drawMs'] },
    slow: { median: { drawMs: 120 }, regressions: ['drawMs'], unstable: ['drawMs'] },
    fast: { median: { drawMs: 65 }, unstable: ['drawMs'] },
  });
  for (const suite of ['performance', 'stress']) {
    const body = renderReport({ [suite]: data, [suite + 'Limit']: 2 });
    const summary = body.split('<details>')[0];
    assert.match(summary, /1 regressed · 2 unstable/);
    assert.match(summary, /🔴 \+20.00% Regression.*🟡 \+57.00% Unstable/s);
    assert.match(summary, /1 more flagged/);
    assert.match(body, /🟡 -35.00% Unstable/);
    assert.doesNotMatch(summary, /🟢|No significant changes/);
  }
});

test('unstable requires comparable values and an array of metric names', () => {
  const stress = pair({ x: { median: { drawMs: 140 }, unstable: ['drawMs'] } });
  stress.baseline.profile = { cpu: 'other' };
  assert.doesNotMatch(renderReport({ stress }), /🟡|Unstable/);
  for (const invalid of ['drawMs', [true]]) {
    stress.current.scenarios.x.unstable = invalid;
    assert.throws(() => renderReport({ stress }), /unstable metric names/);
  }
});
