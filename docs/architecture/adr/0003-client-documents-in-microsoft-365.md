# ADR-0003: Client document templates in Microsoft 365

- Status: Accepted (2026-12-20)

## Context
NEXORA needs practical client documents (questionnaire, offer, contract, DPA, acceptance, handover, SLA).
They are Word documents edited by people, may contain business terms, and filled copies contain client data.
The user created the OneDrive folder "Nexora documents" for them.

## Decision
- Templates live in the Microsoft 365 folder "Nexora documents"; access is per-session via the claude.ai
  Microsoft 365 connector (no credentials in the repo).
- The repository holds `integrations/microsoft365/nexora-documents.json`: folder identifiers + template registry
  (id, stage, expected file name, status), validated in code and CI.
- Workflows reference templates by id (`clientDocuments`); plans list the documents needed per stage.
- Client briefs and generated plans are client data as well: they are produced in the git-ignored
  `out/projects/<slug>/` and kept in the client's subfolder of "Nexora documents"; the policy check rejects a
  `projects/` folder and a brief or a generated plan anywhere else in the repository, except the example briefs, their
  golden plans (`tests/golden/*.plan.json`), the example in `README.md` and the briefs of the tests (two named fixtures
  and the code under `tests/`). The Markdown plan quotes parts of the brief, and a plan in JSON contains the whole brief.

## Consequences
+ Documents stay editable in Word and out of Git; client data never enters the repository.
+ Plans show which documents are still missing (`pending-template`).
− Registry status must be synced when templates are uploaded (nexora-client-documents Skill).
