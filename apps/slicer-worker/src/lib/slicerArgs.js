/**
 * PrusaSlicer CLI argument builder.
 *
 * The physical machine (bed size, firmware flavour, start/end G-code) lives in
 * docker/slicer-profiles/printer_ender3.ini. The material temperatures live in the
 * Filament row in PostgreSQL and are injected here, so PETG/ABS/TPU are never sliced
 * with PLA defaults.
 */
import { accessSync, constants } from 'node:fs';
import path from 'node:path';

/** Creality Ender-3 build volume in millimetres. Keep in sync with printer_ender3.ini. */
export const BED_SIZE_MM = { x: 220, y: 220, z: 250 };

export const NOZZLE_DIAMETER_MM = 0.4;
export const FILAMENT_DIAMETER_MM = 1.75;

const DEFAULT_PRINTER_PROFILE = 'printer_ender3.ini';
const DEFAULT_PRINT_PROFILE = 'quality_standard.ini';

/** Image layout first, then the repo layout so `npm run dev:worker` works as well. */
const PROFILE_SEARCH_DIRS = ['/app/profiles', path.resolve(process.cwd(), 'docker/slicer-profiles')];

function findProfile(envVar, fileName) {
  const explicit = process.env[envVar];
  const candidates = explicit
    ? [explicit]
    : PROFILE_SEARCH_DIRS.map((profileDir) => path.join(profileDir, fileName));

  const found = candidates.find((candidate) => {
    try {
      accessSync(candidate, constants.R_OK);
      return true;
    } catch {
      return false;
    }
  });

  if (!found) {
    throw new Error(
      `PrusaSlicer profile "${fileName}" not found (looked in: ${candidates.join(', ')}). ` +
        `Set ${envVar} to the absolute path of the profile.`
    );
  }

  return found;
}

/**
 * Resolves the profiles every slice is produced with: the printer first, then the
 * quality preset. Refuses to slice against PrusaSlicer's built-in 250x210x210 machine.
 */
export function resolveSlicerProfiles() {
  const profiles = [
    findProfile('PRUSA_PRINTER_PROFILE', DEFAULT_PRINTER_PROFILE),
    findProfile('PRUSA_PRINT_PROFILE', DEFAULT_PRINT_PROFILE),
  ];

  // Extra preset file appended last (wins on any key it shares with the two above).
  if (process.env.PRUSA_PROFILE_PATH) {
    profiles.push(process.env.PRUSA_PROFILE_PATH);
  }

  return profiles;
}

function requireTemperature(value, property) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(
      `Job payload is missing filament.${property}; refusing to slice with default temperatures.`
    );
  }

  return Math.round(parsed);
}

export function buildSlicerArgs({
  inputStlPath,
  outputGcodePath,
  layerHeight,
  infill,
  filament = {},
  profilePaths = [],
}) {
  const nozzleTempC = requireTemperature(filament.nozzleTempC, 'nozzleTempC');
  const bedTempC = requireTemperature(filament.bedTempC, 'bedTempC');

  const args = [];

  // Profiles are loaded first, so every explicit option below overrides the presets.
  for (const profilePath of profilePaths) {
    args.push('--load', profilePath);
  }

  args.push(
    '--export-gcode',
    // Print in the middle of the real bed; --ensure-on-bed drops floating geometry to Z=0
    '--center',
    `${BED_SIZE_MM.x / 2},${BED_SIZE_MM.y / 2}`,
    '--ensure-on-bed',
    '--layer-height',
    String(layerHeight),
    '--first-layer-height',
    '0.2',
    '--fill-density',
    `${infill}%`,
    '--filament-diameter',
    String(FILAMENT_DIAMETER_MM),
    '--filament-density',
    String(filament.density || 1.24),
    '--nozzle-diameter',
    String(NOZZLE_DIAMETER_MM),
    '--perimeters',
    '3',
    // Material temperatures, taken from the selected Filament row in PostgreSQL
    '--temperature',
    String(nozzleTempC),
    '--first-layer-temperature',
    String(nozzleTempC),
    '--bed-temperature',
    String(bedTempC),
    '--first-layer-bed-temperature',
    String(bedTempC),
    '--output',
    outputGcodePath,
    inputStlPath
  );

  return args;
}
