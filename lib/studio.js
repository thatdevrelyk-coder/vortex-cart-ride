import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const run = promisify(execFile);

export const APP_PATH = process.env.VORTEX_STUDIO_APP ?? "/Applications/Vortex Studio.app";
export const DATA_DIR = process.env.VORTEX_STUDIO_DATA ?? path.join(os.homedir(), "Library/Application Support/VortexStudio");
export const RECOVERY_DIR = path.join(DATA_DIR, "recovery");

export async function recoveryFiles() {
  let names;
  try {
    names = await fs.readdir(RECOVERY_DIR);
  } catch {
    return [];
  }
  const out = [];
  for (const n of names.filter((n) => n.endsWith(".vrtx"))) {
    const p = path.join(RECOVERY_DIR, n);
    const s = await fs.stat(p);
    out.push({ path: p, projectId: n.replace(/\.vrtx$/, ""), modified: s.mtime.toISOString(), bytes: s.size });
  }
  return out.sort((a, b) => b.modified.localeCompare(a.modified));
}

export async function openInStudio(file) {
  const abs = path.resolve(file);
  await fs.access(abs);
  await run("/usr/bin/open", ["-g", "-a", APP_PATH, abs]);
  return abs;
}
