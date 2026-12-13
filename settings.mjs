function code(line) {
  let out = "";
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "-" && line[i + 1] === "-") break;
    else out += ch;
  }
  return out;
}

export function scanSettings(source) {
  const lines = source.split(/\r?\n/);
  const groups = new Map();
  let depth = 0;
  let table = -1;
  let group = null;
  let key = null;
  lines.forEach((line, i) => {
    const start = depth;
    const text = code(line);
    if (start === 0 && table < 0 && /^\s*return\s*\{/.test(text)) table = i;
    if (start === 1) {
      const m = /^\s*([A-Za-z_]\w*)\s*=\s*\{/.exec(text);
      if (m) {
        group = { name: m[1], open: i, close: -1, keys: new Map() };
        groups.set(m[1], group);
      }
    }
    if (start === 2 && group) {
      const m = /^\s*([A-Za-z_]\w*)\s*=/.exec(text);
      if (m) {
        key = { name: m[1], from: i, to: i };
        group.keys.set(m[1], key);
      }
    }
    for (const ch of text) {
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
    }
    if (key && depth <= 2) {
      key.to = i;
      key = null;
    }
    if (group && start >= 2 && depth <= 1) {
      group.close = i;
      group = null;
    }
  });
  return { lines, groups, table };
}

export function mergeSettings(yours, defaults) {
  const mine = scanSettings(yours);
  const theirs = scanSettings(defaults);
  const added = [];
  const inserts = [];
  const newGroups = [];
  for (const [name, group] of theirs.groups) {
    const have = mine.groups.get(name);
    if (!have) {
      if (group.close < 0) continue;
      newGroups.push(...theirs.lines.slice(group.open, group.close + 1));
      added.push(...[...group.keys.keys()].map((k) => `${name}.${k}`));
      continue;
    }
    const missing = [...group.keys.values()].filter((k) => !have.keys.has(k.name));
    if (missing.length === 0) continue;
    inserts.push({ at: have.open + 1, lines: missing.flatMap((k) => theirs.lines.slice(k.from, k.to + 1)) });
    added.push(...missing.map((k) => `${name}.${k.name}`));
  }
  if (newGroups.length && mine.table >= 0) inserts.push({ at: mine.table + 1, lines: newGroups });
  else if (newGroups.length) return { source: yours, added: [], unreadable: true };
  const lines = [...mine.lines];
  inserts.sort((a, b) => b.at - a.at);
  for (const { at, lines: block } of inserts) lines.splice(at, 0, ...block);
  return { source: lines.join("\n"), added, unreadable: false };
}
