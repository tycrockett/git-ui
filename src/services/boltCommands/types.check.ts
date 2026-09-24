// npx esbuild src/services/boltCommands/types.check.ts --bundle --platform=node --outfile=/tmp/boltcmd.cjs && node /tmp/boltcmd.cjs
import { fill, listOf, matchCommand, parseAnswer, type BoltCommand } from "./types";

let failed = 0;
const is = (what: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    console.error(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
    failed += 1;
  }
};

const cmd: BoltCommand = { id: "c", name: "Do", keyword: "do-thing", targets: ["t1", "t2"], nodes: [] };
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

if (failed) process.exit(1);
console.log("ok");
