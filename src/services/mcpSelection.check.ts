// npx esbuild src/services/mcpSelection.check.ts --bundle --platform=node --outfile=/tmp/mcpSelection.cjs && node /tmp/mcpSelection.cjs
import assert from "node:assert/strict";
import { toRange } from "./mcpSelection";

const monaco = (sl: number, sc: number, el: number, ec: number) => ({
  startLineNumber: sl,
  startColumn: sc,
  endLineNumber: el,
  endColumn: ec,
});

// What the CLI does with what we send it, copied from its own reading of the message.
const footer = (r: ReturnType<typeof toRange>) => {
  let lineCount = r.end.line - r.start.line + 1;
  if (r.end.character === 0) lineCount--;
  return { lineStart: r.start.line + 1, lineCount };
};

// A caret on line 12 reads back as line 12.
assert.deepEqual(toRange(monaco(12, 5, 12, 5)), {
  start: { line: 11, character: 4 },
  end: { line: 11, character: 4 },
});
assert.deepEqual(footer(toRange(monaco(12, 5, 12, 5))), { lineStart: 12, lineCount: 1 });

// Lines 12 through 14 selected mid-line: three lines, starting at 12.
assert.deepEqual(footer(toRange(monaco(12, 3, 14, 9))), { lineStart: 12, lineCount: 3 });

// Whole lines 12 and 13, selected as far as the start of 14: two lines, not three.
assert.deepEqual(footer(toRange(monaco(12, 1, 14, 1))), { lineStart: 12, lineCount: 2 });

// A caret in column 1 is the one place the CLI's own arithmetic drops to zero lines.
assert.deepEqual(footer(toRange(monaco(12, 1, 12, 1))), { lineStart: 12, lineCount: 0 });

console.log("ok");
