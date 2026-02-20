const CHARS = "ASDFGHJKL";

export function generateLabels(count: number): string[] {
  if (count <= CHARS.length) {
    return Array.from({ length: count }, (_, i) => CHARS[i]);
  }

  const labels: string[] = [];
  for (let i = 0; i < CHARS.length && labels.length < count; i++) {
    for (let j = 0; j < CHARS.length && labels.length < count; j++) {
      labels.push(CHARS[i] + CHARS[j]);
    }
  }
  return labels;
}
