import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mergeSettings, scanSettings } from "../settings.mjs";

const ride = fileURLToPath(new URL("../ride/", import.meta.url));
const defaults = fs.readFileSync(path.join(ride, "Settings.module.luau"), "utf8");
const scripts = fs.readdirSync(ride).filter((f) => f.endsWith(".luau") && f !== "Settings.module.luau");

function used() {
  const out = new Map();
  for (const file of scripts) {
    const src = fs.readFileSync(path.join(ride, file), "utf8");
    const note = (group, key) => out.set(`${group}.${key}`, file);
    for (const [, group, key] of src.matchAll(/\bSettings\.(\w+)\.(\w+)/g)) note(group, key);
    for (const [, alias, group] of src.matchAll(/\blocal (\w+) = (?:CartTrack\.)?Settings\.(\w+)\s*$/gm)) {
      for (const [, key] of src.matchAll(new RegExp(`\\b${alias}\\.(\\w+)`, "g"))) note(group, key);
    }
  }
  return out;
}

const all = () => {
  const keys = new Set();
  for (const [name, group] of scanSettings(defaults).groups) for (const key of group.keys.keys()) keys.add(`${name}.${key}`);
  return keys;
};

test("every setting the scripts use is in Settings", () => {
  const have = all();
  for (const [key, file] of used()) assert.ok(have.has(key), `${file} uses Settings.${key}, which Settings doesn't have`);
});

test("every setting in Settings is used by a script", () => {
  const uses = used();
  for (const key of all()) assert.ok(uses.has(key), `Settings.${key} isn't used by any script`);
});

test("merging the defaults into themselves changes nothing", () => {
  const merged = mergeSettings(defaults, defaults);
  assert.deepEqual(merged.added, []);
  assert.equal(merged.source, defaults);
});

test("merging keeps changed values and adds missing keys and groups before yours", () => {
  const yours = ["return {", "\tDriving = {", "\t\tPower = 999,", "\t},", "\tMessages = {", '\t\tFinished = "Done in {time}! }}",', "\t},", "}", ""].join("\n");
  const merged = mergeSettings(yours, defaults);
  assert.ok(merged.added.includes("Driving.Brakes"));
  assert.ok(merged.added.includes("Camera.MinZoom"));
  assert.ok(!merged.added.includes("Driving.Power"));
  assert.ok(!merged.added.includes("Messages.Finished"));
  const lines = merged.source.split("\n");
  assert.ok(lines.indexOf("\t\tPower = 999,") > lines.indexOf("\t\tBrakes = 150,"), "your values come after the added ones, so yours win");
  assert.ok(merged.source.includes('Finished = "Done in {time}! }}"'));
  const again = scanSettings(merged.source);
  assert.equal(again.groups.get("Driving").keys.size, scanSettings(defaults).groups.get("Driving").keys.size);
});
