// Self-check for the verb-first git vocabulary: asserts that parseCommand +
// getFlag/getFlags resolve each documented invocation to the arguments the
// handlers read. Covers the combined-short-flag explosion (-bw), positional
// names, and index/count arguments. No test framework.
//
// Run: npx esbuild src/services/commands/vocabulary.check.ts --bundle --platform=node --format=cjs --outfile=/tmp/vocab-check.cjs && node /tmp/vocab-check.cjs

import assert from "node:assert";
import { parseCommand } from "./commandParser";
import { getFlag, getFlags } from "../git/gitUtils";
import type { CommandContext } from "../git/gitUtils";

const ctx = (input: string): CommandContext & { command: string } => {
  const { command, args } = parseCommand(input);
  return { command, args, directory: "/tmp" };
};

const branchArg = (c: CommandContext) => c.args.find((a) => !a.startsWith("-"));
const has = (c: CommandContext, ...names: string[]) =>
  getFlags(c).some((f) => names.includes(f));
const index = (c: CommandContext) => c.args.find((a) => /^\d+$/.test(a)) || "0";

// new
const newBw = ctx("new feat-x -bw");
assert.equal(branchArg(newBw), "feat-x", "new: name is positional");
assert.ok(has(newBw, "-w"), "new -bw explodes to -w");
assert.ok(has(newBw, "-b"), "new -bw explodes to -b");
assert.ok(!has(ctx("new feat-x -b"), "-w"), "new -b is not a worktree");
assert.equal(branchArg(ctx("new -w")), undefined, "new -w has no name");
assert.equal(
  getFlag(ctx("new feat-x -b --parent=main"), "--parent").value,
  "main",
  "new: --parent=value"
);
assert.equal(branchArg(ctx("new -b feat-x")), "feat-x", "new: flag-first still finds the name");

// go
assert.equal(branchArg(ctx("go main")), "main", "go: name is positional");
assert.ok(has(ctx("go --default"), "--default"), "go --default");

// list — no noun flag means branches
const listBare = ctx("list");
assert.ok(!has(listBare, "-c", "--commit"), "list: bare is not commits");
assert.ok(!has(listBare, "-s", "--stash"), "list: bare is not stashes");
assert.ok(has(ctx("list -c"), "-c"), "list -c");
assert.ok(has(ctx("list -s"), "-s"), "list -s");
const listCount = ctx("list -c 20");
assert.equal(
  listCount.args.find((a) => /^\d+$/.test(a)),
  "20",
  "list -c <n> carries the count"
);

// del
const delBranch = ctx("delete feat-x -b");
assert.equal(branchArg(delBranch), "feat-x", "del: name is positional");
assert.ok(!has(delBranch, "-s", "--stash"), "delete -b is not a stash drop");
assert.ok(has(ctx("delete feat-x -bv"), "-v"), "delete -bv explodes to -v");
assert.ok(has(ctx("delete feat-x -br"), "-r"), "delete -br explodes to -r");
assert.ok(has(ctx("delete -s"), "-s"), "delete -s drops a stash");
assert.equal(index(ctx("delete -s 2")), "2", "delete -s <n> carries the index");
assert.equal(index(ctx("delete -s")), "0", "delete -s defaults to stash 0");

// stash verbs
assert.equal(index(ctx("pop 3")), "3", "pop <n>");
assert.equal(index(ctx("show")), "0", "show defaults to stash 0");
assert.ok(ctx("reset --hard").args.includes("--hard"), "reset --hard");
assert.ok(!ctx("reset").args.includes("--hard"), "bare reset is not confirmed");
assert.equal(branchArg(ctx("reset --hard main")), "main", "reset --hard <branch>");
assert.equal(branchArg(ctx("reset --hard")), undefined, "bare reset --hard has no branch");

// commit / commit pop / amend
const popTarget = (c: CommandContext) =>
  c.args.slice(1).find((a) => !a.startsWith("-"));
assert.equal(popTarget(ctx("commit pop abc1234")), "abc1234", "commit pop <target>");
assert.equal(popTarget(ctx("commit pop")), undefined, "bare commit pop has no target");
const amend = ctx('amend "new message" --hash=abc1234');
assert.equal(branchArg(amend), "new message", "amend: message is positional");
assert.equal(getFlag(amend, "--hash").value, "abc1234", "amend --hash=value");

// push / merge
assert.ok(ctx("push -f").args.includes("-f"), "push -f");
assert.equal(branchArg(ctx("merge main")), "main", "merge <branch>");

// open: -b is --branch now, so only the long form reaches the browser
assert.ok(!has(ctx("open -b"), "--browser"), "open -b is not --browser");
assert.ok(has(ctx("open --browser"), "--browser"), "open --browser");

// browser
assert.ok(has(ctx("browser -o github.com"), "-o"), "browser -o");
assert.equal(branchArg(ctx("browser -o github.com")), "github.com", "browser -o <url>: url is positional");
assert.equal(branchArg(ctx("browser github.com -o")), "github.com", "browser <url> -o: flag-last still finds the url");
assert.equal(branchArg(ctx("browser -o")), undefined, "browser -o alone has no url");

// tab
assert.equal(ctx("tab group Payments").args[0], "group", "tab group: subcommand is args[0]");
assert.equal(
  ctx("tab add Client Work").args.slice(1).join(" "),
  "Client Work",
  "tab add: an unquoted multi-word group name rejoins"
);
assert.equal(
  ctx('tab add "Client Work"').args.slice(1).join(" "),
  "Client Work",
  "tab add: a quoted group name survives parseCommand"
);
assert.equal(ctx("tab ungroup").args.length, 1, "tab ungroup takes no argument");

console.log("vocabulary.check: all assertions passed");
