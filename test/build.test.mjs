import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decode, encode } from "../lib/vrtx.js";
import { fromTree, toTree } from "../lib/scene.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cart-ride-build-"));
const build = (...args) => execFileSync(process.execPath, [path.join(root, "build.mjs"), ...args], { cwd: dir, encoding: "utf8" });
const load = (file) => toTree(decode(fs.readFileSync(file)));
const child = (node, name) => node?.children?.find((c) => (c.name ?? c.className) === name);
const find = (tree, className) => tree.find((n) => n.className === className);
const at = (tree, ...names) => names.reduce((node, name) => child(node, name), { children: tree });
const ride = (file) => fs.readFileSync(path.join(root, "ride", file), "utf8");
const SCRIPTS = [
  [["ServerScriptService", "CartRide"], "CartRide.server.luau"],
  [["ReplicatedStorage", "CartRide", "CartTrack"], "CartTrack.module.luau"],
  [["ReplicatedStorage", "CartRide", "Obstacles"], "Obstacles.module.luau"],
  [["StarterPlayerScripts", "CartHUD"], "CartHUD.client.luau"],
  [["StarterPlayerScripts", "CartSmoother"], "CartSmoother.client.luau"],
];
const testing = (tree) => Object.fromEntries(at(tree, "ReplicatedStorage", "CartRide", "Testing").children.map((v) => [v.name, v.properties?.Value ?? (v.className === "NumberValue" ? 0 : false)]));

function checkRide(tree) {
  const ws = find(tree, "Workspace");
  assert.ok(child(ws, "TrackPoints")?.children?.length >= 3, "TrackPoints with points in it");
  assert.ok(child(ws, "Obstacles")?.children?.length >= 1, "an Obstacles folder with obstacles");
  assert.ok(at(tree, "Workspace", "Station", "RideButton"), "Station.RideButton");
  const cart = at(tree, "Workspace", "Station", "Cart");
  assert.ok(child(cart, "Base"), "the Cart has a Base");
  for (const folder of ["Frame", "Body", "Wheels"]) assert.ok(child(cart, folder)?.children?.length > 0, `the Cart has parts in ${folder}`);
  assert.ok(child(cart, "Body").children.some((p) => p.className === "Seat"), "the Cart has a Seat");
  for (const [where, file] of SCRIPTS) {
    const script = at(tree, ...where);
    assert.ok(script, where.join("."));
    assert.equal(script.properties.Source, ride(file), `${where.join(".")} is ride/${file}`);
  }
  assert.match(at(tree, "ReplicatedStorage", "CartRide", "TrackData").properties.Source, /halfGauge = /);
  assert.ok(at(tree, "ReplicatedStorage", "CartRide", "Settings"), "the Settings module");
  for (const name of ["CartControl", "RideMessage", "CartState"]) assert.ok(at(tree, "ReplicatedStorage", "CartRide", name), name);
  return ws;
}

const first = path.join(dir, "Built.vrtx");
const firstLog = build(first);

test("builds a place with the whole ride in it, testing switched off", () => {
  assert.match(firstLog, /track: \d+ studs/);
  const tree = load(first);
  checkRide(tree);
  assert.equal(at(tree, "ReplicatedStorage", "CartRide", "Settings").properties.Source, ride("Settings.module.luau"));
  assert.deepEqual(testing(tree), { AutoRide: false, Ram: false, StartAt: 0, Report: false });
});

test("--self-test, --ram and --start switch on the self-test", () => {
  const out = path.join(dir, "SelfTest.vrtx");
  build(out, "--self-test", "--ram", "--start=870");
  assert.deepEqual(testing(load(out)), { AutoRide: true, Ram: true, StartAt: 870, Report: false });
});

test("builds again from the points in a place, keeping everything else", () => {
  const ws = find(load(first), "Workspace");
  const points = child(ws, "TrackPoints").children.length;
  const second = path.join(dir, "Rebuilt.vrtx");
  const log = build(second, "--points", first);
  assert.match(log, new RegExp(`points: ${points - 1} track points and a Finish`));
  assert.match(log, /settings: kept yours/);
  const rebuilt = checkRide(load(second));
  assert.equal(child(rebuilt, "TrackPoints").children.length, points, "the same points");
  assert.equal(child(rebuilt, "Obstacles").children.length, child(ws, "Obstacles").children.length, "the same obstacles");
});

test("a rebuild keeps your settings and adds any that are missing", () => {
  const tree = load(first);
  const settings = at(tree, "ReplicatedStorage", "CartRide", "Settings");
  let src = settings.properties.Source;
  src = src.replace("\t\tPower = 140,", "\t\tPower = 222,");
  src = src.replace("\t\tAirDrag = 0.0004,\n", "");
  src = src.replace(/\tObstacles = \{[^}]*\},\n/, "");
  settings.properties.Source = src;
  const edited = path.join(dir, "Edited.vrtx");
  fs.writeFileSync(edited, encode(fromTree(tree)));
  const out = path.join(dir, "Merged.vrtx");
  const log = build(out, "--points", edited);
  assert.match(log, /settings: kept yours, and added .*Driving\.AirDrag/);
  assert.match(log, /Obstacles\.SpinPeriod/);
  const merged = at(load(out), "ReplicatedStorage", "CartRide", "Settings").properties.Source;
  assert.match(merged, /Power = 222,/);
  assert.doesNotMatch(merged, /Power = 140,/);
  assert.match(merged, /AirDrag = 0\.0004,/);
  assert.match(merged, /SpinPeriod = 4,/);
});

test("the template in the repo matches what the generator builds", () => {
  const template = path.join(root, "Cart Ride Template.vrtx");
  assert.ok(fs.existsSync(template), "Cart Ride Template.vrtx is there (npm run template makes it)");
  const tree = load(template);
  checkRide(tree);
  assert.deepEqual(testing(tree), { AutoRide: false, Ram: false, StartAt: 0, Report: false });
});
