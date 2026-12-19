export interface DiffLine {
  type: "equal" | "added" | "removed";
  text: string;
  left: number | null;
  right: number | null;
}
const lines = (s: string) => (s ? s.split(/\r\n?|\n/) : []);
export function diffLines(before: string, after: string): DiffLine[] {
  const a = lines(before),
    b = lines(after),
    out: DiffLine[] = [];
  let i = 0,
    j = 0,
    endA = a.length,
    endB = b.length;
  const same = () =>
    out.push({ type: "equal", text: a[i], left: ++i, right: ++j });
  const remove = () =>
    out.push({ type: "removed", text: a[i], left: ++i, right: null });
  const add = () =>
    out.push({ type: "added", text: b[j], left: null, right: ++j });
  while (i < endA && j < endB && a[i] === b[j]) same();
  while (endA > i && endB > j && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  // Bound LCS memory. Large changed spans use ordered common-line anchors.
  const start = i,
    width = endB - j + 1;
  if ((endA - i + 1) * width <= 4000000) {
    const dp = new Uint32Array((endA - i + 1) * width);
    const at = (x: number, y: number) => (x - start) * width + y - start;
    for (let x = endA - 1; x >= i; x--)
      for (let y = endB - 1; y >= j; y--) {
        const k = at(x, y);
        dp[k] =
          a[x] === b[y]
            ? dp[k + width + 1] + 1
            : Math.max(dp[k + width], dp[k + 1]);
      }
    while (i < endA && j < endB) {
      if (a[i] === b[j]) same();
      else if (dp[at(i + 1, j)] >= dp[at(i, j + 1)]) remove();
      else add();
    }
  } else {
    const last = new Map<string, number>();
    for (let y = j; y < endB; y++) last.set(b[y], y);
    while (i < endA && j < endB) {
      if (a[i] === b[j]) same();
      else if ((last.get(a[i]) ?? -1) < j) remove();
      else add();
    }
  }
  while (i < endA) remove();
  while (j < endB) add();
  while (i < a.length) same();
  return out;
}
