export async function publish({ event, repository, api, token, marker, body }, request = fetch) {
  const pr = event.pull_request;
  if (!pr || pr.head.repo?.full_name !== repository || pr.user?.login === 'dependabot[bot]') return;
  if (!token) throw new Error('Comment publishing needs a token');
  if (!/^[a-z0-9_-]{1,64}$/i.test(marker)) throw new Error('Invalid comment marker');
  const tag = `<!-- ${marker} -->`;
  async function call(path, method = 'GET', content) {
    const response = await request(`${api}/repos/${repository}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: content && JSON.stringify({ body: content }),
    });
    if (!response.ok) throw new Error(`GitHub ${method} ${path} returned ${response.status}`);
    return response.json();
  }

  const path = `issues/${pr.number}/comments`;
  let existing;
  for (let page = 1; ; page++) {
    const comments = await call(`${path}?per_page=100&page=${page}`);
    existing = comments.find(c => c.user?.login === 'github-actions[bot]' && c.body?.startsWith(tag));
    if (existing || comments.length < 100) break;
  }
  const latest = await call(`pulls/${pr.number}`);
  if (latest.state !== 'open' || latest.head.sha !== pr.head.sha) return;
  const content = [tag, body, 'Commit ' + pr.head.sha.slice(0, 7)].join('\n\n');
  if (content.length > 65536) throw new Error('Report exceeds the GitHub comment limit');
  if (existing) return call(`issues/comments/${existing.id}`, 'PATCH', content);
  return call(path, 'POST', content);
}
