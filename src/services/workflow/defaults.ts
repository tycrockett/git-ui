import type { Workflow } from "./runner";

// The cut → implement → PR loop, as the library's starting point. `merge` is a pause
// because merging is the user's, never the runner's.
export const CUT_PROJECT: Workflow = {
  id: "cut-project",
  name: "Cut a project",
  steps: [
    { id: "plan", kind: "send", target: "hub", text: "/cut plan" },
    { id: "deps", kind: "send", target: "hub", text: "/bolt setup deps" },
    { id: "chain", kind: "send", target: "hub", text: "/cut chain" },
    {
      id: "scan",
      kind: "judge",
      prompt:
        "The hub session just ran /cut chain. Read its answer. `ready` is the branch name of every sub-plan it listed under 'Ready now', exactly as the branch is named, or [] if none are. `base` is the project's base branch.",
      reads: ["hub"],
      returns: ["ready", "base"],
    },
    { id: "work", kind: "fanout", from: "ready", body: "impl" },
    { id: "impl", kind: "send", target: "lane", text: "/implement all" },
    {
      id: "triage",
      kind: "judge",
      prompt:
        "This branch's session just finished /implement all. `blocker` is one sentence naming what stopped it — an escalation, a failed re-orient, the 2-round guard — or \"\" when it finished its sub-plans cleanly.",
      reads: ["lane"],
      returns: ["blocker"],
    },
    { id: "hold", kind: "pause", say: "A blocker was reported. Read it, then resume or skip this lane." },
    { id: "pr", kind: "send", target: "lane", text: "gh pr create --fill --base {base}" },
    { id: "merge", kind: "pause", say: "Merge the PR, then resume this lane." },
    { id: "ff", kind: "send", target: "hub", text: "/cut pull ff" },
  ],
  edges: [
    { from: "plan", to: "deps" },
    { from: "deps", to: "chain" },
    { from: "chain", to: "scan" },
    { from: "scan", to: "work", when: "ready" },
    { from: "scan", to: "ff", when: "!ready" },
    { from: "impl", to: "triage" },
    { from: "triage", to: "hold", when: "blocker" },
    { from: "triage", to: "pr" },
    { from: "hold", to: "pr" },
    { from: "pr", to: "merge" },
    { from: "work", to: "chain" },
  ],
};
