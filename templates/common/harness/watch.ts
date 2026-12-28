/**
 * Ends the harness where it cannot end itself. The site runs in the thread of the harness, so a page that computes
 * without end stops its timers and its signals too. This thread goes on, and expects a message every second.
 */
import { spawnSync } from "node:child_process";
import { writeSync } from "node:fs";
import { parentPort } from "node:worker_threads";

/** How many seconds may pass without a message; fewer when the program that waits for the result has ended. */
const PATIENCE = 60;
const PATIENCE_ALONE = 5;

const parent = process.ppid;
const npm = findNpm();
let silence = 0;
parentPort?.on("message", () => {
  silence = 0;
});
// Counted, not measured: a computer that wakes up again has not waited.
setInterval(() => {
  silence += 1;
  // npm does not pass every signal on, so its end is a reason to stop too.
  const alone = process.ppid !== parent || !isAlive(npm);
  if (alone) parentPort?.postMessage("alone");
  if (silence < (alone ? PATIENCE_ALONE : PATIENCE)) return;
  try {
    const reason = alone ? "the program that waited for it has ended" : `it was blocked for ${silence} s. Does the code of a page compute without end?`;
    writeSync(2, `The harness stops: ${reason}\n`);
  } finally {
    process.kill(process.pid, "SIGKILL");
  }
}, 1000);
parentPort?.postMessage("ready");

/** npm starts a script through a shell. Where that is bash, it replaces itself by the script: then npm is the parent. */
function findNpm(): number {
  const { stdout } = spawnSync("ps", ["-o", "ppid=", "-o", "comm=", "-p", `${parent}`], { encoding: "utf8" });
  const [, parentOfShell] = /^\s*(\d+)\s.*sh\s*$/.exec(stdout ?? "") ?? [];
  return process.env.npm_lifecycle_event && parentOfShell ? Number(parentOfShell) : parent;
}

function isAlive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    // It belongs to another user.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
