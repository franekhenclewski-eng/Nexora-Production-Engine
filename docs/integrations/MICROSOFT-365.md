# Microsoft 365 Integration — "Nexora documents"

NEXORA keeps the **practical client-facing document templates** (Word) — brief questionnaires, offers,
contracts, DPAs, acceptance protocols, handover and maintenance documents — in a Microsoft 365 OneDrive folder.
The repository stores only the folder's identifiers and the template registry; documents themselves never
enter Git.

## 1. Linked folder (verified)

| Property | Value |
| --- | --- |
| Name | **Nexora documents** |
| Location | Root of the account's personal OneDrive (`/Nexora documents`) |
| Drive type | personal (OneDrive consumer) |
| Connector URI | `file:///5E6005F6B8F85102/5E6005F6B8F85102!s0611c776c6a8470c87ea6233256907a1` |
| Web URL | <https://onedrive.live.com/?id=0611c776-c6a8-470c-87ea-6233256907a1&cid=5e6005f6b8f85102> |
| Verified | 2026-12-20 via the Microsoft 365 connector (`sharepoint_folder_search` — exactly one match) |
| Contents at verification | empty — templates are to be uploaded later |

Machine-readable registry: [`integrations/microsoft365/nexora-documents.json`](../../integrations/microsoft365/nexora-documents.json)
(validated by `src/integrations/documents.ts`, covered by tests and CI).

## 2. How access works

Access is **not** stored in the repository. It is provided per session by the **claude.ai Microsoft 365 connector**
(OAuth, delegated permissions of the signed-in account):

- Claude chats and Claude Code sessions with the Microsoft 365 connector enabled can search, read and write
  files in the folder (`mcp__Microsoft_365__sharepoint_search`, `sharepoint_folder_search`, `read_resource`,
  `sharepoint_upload_file`, `sharepoint_update_file`, …).
- Scopes granted at verification include `Files.Read.All` and `Files.ReadWrite.All` (sufficient for Word templates).
- If a session lacks the connector, enable it in claude.ai → Settings → Connectors → Microsoft 365. No token,
  key or password may ever be committed (NEXORA-OP-1 §6).

Identifiers above (drive id, item id, URL) grant **no access by themselves**; the link opens only for the
account owner or people the owner explicitly shares the folder with. The repository is **public**, so these
identifiers are publicly visible: never share this folder through an "anyone with the link" link, and never
commit client documents or personal data (NEXORA-OP-1 §6).

## 3. How NEXORA uses the folder

1. Each workflow in `workflows/catalog/` lists the `clientDocuments` it needs (e.g. `project-intake` →
   brief questionnaire, offer, service agreement, DPA; `deployment-preparation` → acceptance protocol, handover).
2. `nexora plan` resolves them against the registry and lists them in the project plan with their status.
3. When a template is uploaded to the folder, set its `status` to `available` in the registry
   (file name per `fileName`, or update `fileName` to the uploaded name) and open a PR.
4. Filling a template for a concrete client happens in Microsoft 365 (copy → fill), driven by the
   `nexora-client-documents` Skill. **Sending** any document to a client is an external communication and
   requires the user's authorization (NEXORA-OP-1 §4.4).

## 4. Template registry (planned)

| id | Stage | Status |
| --- | --- | --- |
| client-brief-questionnaire | intake | pending-template |
| commercial-offer | intake | pending-template |
| service-agreement | intake | pending-template |
| data-processing-agreement | intake | pending-template |
| content-and-assets-checklist | content | pending-template |
| design-approval | design-system | pending-template |
| acceptance-protocol | deployment | pending-template |
| handover-document | deployment | pending-template |
| maintenance-agreement | maintenance | pending-template |
| change-request | maintenance | pending-template |

The list is a starting proposal; add, rename or remove entries as the real templates arrive.

## 5. Re-verification

```text
Microsoft 365 connector → sharepoint_folder_search(name: "Nexora documents")
→ read_resource(uri from the registry) to list contents
```

Update `verifiedAt` / `contentsAtVerification` in the registry after re-verifying.
