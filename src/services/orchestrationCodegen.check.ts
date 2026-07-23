// Self-check for renderOrchestration: renders linear / loop / branch sample
// graphs, asserts structure, and confirms each emits valid Python via
// `python3 -m py_compile`. No test framework.
//
// Run: npx esbuild src/services/orchestrationCodegen.check.ts --bundle --platform=node --format=cjs --outfile=/tmp/orch-check.cjs && node /tmp/orch-check.cjs

import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as pathJoin } from "node:path";
import { renderOrchestration } from "./orchestrationCodegen";

type AnyNode = { id: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> };
type AnyEdge = { id: string; source: string; target: string };

const step = (id: string, label: string, prompt: string, extra: Record<string, unknown> = {}): AnyNode => ({
  id,
  type: "step",
  position: { x: 0, y: 0 },
  data: { label, prompt, blockIds: [], tools: [], count: 3, condition: "", ...extra },
});
const control = (id: string, type: "loop" | "branch", label: string, extra: Record<string, unknown> = {}): AnyNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label, prompt: "", blockIds: [], tools: [], count: 3, condition: "", ...extra },
});
const edge = (source: string, target: string): AnyEdge => ({ id: `${source}->${target}`, source, target });

const render = (nodes: AnyNode[], edges: AnyEdge[]) =>
  renderOrchestration(nodes as never, edges as never);

const assert = (cond: boolean, msg: string) => {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
};

const dir = mkdtempSync(pathJoin(tmpdir(), "orch-check-"));
const pyCompile = (name: string, src: string) => {
  const f = pathJoin(dir, name);
  writeFileSync(f, src);
  execFileSync("python3", ["-m", "py_compile", f]); // throws on invalid Python
};

// 1. Linear: step1 -> step2 (context carried; must-have). Also pins AC1's
// prompt passthrough + tools/skills union (skill parsed from the blockId).
{
  const nodes = [
    step("s1", "First", "do A", { tools: ["Read"], blockIds: ["skill:user:justify"] }),
    step("s2", "Second", "do B"),
  ];
  const out = render(nodes, [edge("s1", "s2")]);
  assert(out.includes("from claude_agent_sdk import"), "linear: imports");
  assert(out.includes("ClaudeSDKClient(options=options)"), "linear: client session");
  assert(out.indexOf('run_step(client, "First"') < out.indexOf('run_step(client, "Second"'), "linear: order");
  assert(out.includes('run_step(client, "First", "do A")'), "linear: prompt passthrough");
  assert(out.includes('allowed_tools=["Read"]'), "linear: tools union");
  assert(out.includes('skills=["justify"]'), "linear: skills union from blockId");
  assert(out.trimEnd().endsWith("asyncio.run(main())"), "linear: entrypoint");
  pyCompile("linear.py", out);
}

// 2. Loop: loop(count 5) -> stepA -> back to loop.
{
  const nodes = [control("lp", "loop", "Loop", { count: 5, condition: "tests pass" }), step("a", "Work", "iterate")];
  const out = render(nodes, [edge("lp", "a"), edge("a", "lp")]);
  assert(out.includes("for _ in range(5):"), "loop: for-range");
  assert(out.includes("# loop until: tests pass"), "loop: condition comment");
  assert(out.includes('run_step(client, "Work"'), "loop: body step");
  pyCompile("loop.py", out);
}

// 3. Branch: branch -> then / else.
{
  const nodes = [control("br", "branch", "Branch", { condition: "build ok" }), step("t", "Then", "ship"), step("e", "Else", "fix")];
  const out = render(nodes, [edge("br", "t"), edge("br", "e")]);
  assert(out.includes("if True:  # branch: build ok"), "branch: if + comment");
  assert(out.includes("else:"), "branch: else");
  pyCompile("branch.py", out);
}

// 4. Empty graph still compiles.
pyCompile("empty.py", render([], []));

// 5. Entry component + a DISJOINT entry-less loop: no node may be dropped.
{
  const nodes = [
    step("a", "Lead", "start"),
    step("b", "Follow", "next"),
    control("lp", "loop", "Loop", { count: 2 }),
    step("w", "Cycle work", "spin"),
  ];
  const out = render(nodes, [edge("a", "b"), edge("lp", "w"), edge("w", "lp")]);
  for (const label of ["Lead", "Follow", "Cycle work"]) {
    assert(out.includes(`run_step(client, ${JSON.stringify(label)}`), `orphan-sweep: ${label} emitted`);
  }
  assert(out.includes("for _ in range(2):"), "orphan-sweep: loop emitted");
  pyCompile("orphan.py", out);
}

console.log("orchestrationCodegen self-check: OK (structure + py_compile for linear/loop/branch/empty/orphan)");
