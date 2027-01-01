export function text(value) {
  return String(value).replace(/[\r\n]+/g, ' ').replace(/[&<>|`*_\[\]@\\]/g, c => `&#${c.charCodeAt(0)};`);
}

function descriptionText(value) {
  if (!['string', 'number', 'boolean'].includes(typeof value)) return '';
  // Collapse line breaks and control characters without removing emoji joiners.
  const line = String(value).replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]+/gu, ' ').trim();
  // Apply the limit before Markdown escaping, without splitting surrogate pairs.
  const note = line.match(/^.{0,500}/u)[0].trimEnd();
  return text(note).replace(/^(?:[#+-]|\d+[.)](?=\s|$))|~/g, token =>
    token.slice(0, -1) + '&#' + token.charCodeAt(token.length - 1) + ';');
}

export function sectionHeading(title, description) {
  const note = descriptionText(description);
  return '### ' + title + (note ? '\n\n> ' + note : '');
}

export function table(label, base, rows, withProgress = false, last = "Change (pp)") {
  const first = withProgress ? `${label} | Progress` : label;
  const align = withProgress ? ':--- | :---' : ':---';
  return [`| ${first} | ${base} | Current | ${last} |`, `| ${align} | ---: | ---: | ---: |`, ...rows].join('\n');
}

export function details(title, rows) {
  return `<details>\n<summary>${title}</summary>\n\n${rows}\n\n</details>`;
}

// Folded Markdown still counts towards GitHub's size limits.
export function summaryOnly(report) {
  let depth = 0;
  const lines = report.split('\n').filter(line => {
    if (line === '<details>') depth++;
    const visible = depth === 0;
    if (line === '</details>') depth--;
    return visible;
  });
  if (!report.includes('<details>')) return report;
  return lines.join('\n').replace(/\n{3,}/g, '\n\n') + '\n\n_Details omitted due to size limits._';
}
