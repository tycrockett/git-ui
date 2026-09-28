// npx esbuild src/services/commands/commandParser.check.ts --bundle --platform=node --outfile=/tmp/cp.cjs && node /tmp/cp.cjs
import assert from "node:assert/strict";
import { MCP_COMMANDS, mcpRefusal, parseCommand } from "./commandParser";

// The palette's flags are its own, not git's: `new x -bw` has to reach newCommand as
// two flags or the worktree half of it silently does not happen.
const bw = parseCommand("new my-branch -bw");
assert.equal(bw.command, "new");
assert.deepEqual(bw.args, ["my-branch", "-b", "-w"]);

// A #run splices a claude-written message in, quotes and all; it has to land as one arg.
assert.deepEqual(parseCommand('commit "picks \\"No, skip\\" now"').args, ['picks "No, skip" now']);

// The gate the MCP runCommand tool stands behind. `del -b` removes a worktree and a
// branch, so it failing open is the whole risk of that tool.
const allowed = (line: string) => MCP_COMMANDS.has(parseCommand(line).command);
assert.ok(allowed("new my-branch -bw"));
assert.ok(allowed("go main"));
assert.ok(allowed("  edit src/App.tsx"));
assert.ok(!allowed("del my-branch -b"));
assert.ok(!allowed("commit"));
assert.ok(!allowed("merge main"));
assert.ok(!allowed("push"));
// executeCommand looks the verb up case-sensitively, so the gate must too -- matching
// loosely here would admit a spelling the registry then refuses to run.
assert.ok(!allowed("NEW my-branch"));
// A shell escape hatch would make the allowlist decorative.
assert.ok(!allowed(":rm -rf ."));

// A batch is gated whole before any of it runs, so one bad verb anywhere in the list
// has to stop the allowed ones in front of it from running at all.
assert.equal(mcpRefusal(["new x -bw", "edit src/App.tsx", "go main"]), null);
assert.match(mcpRefusal(["new x -bw", "del x -b"]) || "", /^'del' is not one Claude may run/);
assert.match(mcpRefusal([":rm -rf .", "go main"]) || "", /none of the batch ran/);
assert.equal(mcpRefusal([]), null);

console.log("command parser checks passed");
