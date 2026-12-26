import fs from 'node:fs/promises';
import { unzipSync } from 'fflate';

const UNIT_TO_MM = {
  micron: 0.001,
  millimeter: 1,
  centimeter: 10,
  inch: 25.4,
  foot: 304.8,
  meter: 1000,
};

const IDENTITY_MATRIX = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const OVERHANG_NZ_THRESHOLD = -0.707; // > 45° overhang facing downward
const OVERHANG_BED_CLEARANCE_MM = 1.0;

function createAccumulator() {
  return {
    triangleCount: 0,
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
    origin: null,
    signedVol6: 0,
    surfaceAreaMm2: 0,
    overhangCandidates: [], // pairs of [triMinZ, areaMm2]
  };
}

function addTriangle(acc, x0, y0, z0, x1, y1, z1, x2, y2, z2) {
  if (
    !Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(z0) ||
    !Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(z1) ||
    !Number.isFinite(x2) || !Number.isFinite(y2) || !Number.isFinite(z2)
  ) {
    return;
  }

  if (!acc.origin) {
    acc.origin = [x0, y0, z0];
  }

  acc.triangleCount += 1;

  if (x0 < acc.minX) acc.minX = x0;
  if (x1 < acc.minX) acc.minX = x1;
  if (x2 < acc.minX) acc.minX = x2;
  if (x0 > acc.maxX) acc.maxX = x0;
  if (x1 > acc.maxX) acc.maxX = x1;
  if (x2 > acc.maxX) acc.maxX = x2;

  if (y0 < acc.minY) acc.minY = y0;
  if (y1 < acc.minY) acc.minY = y1;
  if (y2 < acc.minY) acc.minY = y2;
  if (y0 > acc.maxY) acc.maxY = y0;
  if (y1 > acc.maxY) acc.maxY = y1;
  if (y2 > acc.maxY) acc.maxY = y2;

  const triMinZ = Math.min(z0, z1, z2);
  const triMaxZ = Math.max(z0, z1, z2);
  if (triMinZ < acc.minZ) acc.minZ = triMinZ;
  if (triMaxZ > acc.maxZ) acc.maxZ = triMaxZ;

  // Signed tetrahedron volume relative to first vertex (for numeric precision)
  const ox = acc.origin[0];
  const oy = acc.origin[1];
  const oz = acc.origin[2];
  const ax = x0 - ox;
  const ay = y0 - oy;
  const az = z0 - oz;
  const bx = x1 - ox;
  const by = y1 - oy;
  const bz = z1 - oz;
  const cx = x2 - ox;
  const cy = y2 - oy;
  const cz = z2 - oz;

  acc.signedVol6 +=
    ax * (by * cz - bz * cy) +
    ay * (bz * cx - bx * cz) +
    az * (bx * cy - by * cx);

  // Face cross product -> surface area + normal
  const ux = x1 - x0;
  const uy = y1 - y0;
  const uz = z1 - z0;
  const vx = x2 - x0;
  const vy = y2 - y0;
  const vz = z2 - z0;

  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const twiceArea = Math.hypot(nx, ny, nz);

  if (twiceArea > 0) {
    const areaMm2 = 0.5 * twiceArea;
    acc.surfaceAreaMm2 += areaMm2;
    const unitNz = nz / twiceArea;
    if (unitNz < OVERHANG_NZ_THRESHOLD) {
      acc.overhangCandidates.push(triMinZ, areaMm2);
    }
  }
}

function finalizeAccumulator(acc) {
  if (acc.triangleCount === 0 || !Number.isFinite(acc.minX)) {
    throw new Error('Fișierul 3D nu conține geometrie validă.');
  }

  const sizeX = acc.maxX - acc.minX;
  const sizeY = acc.maxY - acc.minY;
  const sizeZ = acc.maxZ - acc.minZ;

  if (sizeX <= 0 && sizeY <= 0 && sizeZ <= 0) {
    throw new Error('Modelul 3D este gol sau are dimensiuni invalide.');
  }

  let overhangAreaMm2 = 0;
  const zCutoff = acc.minZ + OVERHANG_BED_CLEARANCE_MM;
  for (let i = 0; i < acc.overhangCandidates.length; i += 2) {
    if (acc.overhangCandidates[i] > zCutoff) {
      overhangAreaMm2 += acc.overhangCandidates[i + 1];
    }
  }

  return {
    dimensionsMm: {
      x: Number(sizeX.toFixed(2)),
      y: Number(sizeY.toFixed(2)),
      z: Number(sizeZ.toFixed(2)),
    },
    volumeCm3: Number((Math.abs(acc.signedVol6) / 6000).toFixed(4)),
    surfaceAreaCm2: Number((acc.surfaceAreaMm2 / 100).toFixed(4)),
    overhangAreaCm2: Number((overhangAreaMm2 / 100).toFixed(4)),
    triangleCount: acc.triangleCount,
  };
}

function parseStlBuffer(buffer, acc) {
  if (buffer.length < 84) {
    throw new Error('Fișierul STL este prea mic sau corupt.');
  }

  const triCount = buffer.readUInt32LE(80);
  const expectedBinarySize = 84 + triCount * 50;

  if (triCount > 0 && expectedBinarySize === buffer.length) {
    for (let i = 0; i < triCount; i += 1) {
      const base = 84 + i * 50 + 12; // skip facet normal
      addTriangle(
        acc,
        buffer.readFloatLE(base),
        buffer.readFloatLE(base + 4),
        buffer.readFloatLE(base + 8),
        buffer.readFloatLE(base + 12),
        buffer.readFloatLE(base + 16),
        buffer.readFloatLE(base + 20),
        buffer.readFloatLE(base + 24),
        buffer.readFloatLE(base + 28),
        buffer.readFloatLE(base + 32),
      );
    }
    return;
  }

  // Fallback: ASCII STL
  const text = buffer.toString('utf8');
  const vertexRegex = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/gi;
  const coords = [];
  let match;
  while ((match = vertexRegex.exec(text)) !== null) {
    coords.push(
      Number.parseFloat(match[1]),
      Number.parseFloat(match[2]),
      Number.parseFloat(match[3]),
    );
    if (coords.length === 9) {
      addTriangle(
        acc,
        coords[0], coords[1], coords[2],
        coords[3], coords[4], coords[5],
        coords[6], coords[7], coords[8],
      );
      coords.length = 0;
    }
  }
}

function parseAttributes(attrString) {
  const attrs = {};
  const regex = /([A-Za-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = regex.exec(attrString)) !== null) {
    attrs[match[1].toLowerCase()] = match[2] !== undefined ? match[2] : match[3];
  }
  return attrs;
}

function parseTransform(raw) {
  if (!raw) return IDENTITY_MATRIX;
  const parts = raw.trim().split(/\s+/).map(Number.parseFloat);
  if (parts.length !== 12 || parts.some((n) => !Number.isFinite(n))) {
    return IDENTITY_MATRIX;
  }
  return parts;
}

function multiplyTransforms(parent, child) {
  const out = new Array(12);
  for (let r = 0; r < 3; r += 1) {
    const i = r * 3;
    out[i] = child[i] * parent[0] + child[i + 1] * parent[3] + child[i + 2] * parent[6];
    out[i + 1] = child[i] * parent[1] + child[i + 1] * parent[4] + child[i + 2] * parent[7];
    out[i + 2] = child[i] * parent[2] + child[i + 1] * parent[5] + child[i + 2] * parent[8];
  }
  out[9] = child[9] * parent[0] + child[10] * parent[3] + child[11] * parent[6] + parent[9];
  out[10] = child[9] * parent[1] + child[10] * parent[4] + child[11] * parent[7] + parent[10];
  out[11] = child[9] * parent[2] + child[10] * parent[5] + child[11] * parent[8] + parent[11];
  return out;
}

function applyTransform(m, x, y, z) {
  return [
    x * m[0] + y * m[3] + z * m[6] + m[9],
    x * m[1] + y * m[4] + z * m[7] + m[10],
    x * m[2] + y * m[5] + z * m[8] + m[11],
  ];
}

function parse3mfModelXml(xmlText) {
  const modelMatch = xmlText.match(/<model\b([^>]*)>/i);
  const modelAttrs = modelMatch ? parseAttributes(modelMatch[1]) : {};
  const unitScale = UNIT_TO_MM[String(modelAttrs.unit || 'millimeter').toLowerCase()] || 1;

  const objects = new Map();
  const objectRegex = /<object\b([^>]*)>([\s\S]*?)<\/object>/gi;
  let objMatch;
  while ((objMatch = objectRegex.exec(xmlText)) !== null) {
    const attrs = parseAttributes(objMatch[1]);
    const id = attrs.id;
    if (!id) continue;
    const body = objMatch[2];

    const vertices = [];
    const triangles = [];
    const components = [];

    const meshMatch = body.match(/<mesh\b[^>]*>([\s\S]*?)<\/mesh>/i);
    if (meshMatch) {
      const meshXml = meshMatch[1];
      const vRegex = /<vertex\b([^>]*)\/?>/gi;
      let vm;
      while ((vm = vRegex.exec(meshXml)) !== null) {
        const va = parseAttributes(vm[1]);
        vertices.push(
          Number.parseFloat(va.x) * unitScale,
          Number.parseFloat(va.y) * unitScale,
          Number.parseFloat(va.z) * unitScale,
        );
      }

      const tRegex = /<triangle\b([^>]*)\/?>/gi;
      let tm;
      while ((tm = tRegex.exec(meshXml)) !== null) {
        const ta = parseAttributes(tm[1]);
        triangles.push(
          Number.parseInt(ta.v1, 10),
          Number.parseInt(ta.v2, 10),
          Number.parseInt(ta.v3, 10),
        );
      }
    }

    const cRegex = /<component\b([^>]*)\/?>/gi;
    let cm;
    while ((cm = cRegex.exec(body)) !== null) {
      const ca = parseAttributes(cm[1]);
      if (ca.objectid) {
        components.push({
          objectId: ca.objectid,
          path: ca.path || ca['p:path'] || null,
          transform: parseTransform(ca.transform),
        });
      }
    }

    objects.set(id, { id, vertices, triangles, components });
  }

  const buildItems = [];
  const buildMatch = xmlText.match(/<build\b[^>]*>([\s\S]*?)<\/build>/i);
  if (buildMatch) {
    const itemRegex = /<item\b([^>]*)\/?>/gi;
    let im;
    while ((im = itemRegex.exec(buildMatch[1])) !== null) {
      const ia = parseAttributes(im[1]);
      if (ia.objectid) {
        buildItems.push({
          objectId: ia.objectid,
          transform: parseTransform(ia.transform),
        });
      }
    }
  }

  return { objects, buildItems };
}

function normalizeModelPath(p) {
  return String(p || '').replace(/^\/+/, '').toLowerCase();
}

function parse3mfBuffer(buffer, acc) {
  const entries = unzipSync(new Uint8Array(buffer));
  const modelFiles = new Map();
  const decoder = new TextDecoder('utf-8');

  for (const [name, data] of Object.entries(entries)) {
    if (/^3d\/.+\.model$/i.test(name) && data.byteLength > 0) {
      modelFiles.set(normalizeModelPath(name), parse3mfModelXml(decoder.decode(data)));
    }
  }

  if (modelFiles.size === 0) {
    throw new Error('Fișierul .3mf nu conține geometrie validă (lipsește 3D/*.model).');
  }

  function emitObject(modelKey, objectId, transform, depth = 0) {
    if (depth > 16) return;
    const model = modelFiles.get(modelKey);
    const obj = model?.objects.get(objectId);
    if (!obj) return;

    if (obj.triangles.length > 0 && obj.vertices.length > 0) {
      const v = obj.vertices;
      const t = obj.triangles;
      for (let i = 0; i < t.length; i += 3) {
        const i0 = t[i] * 3;
        const i1 = t[i + 1] * 3;
        const i2 = t[i + 2] * 3;
        if (i0 + 2 >= v.length || i1 + 2 >= v.length || i2 + 2 >= v.length) continue;

        const p0 = applyTransform(transform, v[i0], v[i0 + 1], v[i0 + 2]);
        const p1 = applyTransform(transform, v[i1], v[i1 + 1], v[i1 + 2]);
        const p2 = applyTransform(transform, v[i2], v[i2 + 1], v[i2 + 2]);
        addTriangle(acc, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
      }
    }

    for (const comp of obj.components) {
      const nextKey = comp.path ? normalizeModelPath(comp.path) : modelKey;
      const nextTransform = multiplyTransforms(transform, comp.transform);
      emitObject(nextKey, comp.objectId, nextTransform, depth + 1);
    }
  }

  // Prefer the root model file with <build><item> entries
  let usedBuildItems = false;
  for (const [modelKey, parsed] of modelFiles.entries()) {
    if (parsed.buildItems.length > 0) {
      usedBuildItems = true;
      for (const item of parsed.buildItems) {
        emitObject(modelKey, item.objectId, item.transform);
      }
    }
  }

  if (!usedBuildItems) {
    for (const [modelKey, parsed] of modelFiles.entries()) {
      for (const obj of parsed.objects.values()) {
        if (obj.triangles.length > 0) {
          emitObject(modelKey, obj.id, IDENTITY_MATRIX);
        }
      }
    }
  }
}

/**
 * Pure-JS triangle geometry analyzer for .stl (binary or ASCII) and sanitized .3mf files.
 * Returns unscaled { dimensionsMm: { x, y, z }, volumeCm3, surfaceAreaCm2, overhangAreaCm2, triangleCount }.
 */
export async function analyzeMeshFile(filePath, fileFormat = 'stl') {
  const buffer = await fs.readFile(filePath);
  const acc = createAccumulator();

  if (String(fileFormat).toLowerCase() === '3mf') {
    parse3mfBuffer(buffer, acc);
  } else {
    parseStlBuffer(buffer, acc);
  }

  return finalizeAccumulator(acc);
}
