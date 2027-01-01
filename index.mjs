import { summaryOnly } from './markdown.mjs';
import { appendFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { renderReport } from './report.mjs';
import { coverage, loadSuite, optional, read } from './data.mjs';
import { publish } from './comment.mjs';

const env = process.env;
const input = key => env['INPUT_' + key.toUpperCase()]?.trim();

function url(value) {
  if (!value) return undefined;
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:') throw new Error('Expected HTTPS URL');
  return parsed.href.replace(/[()]/g, encodeURIChar).replace(/\/$/, '');
}

function encodeURIChar(char) {
  return char === '(' ? '%28' : '%29';
}

const event = read(env.GITHUB_EVENT_PATH) ?? {};
const repository = env.GITHUB_REPOSITORY;
const action = env.GITHUB_ACTION_REPOSITORY;
const ref = env.GITHUB_ACTION_REF;
const automatic = action && ref && env.GITHUB_SERVER_URL === 'https://github.com'
  ? `https://raw.githubusercontent.com/${action}/${ref}` : undefined;
const runUrl = env.GITHUB_RUN_ID && `${env.GITHUB_SERVER_URL}/${repository}/actions/runs/${env.GITHUB_RUN_ID}`;
const report = renderReport({
  coverageDescription: input('coverage-description'),
  performanceDescription: input('performance-description'),
  stressDescription: input('stress-description'),
  current: coverage(read(input('coverage'))),
  suites: JSON.parse(input('suites') || '[]').map(loadSuite),
  thresholdPercent: input('threshold-percent') ? Number(input('threshold-percent')) : undefined,
  thresholdAbsolute: input('threshold-absolute') ? Number(input('threshold-absolute')) : undefined,
  performanceLimit: Number(input('performance-limit') || 5),
  stressLimit: Number(input('stress-limit') || 5),
  showUnchanged: input('show-unchanged') === 'true',
  stress: read(input('stress')),
  baseline: coverage(optional(input('baseline'))),
  tests: read(input('tests')),
  base: input('base') || event.pull_request?.base.ref || 'Baseline',
  groups: JSON.parse(input('groups') || '{}'),
  performance: read(input('performance')),
  definitions: input('metrics') ? JSON.parse(input('metrics')) : undefined,
  assets: input('assets') === 'off' ? undefined : url(input('assets') || automatic),
  runUrl: url(runUrl),
  downloadUrl: url(input('download')),
});

const body = Buffer.byteLength(report) > 480000 ? summaryOnly(report) : report;
const summary = Buffer.byteLength(report) > 1000000 ? body : report;
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary + '\n');
else console.log(body);
if (env.GITHUB_OUTPUT) {
  const delimiter = randomUUID();
  appendFileSync(env.GITHUB_OUTPUT, `body<<${delimiter}\n${body}\n${delimiter}\n`);
}
if (input('comment') === 'true' && env.GITHUB_EVENT_NAME === 'pull_request') {
  await publish({
    event, repository, body: body.length > 65000 ? summaryOnly(body) : body, api: env.GITHUB_API_URL,
    token: input('token'), marker: input('marker') || 'test-report',
  });
}
