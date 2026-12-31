// Exercise this repository's own code. No fabricated baseline or pass counts.
import { run } from 'node:test';
import { readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename } from 'node:path';
import { cpus } from 'node:os';
import { pathToFileURL } from 'node:url';
const { renderReport } = await import(pathToFileURL(process.cwd() + '/report.mjs'));

const dir = process.argv[2] || 'results';
mkdirSync(dir, { recursive: true });
const save = (name, data) => writeFileSync(dir + '/' + name + '.json', JSON.stringify(data));
const files = readdirSync('.').filter(path => path.endsWith('.test.mjs'));
for await (const { type, data } of run({ files, coverage: true })) {
  if (type === 'test:fail') console.error(data.name, data.details.error);
  if (type === 'test:summary' && !data.file) {
    save('tests', { ...data.counts, files: files.length, success: data.success });
    if (!data.success) process.exitCode = 1;
  }
  if (type !== 'test:coverage') continue;
  const summary = { total: {} };
  for (const file of data.summary.files) {
    if (file.path.endsWith('.test.mjs') || basename(file.path) === 'collect.mjs') continue;
    const row = summary['src/' + basename(file.path)] = {};
    for (const name of ['Line', 'Function', 'Branch']) {
      const key = name === 'Branch' ? 'branches' : name.toLowerCase() + 's';
      const metric = row[key] = { total: file['total' + name + 'Count'], covered: file['covered' + name + 'Count'] };
      const sum = summary.total[key] ??= { total: 0, covered: 0 };
      sum.covered += metric.covered;
      sum.total += metric.total;
    }
  }
  save('coverage', summary);
}

function measure(size) {
  const row = { lines: { covered: 75, total: 100 } };
  const current = { total: row };
  for (let i = 0; i < size; i++) current['src/component-' + i + '/index.js'] = row;
  const render = () => renderReport({ current, groups: { src: 'Components' } });
  const iterations = Math.max(2, Math.ceil(2400 / size));
  const batch = () => {
    const start = performance.now();
    for (let i = 0; i < iterations; i++) render();
    return (performance.now() - start) / iterations;
  };
  batch();
  const samples = Array.from({ length: 9 }, batch).sort((a, b) => a - b);
  return { load: size, median: { renderMs: samples[4] } };
}

for (const [suite, sizes] of [
  ['performance', [8, 16, 24, 48, 96, 192]],
  ['stress', [250, 500, 1000, 2000, 4000, 8000]],
]) {
  const profile = { suite, sizes, samples: 9, node: process.version, cpu: cpus()[0].model };
  const scenarios = Object.fromEntries(sizes.map(size => [size + ' components', measure(size)]));
  save(suite, { profile, scenarios });
}
