import { splitIntoSubHunks } from "./lineDiff";

export type ChangeHunk = {
  type: "added" | "deleted" | "modified";
  /** 1-based start line in the new (current) file */
  startLineInNew: number;
  /** 1-based end line in the new file (inclusive) */
  endLineInNew: number;
  /** 1-based start line in the old (HEAD) file */
  startLineInOld: number;
  /** 1-based end line in the old file (inclusive) */
  endLineInOld: number;
  /** Lines from the old (HEAD) version */
  oldLines: string[];
  /** Lines from the new (current) version */
  newLines: string[];
};

/**
 * Computes rich change hunks between HEAD content and current content.
 * Each hunk includes both old and new lines for display.
 */
export function computeChangeHunks(
  oldContent: string,
  newContent: string
): ChangeHunk[] {
  if (oldContent === newContent) return [];

  const oldLines = oldContent.split("\n");
  const newLines = newContent.split("\n");

  // Trim matching prefix
  let prefixLen = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefixLen < minLen && oldLines[prefixLen] === newLines[prefixLen]) {
    prefixLen++;
  }

  // Trim matching suffix
  let suffixLen = 0;
  const maxSuffix = minLen - prefixLen;
  while (
    suffixLen < maxSuffix &&
    oldLines[oldLines.length - 1 - suffixLen] ===
      newLines[newLines.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const oldStart = prefixLen;
  const oldEnd = oldLines.length - suffixLen;
  const newStart = prefixLen;
  const newEnd = newLines.length - suffixLen;

  const oldMiddle = oldLines.slice(oldStart, oldEnd);
  const newMiddle = newLines.slice(newStart, newEnd);

  if (oldMiddle.length === 0 && newMiddle.length === 0) return [];

  const subHunks = splitIntoSubHunks(oldMiddle, newMiddle);
  const hunks: ChangeHunk[] = [];

  for (const sub of subHunks) {
    const hunkNewStart = newStart + sub.newOffset;
    const hunkOldStart = oldStart + sub.oldOffset;
    const oldCount = sub.oldCount;
    const newCount = sub.newCount;

    if (oldCount === 0 && newCount > 0) {
      // Pure addition — anchor in old file at insertion point
      const anchorOld = hunkOldStart + 1;
      hunks.push({
        type: "added",
        startLineInNew: hunkNewStart + 1,
        endLineInNew: hunkNewStart + newCount,
        startLineInOld: anchorOld,
        endLineInOld: anchorOld,
        oldLines: [],
        newLines: newLines.slice(hunkNewStart, hunkNewStart + newCount),
      });
    } else if (newCount === 0 && oldCount > 0) {
      // Pure deletion — anchor in new file at deletion point
      const anchorNew = hunkNewStart + 1;
      hunks.push({
        type: "deleted",
        startLineInNew: anchorNew,
        endLineInNew: anchorNew,
        startLineInOld: hunkOldStart + 1,
        endLineInOld: hunkOldStart + oldCount,
        oldLines: oldLines.slice(hunkOldStart, hunkOldStart + oldCount),
        newLines: [],
      });
    } else {
      // Mixed modification
      hunks.push({
        type: "modified",
        startLineInNew: hunkNewStart + 1,
        endLineInNew: hunkNewStart + newCount,
        startLineInOld: hunkOldStart + 1,
        endLineInOld: hunkOldStart + oldCount,
        oldLines: oldLines.slice(hunkOldStart, hunkOldStart + oldCount),
        newLines: newLines.slice(hunkNewStart, hunkNewStart + newCount),
      });
    }
  }

  return hunks;
}
