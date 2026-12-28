---
name: nexora-intake
description: Start a new NEXORA website project from a concise brief (Polish or English) — validate the brief, generate the project plan with gaps, assumptions, stack, dependencies, adaptive workflows and client documents. Use when the user describes a new website project or provides a brief.
---

# NEXORA intake

Governed by `NEXORA-PR-1` (minimal intake) within `NEXORA-OP-1` autonomy limits.

Run by the `nexora-intake-analyst` subagent, the Skill stops at the hand-back. When step 1 has a question (a
required field is missing, so `validate` would fail with exit code 1), the subagent stops at step 1 and hands the
question back instead of asking it. Otherwise it does steps 2–4 up to `PLAN.md` and `plan.json` and leaves step 4's Microsoft 365
copy and step 5 to the main session (docs/architecture/OVERVIEW.md §7). Run by the main session, it does every
step.

1. Extract the five required fields from the user's message: `project.name`, `project.purpose`,
   `goals.primaryOutcome`, `audience.primary`, `features[]`. Add optional fields only if stated.
   Every requirement goes into `features[]` (one page or function per entry), `constraints` or `project.locales`,
   never only into `notes`: notes are read just for a redesign or migration, the platform being left and the
   language of the brief, and otherwise give at most a question. Functions are recognized mainly by Polish and English words,
   so write the features of a client who speaks another language in English, and the languages of the site in
   `project.locales`. No program reads a look out of a text either: write
   the main colour of the brand as `design.primaryColor` (`"#1f5a3c"`, in quotes) when the client gives one, and set
   `design.character` (`calm`, `warm`, `editorial`, `bold` or `practical`) when the client's words plainly describe one.
   When they describe none, leave it out and write the trade as a short `business.industry` ("night club", "kancelaria
   prawna"): the plan then chooses the character by the industry and says so in the assumption `design-character`. When
   that assumption names only the kind of site and another character plainly suits the trade, set it and tell the client.
   The same field makes the plan name the rules that the client has to confirm (`industry-requirements`).
   Leave out what is not given; never guess a colour.
   A password or a key the client sent goes nowhere in the file, comments included: the plan embeds the brief.
   Validation refuses the ones it recognizes, not all.
   If one of the five is genuinely absent and cannot be inferred from the message, ask for it — once, together.
2. Save as `out/projects/<slug>/brief.yaml` (see `examples/briefs/` for the format). `out/` is git-ignored:
   a client's brief and plan are client data and never enter the repository (ADR-0003; `npm run check:policy`
   fails when one, or a `projects/` folder, is saved in the repository). `<slug>` (and `<project>` in `Clients/<project>/`)
   is the plan's `project.slug`: derived from the project name ("Piekarnia Złoty Kłos" → `piekarnia-zloty-klos`:
   lower-case ASCII, words joined by hyphens, at most 40 characters) unless the brief sets `project.slug`. When
   another project already uses the slug, or the project is renamed and keeps its folder, set `project.slug` in the
   brief. Never save into another project's folder.
3. `npm run nexora -- validate out/projects/<slug>/brief.yaml`. It prints the project slug: when the folder has
   another name, rename the folder to the slug. When it refuses a brief because of a password or a key, take it out of
   the brief, tell the user to change that password, and do not repeat it. When an earlier plan or a copy in
   Microsoft 365 holds it too, write both plan files again and replace the copies; OneDrive can keep older versions,
   which the user removes.
4. Write the plan twice, with the same date (today's) in both commands, so that both files hold the same plan:
   `npm run nexora -- plan out/projects/<slug>/brief.yaml --today <YYYY-MM-DD> --out out/projects/<slug>/PLAN.md` to read, and
   `npm run nexora -- plan out/projects/<slug>/brief.yaml --today <YYYY-MM-DD> --format json --out out/projects/<slug>/plan.json`,
   the interface to whatever executes the plan (docs/architecture/OVERVIEW.md §2).
   After a rename, state the old slug as `project.slug`: `--out` then replaces the earlier plan.
   Exit code 2 = blocked (both files are still written): present only the blocking questions. Keep the brief and the plan in the client's
   subfolder of the Microsoft 365 "Nexora documents" folder (`Clients/<project>/`, `nexora-client-documents` Skill;
   location, access and retention: docs/integrations/MICROSOFT-365.md §6).
5. Summarize for the user: project type, key assumptions, stack, what they must provide (accounts, paid
   services, content), which client documents from "Nexora documents" will be used, and the section "Pages" of
   `PLAN.md` for approval: each page with its address and its place in the menu, the titles that are still open, and each
   form with its fields. The client changes a page, a title or a form through the brief: the change goes into `features[]`,
   and both plan files are written again (step 4). Then continue with the
   workflows in plan order without waiting for confirmation of non-blocking assumptions or of the list of pages; a change
   of the list has to be in the plan before `nexora generate` makes the project. The project's
   repository is made after the architect's hand-back (docs/architecture/OVERVIEW.md §7).
