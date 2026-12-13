import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { zstdDecompressSync } from "node:zlib";
import { decode, encode } from "../lib/vrtx.js";
import { toTree, fromTree, applyEdits, resolve, quatFromOrientation, orientationFromQuat, smoothPath, segmentNodes } from "../lib/scene.js";

const body = (buf) => zstdDecompressSync(buf.subarray(5));
const sample = fs.readFileSync(new URL("./sample.vrtx", import.meta.url));

test("a file Studio exported reads back byte for byte", () => {
  const m = decode(sample);
  assert.equal(m.version, 10);
  assert.equal(m.instances.length, 9);
  assert.deepEqual(body(encode(m)), body(sample));
});

test("the sample has the parts Studio showed", () => {
  const tree = toTree(decode(sample));
  const ws = tree.find((n) => n.className === "Workspace");
  assert.deepEqual(ws.children.map((c) => c.name), ["SpawnLocation", "Baseplate", "RedBlock", "BlueTower"]);
  const red = ws.children[2];
  assert.deepEqual(red.properties.CFrame.CFrame.position, [0, 5, -12]);
  assert.deepEqual(red.properties.CFrame.CFrame.orientation, [0, 45, 0]);
  assert.deepEqual(red.properties.Size, { Vector3: [6, 6, 6] });
  assert.deepEqual(red.properties.Color, { RGB: [220, 40, 40] });
  assert.equal(ws.children[1].properties.Locked, true);
  assert.deepEqual(ws.children[1].properties.TopSurface, { Enum: "SurfaceType.Studs" });
});

test("the JSON tree round-trips through the file format", () => {
  const scene = [
    {
      className: "Workspace",
      children: [
        {
          className: "Part",
          name: "Probe",
          properties: {
            Position: [1, 2, 3],
            Orientation: [10, 20, 30],
            Size: [4, 1, 2],
            Color: { Hex: "#ff8000" },
            Material: "Enum.Material.Neon",
            Transparency: 0.25,
            Anchored: false,
            CanCollide: false,
          },
        },
      ],
    },
    { className: "ServerScriptService", children: [{ className: "Script", name: "Main", properties: { Source: 'print("hi")\n' } }] },
  ];
  const back = toTree(decode(encode(fromTree(scene))));
  const probe = back[0].children[0];
  assert.deepEqual(probe.properties.CFrame.CFrame.position, [1, 2, 3]);
  probe.properties.CFrame.CFrame.orientation.forEach((v, i) => assert.ok(Math.abs(v - [10, 20, 30][i]) < 1e-3));
  assert.deepEqual(probe.properties.Color, { RGB: [255, 128, 0] });
  assert.deepEqual(probe.properties.Material, { Enum: "Material.Neon" });
  assert.equal(probe.properties.Transparency, 0.25);
  assert.equal(probe.properties.Anchored, false);
  assert.equal(back[1].children[0].properties.Source, 'print("hi")\n');
});

test("orientation conversions agree", () => {
  for (const o of [[0, 0, 0], [0, 90, 0], [30, -45, 10], [-80, 170, 5]]) {
    const back = orientationFromQuat(quatFromOrientation(o));
    back.forEach((v, i) => assert.ok(Math.abs(v - o[i]) < 1e-3, `${o} -> ${back}`));
  }
});

test("edits add, set, move, rename and remove", () => {
  const m = decode(sample);
  applyEdits(m, [
    { op: "add", parent: "Workspace", node: { className: "Model", name: "Track", children: [{ className: "Part", name: "A" }, { className: "Part", name: "B" }] } },
    { op: "set", target: "Workspace/Track/B", properties: { Transparency: 0.5, Position: [0, 10, 0] } },
    { op: "add", parent: "ServerStorage", node: { className: "Folder", name: "Spare" } },
    { op: "move", target: "Workspace/RedBlock", parent: "ServerStorage/Spare" },
    { op: "rename", target: "Workspace/BlueTower", name: "Tower" },
    { op: "remove", target: "ReplicatedStorage/TestRemote" },
    { op: "set", target: "Workspace/Track/B", properties: { Transparency: null } },
  ]);
  const again = decode(encode(m));
  assert.equal(resolve(again, "ServerStorage/Spare/RedBlock") > 0, true);
  assert.throws(() => resolve(again, "ReplicatedStorage/TestRemote"));
  const b = again.instances[resolve(again, "Workspace/Track/B")];
  assert.deepEqual(b.props.map((p) => p.name), ["Name", "CFrame"]);
  assert.ok(resolve(again, "Workspace/Tower") > 0);
  again.instances.forEach((inst, i) => assert.ok(inst.parent == null || inst.parent < i));
});

test("paths smooth and turn into rails", () => {
  const pts = smoothPath([[0, 10, 0], [0, 10, -40], [40, 20, -40]], 4);
  assert.ok(pts.length > 15);
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.hypot(...pts[i].map((v, k) => v - pts[i - 1][k]));
    assert.ok(d > 3.8 && d <= 4.001, `spacing ${d}`);
  }
  const nodes = segmentNodes({ points: pts, lanes: [{ name: "L", offset: [-2, 0], size: [0.6, 0.6] }, { name: "R", offset: [2, 0], size: [0.6, 0.6] }], ties: { spacing: 3 }, supports: { spacing: 12, groundY: 0 } });
  assert.deepEqual(nodes.map((n) => n.name), ["L", "R", "Ties", "Supports"]);
  assert.equal(nodes[0].children.length, pts.length - 1);
  decode(encode(fromTree([{ className: "Workspace", children: nodes }])));
});

test("a bad file says what is wrong", () => {
  assert.throws(() => decode(Buffer.from("nope")), /not a \.vrtx file/);
  const v99 = Buffer.from(sample);
  v99[4] = 99;
  assert.throws(() => decode(v99), /unsupported \.vrtx version 99/);
});

test("tag 2 is a zigzag whole number", () => {
  const body = Buffer.from([2, 4, ...Buffer.from("Part"), 12, ...Buffer.from("Transparency"), 1, 0, 0, 1, 1, 2, 2, 0]);
  const file = Buffer.concat([Buffer.from("VRTX"), Buffer.from([10]), zlib.zstdCompressSync(body)]);
  const model = decode(file);
  assert.deepEqual(model.instances[0].props, [{ name: "Transparency", type: "number", value: 1 }]);
  const neg = Buffer.from([2, 4, ...Buffer.from("Part"), 12, ...Buffer.from("Transparency"), 1, 0, 0, 1, 1, 2, 5, 0]);
  const m2 = decode(Buffer.concat([Buffer.from("VRTX"), Buffer.from([10]), zlib.zstdCompressSync(neg)]));
  assert.equal(m2.instances[0].props[0].value, -3);
});

test("GUI layout values round-trip: UDim2 (12), UDim (11) and Vector2 (7)", () => {
  const tree = [
    {
      className: "StarterGui",
      children: [
        {
          className: "ScreenGui",
          name: "HUD",
          properties: { ResetOnSpawn: false },
          children: [
            {
              className: "Frame",
              name: "Panel",
              properties: { Size: { UDim2: [0.25, 460, 0.5, 176] }, Position: { UDim2: [0.5, -7, 1, -20] }, AnchorPoint: { Vector2: [0.5, 1] } },
              children: [{ className: "UICorner", name: "Corner", properties: { CornerRadius: { UDim: [0, 14] } } }],
            },
          ],
        },
      ],
    },
  ];
  const file = encode(fromTree(tree));
  const body = zstdDecompressSync(file.subarray(5));
  const position = Buffer.from([12, 0, 0, 0, 0x3f, 13, 0, 0, 0x80, 0x3f, 39]);
  assert.ok(body.includes(position), "Position is stored as tag 12 with zigzag offsets");
  const back = toTree(decode(file));
  const panel = back[0].children[0].children[0];
  assert.deepEqual(panel.properties.Size, { UDim2: [0.25, 460, 0.5, 176] });
  assert.deepEqual(panel.properties.Position, { UDim2: [0.5, -7, 1, -20] });
  assert.deepEqual(panel.properties.AnchorPoint, { Vector2: [0.5, 1] });
  assert.deepEqual(panel.children[0].properties.CornerRadius, { UDim: [0, 14] });
});
