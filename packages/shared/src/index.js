export const PRINTER_BED_MM = { x: 220, y: 220, z: 250 };
export const SUPPORTED_MATERIALS = ['PLA', 'PETG', 'ABS', 'TPU', 'ASA'];
export const ALLOWED_LAYER_HEIGHTS = [0.12, 0.2, 0.28];
export const INFILL_PRESETS = [15, 25, 50, 100];
export const ALLOWED_FILE_EXTENSIONS = ['.stl', '.3mf'];
export const QUOTE_STATUSES = ['ESTIMATED', 'QUEUED', 'SLICING', 'COMPLETED', 'FAILED'];
export const ORDER_STATUSES = [
  'NEW_REQUEST',
  'CONFIRMED',
  'PRINTING',
  'POST_PROCESSING',
  'READY_FOR_PICKUP',
  'SHIPPED',
  'CANCELLED',
];
export const DELIVERY_METHODS = ['COURIER', 'LOCAL_PICKUP'];

export const PRICING_CONFIG = {
  wasteFactor: 1.1, // +10% safety factor for purge lines and failed starts
  avgPowerKw: 0.14, // 140W average power draw during printing (Ender 3 Pro heated bed + hotend)
  electricityRatePerKwh: 1.3, // RON per kWh
  depreciationPerHour: 1.5, // Machine wear, nozzle, PEI sheet depreciation per print hour
  setupFee: 10.0, // Fixed operator fee for bed prep, removal, and packaging
  marginMultiplier: 1.25, // 25% commercial markup
};

const SHELL_THICKNESS_CM = 0.115; // 3 perimeters @ 0.4mm nozzle + solid top/bottom approximation
const ESTIMATE_SAFETY_BUFFER = 1.08; // Conservative buffer so final sliced price is typically lower
const LAYER_TIME_MULT = {
  0.12: 1.62,
  0.2: 1.0,
  0.28: 0.75,
};

export function calculateQuotePrice({ filamentGrams, printTimeSeconds, pricePerGram }) {
  const printHours = printTimeSeconds / 3600;

  const materialCost = filamentGrams * pricePerGram * PRICING_CONFIG.wasteFactor;
  const hourlyMachineRate =
    PRICING_CONFIG.avgPowerKw * PRICING_CONFIG.electricityRatePerKwh +
    PRICING_CONFIG.depreciationPerHour;
  const machineTimeCost = printHours * hourlyMachineRate;

  const subtotal = materialCost + machineTimeCost + PRICING_CONFIG.setupFee;
  const totalPrice = subtotal * PRICING_CONFIG.marginMultiplier;

  return {
    totalPrice: Number(totalPrice.toFixed(2)),
    breakdown: {
      materialCost: Number(materialCost.toFixed(2)),
      machineTimeCost: Number(machineTimeCost.toFixed(2)),
      setupFee: PRICING_CONFIG.setupFee,
    },
  };
}

/**
 * Always rounds UP to the nearest 0.50 RON so estimates display as clean .00 or .50 values.
 */
export function roundUpEstimatePrice(rawPrice) {
  const numeric = Number(rawPrice);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  return Math.ceil(numeric * 2 - 1e-9) / 2;
}

/**
 * Pure-JS geometry-based estimate used by both the browser (instant preview) and the API
 * (tamper-resistant verification on upload) before deferred PrusaSlicer runs.
 */
export function estimatePrintFromGeometry({
  volumeCm3 = 0,
  surfaceAreaCm2 = 0,
  overhangAreaCm2 = 0,
  scalePercentage = 100,
  layerHeightMm = 0.2,
  infillPercentage = 15,
  supportsEnabled = false,
  densityGPerCm3 = 1.24,
  pricePerGram = 0.15,
}) {
  const scale = Number(scalePercentage);
  const scaleFactor = Number.isFinite(scale) && scale > 0 ? scale / 100 : 1;
  const infill = Math.min(100, Math.max(0, Number(infillPercentage) || 0));
  const density = Number(densityGPerCm3) > 0 ? Number(densityGPerCm3) : 1.24;
  const ppg = Number(pricePerGram) > 0 ? Number(pricePerGram) : 0.15;
  const layerHeight = Number(layerHeightMm) > 0 ? Number(layerHeightMm) : 0.2;

  const scaledVolCm3 = Math.max(0, Number(volumeCm3) || 0) * scaleFactor ** 3;
  const scaledAreaCm2 = Math.max(0, Number(surfaceAreaCm2) || 0) * scaleFactor ** 2;
  const scaledOverhangCm2 = Math.max(0, Number(overhangAreaCm2) || 0) * scaleFactor ** 2;

  // Open/thin mesh fallback
  const effectiveVolCm3 =
    scaledVolCm3 < 0.01 && scaledAreaCm2 > 0 ? scaledAreaCm2 * 0.12 : scaledVolCm3;

  const shellVolCm3 = Math.min(effectiveVolCm3, scaledAreaCm2 * SHELL_THICKNESS_CM);
  const interiorVolCm3 = Math.max(0, effectiveVolCm3 - shellVolCm3);
  const basePrintedVolCm3 = shellVolCm3 + interiorVolCm3 * (infill / 100);
  const supportVolCm3 = supportsEnabled
    ? Math.max(basePrintedVolCm3 * 0.14, scaledOverhangCm2 * 0.18)
    : 0;

  const estimatedWeightG = Number(((basePrintedVolCm3 + supportVolCm3) * density + 0.4).toFixed(2));

  const layerKey = Number(layerHeight.toFixed(2));
  const layerMult = LAYER_TIME_MULT[layerKey] ?? 0.2 / layerHeight;
  const supportTimeMult = supportsEnabled ? 1.12 : 1.0;
  const estimatedTimeSec = Math.round(540 + estimatedWeightG * 225 * layerMult * supportTimeMult);

  const rawEstimatedPrice = calculateQuotePrice({
    filamentGrams: estimatedWeightG,
    printTimeSeconds: estimatedTimeSec,
    pricePerGram: ppg,
  }).totalPrice;

  const estimatedPrice = roundUpEstimatePrice(rawEstimatedPrice * ESTIMATE_SAFETY_BUFFER);

  return {
    estimatedPrice,
    rawEstimatedPrice,
    estimatedWeightG,
    estimatedTimeSec,
  };
}
