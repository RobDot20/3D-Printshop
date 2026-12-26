import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { unzipSync, zipSync } from 'fflate';
import { ALLOWED_FILE_EXTENSIONS } from '@printshop/shared';

export const UPLOAD_DIR = process.env.UPLOAD_DIR || '/data/uploads';
export const CATALOG_DIR = process.env.CATALOG_DIR || '/data/catalog';
export const GCODE_DIR = process.env.GCODE_DIR || '/data/gcode';
export const CATALOG_THUMBNAIL_DIR = path.join(CATALOG_DIR, 'thumbnails');

const MAX_MODEL_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_THUMBNAIL_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_3MF_ENTRIES = 200;
const MAX_3MF_UNCOMPRESSED_BYTES = 150 * 1024 * 1024; // 150 MB zip-bomb guard
const ALLOWED_THUMBNAIL_EXTENSIONS = ['.webp', '.png', '.jpg', '.jpeg'];

/**
 * Resolves a stored filename/path safely within baseDir, preventing directory traversal.
 * Returns null if the resolved path would escape baseDir or if storedPath is empty.
 */
export function resolveContainedPath(baseDir, storedPath) {
  if (!storedPath || typeof storedPath !== 'string') {
    return null;
  }
  const baseName = path.basename(storedPath.trim());
  if (!baseName || baseName === '.' || baseName === '..' || baseName.includes('\0')) {
    return null;
  }
  const resolvedBase = path.resolve(baseDir);
  const fullPath = path.resolve(resolvedBase, baseName);
  if (!fullPath.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return fullPath;
}

const modelStorage = multer.diskStorage({
  destination: async (_req, _file, cb) => {
    try {
      await fs.mkdir(UPLOAD_DIR, { recursive: true });
      cb(null, UPLOAD_DIR);
    } catch (err) {
      cb(err, UPLOAD_DIR);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});

const modelFileFilter = (_req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_FILE_EXTENSIONS.includes(ext)) {
    return cb(new Error('Sunt acceptate doar fișiere 3D în format .stl sau .3mf.'), false);
  }
  cb(null, true);
};

export const uploadModel = multer({
  storage: modelStorage,
  fileFilter: modelFileFilter,
  limits: {
    fileSize: MAX_MODEL_BYTES,
  },
});

const catalogStorage = multer.diskStorage({
  destination: async (_req, file, cb) => {
    try {
      const targetDir = file.fieldname === 'thumbnail' ? CATALOG_THUMBNAIL_DIR : CATALOG_DIR;
      await fs.mkdir(targetDir, { recursive: true });
      cb(null, targetDir);
    } catch (err) {
      cb(err, CATALOG_DIR);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});

const catalogFileFilter = (_req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (file.fieldname === 'model') {
    if (!ALLOWED_FILE_EXTENSIONS.includes(ext)) {
      return cb(new Error('Modelul de catalog trebuie să fie .stl sau .3mf.'), false);
    }
    return cb(null, true);
  }
  if (file.fieldname === 'thumbnail') {
    if (!ALLOWED_THUMBNAIL_EXTENSIONS.includes(ext)) {
      return cb(new Error('Imaginea thumbnail trebuie să fie .webp, .png, .jpg sau .jpeg.'), false);
    }
    return cb(null, true);
  }
  return cb(new Error(`Câmp de upload necunoscut: ${file.fieldname}`), false);
};

export const uploadCatalogAssets = multer({
  storage: catalogStorage,
  fileFilter: catalogFileFilter,
  limits: {
    fileSize: MAX_MODEL_BYTES,
    files: 2,
  },
});

export function validateThumbnailSize(file) {
  return Boolean(file && file.size <= MAX_THUMBNAIL_BYTES);
}

/**
 * Verifies that an uploaded .stl file is either a valid ASCII STL (starts with "solid")
 * or a valid Binary STL (80-byte header + 4-byte uint32 triangle count * 50 bytes == file size).
 */
export async function validateStlStructure(filePath) {
  const stat = await fs.stat(filePath);
  if (stat.size < 84) {
    return false;
  }

  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(84);
    await handle.read(buffer, 0, 84, 0);

    const headerText = buffer.subarray(0, 5).toString('utf8').toLowerCase();
    const triangleCount = buffer.readUInt32LE(80);
    const expectedBinarySize = 84 + triangleCount * 50;

    return expectedBinarySize === stat.size || headerText === 'solid';
  } finally {
    await handle.close();
  }
}

function isSafeZipEntryName(name) {
  if (!name || typeof name !== 'string') return false;
  if (name.includes('\0') || name.includes('\\')) return false;
  if (name.startsWith('/')) return false;
  const segments = name.split('/');
  if (segments.some((seg) => seg === '..')) return false;
  return true;
}

function isConfigEntryToStrip(name) {
  const normalized = name.toLowerCase();
  if (/^metadata\/.*\.(config|ini|gcode|json)$/i.test(normalized)) {
    return true;
  }
  if (/\.gcode$/i.test(normalized)) {
    return true;
  }
  return false;
}

/**
 * Validates a .3mf archive (magic bytes, entry count, path traversal, zip-bomb limit,
 * presence of at least one 3D/*.model XML entry), strips embedded slicer/printer/G-code
 * config files under Metadata/*.config (etc.), and atomically repacks a geometry-only .3mf.
 */
export async function validateAndSanitize3mf(filePath) {
  const rawBuffer = await fs.readFile(filePath);

  if (
    rawBuffer.length < 4 ||
    rawBuffer[0] !== 0x50 ||
    rawBuffer[1] !== 0x4b ||
    rawBuffer[2] !== 0x03 ||
    rawBuffer[3] !== 0x04
  ) {
    throw new Error('Fișierul .3mf nu este o arhivă ZIP validă.');
  }

  let entryCount = 0;
  let declaredBytes = 0;

  let entries;
  try {
    entries = unzipSync(new Uint8Array(rawBuffer), {
      filter(file) {
        entryCount += 1;
        if (entryCount > MAX_3MF_ENTRIES) {
          throw new Error(`Arhiva .3mf conține prea multe fișiere (maxim ${MAX_3MF_ENTRIES}).`);
        }
        if (!isSafeZipEntryName(file.name)) {
          throw new Error('Arhiva .3mf conține căi de fișiere invalide sau nesigure.');
        }
        declaredBytes += Number(file.originalSize || 0);
        if (declaredBytes > MAX_3MF_UNCOMPRESSED_BYTES) {
          throw new Error('Arhiva .3mf depășește limita de 150 MB decomprimat.');
        }
        return true;
      },
    });
  } catch (err) {
    if (err.message && err.message.startsWith('Arhiva .3mf')) {
      throw err;
    }
    throw new Error('Fișierul .3mf este corupt sau nu poate fi decomprimat.');
  }

  const names = Object.keys(entries);
  if (names.length > MAX_3MF_ENTRIES) {
    throw new Error(`Arhiva .3mf conține prea multe fișiere (maxim ${MAX_3MF_ENTRIES}).`);
  }

  let actualUncompressedBytes = 0;
  let hasModelEntry = false;
  const cleanEntries = {};

  for (const name of names) {
    if (!isSafeZipEntryName(name)) {
      throw new Error('Arhiva .3mf conține căi de fișiere invalide sau nesigure.');
    }

    const data = entries[name];
    actualUncompressedBytes += data.byteLength;
    if (actualUncompressedBytes > MAX_3MF_UNCOMPRESSED_BYTES) {
      throw new Error('Arhiva .3mf depășește limita de 150 MB decomprimat.');
    }

    // Skip directory placeholder entries that carry no bytes
    if (name.endsWith('/')) {
      continue;
    }

    if (/^3d\/.+\.model$/i.test(name) && data.byteLength > 0) {
      hasModelEntry = true;
    }

    if (isConfigEntryToStrip(name)) {
      continue;
    }

    cleanEntries[name] = data;
  }

  if (!hasModelEntry) {
    throw new Error('Fișierul .3mf nu conține geometrie validă (lipsește 3D/*.model).');
  }

  const repacked = zipSync(cleanEntries, { level: 6 });
  const tempPath = `${filePath}.tmp`;
  await fs.writeFile(tempPath, Buffer.from(repacked));
  await fs.rename(tempPath, filePath);
}

/**
 * Validates uploaded mesh file by extension (.stl or .3mf) and sanitizes .3mf archives.
 * Returns normalized format string: 'stl' | '3mf'.
 */
export async function validateAndPrepareMeshFile(filePath, ext) {
  const normalizedExt = String(ext || '').toLowerCase();

  if (normalizedExt === '.stl') {
    const valid = await validateStlStructure(filePath);
    if (!valid) {
      throw new Error('Fișierul încărcat nu este un model STL binar sau ASCII valid.');
    }
    return 'stl';
  }

  if (normalizedExt === '.3mf') {
    await validateAndSanitize3mf(filePath);
    return '3mf';
  }

  throw new Error('Sunt acceptate doar fișiere 3D în format .stl sau .3mf.');
}

/**
 * Validates PNG, JPEG, or WebP magic bytes for catalog thumbnails.
 */
export async function validateImageMagicBytes(filePath) {
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(12);
    const { bytesRead } = await handle.read(buffer, 0, 12, 0);
    if (bytesRead < 12) return false;

    const isPng =
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47;
    const isJpeg =
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff;
    const isWebp =
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';

    return isPng || isJpeg || isWebp;
  } finally {
    await handle.close();
  }
}
