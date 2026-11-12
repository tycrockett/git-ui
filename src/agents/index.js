import * as claude from "./claude.js";
import * as omp from "./omp.js";

// Every agent CLI Bolt can recognize in a terminal. An adapter is
//   id                 — reported to the renderer as TermInfo.agent
//   match(args)        — is this foreground process's argv that agent?
//   info(pid, tty)     — { label, needsInput, sessionId } or null when it can't tell
// Anything beyond that (transcripts, briefs, resume, forks) is still Claude-only and
// lives behind `agent === "claude"` checks in the renderer.
const AGENTS = [claude, omp];

export const agentFor = (args) => AGENTS.find((a) => a.match(args)) ?? null;
