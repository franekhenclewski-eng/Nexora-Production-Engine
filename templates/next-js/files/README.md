# {{name}}

A website built with [Next.js](https://nextjs.org/docs) (App Router), React, TypeScript and Tailwind CSS. NEXORA generated
this project; from here on it stands on its own. Project id: {{slug}}

## First steps

You need Git and Node.js 24.

```bash
npm run setup   # turns on the Git hooks; once in every clone
npm ci          # installs the exact versions of package-lock.json
npm run dev     # http://localhost:3000
```

Then start a branch, change something, and run `npm run verify` before you push.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Builds the site into `.next/`; with `output: "export"` in `next.config.ts`, as plain files into `out/` |
| `npm run preview` | Serves the last build on this computer and prints its address |
| `npm run verify` | All checks; the result is in `.harness/result.json` |
| `npm run types`, `npm run lint`, `npm test` | One check on its own |
| `npm run harness:browser` | Downloads the browser for the width check |

`npm run verify` looks for committed secrets, checks types, code style and unit tests, builds the site, follows every
internal link of the built site, and opens every page at 360, 768, 1024 and 1440 px to see that nothing is wider than the
window. For the last check it uses the browser of `harness:browser`, else an installed Chrome or Edge, or the program file
named in `HARNESS_BROWSER`. Without any browser the check fails. Links to other sites are listed, never opened.

## Where things are

| Path | What it holds |
| --- | --- |
| `src/site.ts` | Name and languages of the site |
| `src/locales.ts` | Address, name and writing direction of each language |
| `src/app/` | Pages by address; `[[...path]]` is the start page in every language. A page in another folder needs a `layout.tsx` there that returns `SiteDocument` |
| `src/components/`, `src/styles/` | The common frame of the pages, styles |
| `src/env.ts`, `.env.example` | Environment variables |
| `public/` | Files served as they are |
| `tests/`, `harness/` | Unit tests; the checks of `npm run verify` |
| `nexora.project.json` | The plan and the versions this project was generated from |

## Secrets

Copy `.env.example` to `.env` and fill in the values there. Git ignores `.env`; no value belongs in any other file. To add
a variable, write its name in `src/env.ts` and in `.env.example`; both files show how. Code that needs it calls `readEnv`,
which names a missing variable but never shows a value. Call it in code that runs on the server or during the build, not in
a file with `"use client"`, and pass no secret to such a file: what it receives reaches the browser. Next.js also writes the
value of every variable named `NEXT_PUBLIC_…` into the code for the browser. This covers development only: the variables of
the live site are set at its host.

## Guard rails

- `.githooks/pre-commit` refuses `.env` files and secrets it recognizes by their form or name.
- `.githooks/pre-push` lets the first push create `main` and then refuses to push to it or to delete it. Changes go
  through a branch and a pull request.
- `.claude/settings.json` denies Claude Code destructive Git commands and reading `.env`.
- `.github/workflows/ci.yml` runs `npm run verify` for every pull request.
- `.github/main-ruleset.json` protects `main` on GitHub. After the first push, import it once: **Settings > Rules >
  Rulesets > New ruleset > Import a ruleset**.

What they do not do: the hooks work only in a clone where `npm run setup` was run, and `--no-verify` skips them. A secret
without a known form gets through. The rules for Claude Code match the text of a command, so another wording or another tool
is not stopped. Only the imported ruleset protects `main` for everyone, and GitHub may offer rulesets for private
repositories only with a paid plan. A secret that was committed or pushed has to be replaced at its provider.

## Packages

All versions are fixed. Two packages have a copyleft licence and are used unchanged: `lightningcss` (MPL-2.0), which only
the build uses, and the `libvips` library of `sharp` (LGPL-3.0-or-later), with which the server of Next.js
resizes pictures.
