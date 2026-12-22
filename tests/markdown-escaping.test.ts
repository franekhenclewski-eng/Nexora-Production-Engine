/**
 * Inline Markdown escaping of brief text in the rendered plan (Stage I Part I finding 016, P9):
 * links, images, emphasis and code spans written in a brief must render as literal text, while
 * normal text and the markup the engine writes on purpose stay unchanged. GFM strikethrough ("~~x~~"
 * and GitHub's single "~x~") is escaped too, since GitHub is where the plan is read.
 */
import { describe, expect, it } from "vitest";
import type { ProjectBrief } from "../src/brief/schema.js";
import { buildPlan } from "../src/plan/build.js";
import { inline, renderPlanMarkdown } from "../src/report/markdown.js";

const INJECTION = "[click](https://evil.example) ![x](https://evil.example/a.png) **bold** `code` _em_ ~~x~~";

function brief(features: string[], overrides: Partial<ProjectBrief> = {}): ProjectBrief {
  return {
    project: { name: "Test", purpose: "Company website" },
    goals: { primaryOutcome: "More customers" },
    audience: { primary: "Local customers" },
    features,
    ...overrides,
  };
}

/** The characters of `text` that are not backslash-escaped (a "\x" pair is dropped as a whole). */
function unescaped(text: string): string {
  let live = "";
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\\") i += 1;
    else live += text[i];
  }
  return live;
}

describe("inline Markdown escaping of brief text (finding 016)", () => {
  it("inline() escapes links, images, emphasis and code spans", () => {
    expect(inline("[click](https://evil.example)")).toBe("\\[click\\]\\(https\\://evil.example\\)");
    expect(inline("see ![x](https://evil.example/a.png)")).toBe("see \\!\\[x\\]\\(https\\://evil.example/a.png\\)");
    expect(inline("a **bold** `code` _em_ *it*")).toBe("a \\*\\*bold\\*\\* \\`code\\` \\_em\\_ \\*it\\*");
    expect(unescaped(inline(INJECTION))).not.toMatch(/[[\]()!`*_~]/);
  });

  it("inline() escapes GFM strikethrough, double and single tilde", () => {
    expect(inline("a ~~s~~ ~t~")).toBe("a \\~\\~s\\~\\~ \\~t\\~");
    expect(inline("~~lead~~")).toBe("\\~\\~lead\\~\\~");
    expect(unescaped(inline("a ~~s~~ ~t~"))).not.toContain("~");
  });

  it("inline() escapes a backslash so it cannot cancel the escape of the next character", () => {
    expect(inline("\\[x](https://evil.example)")).toBe("\\\\\\[x\\]\\(https\\://evil.example\\)");
    expect(unescaped(inline("\\[x](https://evil.example)"))).toBe("xhttps//evil.example");
  });

  it("inline() escapes active characters at the start and the end of the text exactly once", () => {
    expect(inline("* item")).toBe("\\* item");
    expect(inline("_lead")).toBe("\\_lead");
    expect(inline("`lead")).toBe("\\`lead");
    expect(inline("[lead")).toBe("\\[lead");
    expect(inline("1) item")).toBe("1\\) item");
    expect(inline("1. item")).toBe("1\\. item");
    expect(inline("  ![x](y)  ")).toBe("\\!\\[x\\]\\(y\\)");
    expect(inline("Hello!")).toBe("Hello\\!");
    expect(inline("trailing\\")).toBe("trailing\\\\");
  });

  it("inline() leaves normal text unchanged (Polish diacritics, hyphens, dots, numbers)", () => {
    for (const text of [
      "Piekarnia Pod Kłosem",
      "Zażółć gęślą jaźń — sklep z ręcznie robioną ceramiką",
      "Wersja 2.0, 3.5 km od centrum, 24/7, e-mail: kontakt@piekarnia.example",
      "Cennik usług; O nas: FAQ & kontakt 10% taniej",
    ]) {
      expect(inline(text)).toBe(text);
    }
  });

  it("inline() shows a web address as typed and never as a GitHub autolink that would swallow the escapes", () => {
    expect(inline("https://example.com/foo_bar")).toBe("https\\://example.com/foo\\_bar");
    expect(inline("see www.example.com, WWW.Example.com")).toBe("see www\\.example.com, WWW\\.Example.com");
    expect(inline("9:00-17:00, 24/7, a: b")).toBe("9:00-17:00, 24/7, a: b");
    const plan = buildPlan(brief(["Contact form"], { business: { existingWebsite: "https://example.com/foo_bar" } }));
    const md = renderPlanMarkdown(plan);
    expect(md).toContain("current site \\(https\\://example.com/foo\\_bar\\)");
    expect(unescaped(md)).not.toContain("://");
  });

  it("inline() shows HTML entities as typed, so they cannot bring back a character the brief schema refuses", () => {
    expect(inline("&copy; &#x202E;abc&#8203; &lt;b&gt;")).toBe("&amp;copy; &amp;#x202E;abc&amp;#8203; &amp;lt;b&amp;gt;");
    expect(inline("FAQ & kontakt; R&D, a &b c;")).toBe("FAQ & kontakt; R&D, a &b c;");
  });

  it("inline() keeps a final run of # that would close the heading", () => {
    expect(inline("Kurs C #")).toBe("Kurs C \\#");
    expect(inline("Kurs ## ")).toBe("Kurs \\##");
    expect(inline("#")).toBe("\\#");
    expect(inline("Kurs C#")).toBe("Kurs C#");
    const plan = buildPlan(brief(["Contact form"], { project: { name: "Kurs C #", purpose: "Company website" } }));
    expect(renderPlanMarkdown(plan)).toContain("# NEXORA project plan: Kurs C \\#\n");
  });

  it("an injection brief renders no live link, image, emphasis or code span", () => {
    const plan = buildPlan(
      brief([INJECTION, "Contact form"], { project: { name: `Shop ${INJECTION}`, purpose: `Sell ${INJECTION}` } }),
    );
    const md = renderPlanMarkdown(plan);
    const live = unescaped(md);
    expect(md).toContain("evil.example");
    expect(live).not.toContain("](");
    expect(live).not.toContain("![");
    // No bare address GitHub would autolink either.
    expect(live).not.toMatch(/:\/\/|www\./i);
    expect(live).not.toContain("**bold**");
    expect(live).not.toContain("`code`");
    expect(live).not.toContain("_em_");
    expect(live).not.toContain("~~x~~");
    const escaped = "\\[click\\]\\(https\\://evil.example\\) \\!\\[x\\]\\(https\\://evil.example/a.png\\) " +
      "\\*\\*bold\\*\\* \\`code\\` \\_em\\_ \\~\\~x\\~\\~";
    expect(md).toContain(`# NEXORA project plan: Shop ${escaped}`);
    expect(md).toContain(`**Purpose:** Sell ${escaped}`);
    expect(md).toContain(`| ${escaped} |`);
  });

  it.each([
    ["a|b", "a\\|b"],
    ["a\\|b", "a\\\\\\|b"],
    ["a\\\\|b", "a\\\\\\\\\\|b"],
    ["ends with \\", "ends with \\\\"],
  ])("keeps a pipe in its table cell, however many backslashes stand before it (%j)", (feature, shown) => {
    const row = renderPlanMarkdown(buildPlan(brief([feature]))).split("\n").find((line) => line.startsWith(`| ${shown} |`));
    expect(row).toBeDefined();
    // 3 columns -> 4 live pipes -> 5 parts.
    expect(unescaped(row ?? "").split("|")).toHaveLength(5);
  });

  it("escapes brief text inside composed table cells while keeping the engine's markup live", () => {
    const plan = buildPlan(brief([INJECTION]));
    const md = renderPlanMarkdown(plan);
    const featureRow = md.split("\n").find((line) => line.startsWith("| \\[click"));
    expect(featureRow).toBeDefined();
    expect(featureRow).toContain("| **custom** (bespoke workflow) |");
    // 3 columns -> 4 unescaped pipes -> 5 parts when split.
    expect(featureRow?.replace(/\\\|/g, "").split("|")).toHaveLength(5);
    const custom = plan.workflows.find((entry) => entry.generated && entry.id.startsWith("custom-feature-"));
    expect(custom).toBeDefined();
    expect(md).toMatch(new RegExp(`^### \\d+\\. .*\\(\`${custom?.id}\`\\)$`, "m"));
    expect(md).toContain(`(\`${custom?.id}\`) |`);
  });

  it("escapes a preferred framework from the brief but keeps the engine's '(client preference)' text", () => {
    const plan = buildPlan(brief(["Contact form"], { constraints: { preferredStack: "[Next](https://evil.example) *v15*" } }));
    const md = renderPlanMarkdown(plan);
    expect(md).toContain("| Framework | \\[Next\\]\\(https\\://evil.example\\) \\*v15\\* (client preference) |");
  });

  it("keeps the markup the engine writes on purpose unchanged", () => {
    const plan = buildPlan(brief(["Sklep internetowy z płatnościami online", "Contact form"]));
    const md = renderPlanMarkdown(plan);
    expect(md).toMatch(/^- Project type: \*\*[a-z-]+\*\* \(confidence \d+%\)$/m);
    expect(md).toMatch(/^\| [^|]+ \(`[a-z0-9-]+`\) \| [a-z-]+ \| [a-z]+ \| \*\*yes\*\* \|/m);
    expect(md).toMatch(/^\| \d+ \| [a-z-]+ \| [^|]+ \(`[a-z0-9-]+`\) \|/m);
    expect(md).toContain('Templates from the Microsoft 365 OneDrive folder **"Nexora documents"**');
    expect(md).toContain("| Feature (from brief) | Capabilities | Built as |");
    expect(md).toContain("| Dependency | Kind | Cost | Requires user | Needed by | Reason | Policy / notes |");
    expect(md).toContain("| Sklep internetowy z płatnościami online |");
    expect(md).toContain("| Contact form | contact-form | catalog workflows |");
  });
});
