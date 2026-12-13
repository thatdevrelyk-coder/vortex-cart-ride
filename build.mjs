import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyEdits, fromTree, segmentNodes, smoothPath, toTree } from "./lib/scene.js";
import { decode, encode } from "./lib/vrtx.js";
import { RECOVERY_DIR, openInStudio, recoveryFiles } from "./lib/studio.js";
import { mergeSettings } from "./settings.mjs";

const USAGE = `Usage: node build.mjs [output.vrtx] [options]

Builds a cart ride place. Without --points it builds the track in config/track.json.

  --points studio       build the track from the TrackPoints in the scene open in Studio
  --points place.vrtx   build the track from the TrackPoints in a place file
  --open                open the result in Vortex Studio
  --self-test           carts drive themselves in a playtest and report to Output
  --ram                 with --self-test: drive into obstacles instead of waiting
  --start=STUDS         with --self-test: start carts this far along the track
  --report              you drive, and the ride reports to Output
  --help                show this

The output defaults to the "output" in config/place.json. An existing file is kept as .bak.`;

const here = path.dirname(fileURLToPath(import.meta.url));
const config = (name) => JSON.parse(fs.readFileSync(path.join(here, "config", `${name}.json`), "utf8"));
const COLORS = config("colors");
const TRACK = config("track");
const CART = config("cart");
const PLACE = config("place");
const HUD = config("hud");

const args = process.argv.slice(2);
const fail = (message) => {
  console.error(`build: ${message}`);
  process.exit(1);
};
if (args.includes("--help")) {
  console.log(USAGE);
  process.exit(0);
}
const KNOWN = ["--points", "--open", "--self-test", "--ram", "--report", "--start", "--help"];
for (const a of args) if (a.startsWith("--") && !KNOWN.includes(a.split("=")[0])) fail(`unknown option ${a}\n\n${USAGE}`);
const open = args.includes("--open");
const selfTest = args.includes("--self-test");
const reportOnly = args.includes("--report");
const ram = args.includes("--ram");
const startArg = args.find((a) => a.startsWith("--start="));
const startAt = startArg ? Number(startArg.slice("--start=".length)) : 0;
if (startArg && !(startAt >= 0)) fail("--start needs a distance in studs, like --start=870");
const pointsAt = args.indexOf("--points");
const pointsFrom = pointsAt >= 0 ? args[pointsAt + 1] : null;
if (pointsAt >= 0 && (!pointsFrom || pointsFrom.startsWith("--"))) fail('--points needs "studio" or a .vrtx file');
const positional = args.filter((a, i) => !a.startsWith("--") && (pointsAt < 0 || i !== pointsAt + 1));
const expandHome = (p) => p.replace(/^~(?=$|[\\/])/, os.homedir());
const out = path.resolve(expandHome(positional[0] ?? PLACE.output));
const luau = (name) => fs.readFileSync(path.join(here, "ride", name), "utf8");

const r2 = (v) => {
  const x = Math.round(v * 100) / 100;
  return Object.is(x, -0) ? 0 : x;
};
const distance = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
const color = (c) => {
  if (Array.isArray(c)) return { RGB: c };
  if (COLORS[c]) return { RGB: COLORS[c] };
  fail(`unknown color ${JSON.stringify(c)}: use a name from config/colors.json or [r, g, b]`);
};
const material = (name) => (name ? { Material: { Enum: `Material.${name}` } } : {});
const part = (name, properties, children = []) => ({ className: "Part", name, properties, children });
const value = (name, v) => ({
  className: typeof v === "boolean" ? "BoolValue" : typeof v === "number" ? "NumberValue" : "StringValue",
  name,
  properties: { Value: v },
});

let source = null;
let placed = null;
if (pointsFrom) {
  let file = pointsFrom;
  if (pointsFrom === "studio") {
    const [latest] = await recoveryFiles();
    if (!latest) fail("Studio has no autosave yet. Open the place in Studio and move something, or give a .vrtx file.");
    file = latest.path;
    const age = Math.round((Date.now() - Date.parse(latest.modified)) / 1000);
    console.log(`points: Studio's autosave of the open scene, saved ${age} s ago`);
  } else {
    console.log(`points: ${path.resolve(file)}`);
  }
  source = toTree(decode(fs.readFileSync(path.resolve(file))));
  placed = placedPoints(source);
  console.log(`points: ${placed.names.length} track points${placed.finish ? " and a Finish" : ""}`);
}

function placedPoints(tree) {
  const ws = tree.find((node) => node.className === "Workspace");
  const folder = ws?.children?.find((node) => node.name === "TrackPoints");
  if (!folder) fail("that place has no Workspace/TrackPoints. Add a Folder called TrackPoints to the Workspace, with a part at each point of the track named 1, 2, 3 ...");
  const at = (node) => (node.properties?.CFrame?.CFrame?.position ?? [0, 0, 0]).map(r2);
  const numbered = [];
  const skipped = [];
  let finish = null;
  for (const child of folder.children ?? []) {
    const name = child.name ?? child.className;
    const number = /\d+(\.\d+)?/.exec(name);
    if (/^\s*finish\s*$/i.test(name)) finish = at(child);
    else if (number) numbered.push({ n: Number(number[0]), name, at: at(child) });
    else skipped.push(name);
  }
  if (skipped.length) console.log(`points: ignored (no number in the name): ${skipped.join(", ")}`);
  numbered.sort((a, b) => a.n - b.n);
  for (let i = 1; i < numbered.length; i++) {
    const [a, b] = [numbered[i - 1], numbered[i]];
    if (a.n === b.n) fail(`two track points have the number ${a.n}: "${a.name}" and "${b.name}"`);
    if (distance(a.at, b.at) < 1) fail(`track points "${a.name}" and "${b.name}" are in the same place`);
  }
  if (numbered.length < 3) fail(`TrackPoints has ${numbered.length} numbered points; a track needs at least 3`);
  return { control: numbered.map((p) => p.at), names: numbered.map((p) => p.name), finish };
}

const control = placed ? placed.control : TRACK.points;
const SPACING = TRACK.spacing;
const HALF_GAUGE = TRACK.rails.gauge / 2;
const RAIL_TOP = TRACK.rails.size / 2;
const points = smoothPath(control, SPACING);
const n = points.length;
const dist = [0];
for (let i = 1; i < n; i++) dist.push(dist[i - 1] + distance(points[i], points[i - 1]));
const total = dist[n - 1];

const flatDir = (a, b) => {
  const d = [b[0] - a[0], b[2] - a[2]];
  const l = Math.hypot(...d) || 1;
  return [d[0] / l, d[1] / l];
};
const { maxDegrees, strength, smoothing } = TRACK.banking;
const raw = points.map((_, i) => {
  if (i === 0 || i === n - 1) return 0;
  const a = flatDir(points[i - 1], points[i]);
  const b = flatDir(points[i], points[i + 1]);
  const turn = Math.asin(Math.max(-1, Math.min(1, a[0] * b[1] - a[1] * b[0])));
  return Math.max(-maxDegrees, Math.min(maxDegrees, (turn / SPACING) * strength));
});
const banks = raw.map((_, i) => {
  let s = 0;
  let c = 0;
  for (let k = -smoothing; k <= smoothing; k++) {
    if (raw[i + k] !== undefined) {
      s += raw[i + k];
      c++;
    }
  }
  return Math.round((s / c) * 10) / 10;
});
const segmentBanks = points.slice(0, -1).map((_, i) => (banks[i] + banks[i + 1]) / 2);

const FINISH = placed
  ? placed.finish ?? points[Math.max(0, dist.findIndex((d) => d >= total - TRACK.finishBeforeEnd))].map(r2)
  : TRACK.finish;

function frameAt(s) {
  let i = dist.findIndex((d) => d >= s);
  if (i < 1) i = i === 0 ? 1 : n - 1;
  const t = Math.max(0, Math.min(1, (s - dist[i - 1]) / (dist[i] - dist[i - 1] || 1)));
  const p = points[i - 1].map((v, k) => v + (points[i][k] - v) * t);
  const f = flatDir(points[i - 1], points[i]);
  return { p, forward: [f[0], 0, f[1]], right: [-f[1], 0, f[0]] };
}

function nearestS(target) {
  let best = Infinity;
  let s = 0;
  points.forEach((p, i) => {
    const d = distance(p, target);
    if (d < best) {
      best = d;
      s = dist[i];
    }
  });
  return s;
}

function curveRadius(i) {
  const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
  const ab = distance(a, b);
  const bc = distance(b, c);
  const ca = distance(c, a);
  const s2 = (ab + bc + ca) / 2;
  const area = Math.sqrt(Math.max(0, s2 * (s2 - ab) * (s2 - bc) * (s2 - ca)));
  return area > 1e-6 ? (ab * bc * ca) / (4 * area) : Infinity;
}

let minRadius = Infinity;
for (let i = 1; i < n - 1; i++) minRadius = Math.min(minRadius, curveRadius(i));

if (placed) {
  const W = TRACK.warnings;
  const nearestName = (p) => {
    let best = Infinity;
    let name = "";
    placed.control.forEach((q, k) => {
      const d = distance(q, p);
      if (d < best) {
        best = d;
        name = placed.names[k];
      }
    });
    return name;
  };
  let tight = null;
  let steepest = 0;
  let steepAt = null;
  for (let i = 1; i < n - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    if (!tight && curveRadius(i) < W.tightestCurve) tight = b;
    const slope = Math.abs(Math.atan2(c[1] - a[1], Math.hypot(c[0] - a[0], c[2] - a[2]))) * (180 / Math.PI);
    if (slope > steepest) {
      steepest = slope;
      steepAt = b;
    }
  }
  if (tight) console.log(`warning: the curve near point ${nearestName(tight)} is tighter than ${W.tightestCurve} studs radius, the tightest on the built-in track; carts may tip over or come off there`);
  if (steepest > W.steepest) console.log(`warning: the track near point ${nearestName(steepAt)} is ${Math.round(steepest)}° steep; carts can't drive up much over 40°, and a drop that steep throws them off`);
  const startSlope = Math.atan2(Math.abs(frameAt(CART.along + 4).p[1] - frameAt(CART.along - 4).p[1]), 8) * (180 / Math.PI);
  if (startSlope > W.startSlope) console.log(`note: the track slopes ${Math.round(startSlope)}° where new carts appear, so they will roll by themselves`);
  if (placed.finish) {
    const off = Math.min(...points.map((p) => distance(p, placed.finish)));
    if (off > W.finishDistance) console.log(`note: the Finish part is ${Math.round(off)} studs from the track; the finish line is the point of the track nearest it`);
  }
}

function chunk(list, size) {
  const rows = [];
  for (let i = 0; i < list.length; i += size) rows.push(list.slice(i, i + size));
  return rows;
}

const trackData = [
  "local V = Vector3.new",
  "return {",
  `\thalfGauge = ${HALF_GAUGE},`,
  `\trailTop = ${RAIL_TOP},`,
  `\tfinish = V(${FINISH.join(", ")}),`,
  "\tpoints = {",
  ...chunk(points.map((p) => `V(${p.map(r2).join(", ")})`), 6).map((row) => `\t\t${row.join(", ")},`),
  "\t},",
  "\tbanks = {",
  ...chunk(banks.map(String), 20).map((row) => `\t\t${row.join(", ")},`),
  "\t},",
  "}",
  "",
].join("\n");

function supports() {
  const S = TRACK.supports;
  const posts = [];
  const brackets = [];
  const clearOf = (x, z, y, i) => points.every((q, j) => Math.abs(i - j) < 6 || q[1] > y - 1 || Math.hypot(q[0] - x, q[2] - z) > S.clearance);
  for (let i = 2; i < n - 1; i += S.every) {
    const p = points[i];
    const top = p[1] - S.below;
    if (top < S.minHeight) continue;
    const f = flatDir(points[i - 1], points[i + 1]);
    const right = [-f[1], f[0]];
    let spot = null;
    for (const side of S.sideSteps) {
      const x = p[0] + right[0] * side;
      const z = p[2] + right[1] * side;
      if (clearOf(x, z, p[1], i)) {
        spot = { x, z, side };
        break;
      }
    }
    if (!spot) continue;
    posts.push(part("Post", { Size: [S.width, r2(top), S.width], Position: [r2(spot.x), r2(top / 2), r2(spot.z)], Color: color(S.color), ...material(S.material) }));
    if (spot.side !== 0) {
      const mx = (p[0] + spot.x) / 2;
      const mz = (p[2] + spot.z) / 2;
      brackets.push(
        part("Bracket", {
          Size: [Math.abs(spot.side) + S.width, S.bracketHeight, S.bracketDepth],
          CFrame: { CFrame: { position: [r2(mx), r2(top - S.bracketHeight / 2), r2(mz)], orientation: [0, r2((Math.atan2(-right[1], right[0]) * 180) / Math.PI), 0] } },
          Color: color(S.color),
          ...material(S.material),
        }),
      );
    }
  }
  return { className: "Model", name: "Supports", children: [...posts, ...brackets] };
}

const udim2 = (v) => ({ UDim2: v });
const corner = (px) => ({ className: "UICorner", name: "Corner", properties: { CornerRadius: { UDim: [0, px] } } });

function hudItem(o) {
  return {
    className: o.button ? "TextButton" : "TextLabel",
    name: o.name,
    properties: {
      Text: o.text ?? "",
      Font: { Enum: `Font.${o.font ?? HUD.font}` },
      TextScaled: true,
      TextColor3: color(o.color ?? HUD.textColor),
      ...(o.background ? { BackgroundColor3: color(o.background) } : { BackgroundTransparency: 1 }),
      Size: udim2(o.size),
      Position: udim2(o.position),
      ...(o.anchor ? { AnchorPoint: { Vector2: o.anchor } } : {}),
      ...(o.hidden ? { Visible: false } : {}),
    },
    children: o.background ? [corner(HUD.buttonCorner)] : [],
  };
}

function hud() {
  const P = HUD.panel;
  const panel = {
    className: "Frame",
    name: "Panel",
    properties: {
      Size: udim2(P.size),
      AnchorPoint: { Vector2: P.anchor },
      Position: udim2(P.position),
      BackgroundColor3: color(P.color),
      BackgroundTransparency: P.transparency,
      Visible: false,
    },
    children: [corner(P.corner), ...HUD.items.filter((o) => o.in === "Panel").map(hudItem)],
  };
  return {
    className: "ScreenGui",
    name: "CartHUD",
    properties: { ResetOnSpawn: false },
    children: [panel, ...HUD.items.filter((o) => o.in !== "Panel").map(hudItem)],
  };
}

function besideStart(o) {
  const f = frameAt(o.along);
  return f.p.map((v, k) => r2(v + f.right[k] * o.beside + (k === 1 ? o.up : 0)));
}

function rideButton() {
  const S = PLACE.station;
  const L = S.label;
  return part("RideButton", { Size: S.button.size, Position: besideStart(S), Color: color(S.button.color) }, [
    {
      className: "BillboardGui",
      name: "Label",
      properties: { Size: udim2(L.size), MaxDistance: L.maxDistance },
      children: [
        {
          className: "TextLabel",
          name: "Text",
          properties: {
            Size: udim2([1, 0, 1, 0]),
            BackgroundTransparency: 1,
            Text: L.text,
            TextScaled: true,
            Font: { Enum: `Font.${L.font}` },
            TextColor3: color(L.color),
            TextStrokeColor3: color(L.outline),
            TextStrokeTransparency: 0,
          },
        },
      ],
    },
  ]);
}

function rideButtonGlow() {
  const S = PLACE.station;
  const at = besideStart(S);
  return part("RideButtonGlow", { Size: S.glow.size, Position: [at[0], r2(at[1] + S.glow.above), at[2]], Color: color(S.glow.color), ...material(S.glow.material) });
}

function cartModel() {
  const f = frameAt(CART.along);
  const yaw = r2((Math.atan2(-f.forward[0], -f.forward[2]) * 180) / Math.PI);
  const W = CART.wheels;
  const axle = RAIL_TOP + W.radius;
  const at = ([x, y, z]) => f.p.map((v, k) => r2(v + f.right[k] * x + (k === 1 ? y : 0) - f.forward[k] * z));
  const piece = (spec, [x, y, z], turn = 0) => {
    const props = {
      Size: spec.size,
      CFrame: { CFrame: { position: at([x, y + axle, z]), orientation: [turn, yaw, 0] } },
      Color: color(spec.color),
      ...material(spec.material ?? "Smooth"),
      Anchored: true,
      CanCollide: spec.solid === true,
    };
    if (spec.shape) props.Shape = { Enum: `PartType.${spec.shape}` };
    if (spec.massless) props.Massless = true;
    const children = spec.light
      ? [{ className: "PointLight", name: "PointLight", properties: { Range: spec.light.range, Brightness: spec.light.brightness, Color: color(spec.color) } }]
      : [];
    return { className: spec.class ?? "Part", name: spec.name, properties: props, children };
  };
  const d = W.radius * 2;
  const wheels = [];
  W.axles.forEach((z, i) => {
    const axleName = W.axles.length === 2 ? (i === 0 ? "F" : "B") : String(i + 1);
    for (const side of [-1, 1]) {
      const name = `Wheel${axleName}${side < 0 ? "L" : "R"}`;
      const x = side * HALF_GAUGE;
      wheels.push(piece({ name, shape: "Cylinder", size: [W.tyre.width, d, d], color: W.tyre.color, material: W.tyre.material, solid: W.tyre.solid }, [x, 0, z]));
      wheels.push(
        piece(
          { name: `${name}Flange`, shape: "Cylinder", size: [W.flange.width, d + W.flange.grow, d + W.flange.grow], color: W.flange.color, material: W.flange.material },
          [side * (HALF_GAUGE - W.flange.inset), 0, z],
        ),
      );
      const spoke = { name: `${name}Spoke`, size: [W.spokes.width, d - W.spokes.shorter, W.spokes.thickness], color: W.spokes.color, material: W.spokes.material, massless: true };
      wheels.push(piece(spoke, [x, 0, z]));
      wheels.push(piece(spoke, [x, 0, z], 90));
    }
  });
  const base = part("Base", {
    Size: CART.base.size,
    CFrame: { CFrame: { position: at([0, 0, 0]), orientation: [0, yaw, 0] } },
    Transparency: 1,
    Anchored: true,
    CanCollide: false,
    Massless: true,
  });
  return {
    className: "Model",
    name: "Cart",
    children: [
      base,
      { className: "Folder", name: "Frame", children: CART.frame.map((s) => piece(s, s.at)) },
      { className: "Folder", name: "Body", children: CART.body.map((s) => piece(s, s.at)) },
      { className: "Folder", name: "Wheels", children: wheels },
    ],
  };
}

const station = () => ({ className: "Model", name: "Station", children: [rideButton(), rideButtonGlow(), cartModel()] });

const spawnPad = () => ({
  className: "SpawnLocation",
  name: "SpawnLocation",
  properties: { Size: PLACE.spawn.size, Position: besideStart(PLACE.spawn), Color: color(PLACE.spawn.color) },
});

const ground = () =>
  part("Ground", { Size: PLACE.ground.size, Position: PLACE.ground.position, Color: color(PLACE.ground.color), ...material(PLACE.ground.material), Locked: true });

function trackPoints() {
  const M = TRACK.markers;
  const ball = { Enum: "PartType.Ball" };
  const marker = (name, at, size, c) => part(name, { Shape: ball, Size: [size, size, size], Position: at, Color: color(c), ...material(M.material), CanCollide: false });
  return {
    className: "Folder",
    name: "TrackPoints",
    children: [...control.map((p, i) => marker(String(i + 1), p.map(r2), M.size, M.color)), marker("Finish", FINISH, M.finishSize, M.finishColor)],
  };
}

function obstacles() {
  const children = PLACE.obstacles.map((o) => {
    const f = frameAt(nearestS(o.near));
    const spot = ([x, y, z]) => f.p.map((v, k) => r2(v + f.right[k] * x + (k === 1 ? y : 0) + f.forward[k] * z));
    const facing = (pos) => ({ CFrame: { position: pos, lookAt: pos.map((v, k) => r2(v + f.forward[k])) } });
    const values = Object.entries(o.values ?? {}).map(([name, v]) => value(name, v));
    const parts = o.parts.map((p) => {
      let size = p.size;
      let pos = spot(p.at);
      if (p.fromGround !== undefined) {
        const height = r2(f.p[1] + p.fromGround);
        size = [p.size[0], height, p.size[2]];
        pos = pos.map((v, k) => (k === 1 ? r2(height / 2) : v));
      }
      return part(p.name ?? o.name, { Size: size, CFrame: facing(pos), Color: color(p.color), ...material(p.material) });
    });
    if (parts.length === 1 && !o.pivot) {
      parts[0].children = values;
      return parts[0];
    }
    return {
      className: "Model",
      name: o.name,
      ...(o.pivot ? { properties: { WorldPivot: facing(spot(o.pivot)) } } : {}),
      children: [...parts, ...values],
    };
  });
  return { className: "Folder", name: "Obstacles", children };
}

const testing = () => ({
  className: "Folder",
  name: "Testing",
  children: [value("AutoRide", selfTest), value("Ram", selfTest && ram), value("StartAt", selfTest ? startAt : 0), value("Report", reportOnly)],
});
const settingsModule = (src) => ({ className: "ModuleScript", name: "Settings", properties: { Source: src } });
const rideModules = () => [
  { className: "ModuleScript", name: "TrackData", properties: { Source: trackData } },
  { className: "ModuleScript", name: "CartTrack", properties: { Source: luau("CartTrack.module.luau") } },
  { className: "ModuleScript", name: "Obstacles", properties: { Source: luau("Obstacles.module.luau") } },
];
const remotes = () => ["CartControl", "RideMessage", "CartState"].map((name) => ({ className: "RemoteEvent", name }));
const rideFolder = () => ({
  className: "Folder",
  name: "CartRide",
  children: [settingsModule(luau("Settings.module.luau")), testing(), ...rideModules(), ...remotes()],
});
const rideServer = () => ({ className: "Script", name: "CartRide", properties: { Source: luau("CartRide.server.luau") } });
const ridePlayerScripts = () => [
  { className: "LocalScript", name: "CartHUD", properties: { Source: luau("CartHUD.client.luau") } },
  { className: "LocalScript", name: "CartSmoother", properties: { Source: luau("CartSmoother.client.luau") } },
];

function builtInPlace() {
  return [
    { className: "Workspace", children: [ground(), spawnPad(), station(), trackPoints(), obstacles()] },
    { className: "ReplicatedStorage", children: [rideFolder()] },
    { className: "ServerScriptService", children: [rideServer()] },
    { className: "StarterGui", children: [hud()] },
    { className: "StarterPlayerScripts", children: ridePlayerScripts() },
  ];
}

function yourPlace(tree) {
  const scene = structuredClone(tree);
  const service = (className) => {
    let node = scene.find((x) => x.className === className);
    if (!node) scene.push((node = { className }));
    node.children ??= [];
    return node;
  };
  const nameOf = (node) => node.name ?? node.className;
  const child = (parent, name) => parent.children?.find((x) => nameOf(x) === name);
  const replace = (parent, node) => {
    const i = parent.children.findIndex((x) => nameOf(x) === node.name);
    if (i >= 0) parent.children[i] = node;
    else parent.children.push(node);
  };
  const keep = (parent, node) => {
    if (!child(parent, node.name)) parent.children.push(node);
  };

  const ws = service("Workspace");
  if (ws.properties) delete ws.properties.ProjectId;
  ws.children = ws.children.filter((x) => nameOf(x) !== "Track");
  const st = child(ws, "Station");
  if (!st) ws.children.push(station());
  else {
    st.children ??= [];
    keep(st, rideButton());
    if (!child(st, "Cart")) {
      st.children.push(cartModel());
      console.log("cart: added Station/Cart, the cart every rider gets");
    }
  }
  if (!ws.children.some((x) => x.className === "SpawnLocation")) ws.children.push(spawnPad());

  const storage = service("ReplicatedStorage");
  const old = new Set(["CartControl", "RideMessage", "CartState", "TrackData", "CartTrack", "Obstacles"]);
  storage.children = storage.children.filter((x) => !(old.has(nameOf(x)) && (x.className === "RemoteEvent" || x.className === "ModuleScript")));
  const folder = child(storage, "CartRide");
  if (!folder) storage.children.push(rideFolder());
  else {
    folder.children ??= [];
    const defaults = luau("Settings.module.luau");
    const yours = child(folder, "Settings");
    if (yours?.className === "ModuleScript" && typeof yours.properties?.Source === "string") {
      const merged = mergeSettings(yours.properties.Source, defaults);
      yours.properties.Source = merged.source;
      if (merged.unreadable) console.log("settings: couldn't read your Settings to add new ones; it is kept as it is");
      else if (merged.added.length) console.log(`settings: kept yours, and added ${merged.added.join(", ")}`);
      else console.log("settings: kept yours");
    } else replace(folder, settingsModule(defaults));
    replace(folder, testing());
    for (const node of rideModules()) replace(folder, node);
    for (const node of remotes()) keep(folder, node);
  }
  replace(service("ServerScriptService"), rideServer());
  keep(service("StarterGui"), hud());
  for (const node of ridePlayerScripts()) replace(service("StarterPlayerScripts"), node);
  return scene;
}

const scene = source ? yourPlace(source) : builtInPlace();

const rails = TRACK.rails;
const railLane = (name, x) => ({
  name,
  offset: [x, 0],
  size: [rails.size, rails.size],
  shape: "Cylinder",
  joints: true,
  properties: { Color: color(rails.color), ...material(rails.material) },
});
const T = TRACK.ties;
const segments = segmentNodes({
  points,
  bank: segmentBanks,
  lanes: [
    railLane("LeftRail", -HALF_GAUGE),
    railLane("RightRail", HALF_GAUGE),
    { name: "Spine", offset: [0, -TRACK.spine.drop], size: TRACK.spine.size, properties: { Color: color(TRACK.spine.color), ...material(TRACK.spine.material) } },
  ],
  ties: { spacing: T.spacing, size: T.size, offset: [0, -T.drop], properties: { Color: color(T.color), ...material(T.material), CanCollide: false } },
});
const model = fromTree(scene);
applyEdits(model, [{ op: "add", parent: "Workspace", node: { className: "Model", name: "Track", children: [...segments, supports()] } }]);

const file = path.resolve(out);
if (path.extname(file) !== ".vrtx") throw new Error(`the output must end in .vrtx: ${file}`);
if (file.startsWith(RECOVERY_DIR + path.sep)) throw new Error("that is one of Studio's own autosaves; write to a new .vrtx file and open it instead");
const bytes = encode(model);
decode(bytes);
fs.mkdirSync(path.dirname(file), { recursive: true });
if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
fs.writeFileSync(`${file}.tmp-${process.pid}`, bytes);
fs.renameSync(`${file}.tmp-${process.pid}`, file);

const counts = {};
for (const i of model.instances) counts[i.className] = (counts[i.className] ?? 0) + 1;
const trackParts = segments.reduce((n, c) => n + c.children.length, 0);
console.log(`track: ${trackParts} parts`);
console.log(`total: ${model.instances.length} instances (${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ")})`);
console.log(`track: ${Math.round(total)} studs, tightest curve radius ${minRadius.toFixed(1)} studs`);

if (open) {
  await openInStudio(file);
  console.log("opened in Vortex Studio");
}
console.log(file);
