# ADR-0006: Isolation of generated projects

- Status: Accepted (2026-12-23)

## Context
A project belongs to one client. It must not share files, configuration, packages or credentials with another project or with
this public repository. Trials showed that a project inside this checkout uses the engine's packages, tool configuration and
Git repository without an error.

## Decision
- **Place:** `~/nexora-projects/<slug>/`, outside every checkout. `--projects-root` is the only way to change it. A folder inside
  an engine checkout or inside another project is refused.
- **Register of slugs:** the projects folder itself. Every checkout on the machine sees it, and it cannot disagree with what
  exists. Names are compared without regard to case.
- **Creation:** everything is built in a temporary folder next to the destination and moved there in one step. An existing project,
  file, link or foreign folder is never replaced, and there is no option to do so; an empty folder is used. After a failure
  the temporary folder is removed; only the result and redacted logs stay.
- **Paths:** the slug and every path are checked again at the file system: no absolute path, no `..`, no link that leaves the
  project at any step or leads to nothing.
- **Programs:** a project's commands get an environment made from an allow list without secrets. Only the install also
  gets the network settings, whose proxy address may hold a password, and it runs no package script.
- **Repository:** each project gets its own, with `main` and one first commit by the tool, not in the user's name. The checks
  see a repository with the files staged, but can write to it, so it is made again before the commit.
- **Guard rails:** Git hooks that refuse a push to an existing `main` (the first push may create it) and a committed secret,
  deny rules for Claude Code, a CI workflow and a ruleset file for GitHub. They are the project's own; NEXORA's hook and merge gate are not copied.
- **Client data:** the brief and the plan never go into the project's repository. They stay in the ignored
  `out/projects/<slug>/` and in the client's Microsoft 365 folder (ADR-0003).
- **Secrets:** development only, in an ignored `.env`; `.env.example` holds names without values. Production secrets are Stage IV.

## Consequences
+ A project works after the engine has been moved away, and two runs cannot meet in one folder.
+ A failed run never looks like a project and does not block the next one.
− An environment list is no sandbox: a project's code runs as the same user.
− The slug is unique per machine and user. In a cloud container the folder is lost with the container, so the project has to be
  pushed.
− A protected branch needs GitHub; the user imports the ruleset once.
