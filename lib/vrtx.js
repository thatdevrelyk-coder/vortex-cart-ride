import { zstdCompressSync, zstdDecompressSync } from "node:zlib";

export const MAGIC = "VRTX";
export const SUPPORTED_VERSIONS = [10];

export const T = {
  BoolFalse: 0,
  BoolTrue: 1,
  Integer: 2,
  Number: 3,
  String: 4,
  StringRef: 5,
  Vector3: 6,
  Vector2: 7,
  CFrame: 8,
  CFramePosition: 9,
  Color3: 10,
  UDim: 11,
  UDim2: 12,
  Enum: 14,
};

const zigzag = (n) => (n >= 0 ? 2 * n : -2 * n - 1);
const unzigzag = (z) => (z % 2 === 0 ? z / 2 : -(z + 1) / 2);

const TYPE_NAMES = Object.fromEntries(Object.entries(T).map(([k, v]) => [v, k]));

class Reader {
  constructor(buf) {
    this.buf = buf;
    this.pos = 0;
  }
  u8() {
    if (this.pos >= this.buf.length) throw new Error(`unexpected end of data at byte ${this.pos}`);
    return this.buf[this.pos++];
  }
  varint() {
    let result = 0;
    let shift = 0;
    for (;;) {
      const b = this.u8();
      result += (b & 0x7f) * 2 ** shift;
      if ((b & 0x80) === 0) return result;
      shift += 7;
      if (shift > 49) throw new Error(`varint too long at byte ${this.pos}`);
    }
  }
  f32() {
    if (this.pos + 4 > this.buf.length) throw new Error(`unexpected end of data at byte ${this.pos}`);
    const v = this.buf.readFloatLE(this.pos);
    this.pos += 4;
    return round(v);
  }
  f64() {
    if (this.pos + 8 > this.buf.length) throw new Error(`unexpected end of data at byte ${this.pos}`);
    const v = this.buf.readDoubleLE(this.pos);
    this.pos += 8;
    return v;
  }
  bytes(n) {
    if (this.pos + n > this.buf.length) throw new Error(`unexpected end of data at byte ${this.pos}`);
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
  str() {
    return this.bytes(this.varint()).toString("utf8");
  }
}

class Writer {
  constructor() {
    this.chunks = [];
  }
  u8(v) {
    this.chunks.push(Buffer.from([v]));
  }
  varint(v) {
    if (!Number.isInteger(v) || v < 0) throw new Error(`bad varint ${v}`);
    const out = [];
    do {
      let b = v % 128;
      v = Math.floor(v / 128);
      if (v > 0) b |= 0x80;
      out.push(b);
    } while (v > 0);
    this.chunks.push(Buffer.from(out));
  }
  f32(v) {
    const b = Buffer.alloc(4);
    b.writeFloatLE(Number(v), 0);
    this.chunks.push(b);
  }
  f64(v) {
    const b = Buffer.alloc(8);
    b.writeDoubleLE(Number(v), 0);
    this.chunks.push(b);
  }
  str(s) {
    const b = Buffer.from(String(s), "utf8");
    this.varint(b.length);
    this.chunks.push(b);
  }
  done() {
    return Buffer.concat(this.chunks);
  }
}

function round(v) {
  if (!Number.isFinite(v) || v === 0) return v;
  const f = Math.fround(v);
  for (let digits = 6; digits < 10; digits++) {
    const d = Number(v.toPrecision(digits));
    if (Math.fround(d) === f) return d;
  }
  return v;
}

export function decode(file) {
  const buf = Buffer.isBuffer(file) ? file : Buffer.from(file);
  if (buf.subarray(0, 4).toString("latin1") !== MAGIC) {
    throw new Error("not a .vrtx file (missing VRTX header)");
  }
  const version = buf[4];
  if (!SUPPORTED_VERSIONS.includes(version)) {
    throw new Error(`unsupported .vrtx version ${version}; this reader knows ${SUPPORTED_VERSIONS.join(", ")}`);
  }
  const body = zstdDecompressSync(buf.subarray(5));
  return decodeBody(body, version);
}

export function decodeBody(body, version = 10) {
  const r = new Reader(body);
  const strings = [];
  const stringCount = r.varint();
  for (let i = 0; i < stringCount; i++) strings.push(r.str());
  const S = (i) => {
    if (i >= strings.length) throw new Error(`string index ${i} out of range at byte ${r.pos}`);
    return strings[i];
  };

  const instances = [];
  const instanceCount = r.varint();
  for (let i = 0; i < instanceCount; i++) {
    const start = r.pos;
    const className = S(r.varint());
    const parentOffset = r.varint();
    const parent = parentOffset === 0 ? null : i - parentOffset;
    const propCount = r.varint();
    const props = [];
    for (let p = 0; p < propCount; p++) {
      const name = S(r.varint());
      const tag = r.u8();
      props.push({ name, ...readValue(r, tag, S, name, className) });
    }
    const extraCount = r.varint();
    if (extraCount !== 0) {
      throw new Error(
        `${className} at byte ${start} has ${extraCount} extra entries (tags or attributes?). ` +
          `This reader does not understand them yet.`,
      );
    }
    instances.push({ className, parent, props });
  }
  if (r.pos !== body.length) {
    throw new Error(`${body.length - r.pos} unread bytes at the end of the scene`);
  }
  return { version, strings, instances };
}

function readValue(r, tag, S, name, className) {
  switch (tag) {
    case T.BoolFalse:
      return { type: "bool", value: false };
    case T.BoolTrue:
      return { type: "bool", value: true };
    case T.Integer:
      return { type: "number", value: unzigzag(r.varint()) };
    case T.Number:
      return { type: "number", value: r.f64() };
    case T.String:
      return { type: "string", value: r.str() };
    case T.StringRef:
      return { type: "string", value: S(r.varint()) };
    case T.Vector3:
      return { type: "Vector3", value: [r.f32(), r.f32(), r.f32()] };
    case T.CFrame: {
      const position = [r.f32(), r.f32(), r.f32()];
      const quaternion = [r.f32(), r.f32(), r.f32(), r.f32()];
      return { type: "CFrame", value: { position, quaternion } };
    }
    case T.CFramePosition:
      return { type: "CFrame", value: { position: [r.f32(), r.f32(), r.f32()] } };
    case T.Color3:
      return { type: "Color3", value: [r.f32(), r.f32(), r.f32()] };
    case T.Vector2:
      return { type: "Vector2", value: [r.f32(), r.f32()] };
    case T.UDim:
      return { type: "UDim", value: [r.f32(), unzigzag(r.varint())] };
    case T.UDim2:
      return { type: "UDim2", value: [r.f32(), unzigzag(r.varint()), r.f32(), unzigzag(r.varint())] };
    case T.Enum: {
      const enumType = S(r.varint());
      const item = S(r.varint());
      return { type: "Enum", value: `Enum.${enumType}.${item}` };
    }
    default:
      throw new Error(
        `unknown property type tag ${tag} for ${className}.${name} at byte ${r.pos - 1}. ` +
          `Export a small sample with this property from Studio so the reader can learn it.`,
      );
  }
}

export function encode(model, version = 10) {
  const strings = [...(model.strings ?? [])];
  const index = new Map(strings.map((s, i) => [s, i]));
  const intern = (s) => {
    if (!index.has(s)) {
      index.set(s, strings.length);
      strings.push(s);
    }
    return index.get(s);
  };

  for (const inst of model.instances) {
    intern(inst.className);
    for (const p of inst.props) {
      intern(p.name);
      if (p.type === "Enum") {
        const [enumType, item] = parseEnum(p.value);
        intern(enumType);
        intern(item);
      }
    }
  }

  const w = new Writer();
  w.varint(strings.length);
  for (const s of strings) w.str(s);
  w.varint(model.instances.length);
  model.instances.forEach((inst, i) => {
    w.varint(index.get(inst.className));
    if (inst.parent == null) w.varint(0);
    else {
      if (inst.parent >= i) throw new Error(`${inst.className} #${i} must come after its parent #${inst.parent}`);
      w.varint(i - inst.parent);
    }
    w.varint(inst.props.length);
    for (const p of inst.props) {
      w.varint(index.get(p.name));
      writeValue(w, p, index);
    }
    w.varint(0);
  });

  const body = w.done();
  return Buffer.concat([Buffer.from(MAGIC, "latin1"), Buffer.from([version]), zstdCompressSync(body)]);
}

function writeValue(w, p, index) {
  const v = p.value;
  switch (p.type) {
    case "bool":
      w.u8(v ? T.BoolTrue : T.BoolFalse);
      return;
    case "number":
      if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${p.name} needs a number, got ${JSON.stringify(v)}`);
      w.u8(T.Number);
      w.f64(v);
      return;
    case "string":
      if (index.has(v)) {
        w.u8(T.StringRef);
        w.varint(index.get(v));
      } else {
        w.u8(T.String);
        w.str(v);
      }
      return;
    case "Vector3":
      w.u8(T.Vector3);
      vec(v, 3, p.name).forEach((x) => w.f32(x));
      return;
    case "Color3":
      w.u8(T.Color3);
      vec(v, 3, p.name).forEach((x) => w.f32(x));
      return;
    case "Vector2":
      w.u8(T.Vector2);
      vec(v, 2, p.name).forEach((x) => w.f32(x));
      return;
    case "UDim": {
      const [scale, offset] = vec(v, 2, p.name);
      w.u8(T.UDim);
      w.f32(scale);
      w.varint(zigzag(Math.round(offset)));
      return;
    }
    case "UDim2": {
      const [xs, xo, ys, yo] = vec(v, 4, p.name);
      w.u8(T.UDim2);
      w.f32(xs);
      w.varint(zigzag(Math.round(xo)));
      w.f32(ys);
      w.varint(zigzag(Math.round(yo)));
      return;
    }
    case "CFrame": {
      const pos = vec(v.position, 3, p.name);
      const q = v.quaternion ? vec(v.quaternion, 4, p.name) : null;
      const identity = !q || (Math.abs(q[0]) < 1e-7 && Math.abs(q[1]) < 1e-7 && Math.abs(q[2]) < 1e-7);
      if (identity) {
        w.u8(T.CFramePosition);
        pos.forEach((x) => w.f32(x));
      } else {
        w.u8(T.CFrame);
        pos.forEach((x) => w.f32(x));
        q.forEach((x) => w.f32(x));
      }
      return;
    }
    case "Enum": {
      const [enumType, item] = parseEnum(v);
      w.u8(T.Enum);
      w.varint(index.get(enumType));
      w.varint(index.get(item));
      return;
    }
    default:
      throw new Error(`cannot write ${p.name}: type ${p.type} is not supported yet`);
  }
}

function vec(v, n, name) {
  if (!Array.isArray(v) || v.length !== n || v.some((x) => typeof x !== "number" || !Number.isFinite(x))) {
    throw new Error(`${name} needs ${n} numbers, got ${JSON.stringify(v)}`);
  }
  return v;
}

export function parseEnum(s) {
  const m = /^Enum\.([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)$/.exec(String(s));
  if (!m) throw new Error(`enum values look like Enum.Material.Neon, got ${JSON.stringify(s)}`);
  return [m[1], m[2]];
}

export { TYPE_NAMES };
