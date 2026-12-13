import { parseEnum } from "./vrtx.js";

const SERVICES = new Set([
  "Workspace",
  "Players",
  "Lighting",
  "ReplicatedStorage",
  "ServerScriptService",
  "ServerStorage",
  "StarterGui",
  "StarterPack",
  "StarterPlayer",
  "StarterPlayerScripts",
  "StarterCharacterScripts",
  "SoundService",
  "TextChatService",
]);

const SERVICE_ORDER = [
  "Workspace",
  "Players",
  "Lighting",
  "ReplicatedStorage",
  "ServerScriptService",
  "ServerStorage",
  "StarterGui",
  "StarterPack",
  "StarterPlayer",
  "StarterPlayerScripts",
  "StarterCharacterScripts",
  "SoundService",
  "TextChatService",
];

const DEG = Math.PI / 180;

function quatMul(a, b) {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function quatFromOrientation([rx, ry, rz]) {
  const h = (a) => (a * DEG) / 2;
  const qx = [Math.sin(h(rx)), 0, 0, Math.cos(h(rx))];
  const qy = [0, Math.sin(h(ry)), 0, Math.cos(h(ry))];
  const qz = [0, 0, Math.sin(h(rz)), Math.cos(h(rz))];
  return normalizeQuat(quatMul(quatMul(qy, qx), qz));
}

function normalizeQuat(q) {
  const n = Math.hypot(...q) || 1;
  const out = q.map((v) => v / n);
  return out[3] < 0 ? out.map((v) => -v) : out;
}

function matFromQuat([x, y, z, w]) {
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
}

export function quatFromMatrix(m) {
  const [[m00, m01, m02], [m10, m11, m12], [m20, m21, m22]] = m;
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
  }
  return normalizeQuat(q);
}

export function orientationFromQuat(q) {
  const m = matFromQuat(q);
  const sx = Math.max(-1, Math.min(1, -m[1][2]));
  const x = Math.asin(sx);
  let y, z;
  if (Math.abs(sx) < 0.999999) {
    y = Math.atan2(m[0][2], m[2][2]);
    z = Math.atan2(m[1][0], m[1][1]);
  } else {
    y = Math.atan2(-m[2][0], m[0][0]);
    z = 0;
  }
  return [x, y, z].map((a) => clean(a / DEG, 4));
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const l = len(a);
  return l === 0 ? [0, 0, 0] : scale(a, 1 / l);
};

export function quatLookAlong(forward, up = [0, 1, 0]) {
  const f = unit(forward);
  let r = cross(f, up);
  if (len(r) < 1e-6) r = cross(f, [0, 0, 1]);
  r = unit(r);
  const u = cross(r, f);
  const back = scale(f, -1);
  return quatFromMatrix([
    [r[0], u[0], back[0]],
    [r[1], u[1], back[1]],
    [r[2], u[2], back[2]],
  ]);
}

function clean(v, digits = 6) {
  const p = 10 ** digits;
  const out = Math.round(v * p) / p;
  return Object.is(out, -0) ? 0 : out;
}

function isIdentity(q) {
  return !q || (Math.abs(q[0]) < 1e-7 && Math.abs(q[1]) < 1e-7 && Math.abs(q[2]) < 1e-7);
}

export function toJSONValue(p) {
  switch (p.type) {
    case "bool":
    case "number":
    case "string":
      return p.value;
    case "Vector3":
      return { Vector3: p.value };
    case "Color3": {
      const bytes = p.value.map((v) => v * 255);
      if (bytes.every((b) => Math.abs(b - Math.round(b)) < 1e-3)) return { RGB: bytes.map((b) => Math.round(b)) };
      return { Color3: p.value };
    }
    case "CFrame": {
      const out = { position: p.value.position };
      if (!isIdentity(p.value.quaternion)) out.orientation = orientationFromQuat(p.value.quaternion);
      return { CFrame: out };
    }
    case "Enum":
      return { Enum: p.value.replace(/^Enum\./, "") };
    case "UDim2":
    case "UDim":
    case "Vector2":
      return { [p.type]: p.value };
    default:
      throw new Error(`no JSON form for ${p.type}`);
  }
}

const nums = (v, n) => Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Number.isFinite(x));

export function fromJSONValue(name, v) {
  const where = `property ${name}`;
  if (typeof v === "boolean") return { name, type: "bool", value: v };
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error(`${where}: numbers must be finite`);
    return { name, type: "number", value: v };
  }
  if (typeof v === "string") {
    if (name !== "Name" && name !== "Source" && /^Enum\.[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/.test(v)) {
      return { name, type: "Enum", value: v };
    }
    return { name, type: "string", value: v };
  }
  if (Array.isArray(v)) {
    if (!nums(v, 3)) throw new Error(`${where}: a bare array must be 3 numbers`);
    if (/color/i.test(name)) return fromJSONValue(name, v.some((x) => x > 1) ? { RGB: v } : { Color3: v });
    return { name, type: "Vector3", value: v };
  }
  if (v && typeof v === "object") {
    const keys = Object.keys(v);
    if (keys.length !== 1) throw new Error(`${where}: expected one key such as Vector3, RGB or CFrame, got ${JSON.stringify(keys)}`);
    const [k] = keys;
    const x = v[k];
    switch (k) {
      case "Vector3":
        if (!nums(x, 3)) throw new Error(`${where}: Vector3 needs 3 numbers`);
        return { name, type: "Vector3", value: x };
      case "Color3":
        if (!nums(x, 3)) throw new Error(`${where}: Color3 needs 3 numbers from 0 to 1`);
        return { name, type: "Color3", value: x };
      case "RGB":
        if (!nums(x, 3)) throw new Error(`${where}: RGB needs 3 numbers from 0 to 255`);
        return { name, type: "Color3", value: x.map((c) => Math.max(0, Math.min(255, c)) / 255) };
      case "Hex": {
        const m = /^#?([0-9a-f]{6})$/i.exec(String(x));
        if (!m) throw new Error(`${where}: Hex looks like #ff8800`);
        const n = parseInt(m[1], 16);
        return { name, type: "Color3", value: [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] };
      }
      case "Enum": {
        const s = String(x).replace(/^Enum\./, "");
        parseEnum(`Enum.${s}`);
        return { name, type: "Enum", value: `Enum.${s}` };
      }
      case "CFrame":
        return { name, type: "CFrame", value: cframeFromJSON(x, where) };
      case "UDim2":
        if (!nums(x, 4)) throw new Error(`${where}: UDim2 needs 4 numbers: x scale, x offset, y scale, y offset`);
        return { name, type: "UDim2", value: x };
      case "UDim":
        if (!nums(x, 2)) throw new Error(`${where}: UDim needs 2 numbers: scale, offset`);
        return { name, type: "UDim", value: x };
      case "Vector2":
        if (!nums(x, 2)) throw new Error(`${where}: Vector2 needs 2 numbers`);
        return { name, type: "Vector2", value: x };
      default:
        throw new Error(`${where}: unknown value kind ${k}`);
    }
  }
  throw new Error(`${where}: unsupported value ${JSON.stringify(v)}`);
}

function cframeFromJSON(x, where) {
  if (!x || !nums(x.position, 3)) throw new Error(`${where}: CFrame needs "position": [x, y, z]`);
  let quaternion;
  if (x.quaternion) {
    if (!nums(x.quaternion, 4)) throw new Error(`${where}: quaternion needs 4 numbers`);
    quaternion = normalizeQuat(x.quaternion);
  } else if (x.orientation) {
    if (!nums(x.orientation, 3)) throw new Error(`${where}: orientation needs 3 numbers in degrees`);
    quaternion = quatFromOrientation(x.orientation);
  } else if (x.lookAt) {
    if (!nums(x.lookAt, 3)) throw new Error(`${where}: lookAt needs 3 numbers`);
    quaternion = quatLookAlong(sub(x.lookAt, x.position));
  }
  return isIdentity(quaternion) ? { position: x.position } : { position: x.position, quaternion };
}

export function toTree(model, { includeSource = true, maxDepth = Infinity } = {}) {
  const nodes = model.instances.map((inst, id) => {
    const node = { id, className: inst.className };
    const properties = {};
    for (const p of inst.props) {
      if (p.name === "Name") node.name = p.value;
      else if (p.name === "Source" && !includeSource) properties.Source = `<${p.value.length} characters; read with include_source>`;
      else properties[p.name] = toJSONValue(p);
    }
    if (Object.keys(properties).length) node.properties = properties;
    return node;
  });
  const roots = [];
  model.instances.forEach((inst, id) => {
    const node = nodes[id];
    if (inst.parent == null) roots.push(node);
    else (nodes[inst.parent].children ??= []).push(node);
  });
  if (Number.isFinite(maxDepth)) {
    const trim = (node, depth) => {
      if (!node.children) return;
      if (depth >= maxDepth) {
        node.childCount = countDescendants(node);
        delete node.children;
      } else node.children.forEach((c) => trim(c, depth + 1));
    };
    roots.forEach((r) => trim(r, 0));
  }
  return roots;
}

function countDescendants(node) {
  return (node.children ?? []).reduce((n, c) => n + 1 + countDescendants(c), 0);
}

export function fromTree(roots, { strings } = {}) {
  const instances = [];
  const visit = (node, parent, path) => {
    if (!node || typeof node.className !== "string" || !/^[A-Za-z][A-Za-z0-9]*$/.test(node.className)) {
      throw new Error(`${path}: every node needs a className such as "Part"`);
    }
    const here = `${path}/${node.name ?? node.className}`;
    const props = nodeProps(node, here);
    const index = instances.length;
    instances.push({ className: node.className, parent, props });
    for (const child of node.children ?? []) visit(child, index, here);
  };
  for (const root of roots) visit(root, null, "");
  return { strings: strings ?? [], instances };
}

function nodeProps(node, where) {
  const props = [];
  const raw = { ...(node.properties ?? {}) };
  if (node.name != null) raw.Name = String(node.name);
  if ("Name" in raw && raw.Name == null) delete raw.Name;
  applyShorthands(raw, null, where);
  const names = Object.keys(raw).sort((a, b) => (a === "Name" ? -1 : b === "Name" ? 1 : 0));
  for (const k of names) {
    if (raw[k] === null || raw[k] === undefined) continue;
    try {
      props.push(fromJSONValue(k, raw[k]));
    } catch (e) {
      throw new Error(`${where}: ${e.message}`);
    }
  }
  return props;
}

function applyShorthands(raw, existing, where) {
  const isGui = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const hasPosition = "Position" in raw && !isGui(raw.Position);
  if (!hasPosition && !("Orientation" in raw)) return;
  const base = raw.CFrame?.CFrame ?? existing?.CFrame ?? { position: [0, 0, 0] };
  const cf = { ...base };
  if (hasPosition) {
    if (!nums(raw.Position, 3)) throw new Error(`${where}: Position needs 3 numbers`);
    cf.position = raw.Position;
    delete raw.Position;
  }
  if ("Orientation" in raw) {
    if (!nums(raw.Orientation, 3)) throw new Error(`${where}: Orientation needs 3 numbers in degrees`);
    delete cf.quaternion;
    delete cf.lookAt;
    cf.orientation = raw.Orientation;
  }
  delete raw.Orientation;
  raw.CFrame = { CFrame: cf };
}

export function resolve(model, target) {
  if (typeof target === "number") target = `#${target}`;
  const t = String(target).trim();
  if (/^#\d+$/.test(t)) {
    const i = Number(t.slice(1));
    if (i >= model.instances.length) throw new Error(`no instance ${t}; the scene has ${model.instances.length}`);
    return i;
  }
  const parts = t.split("/").filter(Boolean);
  if (!parts.length) throw new Error("empty path");
  let candidates = model.instances.map((_, i) => i).filter((i) => model.instances[i].parent == null);
  let current = null;
  for (const part of parts) {
    const m = /^(.*?)(?:\[(\d+)\])?$/.exec(part);
    const want = m[1];
    const nth = m[2] ? Number(m[2]) : 1;
    const matches = candidates.filter((i) => displayName(model.instances[i]) === want);
    if (matches.length < nth) {
      const here = current == null ? "the top level" : pathOf(model, current);
      const names = candidates.map((i) => displayName(model.instances[i]));
      throw new Error(
        `no "${part}" under ${here}. ` +
          (names.length ? `Children there: ${names.slice(0, 40).join(", ")}${names.length > 40 ? ", ..." : ""}` : "It has no children."),
      );
    }
    current = matches[nth - 1];
    candidates = model.instances.map((_, i) => i).filter((i) => model.instances[i].parent === current);
  }
  return current;
}

export function displayName(inst) {
  return inst.props.find((p) => p.name === "Name")?.value ?? inst.className;
}

export function pathOf(model, i) {
  const out = [];
  for (let j = i; j != null; j = model.instances[j].parent) out.unshift(displayName(model.instances[j]));
  return out.join("/");
}

function subtree(model, i) {
  const ids = new Set([i]);
  for (let j = i + 1; j < model.instances.length; j++) {
    if (ids.has(model.instances[j].parent)) ids.add(j);
  }
  return ids;
}

function relink(model, nodes) {
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const children = new Map();
  const roots = [];
  for (const n of nodes) {
    if (n.parentKey == null) roots.push(n);
    else {
      if (!byKey.has(n.parentKey)) throw new Error("internal: dangling parent");
      if (!children.has(n.parentKey)) children.set(n.parentKey, []);
      children.get(n.parentKey).push(n);
    }
  }
  const order = (list) => list.sort((a, b) => rank(a) - rank(b));
  const rank = (n) => {
    if (n.parentKey != null) return 0;
    const r = SERVICE_ORDER.indexOf(n.inst.className);
    return r === -1 ? SERVICE_ORDER.length : r;
  };
  const out = [];
  const visit = (n, parentIndex) => {
    const index = out.length;
    out.push({ ...n.inst, parent: parentIndex });
    for (const c of children.get(n.key) ?? []) visit(c, index);
  };
  for (const r of order(roots)) visit(r, null);
  model.instances = out;
}

function asNodes(model) {
  return model.instances.map((inst, i) => ({ key: inst, inst, parentKey: inst.parent == null ? null : model.instances[inst.parent] }));
}

function ensurePath(model, path) {
  try {
    return resolve(model, path);
  } catch (e) {
    const parts = String(path).split("/").filter(Boolean);
    if (parts.length === 1 && SERVICES.has(parts[0])) {
      const nodes = asNodes(model);
      const inst = { className: parts[0], parent: null, props: [] };
      nodes.push({ key: inst, inst, parentKey: null });
      relink(model, nodes);
      return model.instances.indexOf(model.instances.find((x) => x.className === parts[0] && x.parent == null));
    }
    throw e;
  }
}

export function applyEdits(model, operations) {
  const log = [];
  operations.forEach((op, n) => {
    const tag = `operation ${n + 1} (${op?.op})`;
    try {
      switch (op?.op) {
        case "add": {
          if (!op.node) throw new Error('needs "node"');
          const parent = op.parent == null ? null : ensurePath(model, op.parent);
          const added = fromTree([op.node]).instances;
          const nodes = asNodes(model);
          const keys = added.map((inst) => ({ ...inst }));
          added.forEach((inst, i) => {
            const parentKey = inst.parent == null ? (parent == null ? null : model.instances[parent]) : keys[inst.parent];
            nodes.push({ key: keys[i], inst: keys[i], parentKey });
          });
          relink(model, nodes);
          log.push(`added ${added.length} instance${added.length === 1 ? "" : "s"} under ${op.parent ?? "the top level"}`);
          break;
        }
        case "set": {
          const i = resolve(model, op.target);
          const inst = model.instances[i];
          const raw = { ...(op.properties ?? {}) };
          const current = inst.props.find((p) => p.name === "CFrame");
          applyShorthands(raw, current ? toJSONValue(current) : null, pathOf(model, i));
          for (const [k, v] of Object.entries(raw)) {
            inst.props = inst.props.filter((p) => p.name !== k);
            if (v !== null && v !== undefined) inst.props.push(fromJSONValue(k, v));
          }
          inst.props.sort((a, b) => (a.name === "Name" ? -1 : b.name === "Name" ? 1 : 0));
          log.push(`set ${Object.keys(raw).join(", ")} on ${pathOf(model, i)}`);
          break;
        }
        case "rename": {
          const i = resolve(model, op.target);
          const inst = model.instances[i];
          const before = pathOf(model, i);
          inst.props = inst.props.filter((p) => p.name !== "Name");
          inst.props.unshift({ name: "Name", type: "string", value: String(op.name) });
          log.push(`renamed ${before} to ${op.name}`);
          break;
        }
        case "remove": {
          const i = resolve(model, op.target);
          const where = pathOf(model, i);
          const gone = subtree(model, i);
          const nodes = asNodes(model).filter((_, j) => !gone.has(j));
          relink(model, nodes);
          log.push(`removed ${where} (${gone.size} instance${gone.size === 1 ? "" : "s"})`);
          break;
        }
        case "move": {
          const i = resolve(model, op.target);
          const p = op.parent == null ? null : ensurePath(model, op.parent);
          if (p != null && subtree(model, i).has(p)) throw new Error("cannot move an instance inside itself");
          const before = pathOf(model, i);
          const nodes = asNodes(model);
          nodes[i].parentKey = p == null ? null : model.instances[p];
          relink(model, nodes);
          log.push(`moved ${before} under ${op.parent ?? "the top level"}`);
          break;
        }
        default:
          throw new Error('op must be "add", "set", "rename", "remove" or "move"');
      }
    } catch (e) {
      throw new Error(`${tag}: ${e.message}`);
    }
  });
  return log;
}

export function smoothPath(points, spacing = 4, closed = false) {
  if (points.length < 2) return points.slice();
  const pts = closed ? [...points, points[0]] : points;
  const at = (i) => {
    if (closed) return pts[(i + pts.length - 1) % (pts.length - 1)];
    return pts[Math.max(0, Math.min(pts.length - 1, i))];
  };
  const dense = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = at(i - 1), p1 = pts[i], p2 = pts[i + 1], p3 = at(i + 2);
    const steps = Math.max(8, Math.ceil(len(sub(p2, p1)) / (spacing / 8)));
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      dense.push([0, 1, 2].map((k) =>
        0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3),
      ));
    }
  }
  dense.push(pts[pts.length - 1]);
  const out = [dense[0]];
  let carried = 0;
  for (let i = 1; i < dense.length; i++) {
    let a = dense[i - 1];
    const b = dense[i];
    let segLen = len(sub(b, a));
    while (carried + segLen >= spacing) {
      const t = (spacing - carried) / segLen;
      a = add(a, scale(sub(b, a), t));
      out.push(a);
      segLen = len(sub(b, a));
      carried = 0;
    }
    carried += segLen;
  }
  const last = pts[pts.length - 1];
  if (len(sub(last, out[out.length - 1])) > spacing * 0.25) out.push(last);
  else out[out.length - 1] = last;
  return out.map((p) => p.map((v) => clean(v, 3)));
}

export function segmentNodes({ points, lanes = [], ties, supports, bank = [], namePrefix = "Seg" }) {
  if (points.length < 2) throw new Error("a path needs at least 2 points");
  const frames = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const f = unit(sub(b, a));
    const flat = len([f[0], 0, f[2]]) > 1e-6 ? unit([f[0], 0, f[2]]) : [0, 0, -1];
    const right = unit(cross(flat, [0, 1, 0]));
    const rollDeg = bank.length ? (bank[i] ?? bank[bank.length - 1]) : 0;
    const roll = rollDeg * DEG;
    const upBase = unit(cross(right, f));
    const up = unit(add(scale(upBase, Math.cos(roll)), scale(right, Math.sin(roll))));
    const r = unit(cross(f, up));
    frames.push({ a, b, f, up, r, length: len(sub(b, a)), mid: scale(add(a, b), 0.5) });
  }
  const q = (fr) => quatLookAlong(fr.f, fr.up);
  const cf = (pos, quat) => ({ CFrame: { position: pos.map((v) => clean(v, 3)), quaternion: quat.map((v) => clean(v, 7)) } });
  const nodes = [];

  const qAlongX = (fr) => quatFromMatrix([
    [fr.f[0], fr.up[0], fr.r[0]],
    [fr.f[1], fr.up[1], fr.r[1]],
    [fr.f[2], fr.up[2], fr.r[2]],
  ]);
  lanes.forEach((lane, li) => {
    const [dx, dy] = lane.offset ?? [0, 0];
    const [w, h] = lane.size ?? [4, 1];
    const overlap = lane.overlap ?? 0.2;
    const round = lane.shape === "Cylinder";
    const at = (fr, p) => add(add(p, scale(fr.r, dx)), scale(fr.up, dy));
    const children = frames.map((fr, i) => ({
      className: lane.className ?? "Part",
      name: `${lane.name ?? `Lane${li + 1}`}_${i + 1}`,
      properties: {
        CFrame: cf(at(fr, fr.mid), round ? qAlongX(fr) : q(fr)),
        Size: { Vector3: round ? [clean(fr.length + overlap, 3), h, w] : [w, h, clean(fr.length + overlap, 3)] },
        ...(round ? { Shape: { Enum: "PartType.Cylinder" } } : {}),
        ...(lane.properties ?? {}),
      },
    }));
    if (round && lane.joints) {
      const d = Math.min(w, h);
      frames.slice(1).forEach((fr, i) => {
        children.push({
          className: "Part",
          name: `${lane.name ?? `Lane${li + 1}`}Joint_${i + 1}`,
          properties: {
            CFrame: cf(at(fr, fr.a), q(fr)),
            Size: { Vector3: [d, d, d] },
            Shape: { Enum: "PartType.Ball" },
            ...(lane.properties ?? {}),
          },
        });
      });
    }
    nodes.push({ className: "Model", name: lane.name ?? `Lane${li + 1}`, children });
  });

  const along = (spacing, fn) => {
    const out = [];
    let carried = spacing / 2;
    frames.forEach((fr) => {
      let d = carried;
      while (d <= fr.length) {
        out.push(fn(fr, add(fr.a, scale(fr.f, d))));
        d += spacing;
      }
      carried = d - fr.length;
    });
    return out;
  };

  if (ties) {
    const [w, h, d] = ties.size ?? [6, 0.4, 1];
    const [dx, dy] = ties.offset ?? [0, 0];
    let n = 0;
    const children = along(ties.spacing ?? 3, (fr, p) => ({
      className: "Part",
      name: `${ties.name ?? "Tie"}_${++n}`,
      properties: {
        CFrame: cf(add(add(p, scale(fr.r, dx)), scale(fr.up, dy)), q(fr)),
        Size: { Vector3: [w, h, d] },
        ...(ties.properties ?? {}),
      },
    }));
    nodes.push({ className: "Model", name: ties.name ?? "Ties", children });
  }

  if (supports) {
    const ground = supports.groundY ?? 0;
    const width = supports.width ?? 1.5;
    const drop = supports.drop ?? 1;
    let n = 0;
    const children = along(supports.spacing ?? 16, (fr, p) => {
      const top = p[1] - drop;
      const height = top - ground;
      if (height < (supports.minHeight ?? 2)) return null;
      return {
        className: "Part",
        name: `${supports.name ?? "Support"}_${++n}`,
        properties: {
          CFrame: { CFrame: { position: [clean(p[0], 3), clean(ground + height / 2, 3), clean(p[2], 3)] } },
          Size: { Vector3: [width, clean(height, 3), width] },
          ...(supports.properties ?? {}),
        },
      };
    }).filter(Boolean);
    if (children.length) nodes.push({ className: "Model", name: supports.name ?? "Supports", children });
  }
  return nodes;
}

export { sub, add, scale, dot, cross, len, unit, clean };
