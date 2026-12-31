import assert from 'node:assert/strict';
import test from 'node:test';
import { publish } from './comment.mjs';

test('creates once, updates the matching bot comment, skips stale commits and forks', async () => {
  const pr = { number: 7, head: { sha: 'a1234567', repo: { full_name: 'demo/ui' } } };
  const args = {
    event: { pull_request: pr }, repository: 'demo/ui', api: 'https://api.github.com',
    token: 'test', marker: 'ui', body: 'Coverage',
  };
  const comments = [{ user: { login: 'other' }, body: '<!-- ui -->' }];
  const writes = [];
  let sha = pr.head.sha;
  const mock = async (url, options) => {
    if (url.includes('/pulls/')) return Response.json({ state: 'open', head: { sha } });
    if (options.method === 'GET') return Response.json(comments);
    writes.push(options.method + ' ' + new URL(url).pathname);
    comments.push({ id: 42, user: { login: 'github-actions[bot]' }, ...JSON.parse(options.body) });
    return Response.json({});
  };
  await publish(args, mock);
  await publish(args, mock);
  sha = 'newer';
  await publish(args, mock);
  pr.head.repo.full_name = 'fork/ui';
  await publish(args, () => assert.fail('fork must not post'));
  assert.deepEqual(writes, ['POST /repos/demo/ui/issues/7/comments', 'PATCH /repos/demo/ui/issues/comments/42']);
});

test('runner writes the same Markdown to summary and step output', async t => {
  const { mkdtempSync, readFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const dir = mkdtempSync(join(tmpdir(), 'test-report-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const summary = join(dir, 'summary');
  const output = join(dir, 'output');
  execFileSync(process.execPath, ['index.mjs'], { env: {
    GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output,
    'INPUT_THRESHOLD-PERCENT': '10', 'INPUT_THRESHOLD-ABSOLUTE': '6',
    INPUT_PERFORMANCE: 'examples/performance.json', INPUT_METRICS: readFileSync('examples/metrics.json', 'utf8'),
  } });
  const body = readFileSync(summary, 'utf8');
  assert.match(body, /🟢 \+14.00%/);
  assert.ok(readFileSync(output, 'utf8').includes(body));
});
