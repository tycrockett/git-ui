export type GutterChange = {
  type: "added" | "modified" | "deleted";
  startLine: number;
  endLine: number;
};

/**
 * Computes gutter changes between HEAD content and current editor content.
 * Returns line ranges marked as added, modified, or deleted.
 */
export function computeGutterChanges(
  oldContent: string,
  newContent: string
): GutterChange[] {
  if (oldContent === newContent) return [];

  const oldLines = oldContent.split("\n");
  const newLines = newContent.split("\n");

  // Trim matching prefix lines
  let prefixLen = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefixLen < minLen && oldLines[prefixLen] === newLines[prefixLen]) {
    prefixLen++;
  }

  // Trim matching suffix lines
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

  const changes: GutterChange[] = [];

  // Split middle section into sub-hunks by finding matching runs
  const subHunks = splitIntoSubHunks(oldMiddle, newMiddle);

  for (const hunk of subHunks) {
    const hunkNewStart = newStart + hunk.newOffset;
    const oldCount = hunk.oldCount;
    const newCount = hunk.newCount;

    if (oldCount === 0 && newCount > 0) {
      // Pure addition
      changes.push({
        type: "added",
        startLine: hunkNewStart + 1,
        endLine: hunkNewStart + newCount,
      });
    } else if (newCount === 0 && oldCount > 0) {
      // Pure deletion — mark at the line where content was removed
      const deletionLine = hunkNewStart + 1;
      changes.push({
        type: "deleted",
        startLine: deletionLine,
        endLine: deletionLine,
      });
    } else {
      // Mixed: min(old,new) modified, excess added or deleted
      const modifiedCount = Math.min(oldCount, newCount);
      changes.push({
        type: "modified",
        startLine: hunkNewStart + 1,
        endLine: hunkNewStart + modifiedCount,
      });
      if (newCount > oldCount) {
        changes.push({
          type: "added",
          startLine: hunkNewStart + modifiedCount + 1,
          endLine: hunkNewStart + newCount,
        });
      } else if (oldCount > newCount) {
        const deletionLine = hunkNewStart + modifiedCount;
        changes.push({
          type: "deleted",
          startLine: deletionLine,
          endLine: deletionLine,
        });
      }
    }
  }

  return changes;
}

export type SubHunk = {
  oldOffset: number;
  oldCount: number;
  newOffset: number;
  newCount: number;
};

/**
 * Splits the differing middle sections into sub-hunks by finding
 * internal matching runs of lines.
 */
export function splitIntoSubHunks(oldMiddle: string[], newMiddle: string[]): SubHunk[] {
  if (oldMiddle.length === 0 && newMiddle.length === 0) return [];

  // Find matching runs in the middle section to split into sub-hunks
  const hunks: SubHunk[] = [];
  let oi = 0;
  let ni = 0;

  while (oi < oldMiddle.length || ni < newMiddle.length) {
    // Look for a matching run starting at current positions
    let matchFound = false;

    // Scan ahead in both arrays for a matching line
    for (let scan = 0; scan < Math.max(oldMiddle.length - oi, newMiddle.length - ni); scan++) {
      // Check if oldMiddle[oi + scan] matches newMiddle[ni + scan]
      if (
        oi + scan < oldMiddle.length &&
        ni + scan < newMiddle.length &&
        oldMiddle[oi + scan] === newMiddle[ni + scan]
      ) {
        // Found match at offset scan — everything before it is a hunk
        if (scan > 0) {
          hunks.push({
            oldOffset: oi,
            oldCount: scan,
            newOffset: ni,
            newCount: scan,
          });
        }
        // Skip the matching run
        let runLen = 0;
        while (
          oi + scan + runLen < oldMiddle.length &&
          ni + scan + runLen < newMiddle.length &&
          oldMiddle[oi + scan + runLen] === newMiddle[ni + scan + runLen]
        ) {
          runLen++;
        }
        oi += scan + runLen;
        ni += scan + runLen;
        matchFound = true;
        break;
      }

      // Check cross-matches: oldMiddle[oi] == newMiddle[ni + scan]
      if (ni + scan < newMiddle.length && oi < oldMiddle.length && oldMiddle[oi] === newMiddle[ni + scan]) {
        if (scan > 0) {
          // Lines ni..ni+scan-1 are added
          hunks.push({ oldOffset: oi, oldCount: 0, newOffset: ni, newCount: scan });
        }
        ni += scan;
        matchFound = true;
        break;
      }

      // Check cross-matches: oldMiddle[oi + scan] == newMiddle[ni]
      if (oi + scan < oldMiddle.length && ni < newMiddle.length && oldMiddle[oi + scan] === newMiddle[ni]) {
        if (scan > 0) {
          // Lines oi..oi+scan-1 are deleted
          hunks.push({ oldOffset: oi, oldCount: scan, newOffset: ni, newCount: 0 });
        }
        oi += scan;
        matchFound = true;
        break;
      }
    }

    if (!matchFound) {
      // No matching run found — rest is a single hunk
      hunks.push({
        oldOffset: oi,
        oldCount: oldMiddle.length - oi,
        newOffset: ni,
        newCount: newMiddle.length - ni,
      });
      break;
    }
  }

  return hunks;
}
