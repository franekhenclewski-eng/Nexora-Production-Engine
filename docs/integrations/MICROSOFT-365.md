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
- The connector held `Files.Read.All` and `Files.ReadWrite.All` at verification; the registry records them as
  `requiredScopes`. Both are **account-wide**: they reach every file of the signed-in OneDrive, not only this
  folder. **Known limitation:** keeping the work inside "Nexora documents" is procedural, not technical. The Skills
  name only this folder, of the agents only `nexora-intake-analyst` has Microsoft 365 tools (read-only), and every
  write runs in the main session; nothing in the connector stops a session from reaching other files of the
  account.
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
   `nexora-client-documents` Skill; the filled copy goes to the client's subfolder ([§6](#6-client-data)). **Sending** any document to a client is an external communication and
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

## 6. Client data

A client's brief and plan and the filled copies of templates are client data (ADR-0003; NEXORA-OP-1 §6). They
live in Microsoft 365, never in this repository, in one subfolder per client project. A plan in JSON (`--format json`)
contains the whole brief, so it is handled like the brief:

| Topic | Rule |
| --- | --- |
| Location | `Nexora documents/Clients/<project>/`, one subfolder per client project; `<project>` is the project's slug (`project.slug` in the plan), as in the working folder `out/projects/<slug>/`. The templates stay at the top level of "Nexora documents". |
| Contents | The brief and the plan (`brief.yaml`, `PLAN.md`, `plan.json`), which the main session copies there after intake (`nexora-intake` Skill, step 4), and the filled templates (`nexora-client-documents` Skill). Project ADRs and code are in the project's own repository, not here ([OVERVIEW §7](../architecture/OVERVIEW.md#7-execution-layer)). |
| Writes | Only the main Claude Code session writes there, through the connector on the account owner's sign-in. Of the agents only `nexora-intake-analyst` has Microsoft 365 tools, and they are read-only. |
| Access | The account owner, and anyone the owner shares "Nexora documents" or a subfolder with. A client subfolder inherits the folder's sharing, so "Nexora documents" itself is never shared with a client and never through an "anyone with the link" link (§2). Sharing a client's subfolder or a document with the client is external communication and needs the user's authorization (NEXORA-OP-1 §4.4). |
| Retention | NEXORA deletes nothing in it on its own: deleting client data needs the user's authorization (NEXORA-OP-1 §4.2). How long client data is kept (for example until the maintenance agreement ends, or until the client asks under the data processing agreement) is a contractual decision for the user (NEXORA-OP-1 §4.4), recorded in the client's agreement, not in this repository. |
| Local copy | `out/projects/<slug>/` on the machine of the session, the only local place for the brief, the plan and filled `.docx` files; the project's code and ADRs are in its own repository, `~/nexora-projects/<slug>/`. It is git-ignored and is not a backup: a cloud session's machine is thrown away after the session. The same holds for the project's repository. NEXORA deletes neither on its own (NEXORA-OP-1 §4.2); on a machine that stays, the user decides how long they are kept. |
| Passwords and keys | In none of these files. A brief in which one is recognized is refused ([OVERVIEW §2](../architecture/OVERVIEW.md#credentials-and-private-data)). |

The client subfolders share the templates folder today. A separate top-level folder for client data would let the
templates be shared without the client data; whether to set one up is the user's decision.
