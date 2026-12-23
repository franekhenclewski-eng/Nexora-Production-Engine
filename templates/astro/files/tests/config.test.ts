import { expect, it, vi } from "vitest";

it("astro.config.ts names a required variable that is missing", { timeout: 60_000 }, async () => {
  vi.doMock(import("../src/env.ts"), async (load) => ({ ...(await load()), requiredEnv: ["NO_SUCH_VARIABLE"] }));
  await expect(import("../astro.config.ts")).rejects.toThrow("NO_SUCH_VARIABLE");
});
