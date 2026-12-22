---
name: nexora-client-documents
description: Work with NEXORA client-document templates (Word) in the Microsoft 365 OneDrive folder "Nexora documents" — verify the folder, list/sync templates into the registry, prepare filled copies for a client project. Use when a plan stage needs offers, contracts, DPAs, acceptance or handover documents, or when templates were added to the folder.
---

# NEXORA client documents (Microsoft 365)

Folder and access: docs/integrations/MICROSOFT-365.md. Registry: `integrations/microsoft365/nexora-documents.json`.
Permissions: `NEXORA-OP-1` — sending documents to clients or signing anything requires the user's authorization (§4.4).
Tools: the steps below need the Microsoft 365 connector (`mcp__Microsoft_365__*`). Of the agents only
`nexora-intake-analyst` has Microsoft 365 tools, the read-only `sharepoint_folder_search` and `read_resource`, so it
can verify the folder and read templates; for a workflow run by any other agent the main session does these steps.
Every write (upload, copy, rename) runs in the orchestrating main session: a subagent prepares the content and
hands the Microsoft 365 write back to the main session.

## Verify / sync the folder
1. `sharepoint_folder_search(name: "Nexora documents")` → confirm the item id matches the registry.
2. `read_resource(uri: <registry folder.uri>)` → list files.
3. For each Word file matching a template `fileName` set `status: "available"`; propose registry entries for
   new files; update `verifiedAt` and `contentsAtVerification`. Run `npm test`, open a PR.

## Prepare a document for a client project
1. Read the template with `read_resource(<file uri>?as=file)` to get the original .docx.
2. Fill it from the project plan/brief (use the docx Skill), keeping the template's structure.
3. Save the filled copy to the client's subfolder `Clients/<project>/` in "Nexora documents" — never to Git. The
   location, access and retention of client data: docs/integrations/MICROSOFT-365.md §6. `<project>` is the plan's
   `project.slug`.
4. Tell the user the document is ready; do not send it to the client without authorization.
