// Three-way merge of text files, line by line (like git): when two people changed the same file from the same
// starting version, changes in different places are combined automatically. Only when both changed the same
// lines differently is it a real conflict, which their AIs then merge (see collab_conflicts).

/** For each line of `a`, the index of the matching line of `b` in a longest common subsequence, or -1. */
function lcsMap(a: string[], b: string[]): Int32Array {
  const n = a.length, m = b.length;
  const map = new Int32Array(n).fill(-1);
  // trim the common start and end: most edits are small, so the table stays small
  let s = 0;
  while (s < n && s < m && a[s] === b[s]) (map[s] = s), s++;
  let e = 0;
  while (e < n - s && e < m - s && a[n - 1 - e] === b[m - 1 - e]) (map[n - 1 - e] = m - 1 - e), e++;
  const A = a.slice(s, n - e), B = b.slice(s, m - e);
  if (A.length && B.length) {
    const dp: Uint32Array[] = Array.from({ length: A.length + 1 }, () => new Uint32Array(B.length + 1));
    for (let i = A.length - 1; i >= 0; i--)
      for (let j = B.length - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0, j = 0;
    while (i < A.length && j < B.length) {
      if (A[i] === B[j]) (map[s + i] = s + j), i++, j++;
      else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
      else j++;
    }
  }
  return map;
}

const same = (x: string[], y: string[]) => x.length === y.length && x.every((l, i) => l === y[i]);

/**
 * Merge `ours` and `theirs`, both edited from `base`. Returns the merged text, or null when both changed the same
 * part differently (or the files are too big to compare here).
 */
export function merge3(base: string, ours: string, theirs: string): string | null {
  if (ours === theirs || theirs === base) return ours;
  if (ours === base) return theirs;
  const B = base.split("\n"), O = ours.split("\n"), T = theirs.split("\n");
  const big = (x: string[], y: string[]) => x.length * y.length > 9_000_000;
  if (big(B, O) || big(B, T)) return null;
  const mo = lcsMap(B, O), mt = lcsMap(B, T);
  const out: string[] = [];
  let pb = 0, po = 0, pt = 0; // start of the current chunk in base, ours, theirs
  const flush = (eb: number, eo: number, et: number): boolean => {
    const b = B.slice(pb, eb), o = O.slice(po, eo), t = T.slice(pt, et);
    if (same(o, b)) out.push(...t);
    else if (same(t, b) || same(o, t)) out.push(...o);
    else return false;
    return true;
  };
  for (let i = 0; i < B.length; i++) {
    // an anchor: a base line both sides kept, after everything before it in both
    if (mo[i] < po || mt[i] < pt) continue;
    if (!flush(i, mo[i], mt[i])) return null;
    out.push(B[i]);
    pb = i + 1;
    po = mo[i] + 1;
    pt = mt[i] + 1;
  }
  if (!flush(B.length, O.length, T.length)) return null;
  return out.join("\n");
}
