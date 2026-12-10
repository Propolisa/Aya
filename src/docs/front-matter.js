// A Markdown page's YAML front matter, in the subset the manual uses: `key: value` scalars, `[a, b]` lists and block
// lists of `- item` lines. Returns { data, body }; a page without front matter has empty data.
const scalar = (text) => text.trim().replace(/^(["'])(.*)\1$/, '$2');

export function frontMatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { data: {}, body: text };
  const data = {};
  let list = null;
  for (const line of match[1].split(/\r?\n/)) {
    const item = line.match(/^\s+-\s+(.*)$/);
    const entry = line.match(/^(\w+):\s*(.*)$/);
    if (item && list) list.push(scalar(item[1]));
    else if (entry) {
      const [, key, value] = entry, flow = value.match(/^\[(.*)\]$/);
      list = value ? null : [];
      data[key] = flow ? flow[1].split(',').map(scalar).filter(Boolean) : value ? scalar(value) : list;
    } else if (line.trim()) throw Error(`front matter: cannot read "${line}"`);
  }
  return { data, body: text.slice(match[0].length) };
}
