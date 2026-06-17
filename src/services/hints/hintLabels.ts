const CHARS = "ASDFGHJKL";

export function generateLabels(count: number): string[] {
  if (count <= 0) return [];

  // Uniform-length labels keep the set prefix-free, which matters because
  // matching is done with startsWith. Grow the length until it fits count.
  let length = 1;
  while (Math.pow(CHARS.length, length) < count) {
    length++;
  }

  const labels: string[] = [];
  const build = (prefix: string, depth: number) => {
    if (labels.length >= count) return;
    if (depth === 0) {
      labels.push(prefix);
      return;
    }
    for (const c of CHARS) {
      build(prefix + c, depth - 1);
      if (labels.length >= count) return;
    }
  };
  build("", length);
  return labels;
}
