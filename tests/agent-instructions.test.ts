// Stage I Part I, P3 (NX-AUD-014, 066, 067, 068): the agents' and Skills' instructions match what the engine and the
// operating model support. Client-project artefacts stay out of this engine repository; the intake analyst follows
// the nexora-intake Skill and hands back to the main session; the architect confirms the plan's adaptation modes
// instead of overriding them; and OVERVIEW §7 names the orchestrator and every agent's hand-off. (NX-AUD-065, the PR
// steward's ancestor condition, is checked in tests/merge-gate-policy-text.test.ts.)
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HARNESS_CHECKS } from "../src/generator/result.js";
import { agentTools, frontMatterOf, toolsOf } from "./agent-tools.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const norm = (text: string): string => text.replace(/\s+/g, " ").trim();

const AGENTS = readdirSync(join(ROOT, ".claude/agents"))
  .filter((f) => f.endsWith(".md"))
  .map((f) => f.slice(0, -".md".length))
  .sort();
const SKILLS = readdirSync(join(ROOT, ".claude/skills"), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const AGENT_FILES = AGENTS.map((name) => `.claude/agents/${name}.md`);
const SKILL_FILES = SKILLS.map((name) => `.claude/skills/${name}/SKILL.md`);
const INSTRUCTIONS = [...AGENT_FILES, ...SKILL_FILES];

/** A text's sentences, whitespace collapsed (a list item without a full stop stays one sentence). */
const sentences = (text: string): string[] =>
  norm(text)
    .split(/(?<=[.;])\s+|\s+(?=- )/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

/** OVERVIEW §7, from its heading to the next level-2 heading or the end. */
function executionLayer(): string {
  const overview = read("docs/architecture/OVERVIEW.md");
  const start = overview.search(/^## 7\. Execution layer$/m);
  if (start < 0) return "";
  const rest = overview.slice(start + 1);
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
}

describe("the instructions found the agents and Skills", () => {
  it("there are agents and Skills to check", () => {
    expect(AGENTS.length).toBeGreaterThanOrEqual(5);
    expect(SKILLS.length).toBeGreaterThanOrEqual(3);
  });
});

describe("NX-AUD-014: client-project artefacts never go to the engine repository", () => {
  it.each(INSTRUCTIONS)("%s does not point anything at the engine's ADR folder", (file) => {
    // The engine's ADRs record engine decisions; a client project's ADRs go to its own repository.
    expect(read(file), file).not.toMatch(/docs\/architecture\/adr/);
  });

  it.each(INSTRUCTIONS)("%s names the workflow catalog only for engine changes", (file) => {
    for (const sentence of sentences(read(file)).filter((s) => /workflows\/catalog/.test(s)))
      expect(sentence, file).toMatch(/\bengine\b/);
  });

  it.each(INSTRUCTIONS)("%s defines no workflow for one project", (file) => {
    expect(norm(read(file)), file).not.toMatch(/project-specific workflow|define a project workflow/i);
  });

  it("the architect records project ADRs in the project's own repository, and says the engine's records are engine-only", () => {
    const text = norm(read(".claude/agents/nexora-architect.md"));
    expect(text).toMatch(/as ADRs in `docs\/adr\/` of the project's own repository, `~\/nexora-projects\/<slug>\/`/);
    expect(text).toMatch(/While it does not exist, put the decisions in the hand-back; never make that folder yourself/);
    // ADR-0003 keeps only the brief and the plan in Microsoft 365; the architect claims no Microsoft 365 home for ADRs.
    expect(text).not.toMatch(/keeps them in the client's subfolder/);
    expect(norm(read("docs/architecture/adr/0003-client-documents-in-microsoft-365.md"))).toMatch(
      /Client briefs and generated plans are client data as well: they are produced in the git-ignored `out\/projects\/<slug>\/` and kept in the client's subfolder/,
    );
    expect(text).toMatch(/Client-project artefacts never enter this engine repository: its ADRs and its workflow catalog record engine decisions only/);
  });

  it("the implementer keeps client-project code in the project's own repository and engine changes on an engine branch", () => {
    const text = norm(read(".claude/agents/nexora-implementer.md"));
    expect(text).toMatch(/Client-project code and artefacts live in the project's own repository `~\/nexora-projects\/<slug>\/`[^.]*never in this engine repository, its git-ignored `out\/` included/);
    expect(text).toMatch(/Engine changes \(a rule, a catalog workflow, a test\) go on a feature branch of this repository/);
  });

  it.each([...INSTRUCTIONS, "docs/integrations/MICROSOFT-365.md", "docs/architecture/OVERVIEW.md"])("%s puts no code and no ADR of a project into this checkout", (file) => {
    for (const part of norm(read(file)).split(/(?<=[.;|])\s+/).filter((text) => text.includes("out/projects/")))
      if (/\b(?:code|tests|ADRs?)\b/i.test(part.replace(/ADR-\d+|exit code \d/g, ""))) expect(part, file).toMatch(/never|own repository/);
  });

  it("the architecture-and-stack catalog workflow records the project's ADRs outside the engine repository", () => {
    const yaml = read("workflows/catalog/architecture-and-stack.yaml");
    const adrSteps = yaml.split("\n").filter((line) => /^\s+- .*\bADRs?\b/.test(line));
    expect(adrSteps).toHaveLength(1);
    expect(adrSteps[0]).toMatch(/the project's architecture decisions .* as ADRs in the project's own repository, never in the NEXORA engine repository/);
  });
});

describe("NX-AUD-066: the intake analyst follows the nexora-intake Skill and hands back", () => {
  const AGENT = ".claude/agents/nexora-intake-analyst.md";
  const text = norm(read(AGENT));

  it("follows the Skill instead of restating its steps", () => {
    expect(text).toMatch(/Follow the `nexora-intake` Skill \(`\.claude\/skills\/nexora-intake\/SKILL\.md`\) step by step/);
    expect(text).toMatch(/This agent does not restate it/);
    // The Skill's own commands appear only in the Skill.
    expect(read(".claude/skills/nexora-intake/SKILL.md")).toMatch(/npm run nexora -- plan out\/projects\/<slug>\/brief\.yaml/);
    expect(text).not.toMatch(/npm run nexora -- (?:validate|plan)/);
    // No numbered procedure of its own.
    expect(read(AGENT)).not.toMatch(/^\d+\. /m);
  });

  it("has a hand-back line: what it hands back to the main session, and that it stops", () => {
    expect(text).toMatch(/\*\*Hand-back:\*\* once the brief is validated and `out\/projects\/<slug>\/PLAN\.md` and `plan\.json` are written \(or the plan is blocked, exit code 2\), stop and hand back to the main session/);
    for (const item of ["the paths of `brief.yaml`, `PLAN.md` and `plan.json`", "the target subfolder `Clients/<project>/`", "the readiness verdict", "the blocking questions", "one consolidated request"])
      expect(text).toContain(item);
    expect(text).toMatch(/The main session writes the brief and the plan to Microsoft 365 \(`nexora-client-documents` Skill\)/);
    expect(text).toMatch(/You do nothing after the hand-back/);
  });

  it("does no Microsoft 365 write itself, and its tools are read-only", () => {
    expect(text).toMatch(/your tools are read-only/);
    expect(text).toMatch(/never upload, copy or rename anything/);
    for (const tool of agentTools("nexora-intake-analyst").filter((t) => t.startsWith("mcp__Microsoft_365")))
      expect(["mcp__Microsoft_365__sharepoint_folder_search", "mcp__Microsoft_365__read_resource"]).toContain(tool);
  });

  it("the Skill says where a subagent run stops, and the agent points to that stop", () => {
    const skill = norm(read(".claude/skills/nexora-intake/SKILL.md"));
    expect(skill).toMatch(/Run by the `nexora-intake-analyst` subagent, the Skill stops at the hand-back\. When step 1 has a question \(a required field is missing, so `validate` would fail with exit code 1\), the subagent stops at step 1 and hands the question back instead of asking it\. Otherwise it does steps 2–4 up to `PLAN\.md` and `plan\.json` and leaves step 4's Microsoft 365 copy and step 5 to the main session/);
    // The steps the note names are still those steps of the Skill.
    expect(skill).toMatch(/1\. Extract the five required fields .* ask for it — once, together\./);
    expect(skill).toMatch(/4\. Write the plan twice.* `npm run nexora -- plan .* Keep the brief and the plan in the client's subfolder of the Microsoft 365 "Nexora documents" folder/);
    expect(skill).toMatch(/5\. Summarize for the user/);
    expect(text).toMatch(/As a subagent you stop at the hand-back the Skill describes for you: at step 1 when a required field is missing, otherwise after steps 2–4 up to `PLAN\.md` and `plan\.json`; step 4's Microsoft 365 copy and step 5 are the main session's/);
    expect(text).toMatch(/When a required brief field is missing \(step 1\), stop before `validate` and hand back only the question for the missing fields/);
    expect(text).not.toMatch(/it adds only the following/);
  });

  it("docs/STATUS.md records follow-up 1 as taken up by P3 (NX-AUD-066), keeping its original text", () => {
    const status = norm(read("docs/STATUS.md"));
    expect(status).toMatch(/1\. The intake procedure is written twice/);
    expect(status).toMatch(/Taken up in P3 \(NX-AUD-066\): the agent now follows the Skill without restating its steps/);
  });
});

describe("NX-AUD-067: the architect confirms the plan's adaptation modes and claims no unsupported override", () => {
  const text = norm(read(".claude/agents/nexora-architect.md"));

  it("confirms the modes the plan chose and records deviations", () => {
    expect(text).toMatch(/confirms the adaptation modes the plan chose for its workflows and records deviations/);
    expect(text).toMatch(/Confirm the adaptation modes the plan chose \(`reuse`, `configure` or `custom` per workflow\) and record deviations/);
    expect(text).toMatch(/The engine has no per-project mode override and no workflows defined for one project/);
  });

  it("does not claim to decide modes, to override them or to define workflows for one project", () => {
    expect(text).not.toMatch(/decides? reuse\/configure\/custom/i);
    expect(text).not.toMatch(/adapt it in `workflows\/catalog\/`/);
    expect(text).not.toMatch(/(?<!no per-project mode )override(?:s)? (?:the|a) mode/i);
  });

  it("names what the planner itself does to modes and which workflows it generates", () => {
    expect(text).toMatch(/the planner sets each mode from the catalog's adaptation rules \(`core-development` moves from `reuse` to `configure` when the brief's standard pages, custom features or a capability it builds, such as user accounts, attach to it\) and generates only its own `standard-pages` and `custom-feature-\*` workflows/);
  });

  it("the engine indeed assigns each mode itself (the premise of the wording)", () => {
    const planner = read("src/workflows/planner.ts");
    expect(planner).toMatch(/const mode = redesign\.length > 0 \? "custom" : configure\.length > 0 \? "configure" : "reuse";/);
    expect(planner).toMatch(/if \(core\.mode === "reuse"\) core\.mode = "configure";/);
    expect(planner).toMatch(/const STANDARD_PAGES_ID = "standard-pages";/);
    expect(planner).toMatch(/const CUSTOM_FEATURE_PREFIX = "custom-feature-";/);
    expect(read("src/types.ts")).toMatch(/export type AdaptationMode = "reuse" \| "configure" \| "custom";/);
  });
});

describe("NX-AUD-068: OVERVIEW §7 Execution layer names the orchestrator and every agent's hand-off", () => {
  const section = executionLayer();
  const text = norm(section);

  it("exists, says the main session orchestrates and that agents hand back instead of starting one another", () => {
    expect(section).not.toBe("");
    expect(text).toMatch(/The main Claude Code session orchestrates/);
    expect(text).toMatch(/An agent never starts another agent: it stops and hands back to the main session, which starts the next one/);
    expect(text).toMatch(/run manually today \(§1\); automated orchestration is Stage III/);
    // §1 points to it.
    expect(read("docs/architecture/OVERVIEW.md")).toContain("[§7 Execution layer](#7-execution-layer)");
  });

  it("has a hand-off table with when, input, hand-back and next for each agent", () => {
    expect(section).toMatch(/^\| Agent \| Runs when \| Input \| Output, handed back to the main session \| Next \|$/m);
  });

  it.each(AGENTS)("lists %s in exactly one complete row of the hand-off table", (agent) => {
    const rows = section.split("\n").filter((line) => line.startsWith(`| \`${agent}\` |`));
    expect(rows).toHaveLength(1);
    const cells = (rows[0] ?? "").split("|").slice(1, -1).map((c) => c.trim());
    expect(cells).toHaveLength(5);
    for (const cell of cells) expect(cell.length, `${agent}: ${rows[0]}`).toBeGreaterThan(0);
  });

  it("says which agents have Microsoft 365 tools, as their tool lists do", () => {
    const withM365 = AGENTS.filter((agent) => agentTools(agent).some((tool) => tool.startsWith("mcp__Microsoft_365")));
    expect(withM365).toEqual(["nexora-intake-analyst"]);
    expect(text).toMatch(/only `nexora-intake-analyst` has Microsoft 365 tools, the read-only `sharepoint_folder_search` and `read_resource`/);
    expect(text).not.toMatch(/subagents get read-only Microsoft 365 tools/);
    expect(norm(read(".claude/skills/nexora-client-documents/SKILL.md"))).toMatch(
      /Of the agents only `nexora-intake-analyst` has Microsoft 365 tools, the read-only `sharepoint_folder_search` and `read_resource`/,
    );
  });

  it("STATUS names each agent's read-only MCP tools as their tool lists do", () => {
    const status = norm(read("docs/STATUS.md"));
    expect(status).toMatch(/Graphify review tools \(`nexora-pr-steward`\), Context7 \(`nexora-architect`\) and the Microsoft 365 folder read \(`nexora-intake-analyst` only\)/);
    const mcp = (agent: string): string[] =>
      agentTools(agent)
        .filter((t) => t.startsWith("mcp__"))
        .map((t) => t.split("__")[1] ?? "");
    expect(new Set(mcp("nexora-pr-steward"))).toEqual(new Set(["Graphify", "claude-code-remote"]));
    expect(new Set(mcp("nexora-architect"))).toEqual(new Set(["Context7"]));
    expect(new Set(mcp("nexora-intake-analyst"))).toEqual(new Set(["Microsoft_365"]));
    expect(mcp("nexora-implementer")).toEqual([]);
    expect(mcp("nexora-qa-validator")).toEqual([]);
  });

  it("the tool lists are read in both YAML forms, and a missing list is an error, not \"no tools\"", () => {
    const agent = (tools: string): string => `---\nname: x\ndescription: y\n${tools}---\nbody\n`;
    const upload = "mcp__Microsoft_365__sharepoint_upload_file";
    expect(toolsOf(agent(`tools: Read, ${upload}\n`), "x")).toEqual(["Read", upload]);
    expect(toolsOf(agent(`tools:\n  - Read\n  - ${upload}\n`), "x")).toEqual(["Read", upload]);
    for (const none of ["", "tools:\n", 'tools: ""\n', "tools: []\n"])
      expect(() => toolsOf(agent(none), "x"), none).toThrow(/inherit every tool/);
    // An empty or non-text list item is an error, not a tool called "null"; CRLF files read like LF ones.
    for (const item of ["", " 5", " { a: b }"])
      expect(() => toolsOf(agent(`tools:\n  - Read\n  -${item}\n`), "x"), item).toThrow(/not a tool name/);
    const crlf = agent("tools: Read, Grep\n").replaceAll("\n", "\r\n");
    expect(toolsOf(crlf, "x")).toEqual(["Read", "Grep"]);
    expect(frontMatterOf(crlf)?.["name"]).toBe("x");
    expect(frontMatterOf("no front matter\n")).toBeUndefined();
  });

  it("names every Skill", () => {
    for (const skill of SKILLS) expect(text).toContain(`\`${skill}\``);
  });

  it("lists no agent that does not exist", () => {
    const listed = [...section.matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map((m) => m[1]);
    expect(listed.sort()).toEqual(AGENTS);
  });

  it("says that client-project workflows naming the PR steward publish no PR yet", () => {
    const naming = readdirSync(join(ROOT, "workflows/catalog"))
      .filter((f) => f.endsWith(".yaml") && /^\s+- nexora-pr-steward$/m.test(read(`workflows/catalog/${f}`)));
    expect(naming.length).toBeGreaterThan(0);
    expect(text).toMatch(/Most catalog workflows and every generated workflow of a client project name the `nexora-pr-lifecycle` Skill, and some catalog workflows name `nexora-pr-steward`\. A client project's repository is local, and nothing of it is published as a pull request yet: the steward drives only this engine repository's PRs/);
  });

  it.each(AGENT_FILES)("%s has a hand-back line saying what it hands back", (file) => {
    expect(norm(read(file)), file).toMatch(/(?:\*\*Hand-back:\*\*|- Hand back to the main session:)/);
  });

  it.each(AGENT_FILES)("%s points to the Execution layer and hands back to the main session", (file) => {
    const agent = norm(read(file));
    expect(agent, file).toMatch(/The main Claude Code session starts you and you hand back to it \(docs\/architecture\/OVERVIEW\.md §7, Execution layer\)/);
    // No agent hands over to another agent directly.
    expect(agent, file).not.toMatch(/Hand (?:over|the branch) to `nexora-/);
  });
});

describe("NX-AUD-086: the intake writes the JSON plan, the documented interface, beside PLAN.md", () => {
  const step4 = /^4\. [\s\S]*?(?=^5\. )/m.exec(read(".claude/skills/nexora-intake/SKILL.md"))?.[0] ?? "";
  const commands = norm(step4).match(/npm run nexora -- plan [^`]*/g) ?? [];

  it("step 4 of the Skill plans twice from the same brief with the same date", () => {
    expect(commands).toHaveLength(2);
    const [markdown = "", json = ""] = commands;
    expect(markdown).toMatch(/--out out\/projects\/<slug>\/PLAN\.md$/);
    expect(json).toMatch(/--format json --out out\/projects\/<slug>\/plan\.json$/);
    for (const command of commands) expect(command).toMatch(/plan out\/projects\/<slug>\/brief\.yaml --today <YYYY-MM-DD> /);
  });

  it("the hand-back, the execution layer and the client-data rules name it", () => {
    expect(norm(read(".claude/agents/nexora-intake-analyst.md"))).toMatch(/`out\/projects\/<slug>\/PLAN\.md` and `plan\.json` are written/);
    const rows = read("docs/architecture/OVERVIEW.md").split("\n");
    for (const agent of ["nexora-intake-analyst", "nexora-architect"])
      expect(rows.find((line) => line.startsWith(`| \`${agent}\` |`)), agent).toContain("`plan.json`");
    const contents = read("docs/integrations/MICROSOFT-365.md").split("\n").find((line) => line.startsWith("| Contents |"));
    expect(contents).toContain("(`brief.yaml`, `PLAN.md`, `plan.json`)");
  });
});

describe("Stage II Part II: the agents work with the design system and the components of a project", () => {
  const agent = (name: string): string => norm(read(`.claude/agents/${name}.md`));

  it("the implementer builds pages from the components, with values of src/design/ only", () => {
    expect(agent("nexora-implementer")).toMatch(/Build pages from its components .* Take every colour, size, font and corner from `src\/design\/`/);
  });

  it("the architect plans no second set of components or values, and finds the first one", () => {
    const text = agent("nexora-architect");
    expect(text).toContain("Plan no second component library, theme or set of values.");
    expect(readdirSync(join(ROOT, /`(templates\/[^`]+)` lists them/.exec(text)?.[1] ?? "no folder"))).toContain("Button.astro");
  });

  it("the validator reports every check that a project has, by its name", () => {
    const list = /report each check of `\.harness\/result\.json`: ([^.]+)\./.exec(agent("nexora-qa-validator"))?.[1] ?? "";
    expect(list.match(/\w+(?=`)/g)).toEqual(expect.arrayContaining([...HARNESS_CHECKS]));
  });
});
