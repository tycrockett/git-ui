import * as claude from "./claude.js";
import * as omp from "./omp.js";

// Every agent CLI Bolt can recognize in a terminal. An adapter is
//   id                 — reported to the renderer as TermInfo.agent
//   match(args)        — is this foreground process's argv that agent?
//   info(pid, tty)     — { label, prompt, needsInput, sessionId, resume } or null when it can't tell;
//                        prompt is the last one the user typed, shown on the terminal's card;
//                        resume is the agent's own `--resume` argument, used by session restore
//   prompts(pid, tty)  — every prompt typed in the session, oldest first; the card's history
// Anything beyond that (transcripts, briefs, forks) is still Claude-only and
// lives behind `agent === "claude"` checks in the renderer — except omp's
// Duplicate (components/Editor/TerminalMenu.tsx), which forks off `resume`, and
// the IDE selection, which omp reads through the extension in ompIdeExtension.js.
const AGENTS = [claude, omp];

export const agentFor = (args) => AGENTS.find((a) => a.match(args)) ?? null;

export const agentById = (id) => AGENTS.find((a) => a.id === id) ?? null;
