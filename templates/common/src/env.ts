/**
 * The environment variables that this site cannot run without: the build stops when one of them is missing, and README.md
 * says what else does. A test compares them with .env.example.
 *
 * To add one, write its name here and in .env.example, then read it where it is used, on the server or during the build:
 *
 *   const { CONTENT_TOKEN } = readEnv(["CONTENT_TOKEN"]);
 */
export const requiredEnv: readonly string[] = [];

/** The variables that the site can run without; .env.example names them, too. Read one with readOptionalEnv. */
export const optionalEnv: readonly string[] = [];

/**
 * Returns the named variables, or throws an error that names the missing ones; no message holds a value. One of spaces alone
 * is missing; any other value is returned as it was set. The names are looked up while the program runs, so no build tool can
 * write a value into the code for the browser.
 */
export function readEnv<Name extends string>(
  names: readonly Name[],
  source: Readonly<Record<string, string | undefined>> = process.env,
): Record<Name, string> {
  const missing = names.filter((name) => !source[name]?.trim());
  if (missing.length > 0) throw new Error(`Missing environment variables: ${missing.join(", ")}. Set them in .env, see .env.example.`);
  return Object.fromEntries(names.map((name) => [name, source[name]])) as Record<Name, string>;
}

/** The value of a variable that may be missing, as it is when this is called. */
export const readOptionalEnv = (name: string, source: Readonly<Record<string, string | undefined>> = process.env): string | undefined => source[name];
