// Places overlapping timeline blocks side by side (like iOS Calendar).
export type Span = { start: number; end: number }; // minutes into the day
export type Placed<T> = T & { col: number; cols: number };

export function layoutBlocks<T extends Span>(items: T[]): Placed<T>[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Placed<T>[] = [];
  let cluster: Placed<T>[] = [];
  let colEnds: number[] = [];
  let clusterEnd = -1;

  const flush = () => {
    cluster.forEach((p) => (p.cols = colEnds.length));
    out.push(...cluster);
    cluster = [];
    colEnds = [];
  };

  for (const it of sorted) {
    if (it.start >= clusterEnd) flush();
    let col = colEnds.findIndex((end) => end <= it.start);
    if (col === -1) col = colEnds.push(0) - 1;
    colEnds[col] = it.end;
    clusterEnd = Math.max(clusterEnd, it.end);
    cluster.push({ ...it, col, cols: 1 });
  }
  flush();
  return out;
}
