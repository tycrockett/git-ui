import { spawn } from "child_process";

// Linux fork() cost grows with the parent's memory, so main hands spawns to this small process.
process.parentPort.on("message", ({ data: { id, cmd, args, cwd, shell } }) => {
  let child;
  try {
    child = spawn(cmd, args, { shell, cwd, env: process.env });
  } catch (err) {
    process.parentPort.postMessage({ id, error: { message: err.message, code: err.code } });
    return;
  }
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d) => (stdout += d));
  child.stderr.on("data", (d) => (stderr += d));
  child.on("error", (err) => process.parentPort.postMessage({ id, error: { message: err.message, code: err.code } }));
  child.on("close", (code) => process.parentPort.postMessage({ id, code, stdout, stderr }));
});
