#!/usr/bin/env node
/**
 * Regenerates docs/evidence/FILE_SHA256SUMS.txt, the release checksum manifest
 * checked by scripts/validate.py ("release checksum manifest is complete and current").
 * It covers exactly the files git would ship (tracked + new, minus .gitignore), so
 * local state such as supabase/.temp and node_modules is never included.
 * Usage: npm run checksums      (run after your changes, before committing)
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST = "docs/evidence/FILE_SHA256SUMS.txt";
const SKIP = new Set([".tmp", "coverage", "dist", "build"]);
// Not listed: automatic dependency updates change these. npm verifies packages through the lock file, and the
// workflow is not part of the deployed system. Must match validate.py.
const UNLISTED = new Set(["package.json", "package-lock.json", ".github/workflows/ci.yml"]);
const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT })
  .toString("utf8").split("\0").filter(Boolean)
  .filter((f) => f !== MANIFEST && !UNLISTED.has(f) && !f.split("/").some((part) => SKIP.has(part)))
  .filter((f) => { try { return statSync(join(ROOT, f)).isFile(); } catch { return false; } })
  .sort();
// Line-ending neutral: text files are hashed with CRLF turned into LF (as git stores them),
// so a Windows working copy and a Linux CI checkout give the same checksums. Binary files
// (any NUL byte in the first 8 KB) are hashed as they are. Must match scripts/validate.py.
const normalised = (buf) => (buf.subarray(0, 8192).includes(0) ? buf : Buffer.from(buf.toString("latin1").replace(/\r\n/g, "\n"), "latin1"));
const lines = files.map((f) => createHash("sha256").update(normalised(readFileSync(join(ROOT, f)))).digest("hex") + "  " + f);
writeFileSync(join(ROOT, MANIFEST), lines.join("\n") + "\n");
console.log(`Wrote ${files.length} checksums to ${MANIFEST}`);
