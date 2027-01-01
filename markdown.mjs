export function text(value) {
  return String(value).replace(/[\r\n]+/g, ' ').replace(/[&<>|`*_\[\]@\\]/g, c => `&#${c.charCodeAt(0)};`);
}

export function sectionHeading(title, description) {
  const note = description?.trim();
  if (!note) return '### ' + title;
  const plain = text(note).replace(/^(?:[#+-]|\d+[.)])|~/g, token =>
    token.slice(0, -1) + '&#' + token.charCodeAt(token.length - 1) + ';');
  return '### ' + title + '\n\n> ' + plain;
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
