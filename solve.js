function lines(text) {
  const rows = text.split('\n');
  const bare = rows.at(-1) !== '';
  if (!bare) rows.pop();
  return {rows, bare};
}

function intern(doc, dictionary, bareDictionary) {
  const ids = new Int32Array(doc.rows.length);
  for (let i = 0; i < ids.length; ++i) {
    const bare = doc.bare && i + 1 === ids.length;
    const table = bare ? bareDictionary : dictionary;
    const key = doc.rows[i];
    let id = table.get(key);
    if (id === undefined) {
      id = bare ? -table.size - 1 : table.size + 1;
      table.set(key, id);
    }
    ids[i] = id;
  }
  return ids;
}

// A row records the furthest consumed old position on each reachable diagonal.
// The cell uses [position + 1], reserving zero for an unreachable diagonal.
function differences(a, b, prefix, n, m) {
  if (!m || !n) return n || m ? [[prefix, prefix, n, m]] : [];
  const Row = n < 65535 ? Uint16Array : Uint32Array;
  const history = [Row.of(1)];
  let prev = history[0];
  let finalDepth = 0;
  search:
  for (let d = 1; d <= n + m; ++d) {
    const curr = new Row(d + 1);
    history.push(curr);
    // q is the number of deletion steps; d-q is the number of insertions.
    for (let q = Math.max(0, d - m), end = Math.min(d, n); q <= end; ++q) {
      const k = 2 * q - d;
      const left = q ? prev[q - 1] : 0;
      const top = q < d ? prev[q] : 0;
      const del = left && left <= n ? left + 1 : 0;
      const ins = top && top - 1 - k <= m ? top : 0;
      let x = Math.max(del, ins) - 1;
      if (x < 0) continue;
      let y = x - k;
      while (x < n && y < m && a[prefix + x] === b[prefix + y]) { ++x; ++y; }
      curr[q] = x + 1;
      if (x === n && y === m) {
        finalDepth = d;
        break search;
      }
    }
    prev = curr;
  }
  let x = n;
  let y = m;
  const changes = [];
  let last;
  for (let d = finalDepth; d > 0; --d) {
    const k = x - y;
    const q = (d + k) / 2;
    const row = history[d - 1];
    const left = q ? row[q - 1] : 0;
    const top = q < d ? row[q] : 0;
    const del = left && left <= n ? left + 1 : 0;
    const ins = top && top - 1 - k <= m ? top : 0;
    const remove = del >= ins;
    const editX = (remove ? left : top) - 1;
    const editY = editX - k + (remove ? 1 : -1);
    const ox = prefix + editX;
    const ny = prefix + editY;
    if (last && ox + Number(remove) === last[0] && ny + Number(!remove) === last[1]) {
      last[0] = ox; last[1] = ny;
      ++last[remove ? 2 : 3];
    } else {
      last = [ox, ny, Number(remove), Number(!remove)];
      changes.push(last);
    }
    x = editX;
    y = editY;
  }
  return changes.reverse();
}

function emit(output, prefix, doc, index) {
  output.push(prefix, doc.rows[index], doc.bare && index === doc.rows.length - 1 ? '\n%\n' : '\n');
}

function patch(changes, old, neu) {
  const n = old.rows.length, m = neu.rows.length;
  const body = [];
  let h = 0, dels = 0, ins = 0;
  for (let first = 0; first < changes.length;) {
    let last = first;
    while (last + 1 < changes.length && changes[last + 1][0] - changes[last][0] - changes[last][2] <= 6) ++last;
    const a = changes[first], b = changes[last];
    const before = Math.min(3, a[0]);
    const after = Math.min(3, n - b[0] - b[2]);
    let pos = a[0] - before;
    const startB = a[1] - before;
    const endA = b[0] + b[2] + after, endB = b[1] + b[3] + after;
    body.push(`@ ${pos + 1} ${endA - pos} ${startB + 1} ${endB - startB}\n`);
    for (let group = first; group <= last; ++group) {
      const [i, j, numDel, numIns] = changes[group];
      while (pos < i) emit(body, '=', old, pos++);
      for (let p = 0; p < numDel; ++p) emit(body, '-', old, pos++);
      for (let p = 0; p < numIns; ++p) emit(body, '+', neu, j + p);
      dels += numDel; ins += numIns;
    }
    while (pos < endA) emit(body, '=', old, pos++);
    ++h;
    first = last + 1;
  }
  return `makefun-diff/1 old=${n} new=${m} hunks=${h} deleted=${dels} inserted=${ins}\n` + body.join('');
}

export function run(input) {
  if (!input || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('Expected old and new strings');
  }
  const old = lines(input.old), neu = lines(input.new);
  const dictionary = new Map(), bareDictionary = new Map();
  const a = intern(old, dictionary, bareDictionary), b = intern(neu, dictionary, bareDictionary);
  let prefix = 0, n = a.length, m = b.length;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) ++prefix;
  while (n > prefix && m > prefix && a[n - 1] === b[m - 1]) { --n; --m; }
  return patch(differences(a, b, prefix, n - prefix, m - prefix), old, neu);
}
