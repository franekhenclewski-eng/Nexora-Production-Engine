// A run of createProject in a process of its own, for tests/project-processes.test.ts.
// argv: <projects folder> <slug> <mode>
//   race   writes a small project, says that it is ready, waits for the file "go" and publishes
//   hang   writes, starts a program that starts another, both deaf to SIGTERM, and waits for them
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { METADATA_FILE, ProjectError } from "../src/generator/project/root.js";
import { abortOnSignals, createProject } from "../src/generator/project/workspace.js";

const [root = "", slug = "", mode = ""] = process.argv.slice(2);
const stop = abortOnSignals();
try {
  const { path } = await createProject({
    slug,
    planDigest: "d1",
    projectsRoot: root,
    signal: stop.signal,
    build: async (workspace) => {
      workspace.write(METADATA_FILE, JSON.stringify({ slug, plan: { digest: "d1" } }));
      workspace.write("owner.txt", String(process.pid));
      if (mode === "hang") {
        const script = `trap '' TERM; (trap '' TERM; exec sleep 600) & echo "$$ $!" > '${join(root, "pids.tmp")}'; mv '${join(root, "pids.tmp")}' '${join(root, "pids")}'; wait`;
        const { reason } = await workspace.run("/bin/sh", ["-c", script], { timeoutMs: 300_000 });
        writeFileSync(join(root, "reason"), reason);
      } else {
        writeFileSync(join(root, `ready-${process.pid}`), "");
        for (const started = Date.now(); !existsSync(join(root, "go")); await delay(2)) {
          if (Date.now() - started > 100_000) throw new Error("nobody said go");
        }
      }
    },
  });
  console.log(`made ${path}`);
} catch (error) {
  console.log(`refused ${error instanceof ProjectError ? error.code : "OTHER"}: ${(error as Error).message}`);
  process.exitCode = 1;
}
