import { defineEnvVars } from "@sveltejs/kit/env";

/**
 * The environment variables of this site. SvelteKit checks them during the build and when the server starts, and names
 * every one that breaks its rule. A test compares them with .env.example.
 *
 * To add one, write its name in .env.example and here:
 *
 *   CONTENT_TOKEN: { schema: required },
 *
 * with `optional` in place of `required` for one that the site can run without.
 * Then import it where it is used: import { CONTENT_TOKEN } from "$app/env/private"; SvelteKit stops the build when code
 * for the browser does so. A variable with `public: true` is sent to every visitor, so it must not hold a secret.
 */
export const variables = defineEnvVars({});

/** The rule for a variable that the site cannot run without. The message of a rule must never repeat the value. */
export function required(value: string | undefined): string {
  if (!value?.trim()) throw new Error("Missing. Set it in .env, see .env.example.");
  return value;
}

/** The rule for a variable that the site can run without. */
export function optional(value: string | undefined): string | undefined {
  return value;
}
