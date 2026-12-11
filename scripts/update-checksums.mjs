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
const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT })
  .toString("utf8").split("\0").filter(Boolean)
  .filter((f) => f !== MANIFEST && !f.split("/").some((part) => SKIP.has(part)))
  .filter((f) => { try { return statSync(join(ROOT, f)).isFile(); } catch { return false; } })
  .sort();
const lines = files.map((f) => createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex") + "  " + f);
writeFileSync(join(ROOT, MANIFEST), lines.join("\n") + "\n");
console.log(`Wrote ${files.length} checksums to ${MANIFEST}`);
