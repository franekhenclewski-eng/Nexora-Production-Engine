#!/usr/bin/env node
/**
 * Policy integrity check (NEXORA-OP-1 §9).
 *
 * Fails when:
 *  - the authoritative policy or principle documents are missing or lose their IDs;
 *  - a file that must reference the policy stops referencing NEXORA-OP-1;
 *  - policy sections are duplicated outside the authoritative file;
 *  - a relative Markdown link points to a missing file;
 *  - an agent/Skill lacks valid frontmatter (Skill name must equal its directory);
 *  - the Microsoft 365 registry is malformed;
 *  - an obvious secret pattern is present in a tracked text file.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];
const read = (p) => readFileSync(join(root, p), "utf8");
const rel = (p) => relative(root, p);

const POLICY = "docs/policy/OPERATING-POLICY.md";
const PRINCIPLE = "docs/principles/MINIMAL-INTAKE-AND-ADAPTIVE-WORKFLOWS.md";
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "coverage"]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const allFiles = walk(root);
const mdFiles = allFiles.filter((f) => f.endsWith(".md"));

// 1. Authoritative documents
for (const [file, id] of [
  [POLICY, "NEXORA-OP-1"],
  [PRINCIPLE, "NEXORA-PR-1"],
]) {
  if (!existsSync(join(root, file))) errors.push(`missing authoritative document ${file}`);
  else if (!read(file).includes(id)) errors.push(`${file} must declare ${id}`);
}

// 2. Required references
const mustReference = [
  "CLAUDE.md",
  "docs/workflows/PR-LIFECYCLE.md",
  "docs/standards/DEVELOPMENT-STANDARDS.md",
  PRINCIPLE,
  ...allFiles
    .map(rel)
    .filter((f) => /^\.claude\/agents\/[^/]+\.md$/.test(f) || /^\.claude\/skills\/[^/]+\/SKILL\.md$/.test(f)),
];
for (const file of mustReference) {
  if (!existsSync(join(root, file))) errors.push(`missing ${file}`);
  else if (!read(file).includes("NEXORA-OP-1")) errors.push(`${file} must reference NEXORA-OP-1`);
}

// 3. No duplicated policy sections outside the authoritative file
const policyOnlyHeadings = [/^#{1,4}\s.*Prohibited without explicit authorization/im, /^#{1,4}\s.*Critical-blocker protocol/im];
for (const file of mdFiles.map(rel)) {
  if (file === POLICY) continue;
  const text = read(file);
  for (const re of policyOnlyHeadings) {
    if (re.test(text)) errors.push(`${file} duplicates a policy section (${re.source}); reference ${POLICY} instead`);
  }
}

// 4. Relative Markdown links resolve
const linkRe = /\[[^\]]*\]\(([^)\s]+)\)/g;
for (const file of mdFiles) {
  const text = readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
  for (const m of text.matchAll(linkRe)) {
    const target = m[1];
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const path = target.split("#")[0];
    if (!path) continue;
    if (!existsSync(resolve(dirname(file), path))) errors.push(`${rel(file)}: broken link ${target}`);
  }
}

// 5. Agent / Skill frontmatter
for (const file of mustReference.filter((f) => f.startsWith(".claude/"))) {
  const fm = /^---\n([\s\S]*?)\n---/.exec(read(file));
  if (!fm) {
    errors.push(`${file}: missing frontmatter`);
    continue;
  }
  const name = /^name:\s*(\S+)/m.exec(fm[1])?.[1];
  const description = /^description:\s*(.+)/m.exec(fm[1])?.[1];
  if (!name || !description) errors.push(`${file}: frontmatter needs name and description`);
  const skillDir = /^\.claude\/skills\/([^/]+)\/SKILL\.md$/.exec(file)?.[1];
  if (skillDir && name !== skillDir) errors.push(`${file}: name "${name}" must equal directory "${skillDir}"`);
  const agentFile = /^\.claude\/agents\/([^/]+)\.md$/.exec(file)?.[1];
  if (agentFile && name !== agentFile) errors.push(`${file}: name "${name}" must equal file name "${agentFile}"`);
}

// 6. Microsoft 365 registry sanity
try {
  const reg = JSON.parse(read("integrations/microsoft365/nexora-documents.json"));
  if (reg.folder?.name !== "Nexora documents") errors.push("registry: folder.name must be 'Nexora documents'");
  if (!reg.folder?.uri?.endsWith(reg.folder?.itemId ?? "\u0000")) errors.push("registry: folder.uri must end with folder.itemId");
} catch (e) {
  errors.push(`registry: ${e.message}`);
}

// 7. Secret patterns
const secretRes = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}\b/,
];
const textExt = /\.(md|ts|js|mjs|json|ya?ml|txt)$/;
for (const file of allFiles.filter((f) => textExt.test(f) && !f.endsWith("package-lock.json"))) {
  const text = readFileSync(file, "utf8");
  for (const re of secretRes) if (re.test(text)) errors.push(`${rel(file)}: possible secret (${re.source})`);
}

if (errors.length) {
  console.error(`Policy integrity check FAILED (${errors.length}):`);
  for (const e of errors) console.error(`  ✖ ${e}`);
  process.exit(1);
}
console.log(`Policy integrity check passed (${mustReference.length} referencing files, ${mdFiles.length} Markdown files).`);
