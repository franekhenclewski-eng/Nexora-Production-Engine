import { join } from "node:path";
import { pathToFileURL } from "node:url";

// The tests that every project brings along for these parts, run here too: a mistake in them then fails the required check of
// this repository, on each of its Node versions, and the findings ledger can name them. They expect to run in the project.
const project = join(import.meta.dirname, "../templates/common");
process.chdir(project);
for (const part of ["env", "links", "project"]) await import(pathToFileURL(join(project, `tests/${part}.test.ts`)).href);
