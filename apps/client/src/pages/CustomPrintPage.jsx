import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  CheckCircle2,
  Clock,
  FileUp,
  Info,
  Loader2,
  Maximize2,
  RefreshCw,
  RotateCcw,
  Ruler,
  Scale,
  ShoppingCart,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ALLOWED_FILE_EXTENSIONS,
  ALLOWED_LAYER_HEIGHTS,
  INFILL_PRESETS,
  PRINTER_BED_MM,
  estimatePrintFromGeometry,
} from '@printshop/shared';
import FilamentPicker from '../components/FilamentPicker.jsx';
import ModelViewer3D from '../components/ModelViewer3D.jsx';
import QuantitySelector from '../components/QuantitySelector.jsx';
import { apiGet, apiUpload } from '../lib/api.js';
import { addCartItem, MAX_CART_ITEM_QUANTITY } from '../lib/cartStorage.js';
import {
  formatDimensions,
  formatDuration,
  formatFileSize,
  formatRon,
  formatWeight,
} from '../lib/format.js';

const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB
const MIN_SCALE = 25;
const MAX_SCALE = 500;

const LAYER_HEIGHT_META = {
  0.12: { label: '0.12 mm', name: 'Fin', hint: 'Detalii maxime' },
  0.2: { label: '0.20 mm', name: 'Standard', hint: 'Echilibru ideal' },
  0.28: { label: '0.28 mm', name: 'Rapid', hint: 'Cost & timp redus' },
};

const INFILL_META = {
  15: 'Standard',
  25: 'Rezistent',
  50: 'Puternic',
  100: 'Solid',
};

function getFileExtension(name) {
  const lower = String(name || '').toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  return dotIdx >= 0 ? lower.slice(dotIdx) : '';
}

function getFileIdentity(file) {
  if (!file) return '';
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export default function CustomPrintPage() {
  const fileInputRef = useRef(null);

  // Uploaded file state
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  // Viewer telemetry (instant local geometry metrics — zero server calls while configuring)
  const [viewerDimensions, setViewerDimensions] = useState(null);
  const [baseMetrics, setBaseMetrics] = useState(null);
  const [viewerError, setViewerError] = useState('');

  // Filaments state
  const [filaments, setFilaments] = useState([]);
  const [filamentsLoading, setFilamentsLoading] = useState(true);
  const [filamentsError, setFilamentsError] = useState('');
  const [filamentsReloadToken, setFilamentsReloadToken] = useState(0);

  // Print configuration
  const [selectedFilamentId, setSelectedFilamentId] = useState('');
  const [layerHeight, setLayerHeight] = useState(0.2);
  const [infill, setInfill] = useState(15);
  const [supportsEnabled, setSupportsEnabled] = useState(false);
  const [scalePercentage, setScalePercentage] = useState(100);
  const [scaleInput, setScaleInput] = useState('100');

  // Upload-on-add-to-cart cache (avoids re-uploading identical file + config)
  const [quoteCache, setQuoteCache] = useState(null); // { fingerprint, quote }
  const [addingToCart, setAddingToCart] = useState(false);
  const [addError, setAddError] = useState('');

  // Cart UI state
  const [quantity, setQuantity] = useState(1);
  const [addedFeedback, setAddedFeedback] = useState(null);

  // Fetch in-stock filaments
  useEffect(() => {
    const controller = new AbortController();
    apiGet('/api/filaments', { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        const items = Array.isArray(data?.items) ? data.items : [];
        setFilaments(items);
        setFilamentsError('');
        setFilamentsLoading(false);
        setSelectedFilamentId((prev) => {
          if (prev && items.some((item) => item.id === prev)) {
            return prev;
          }
          const firstPla = items.find((item) => item.materialType === 'PLA');
          return (firstPla || items[0])?.id || '';
        });
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        setFilamentsError(err?.message || 'Nu am putut încărca lista de filamente.');
        setFilamentsLoading(false);
      });
    return () => controller.abort();
  }, [filamentsReloadToken]);

  const handleRetryFilaments = () => {
    setFilamentsLoading(true);
    setFilamentsError('');
    setFilamentsReloadToken((prev) => prev + 1);
  };

  const selectedFilament = useMemo(
    () => filaments.find((item) => item.id === selectedFilamentId) || null,
    [filaments, selectedFilamentId],
  );

  const fileFormat = useMemo(() => {
    if (!selectedFile) return 'stl';
    return getFileExtension(selectedFile.name) === '.3mf' ? '3mf' : 'stl';
  }, [selectedFile]);

  const currentFingerprint = useMemo(() => {
    if (!selectedFile) return '';
    return [
      getFileIdentity(selectedFile),
      selectedFilamentId,
      layerHeight,
      infill,
      supportsEnabled,
      scalePercentage,
    ].join('|');
  }, [selectedFile, selectedFilamentId, layerHeight, infill, supportsEnabled, scalePercentage]);

  const fitsBed = viewerDimensions ? viewerDimensions.fitsBed : true;

  // Stage 1: Instant pure-JS geometry estimate (rounded UP to .00 / .50 RON)
  const liveEstimate = useMemo(() => {
    if (!selectedFile || !baseMetrics || !selectedFilament || viewerError) {
      return null;
    }
    return estimatePrintFromGeometry({
      volumeCm3: baseMetrics.volumeCm3,
      surfaceAreaCm2: baseMetrics.surfaceAreaCm2,
      overhangAreaCm2: baseMetrics.overhangAreaCm2,
      scalePercentage,
      layerHeightMm: layerHeight,
      infillPercentage: infill,
      supportsEnabled,
      densityGPerCm3: Number(selectedFilament.densityGPerCm3 ?? 1.24),
      pricePerGram: Number(selectedFilament.pricePerGram),
    });
  }, [
    selectedFile,
    baseMetrics,
    selectedFilament,
    viewerError,
    scalePercentage,
    layerHeight,
    infill,
    supportsEnabled,
  ]);

  const clearTransientFeedback = useCallback(() => {
    setAddError('');
    setAddedFeedback(null);
  }, []);

  const handleIncomingFile = useCallback(
    (file) => {
      if (!file) return;

      const ext = getFileExtension(file.name);
      if (!ALLOWED_FILE_EXTENSIONS.includes(ext)) {
        setFileError(
          `Format neacceptat (${ext || 'necunoscut'}). Încarcă un fișier .STL sau .3MF.`,
        );
        return;
      }

      if (file.size === 0) {
        setFileError('Fișierul selectat este gol. Alege un model 3D valid.');
        return;
      }

      if (file.size > MAX_FILE_BYTES) {
        setFileError(
          `Fișierul depășește limita maximă de 50 MB (${formatFileSize(file.size)}).`,
        );
        return;
      }

      setFileError('');
      setViewerError('');
      setViewerDimensions(null);
      setBaseMetrics(null);
      setScalePercentage(100);
      setScaleInput('100');
      setSelectedFile(file);
      setQuoteCache(null);
      setQuantity(1);
      clearTransientFeedback();
    },
    [clearTransientFeedback],
  );

  const handleFileInputChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      handleIncomingFile(file);
    }
  };

  const handleOpenFilePicker = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleRemoveFile = () => {
    setSelectedFile(null);
    setFileError('');
    setViewerError('');
    setViewerDimensions(null);
    setBaseMetrics(null);
    setScalePercentage(100);
    setScaleInput('100');
    setQuoteCache(null);
    setQuantity(1);
    clearTransientFeedback();
  };

  const handleDragOver = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    setIsDragging(false);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      handleIncomingFile(file);
    }
  };

  const applyScale = (nextScale) => {
    const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(nextScale)));
    setScalePercentage(clamped);
    setScaleInput(String(clamped));
    clearTransientFeedback();
  };

  const handleScaleInputChange = (event) => {
    const raw = event.target.value;
    if (raw === '') {
      setScaleInput('');
      return;
    }
    const digitsOnly = raw.replace(/\D+/g, '');
    setScaleInput(digitsOnly);
    const parsed = Number.parseInt(digitsOnly, 10);
    if (Number.isFinite(parsed) && parsed >= MIN_SCALE && parsed <= MAX_SCALE) {
      setScalePercentage(parsed);
      clearTransientFeedback();
    }
  };

  const handleScaleInputBlur = () => {
    const parsed = Number.parseInt(scaleInput, 10);
    if (!Number.isFinite(parsed)) {
      setScaleInput(String(scalePercentage));
      return;
    }
    applyScale(parsed);
  };

  const handleFitToBed = () => {
    if (!viewerDimensions || scalePercentage <= 0) return;
    const currentFactor = scalePercentage / 100;
    const baseX = viewerDimensions.x / currentFactor;
    const baseY = viewerDimensions.y / currentFactor;
    const baseZ = viewerDimensions.z / currentFactor;
    if (baseX <= 0 || baseY <= 0 || baseZ <= 0) return;

    const maxFactor = Math.min(
      PRINTER_BED_MM.x / baseX,
      PRINTER_BED_MM.y / baseY,
      PRINTER_BED_MM.z / baseZ,
    );
    const targetScale = Math.floor(maxFactor * 100 * 0.99);
    applyScale(Math.min(MAX_SCALE, Math.max(MIN_SCALE, targetScale)));
  };

  const canAddToCart =
    Boolean(selectedFile) &&
    Boolean(selectedFilament) &&
    Boolean(liveEstimate) &&
    !viewerError &&
    fitsBed &&
    !addingToCart;

  const handleAddToCart = async () => {
    if (!canAddToCart) return;

    setAddError('');
    setAddedFeedback(null);

    let savedQuote = quoteCache?.fingerprint === currentFingerprint ? quoteCache.quote : null;

    if (!savedQuote) {
      setAddingToCart(true);
      const formData = new FormData();
      formData.append('model', selectedFile);
      formData.append('filamentId', selectedFilament.id);
      formData.append('layerHeight', String(layerHeight));
      formData.append('infill', String(infill));
      formData.append('supportsEnabled', supportsEnabled ? 'true' : 'false');
      formData.append('scalePercentage', String(scalePercentage));

      try {
        const response = await apiUpload('/api/quotes', formData);
        if (!response?.quote) {
          throw new Error('Răspuns neașteptat de la server. Te rugăm să încerci din nou.');
        }
        savedQuote = response.quote;
        setQuoteCache({ fingerprint: currentFingerprint, quote: savedQuote });
      } catch (err) {
        setAddError(err?.message || 'Nu am putut salva oferta estimată pentru acest model.');
        setAddingToCart(false);
        return;
      } finally {
        setAddingToCart(false);
      }
    }

    const filament = savedQuote.filament || selectedFilament;
    const result = addCartItem({
      key: `custom:${savedQuote.id}`,
      type: 'custom',
      customQuoteId: savedQuote.id,
      quoteStatus: savedQuote.status || 'ESTIMATED',
      originalFileName: savedQuote.originalFileName || selectedFile?.name || 'model.stl',
      fileFormat: savedQuote.fileFormat || fileFormat,
      filamentId: filament?.id || selectedFilamentId,
      filamentName: filament?.name || 'Filament selectat',
      materialType: filament?.materialType || 'PLA',
      colorHex: filament?.colorHex || '#1d4ed8',
      layerHeightMm: savedQuote.layerHeightMm,
      infillPercentage: savedQuote.infillPercentage,
      supportsEnabled: Boolean(savedQuote.supportsEnabled),
      scalePercentage: savedQuote.scalePercentage,
      estimatedWeightG: savedQuote.estimatedWeightG,
      estimatedTimeSec: savedQuote.estimatedTimeSec,
      dimensionsMm: savedQuote.dimensionsMm,
      unitPrice: Number(savedQuote.calculatedPrice),
      quantity,
    });

    setAddedFeedback({
      quantity: result.addedItem.quantity,
      capped: result.capped,
      unitPrice: Number(savedQuote.calculatedPrice),
    });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".stl,.3mf"
        onChange={handleFileInputChange}
        className="hidden"
        aria-label="Încarcă fișier 3D (.stl sau .3mf)"
      />

      {/* Page Header */}
      <div className="mb-6 flex flex-col gap-2 sm:mb-8">
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
          <Upload className="h-3.5 w-3.5" />
          Estimare instant · .STL &amp; .3MF
        </span>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Printare 3D la Comandă
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-slate-600">
          Încarcă modelul tău 3D pentru previzualizare pe platan și estimare instantanee de preț.
          După trimiterea comenzii, feliem piesa exact în PrusaSlicer și confirmăm telefonic
          prețul final — de obicei mai mic decât estimarea.
        </p>
      </div>

      {/* Main Split Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left Column: Dropzone & Instant 3D Preview */}
        <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-7">
          {!selectedFile ? (
            <div
              role="button"
              tabIndex={0}
              onClick={handleOpenFilePicker}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleOpenFilePicker();
                }
              }}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`flex min-h-[360px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition sm:min-h-[460px] ${
                isDragging
                  ? 'border-brand-500 bg-brand-50/60'
                  : 'border-slate-300 bg-white hover:border-brand-400 hover:bg-brand-50/50'
              }`}
            >
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 shadow-xs">
                <FileUp className="h-8 w-8" />
              </div>
              <h2 className="mt-5 text-lg font-bold text-slate-900">
                Trage fișierul 3D aici sau apasă pentru a alege
              </h2>
              <p className="mt-2 max-w-md text-sm text-slate-600">
                Acceptăm fișiere <strong className="font-semibold text-slate-800">.STL</strong> și{' '}
                <strong className="font-semibold text-slate-800">.3MF</strong> de până la{' '}
                <strong className="font-semibold text-slate-800">50 MB</strong>. Previzualizarea
                3D și estimarea prețului apar instant în browser.
              </p>

              <span className="mt-6 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-700">
                <Upload className="h-4 w-4" />
                Alege fișier .STL / .3MF
              </span>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 py-1">
                  <Maximize2 className="h-3.5 w-3.5 text-brand-600" />
                  Volum maxim: {PRINTER_BED_MM.x} × {PRINTER_BED_MM.y} × {PRINTER_BED_MM.z} mm
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 py-1">
                  <Info className="h-3.5 w-3.5 text-slate-500" />
                  .3MF importă doar geometria
                </span>
              </div>
            </div>
          ) : (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`space-y-3 rounded-2xl border bg-white p-4 shadow-xs transition ${
                isDragging ? 'border-brand-500 ring-2 ring-brand-500/20' : 'border-slate-200'
              }`}
            >
              {/* File Info Header */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                    <Box className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {selectedFile.name}
                    </p>
                    <p className="flex items-center gap-1.5 text-xs text-slate-500">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                        .{fileFormat}
                      </span>
                      <span className="tabular-nums">{formatFileSize(selectedFile.size)}</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenFilePicker}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Schimbă fișierul
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveFile}
                    title="Elimină fișierul"
                    aria-label="Elimină fișierul"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Interactive 3D Viewer (frameloop="demand") */}
              <ModelViewer3D
                source={selectedFile}
                fileFormat={fileFormat}
                colorHex={selectedFilament?.colorHex || '#1d4ed8'}
                scalePercentage={scalePercentage}
                onDimensionsChange={setViewerDimensions}
                onGeometryMetrics={setBaseMetrics}
                onError={setViewerError}
                className="h-[360px] sm:h-[460px] lg:h-[500px]"
              />

              {/* Live Dimensions & Bed-Fit Status */}
              {viewerDimensions && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                    viewerDimensions.fitsBed
                      ? 'border-emerald-200 bg-emerald-50/80 text-emerald-800'
                      : 'border-rose-200 bg-rose-50 text-rose-800'
                  }`}
                >
                  <div className="flex items-center gap-2 font-medium">
                    {viewerDimensions.fitsBed ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                    )}
                    <span className="tabular-nums">
                      {viewerDimensions.fitsBed
                        ? `Încape pe platan: ${formatDimensions(viewerDimensions)}`
                        : `Depășește volumul de printare (${formatDimensions(viewerDimensions)})`}
                    </span>
                  </div>

                  {!viewerDimensions.fitsBed && (
                    <button
                      type="button"
                      onClick={handleFitToBed}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
                    >
                      <Maximize2 className="h-3 w-3" />
                      Potrivește pe platan
                    </button>
                  )}
                </div>
              )}

              {fileFormat === '3mf' && (
                <p className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" />
                  <span>
                    Fișierele <strong>.3MF</strong> sunt procesate doar ca geometrie. Setările
                    de printare selectate în dreapta și profilul nostru controlează felierea și
                    prețul.
                  </span>
                </p>
              )}
            </div>
          )}

          {/* Client-side File Validation Error */}
          {fileError && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{fileError}</span>
              </div>
              <button
                type="button"
                onClick={() => setFileError('')}
                aria-label="Închide mesajul de eroare"
                className="rounded-lg p-0.5 text-rose-700 transition hover:bg-rose-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Right Column: Configuration Form & Instant Estimate Card */}
        <div className="space-y-5 lg:col-span-5">
          <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            {/* 1. Material & Culoare */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">1. Material &amp; Culoare</h2>
                <span className="text-[11px] font-medium text-slate-500">Filamente în stoc</span>
              </div>
              <FilamentPicker
                filaments={filaments}
                selectedFilamentId={selectedFilamentId}
                onSelect={(filament) => {
                  setSelectedFilamentId(filament.id);
                  clearTransientFeedback();
                }}
                loading={filamentsLoading}
                error={filamentsError}
                onRetry={handleRetryFilaments}
                showAllMaterialTabs
                showPricePerGram
              />
            </section>

            {/* 2. Calitate (Strat) */}
            <section className="space-y-2.5 border-t border-slate-100 pt-5">
              <h2 className="text-sm font-bold text-slate-900">2. Calitate (înălțime strat)</h2>
              <div className="grid grid-cols-3 gap-2">
                {ALLOWED_LAYER_HEIGHTS.map((height) => {
                  const meta = LAYER_HEIGHT_META[height] || {
                    label: `${height} mm`,
                    name: 'Strat',
                    hint: '',
                  };
                  const isActive = layerHeight === height;
                  return (
                    <button
                      key={height}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setLayerHeight(height);
                        clearTransientFeedback();
                      }}
                      className={`flex flex-col items-center rounded-xl border px-2.5 py-2.5 text-center transition ${
                        isActive
                          ? 'border-brand-500 bg-brand-50/60 text-brand-700 ring-2 ring-brand-500/20'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300 hover:bg-slate-50'
                      }`}
                    >
                      <span className="tabular-nums text-sm font-bold">{meta.label}</span>
                      <span className="mt-0.5 text-xs font-semibold">{meta.name}</span>
                      <span className="mt-0.5 hidden text-[10px] text-slate-500 sm:block">
                        {meta.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 3. Infill */}
            <section className="space-y-2.5 border-t border-slate-100 pt-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">3. Umplere (Infill)</h2>
                <span className="tabular-nums text-xs font-semibold text-brand-700">
                  {infill}%
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {INFILL_PRESETS.map((preset) => {
                  const isActive = infill === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setInfill(preset);
                        clearTransientFeedback();
                      }}
                      className={`flex flex-col items-center rounded-xl border px-2 py-2 text-center transition ${
                        isActive
                          ? 'border-brand-500 bg-brand-50/60 text-brand-700 ring-2 ring-brand-500/20'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300 hover:bg-slate-50'
                      }`}
                    >
                      <span className="tabular-nums text-sm font-bold">{preset}%</span>
                      <span className="mt-0.5 text-[10px] text-slate-500">
                        {INFILL_META[preset] || ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 4. Suporturi */}
            <section className="flex items-center justify-between gap-4 border-t border-slate-100 pt-5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">4. Suporturi</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {supportsEnabled
                    ? 'Da — pentru console și forme suspendate'
                    : 'Nu — recomandat dacă piesa se printează direct'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={supportsEnabled}
                aria-label="Activează suporturile de printare"
                onClick={() => {
                  setSupportsEnabled((prev) => !prev);
                  clearTransientFeedback();
                }}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border-2 border-transparent transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 ${
                  supportsEnabled ? 'bg-brand-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition ${
                    supportsEnabled ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </section>

            {/* 5. Scalare */}
            <section className="space-y-2.5 border-t border-slate-100 pt-5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="custom-scale-input" className="text-sm font-bold text-slate-900">
                  5. Scalare model
                </label>
                {scalePercentage !== 100 && (
                  <button
                    type="button"
                    onClick={() => applyScale(100)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Resetează la 100%
                  </button>
                )}
              </div>

              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={MIN_SCALE}
                  max={MAX_SCALE}
                  step={1}
                  value={scalePercentage}
                  aria-label="Slider scalare model (%)"
                  onChange={(e) => applyScale(Number(e.target.value))}
                  className="h-2 flex-1 cursor-pointer appearance-none rounded-lg bg-slate-200 accent-brand-600"
                />
                <div className="flex items-center overflow-hidden rounded-xl border border-slate-300 bg-white">
                  <input
                    id="custom-scale-input"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={scaleInput}
                    onChange={handleScaleInputChange}
                    onBlur={handleScaleInputBlur}
                    className="tabular-nums h-9 w-14 bg-white px-2 text-center text-sm font-semibold text-slate-900 focus:outline-none"
                  />
                  <span className="border-l border-slate-200 bg-slate-50 px-2 py-2 text-xs font-semibold text-slate-500">
                    %
                  </span>
                </div>
              </div>
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>{MIN_SCALE}%</span>
                <span>100% (dimensiune originală)</span>
                <span>{MAX_SCALE}%</span>
              </div>
            </section>
          </div>

          {/* Instant Estimate Summary & Add to Cart */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            {!selectedFile ? (
              <div className="text-center">
                <p className="text-sm font-semibold text-slate-800">
                  Încarcă un fișier .STL sau .3MF
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Estimarea de preț, greutate și timp apare automat aici pe măsură ce modifici
                  setările.
                </p>
              </div>
            ) : !fitsBed ? (
              <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-800">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div className="space-y-1 text-xs">
                    <p className="font-bold">Modelul depășește platanul imprimantei</p>
                    <p>
                      Redu scara modelului astfel încât să încapă în {PRINTER_BED_MM.x} ×{' '}
                      {PRINTER_BED_MM.y} × {PRINTER_BED_MM.z} mm pentru a-l adăuga în coș.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleFitToBed}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  Potrivește pe platan
                </button>
              </div>
            ) : !liveEstimate ? (
              <div className="flex items-center justify-center gap-2 py-4 text-xs font-medium text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
                Se analizează geometria modelului...
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-[11px] font-semibold text-brand-700">
                      <Sparkles className="h-3 w-3" />
                      Estimare instant
                    </span>
                    <p className="tabular-nums mt-2 text-3xl font-extrabold tracking-tight text-slate-900">
                      ~{formatRon(liveEstimate.estimatedPrice)}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Preț estimat per bucată (rotunjit orientativ la 0,50 RON)
                    </p>
                  </div>
                </div>

                {/* Friendly Rounding / Deferred Slicing Reassurance */}
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs leading-relaxed text-amber-800">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Prețul este rotunjit orientativ. După trimiterea comenzii calculăm felierea
                    exactă în PrusaSlicer și confirmăm telefonic prețul final —{' '}
                    <strong>de obicei mai mic</strong>.
                  </span>
                </div>

                {/* Live Geometry Metrics Grid */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      <Scale className="h-3.5 w-3.5" />
                      Greutate est.
                    </div>
                    <p className="tabular-nums mt-1 text-sm font-bold text-slate-900">
                      ~{formatWeight(liveEstimate.estimatedWeightG)}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      <Clock className="h-3.5 w-3.5" />
                      Timp est.
                    </div>
                    <p className="tabular-nums mt-1 text-sm font-bold text-slate-900">
                      ~{formatDuration(liveEstimate.estimatedTimeSec)}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      <Ruler className="h-3.5 w-3.5" />
                      Dimensiuni
                    </div>
                    <p className="tabular-nums mt-1 text-xs font-bold leading-snug text-slate-900">
                      {formatDimensions(viewerDimensions)}
                    </p>
                  </div>
                </div>

                {/* Quantity & Total & Add to Cart */}
                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4">
                  <div className="space-y-1">
                    <label
                      htmlFor="custom-qty"
                      className="block text-xs font-medium text-slate-500"
                    >
                      Cantitate
                    </label>
                    <QuantitySelector
                      id="custom-qty"
                      value={quantity}
                      onChange={(nextQty) => {
                        setQuantity(nextQty);
                        clearTransientFeedback();
                      }}
                    />
                  </div>

                  <div className="text-right">
                    <span className="block text-xs font-medium text-slate-500">Total estimat</span>
                    <span className="tabular-nums text-xl font-extrabold text-slate-900">
                      ~{formatRon(liveEstimate.estimatedPrice * quantity)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!canAddToCart}
                  onClick={handleAddToCart}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent-600 px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-accent-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {addingToCart ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Se salvează în coș...
                    </>
                  ) : (
                    <>
                      <ShoppingCart className="h-4 w-4" />
                      Adaugă în coș
                    </>
                  )}
                </button>

                {addError && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    <span>{addError}</span>
                  </div>
                )}

                {addedFeedback && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs text-emerald-800">
                    <span className="flex items-center gap-2 font-semibold">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      {addedFeedback.capped
                        ? `Adăugat (limitat la max. ${MAX_CART_ITEM_QUANTITY} buc. în coș).`
                        : `Adăugat în coș (${addedFeedback.quantity} buc., ~${formatRon(addedFeedback.unitPrice)}/buc.).`}
                    </span>
                    <Link
                      to="/cos"
                      className="inline-flex items-center gap-1 font-bold underline underline-offset-2"
                    >
                      Vezi coșul
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                )}

                <p className="text-center text-[11px] text-slate-500">
                  Confirmăm telefonic comanda și prețul exact înainte de printare.
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
