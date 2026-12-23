/** Serves the last build on this computer, until Ctrl+C. */
import { startSite } from "./site.ts";

const { origin } = await startSite();
console.log(`The last build is at ${origin}/`);
