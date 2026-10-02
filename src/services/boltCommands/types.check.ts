// npx esbuild src/services/boltCommands/types.check.ts --bundle --platform=node --outfile=/tmp/boltcmd.cjs && node /tmp/boltcmd.cjs
import { fill, listOf, matchCommand, parseAnswer, parseScript, type BoltCommand } from "./types";

let failed = 0;
const is = (what: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    console.error(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
    failed += 1;
  }
};

const cmd: BoltCommand = { id: "c", name: "Do", keyword: "do-thing", targets: ["t1", "t2"], script: "" };
const handles = ["api", "web", "ops/2"];

const full = matchCommand("do-thing @api @ops/2 quickly", [cmd], handles);
is("binds in order", full?.bound, { t1: "api", t2: "ops/2" });
is("nothing missing", full?.missing, []);
is("input is the rest", full?.input, "quickly");

is("leading handle is first target", matchCommand("@web do-thing @api", [cmd], handles)?.bound, { t1: "web", t2: "api" });
is("too few targets", matchCommand("do-thing @api", [cmd], handles)?.missing, ["t2"]);
is("unknown handle not bound", matchCommand("do-thing @nope", [cmd], handles)?.missing, ["t1", "t2"]);
is("not a keyword", matchCommand("@api do the thing", [cmd], handles), null);
is("prefix is not a keyword", matchCommand("do-things @api", [cmd], handles), null);

is("fill joins lists", fill("{a} and {b} {c}", { a: "x", b: ["1", "2"] }), "x and 1, 2 {c}");
is("listOf var", listOf("{names}", { names: ["a", "b"] }), ["a", "b"]);
is("listOf bare var", listOf("names", { names: ["a"] }), ["a"]);
is("listOf literal", listOf("a, {x}", { x: "b" }), ["a", "b"]);

is("parse last object", parseAnswer('e.g. {"names": ["no"]}\n{"names": ["a","b"]}', "names", "string[]"), ["a", "b"]);
is("parse scalar to list", parseAnswer('{"names": "a"}', "names", "string[]"), ["a"]);
is("parse boolean", parseAnswer('{"ok": false}', "ok", "boolean"), "");
is("parse missing", parseAnswer("no json", "names", "string"), null);
is("braces inside a value", parseAnswer('{"msg": "use {msg} in #run"}', "msg", "string"), "use {msg} in #run");
is("lone } inside a value", parseAnswer('{"msg": "a}b"}', "msg", "string"), "a}b");
is("starts with { but never parses", parseAnswer("{ not json } {", "msg", "string"), null);
is("later object still wins with braces", parseAnswer('{"msg": "old {x}"} then {"msg": "new {y}"}', "msg", "string"), "new {y}");

const strip = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(strip) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== "id").map(([k, x]) => [k, strip(x)])) : v;
const parse = (s: string) => {
  const r = parseScript(s);
  return { nodes: strip(r.nodes), errors: r.errors };
};

is(
  "the handoff example",
  parse('#fetch {t1} "does x,y,z" as $note:string\n#send "{note}" to {t2}'),
  {
    nodes: [
      { kind: "fetch", mode: "fork", target: "{t1}", prompt: "does x,y,z", into: "note", as: "string" },
      { kind: "send", text: "{note}", target: "{t2}", mode: "terminal" },
    ],
    errors: [],
  },
);
is("type defaults to string, live mode", strip(parseScript('#fetch live t1 "names?" as $n').nodes), [
  { kind: "fetch", mode: "live", target: "t1", prompt: "names?", into: "n", as: "string" },
]);
is("prompt is a targetless fetch", strip(parseScript('#prompt "sum {a} and {b}" as $n:number').nodes), [
  { kind: "fetch", mode: "fresh", target: "", prompt: "sum {a} and {b}", into: "n", as: "number" },
]);
is("bad prompt", parseScript("#prompt unquoted as $n").errors[0]?.message, 'expected #prompt "<prompt>" as $var[:type]');
is("list type", (parseScript('#fetch {t1} "list" as $n:string[]').nodes[0] as any).as, "string[]");
is("send spans lines, last `to` wins", strip(parseScript('#send "go to bed\nthen wake" to @web').nodes), [
  { kind: "send", text: "go to bed\nthen wake", target: "@web", mode: "terminal" },
]);
is(
  "for-each nests, siblings resume",
  parse('#for-each {names} as $b\n  #send "hi {b}" to {t1}\n  #approve ok\n#approve done'),
  {
    nodes: [
      { kind: "for-each", over: "{names}", item: "b", body: [{ kind: "send", text: "hi {b}", target: "{t1}", mode: "terminal" }, { kind: "approve", say: "ok" }] },
      { kind: "approve", say: "done" },
    ],
    errors: [],
  },
);
is(
  "if / else",
  strip(parseScript("#if {blocker} = none\n  #approve a\n#else\n  #approve b").nodes),
  [{ kind: "if", var: "blocker", op: "equals", value: "none", then: [{ kind: "approve", say: "a" }], else: [{ kind: "approve", say: "b" }] }],
);
is("worktree with words", strip(parseScript("#create worktree {t1} {names} from main in my cut").nodes), [
  { kind: "in-app", action: "createWorktrees", args: { target: "{t1}", branches: "{names}", parent: "main", group: "my cut" } },
]);
is("worktree quoted list", strip(parseScript('#create {t1} worktree "p/01-a, p/02-b" in p').nodes), [
  { kind: "in-app", action: "createWorktrees", args: { target: "{t1}", branches: "p/01-a, p/02-b", group: "p" } },
]);
is("key= form is gone", parseScript('#create tab "/x" group=feat').errors.length, 1);
is("worktree needs branches", parseScript("#create {t1} worktree from main").errors.length, 1);
is("word needs a value", parseScript('#create tab "/x" in').errors.length, 1);
is("create target-first terminal with quoted command", strip(parseScript('#create {t1} terminal "npm run dev"').nodes), [
  { kind: "in-app", action: "terminal", args: { target: "{t1}", command: "npm run dev" } },
]);
is("create claude with quoted prompt", strip(parseScript('#create {t1} claude "read {note}"').nodes), [
  { kind: "in-app", action: "startAgents", args: { target: "{t1}", prompt: "read {note}" } },
]);
is("create names what it made", strip(parseScript('#create {t2} terminal "c" as $term').nodes), [
  { kind: "in-app", action: "terminal", args: { target: "{t2}", command: "c", as: "term" } },
]);
is("create worktree as list", strip(parseScript("#create {t1} worktree {names} as $wts").nodes), [
  { kind: "in-app", action: "createWorktrees", args: { target: "{t1}", branches: "{names}", as: "wts" } },
]);
is("create bare terminal", strip(parseScript("#create terminal {t1}").nodes), [{ kind: "in-app", action: "terminal", args: { target: "{t1}" } }]);
is("send headless", strip(parseScript('#send headless "{note}" to {t2}').nodes), [{ kind: "send", text: "{note}", target: "{t2}", mode: "headless" }]);
is("unknown create object", parseScript("#create banana {t1}").errors[0]?.message, 'expected #create {target} terminal | claude | worktree …, #create tab "path" or #create group "name" with …');
is("create tab", strip(parseScript('#create tab "/w/api" in feat as $tab').nodes), [
  { kind: "in-app", action: "tab", args: { path: "/w/api", group: "feat", as: "tab" } },
]);
is("create tab bare path", strip(parseScript("#create tab /w/api").nodes), [{ kind: "in-app", action: "tab", args: { path: "/w/api" } }]);
is("create group", strip(parseScript('#create group "feat x" with {wts} as $g').nodes), [
  { kind: "in-app", action: "group", args: { name: "feat x", tabs: "{wts}", as: "g" } },
]);
is("group needs tabs", parseScript('#create group "feat"').errors[0]?.message, 'expected #create group "name" with {wts} [as $g]');
is("tab has no target-first form", parseScript('#create {t1} tab "/x"').errors.length, 1);
is("old words are gone", parseScript("#createWorktrees {t1}").errors[0]?.message, "unknown #createWorktrees");
is("git-fetch runs the palette fetch", (parseScript("#git-fetch {t1}").nodes[0] as any).args, { command: "fetch", target: "{t1}" });
is("ask typed forks", strip(parseScript('#ask {t1} "names?" as $n:string[]').nodes), [
  { kind: "fetch", mode: "fork", target: "{t1}", prompt: "names?", into: "n", as: "string[]" },
]);
is("ask live", strip(parseScript('#ask live @api "x" as $n:boolean').nodes), [
  { kind: "fetch", mode: "live", target: "@api", prompt: "x", into: "n", as: "boolean" },
]);
is("ask with no target is fresh and raw", strip(parseScript('#ask "sum {a}" as $n').nodes), [
  { kind: "fetch", mode: "fresh", target: "", prompt: "sum {a}", into: "n" },
]);
is("untyped ask of a target is a headless send", strip(parseScript('#ask {t2} "{note}" as $r').nodes), [
  { kind: "send", text: "{note}", target: "{t2}", mode: "headless", into: "r" },
]);
is("ask live needs a target", parseScript('#ask live "x"').errors[0]?.message, "#ask live needs a {target}");
is("alert wait is approve", strip(parseScript('#alert "ok?" wait').nodes), [{ kind: "approve", say: "ok?" }]);
is("run is palette", strip(parseScript("#run new x -bw").nodes), [{ kind: "in-app", action: "palette", args: { command: "new x -bw" } }]);
is("run with a target", strip(parseScript('#run {t1} commit "{msg}"').nodes), [{ kind: "in-app", action: "palette", args: { command: 'commit "{msg}"', target: "{t1}" } }]);
is("run with a handle", (parseScript("#run @api sync").nodes[0] as any).args, { command: "sync", target: "@api" });
is("unknown word", parseScript('#fetch {t1} "x" as $a\n#nope').errors, [{ line: 2, message: "unknown #nope" }]);
is("unquoted fetch question", parseScript("#fetch {t1} names? as $n").errors.length, 1);
is("send saves output", strip(parseScript('#send "git diff --name-only --diff-filter=U" to {term} as $conflicts').nodes), [
  { kind: "send", text: "git diff --name-only --diff-filter=U", target: "{term}", mode: "terminal", into: "conflicts" },
]);
is("list splits lines", listOf("{out}", { out: "a.ts\nb.ts" }), ["a.ts", "b.ts"]);
is("read", strip(parseScript("#read {t1}").nodes), [{ kind: "read", target: "{t1}" }]);
is("read as", strip(parseScript("#read @web/2 as $x").nodes), [{ kind: "read", target: "@web/2", into: "x" }]);
is("read needs a target", parseScript("#read").errors.length, 1);
is("unquoted send text", parseScript("#send git merge x to {t1}").errors.length, 1);
is("unquoted terminal command", parseScript("#create {t1} terminal git status").errors[0]?.message, 'quote the command: #create {t1} terminal "npm run dev" [as $term]');
is("send keeps inner quotes", (parseScript('#send "git commit -m "x"" to {t1}').nodes[0] as any).text, 'git commit -m "x"');
is("set a var", strip(parseScript('#set $main "@git-ui"').nodes), [{ kind: "set", into: "main", value: "@git-ui" }]);
is("unquoted set value", parseScript("#set $main git-ui").errors[0]?.message, 'expected #set $var "<value>"');
is("bad fetch", parseScript("#fetch {t1} no var").errors[0]?.message, 'expected #fetch [live] {t1} "<question>" as $var[:type]');
is("indent under send", parseScript('#send "a" to t1\n  #approve x').errors[0]?.message, "only #for-each and #if take indented lines");
is("alert", strip(parseScript("#alert 'done {x}'").nodes), [{ kind: "alert", say: "done {x}" }]);
is("unquoted alert", parseScript("#alert done").errors.length, 1);
is("stray else", parseScript("#else").errors[0]?.message, "#else must follow an #if at the same indent");

if (failed) process.exit(1);
console.log("ok");
