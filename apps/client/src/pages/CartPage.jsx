import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  Calculator,
  CheckCircle2,
  Clock,
  Info,
  Layers,
  Loader2,
  PhoneCall,
  Ruler,
  Scale,
  ShoppingCart,
  Trash2,
  Upload,
} from 'lucide-react';
import CatalogThumbnail from '../components/CatalogThumbnail.jsx';
import QuantitySelector from '../components/QuantitySelector.jsx';
import { useCart } from '../context/cartContext.js';
import { apiGet, apiPost } from '../lib/api.js';
import { MAX_CART_ITEM_QUANTITY } from '../lib/cartStorage.js';
import {
  formatDimensions,
  formatDuration,
  formatRon,
  formatWeight,
  getQuoteStatusMeta,
} from '../lib/format.js';

const SLICE_COOLDOWN_STORAGE_KEY = 'printshop_slice_cooldown_until_v1';
const CART_POLL_INTERVAL_MS = 3000;
const MAX_CART_POLLS = 40;

function readStoredCooldownUntil() {
  if (typeof window === 'undefined') {
    return 0;
  }
  try {
    const raw = window.localStorage.getItem(SLICE_COOLDOWN_STORAGE_KEY);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > Date.now() ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeStoredCooldownUntil(epochMs) {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (epochMs > Date.now()) {
      window.localStorage.setItem(SLICE_COOLDOWN_STORAGE_KEY, String(Math.round(epochMs)));
    } else {
      window.localStorage.removeItem(SLICE_COOLDOWN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

function resolveCooldownUntilMs(payload) {
  if (payload?.cooldownUntil) {
    const ts = Date.parse(payload.cooldownUntil);
    if (Number.isFinite(ts) && ts > Date.now()) {
      return ts;
    }
  }
  const sec = Number(payload?.retryAfterSec ?? payload?.cooldownRemainingSec ?? 0);
  if (Number.isFinite(sec) && sec > 0) {
    return Date.now() + Math.ceil(sec) * 1000;
  }
  return 0;
}

function computeLineTotal(unitPrice, quantity) {
  const unitBani = Math.round((Number(unitPrice) || 0) * 100);
  const qty = Math.max(1, Math.floor(Number(quantity) || 1));
  return (unitBani * qty) / 100;
}

function formatUnitCount(count) {
  return count === 1 ? '1 bucată' : `${count} bucăți`;
}

function CartCustomStatusNote({ quoteStatus, errorMessage }) {
  if (quoteStatus === 'COMPLETED') {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs leading-relaxed text-emerald-800">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
        <span>
          Preț exact calculat în PrusaSlicer. Acesta este prețul piesei care va fi confirmat
          telefonic.
        </span>
      </p>
    );
  }

  if (quoteStatus === 'SLICING') {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-xs leading-relaxed text-brand-700">
        <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" />
        <span>
          Se feliază acum în PrusaSlicer. Prețul și timpul de printare se actualizează automat în
          câteva momente.
        </span>
      </p>
    );
  }

  if (quoteStatus === 'QUEUED') {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700">
        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
        <span>
          Piesa este în coada de feliere PrusaSlicer. Prețul afișat este estimarea inițială până
          la finalizarea calculului exact.
        </span>
      </p>
    );
  }

  if (quoteStatus === 'FAILED') {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-relaxed text-rose-800">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
        <span>
          {errorMessage
            ? `Felierea automată a eșuat: ${errorMessage}`
            : 'Felierea automată a eșuat. Poți reîncerca verificarea exactă după expirarea cooldown-ului sau trimite comanda pentru verificare manuală.'}
        </span>
      </p>
    );
  }

  return (
    <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs leading-relaxed text-amber-800">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>
        Preț estimat orientativ. Poți verifica prețul exact PrusaSlicer acum din panoul lateral
        sau îl calculăm automat după trimiterea comenzii.
      </span>
    </p>
  );
}

export default function CartPage() {
  const {
    items,
    updateQuantity,
    removeItem,
    clearCart,
    syncCustomQuotes,
    itemCount,
    subtotal,
    hasEstimatedItems,
  } = useCart();

  const [confirmingClear, setConfirmingClear] = useState(false);
  const [requestingSlice, setRequestingSlice] = useState(false);
  const [sliceError, setSliceError] = useState('');
  const [cooldownUntilMs, setCooldownUntilMs] = useState(() => readStoredCooldownUntil());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const pollCountRef = useRef(0);

  const customItems = useMemo(() => items.filter((item) => item.type === 'custom'), [items]);
  const hasCustomItems = customItems.length > 0;

  const sliceableQuoteIds = useMemo(
    () =>
      customItems
        .filter((item) => {
          const st = item.quoteStatus || 'ESTIMATED';
          return st === 'ESTIMATED' || st === 'FAILED';
        })
        .map((item) => item.customQuoteId)
        .filter(Boolean),
    [customItems],
  );

  const activeSlicingIds = useMemo(
    () =>
      customItems
        .filter((item) => ['QUEUED', 'SLICING'].includes(item.quoteStatus || ''))
        .map((item) => item.customQuoteId)
        .filter(Boolean),
    [customItems],
  );
  const activeSlicingKey = activeSlicingIds.join(',');

  const hasSliceableCustomItems = sliceableQuoteIds.length > 0;
  const isSlicingNow = requestingSlice || activeSlicingIds.length > 0;
  const allCustomCompleted =
    hasCustomItems && customItems.every((item) => (item.quoteStatus || '') === 'COMPLETED');

  const totalSavings = useMemo(() => {
    const savedBani = customItems.reduce((sum, item) => {
      if ((item.quoteStatus || '') !== 'COMPLETED') {
        return sum;
      }
      const initial = Number(item.initialEstimatedPrice);
      const exact = Number(item.unitPrice);
      if (!Number.isFinite(initial) || !Number.isFinite(exact) || initial <= exact) {
        return sum;
      }
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      return sum + (Math.round(initial * 100) - Math.round(exact * 100)) * qty;
    }, 0);
    return savedBani / 100;
  }, [customItems]);

  const cooldownRemainingSec =
    cooldownUntilMs > nowMs ? Math.ceil((cooldownUntilMs - nowMs) / 1000) : 0;

  const applyServerCooldown = (payload) => {
    const until = resolveCooldownUntilMs(payload);
    writeStoredCooldownUntil(until);
    setCooldownUntilMs(until);
    setNowMs(Date.now());
  };

  // Sync cooldown TTL from Redis when cart contains custom items
  useEffect(() => {
    if (!hasCustomItems) {
      return undefined;
    }
    const controller = new AbortController();
    apiGet('/api/quotes/slice-cooldown', { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        const until = resolveCooldownUntilMs(data);
        writeStoredCooldownUntil(until);
        setCooldownUntilMs(until);
        setNowMs(Date.now());
      })
      .catch(() => {
        // Non-blocking: localStorage fallback remains active
      });
    return () => controller.abort();
  }, [hasCustomItems]);

  // Tick countdown every 1s only while cooldown is active
  useEffect(() => {
    if (cooldownUntilMs <= Date.now()) {
      return undefined;
    }
    const intervalId = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= cooldownUntilMs) {
        writeStoredCooldownUntil(0);
        setCooldownUntilMs(0);
        window.clearInterval(intervalId);
      }
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [cooldownUntilMs]);

  // Poll active QUEUED/SLICING custom quotes in cart (every 3s, capped, pauses when tab hidden)
  useEffect(() => {
    if (!activeSlicingKey) {
      pollCountRef.current = 0;
      return undefined;
    }

    const ids = activeSlicingKey.split(',').filter(Boolean);
    let cancelled = false;
    let timerId = null;
    const controller = new AbortController();

    const runPoll = async () => {
      if (cancelled || document.visibilityState === 'hidden') {
        return;
      }
      if (pollCountRef.current >= MAX_CART_POLLS) {
        return;
      }
      pollCountRef.current += 1;

      const results = await Promise.allSettled(
        ids.map((id) => apiGet(`/api/quotes/${encodeURIComponent(id)}`, { signal: controller.signal })),
      );
      if (cancelled) {
        return;
      }

      const freshQuotes = results
        .filter((res) => res.status === 'fulfilled' && res.value?.id)
        .map((res) => res.value);

      if (freshQuotes.length > 0) {
        syncCustomQuotes(freshQuotes);
      }

      const stillActive = freshQuotes.some((q) => q.status === 'QUEUED' || q.status === 'SLICING');
      if ((stillActive || freshQuotes.length === 0) && pollCountRef.current < MAX_CART_POLLS) {
        scheduleNext();
      }
    };

    const scheduleNext = () => {
      if (cancelled || timerId !== null) {
        return;
      }
      if (document.visibilityState === 'hidden') {
        return;
      }
      timerId = window.setTimeout(() => {
        timerId = null;
        runPoll();
      }, CART_POLL_INTERVAL_MS);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        runPoll();
      } else if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    // Immediate sync on mount/status transition so reloads pick up finished slices right away
    Promise.resolve().then(() => {
      if (!cancelled) {
        runPoll();
      }
    });
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      controller.abort();
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [activeSlicingKey, syncCustomQuotes]);

  const handleCheckExactPrice = async () => {
    if (requestingSlice || isSlicingNow || cooldownRemainingSec > 0 || !hasSliceableCustomItems) {
      return;
    }

    setRequestingSlice(true);
    setSliceError('');
    pollCountRef.current = 0;

    try {
      const data = await apiPost('/api/quotes/slice-exact', {
        quoteIds: sliceableQuoteIds,
      });

      if (Array.isArray(data?.quotes) && data.quotes.length > 0) {
        syncCustomQuotes(data.quotes);
      }

      if (data?.cooldownUntil || Number(data?.cooldownRemainingSec) > 0) {
        applyServerCooldown(data);
      }
    } catch (err) {
      if (err?.status === 429) {
        applyServerCooldown(err?.data);
      }
      setSliceError(err?.message || 'Nu am putut porni calculul exact al prețului.');
    } finally {
      setRequestingSlice(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs sm:p-12">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
            <ShoppingCart className="h-8 w-8" />
          </div>
          <h1 className="mt-5 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Coșul tău de cumpărături este gol
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-slate-600">
            Adaugă modele preconfigurate din catalogul nostru printat la comandă sau încarcă propriul
            fișier <strong>.STL / .3MF</strong> pentru o estimare instantanee de preț.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              to="/print-custom"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-700 sm:w-auto"
            >
              <Upload className="h-4 w-4" />
              Încarcă model 3D
            </Link>
            <Link
              to="/catalog"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 sm:w-auto"
            >
              <Layers className="h-4 w-4" />
              Explorează catalogul
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 sm:mb-8">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              Coș de cumpărături
            </h1>
            <span className="tabular-nums rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {formatUnitCount(itemCount)}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Verifică piesele selectate, materialele și cantitățile înainte de trimiterea cererii de
            comandă.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!confirmingClear ? (
            <button
              type="button"
              onClick={() => setConfirmingClear(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Golește coșul
            </button>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5">
              <span className="text-xs font-medium text-rose-800">Sigur golești coșul?</span>
              <button
                type="button"
                onClick={() => {
                  clearCart();
                  setConfirmingClear(false);
                }}
                className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-rose-700"
              >
                Confirmă golirea
              </button>
              <button
                type="button"
                onClick={() => setConfirmingClear(false)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Anulează
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Items Column (zero WebGL) */}
        <div className="space-y-4 lg:col-span-8">
          {items.map((item) => {
            const isCustom = item.type === 'custom';
            const quoteStatus = isCustom ? item.quoteStatus || 'ESTIMATED' : null;
            const quoteMeta = isCustom ? getQuoteStatusMeta(quoteStatus) : null;
            const isExact = isCustom && quoteStatus === 'COMPLETED';
            const pricePrefix = isCustom && !isExact ? '~' : '';
            const lineTotal = computeLineTotal(item.unitPrice, item.quantity);
            const initialEst = Number(item.initialEstimatedPrice);
            const showSavingsStrike =
              isExact &&
              item.initialEstimatedPrice !== undefined &&
              item.initialEstimatedPrice !== null &&
              Number.isFinite(initialEst) &&
              initialEst > Number(item.unitPrice);
            const fileExt = String(item.fileFormat || 'stl').toUpperCase();
            const layerHeightNum = Number(item.layerHeightMm);
            const layerHeightLabel = Number.isFinite(layerHeightNum)
              ? layerHeightNum.toFixed(2)
              : '0.20';

            return (
              <article
                key={item.key}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
              >
                <div className="flex flex-col gap-4 sm:flex-row">
                  {/* Static Thumbnail / File Badge */}
                  {isCustom ? (
                    <div className="relative flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 sm:h-28 sm:w-28">
                      <span
                        className="absolute top-2 right-2 h-3.5 w-3.5 rounded-full border border-slate-300 shadow-2xs"
                        style={{ backgroundColor: item.colorHex || '#1d4ed8' }}
                        title={item.filamentName}
                        aria-hidden="true"
                      />
                      <Box className="h-8 w-8 text-brand-600" />
                      <span className="rounded-md bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                        .{fileExt}
                      </span>
                    </div>
                  ) : item.slug ? (
                    <Link
                      to={`/catalog/${encodeURIComponent(item.slug)}`}
                      className="h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 sm:h-28 sm:w-28"
                    >
                      <CatalogThumbnail
                        src={item.thumbnailUrl}
                        alt={item.title || 'Model din catalog'}
                        className="h-full w-full object-cover"
                      />
                    </Link>
                  ) : (
                    <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 sm:h-28 sm:w-28">
                      <CatalogThumbnail
                        src={item.thumbnailUrl}
                        alt={item.title || 'Model din catalog'}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}

                  {/* Details */}
                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                    <div className="space-y-2">
                      {/* Badges row */}
                      <div className="flex flex-wrap items-center gap-2">
                        {isCustom ? (
                          <>
                            <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-[11px] font-semibold text-brand-700">
                              Printare custom
                            </span>
                            {quoteMeta && (
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${quoteMeta.badgeClass}`}
                              >
                                {quoteMeta.label}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                            Catalog · Printat la comandă
                          </span>
                        )}
                      </div>

                      {/* Title / Filename */}
                      {isCustom ? (
                        <h2
                          className="truncate text-base font-bold text-slate-900"
                          title={item.originalFileName}
                        >
                          {item.originalFileName || 'Model personalizat'}
                        </h2>
                      ) : item.slug ? (
                        <h2 className="text-base font-bold text-slate-900">
                          <Link
                            to={`/catalog/${encodeURIComponent(item.slug)}`}
                            className="transition hover:text-brand-700"
                          >
                            {item.title}
                          </Link>
                        </h2>
                      ) : (
                        <h2 className="text-base font-bold text-slate-900">{item.title}</h2>
                      )}

                      {/* Filament swatch */}
                      <div className="flex items-center gap-2 text-xs text-slate-600">
                        <span
                          className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-300"
                          style={{ backgroundColor: item.colorHex || '#1d4ed8' }}
                          aria-hidden="true"
                        />
                        <span className="font-medium text-slate-700">
                          {item.materialType || 'PLA'} · {item.filamentName || 'Filament'}
                        </span>
                      </div>

                      {/* Custom settings badges */}
                      {isCustom && (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="tabular-nums rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              Strat {layerHeightLabel} mm
                            </span>
                            <span className="tabular-nums rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              Infill {item.infillPercentage ?? 15}%
                            </span>
                            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              {item.supportsEnabled ? 'Cu suporturi' : 'Fără suporturi'}
                            </span>
                            <span className="tabular-nums rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              Scalare {item.scalePercentage ?? 100}%
                            </span>
                          </div>

                          {/* Geometry metrics */}
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                            {item.estimatedWeightG !== null &&
                              item.estimatedWeightG !== undefined && (
                                <span className="tabular-nums inline-flex items-center gap-1">
                                  <Scale className="h-3.5 w-3.5" />
                                  {pricePrefix}
                                  {formatWeight(item.estimatedWeightG)}
                                </span>
                              )}
                            {item.estimatedTimeSec !== null &&
                              item.estimatedTimeSec !== undefined && (
                                <span className="tabular-nums inline-flex items-center gap-1">
                                  <Clock className="h-3.5 w-3.5" />
                                  {pricePrefix}
                                  {formatDuration(item.estimatedTimeSec)}
                                </span>
                              )}
                            {item.dimensionsMm && (
                              <span className="tabular-nums inline-flex items-center gap-1">
                                <Ruler className="h-3.5 w-3.5" />
                                {formatDimensions(item.dimensionsMm)}
                              </span>
                            )}
                          </div>

                          <CartCustomStatusNote
                            quoteStatus={quoteStatus}
                            errorMessage={item.errorMessage}
                          />
                        </>
                      )}
                    </div>

                    {/* Quantity, Price & Remove */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                      <div className="flex items-center gap-3">
                        <QuantitySelector
                          value={item.quantity}
                          max={MAX_CART_ITEM_QUANTITY}
                          label={`Cantitate pentru ${isCustom ? item.originalFileName : item.title}`}
                          onChange={(nextQty) => updateQuantity(item.key, nextQty)}
                        />
                        <button
                          type="button"
                          onClick={() => removeItem(item.key)}
                          aria-label={`Elimină ${isCustom ? item.originalFileName : item.title} din coș`}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Elimină</span>
                        </button>
                      </div>

                      <div className="text-right">
                        <p className="tabular-nums text-xs text-slate-500">
                          {showSavingsStrike && (
                            <span className="mr-1.5 line-through opacity-75">
                              {formatRon(initialEst)}
                            </span>
                          )}
                          {pricePrefix}
                          {formatRon(item.unitPrice)} / buc.
                        </p>
                        <p className="tabular-nums text-lg font-extrabold text-slate-900">
                          {pricePrefix}
                          {formatRon(lineTotal)}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Summary Column */}
        <aside className="space-y-4 lg:sticky lg:top-20 lg:col-span-4">
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <h2 className="text-base font-bold text-slate-900">Sumar comandă</h2>

            <dl className="space-y-2.5 border-b border-slate-100 pb-4 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-600">Produse ({formatUnitCount(itemCount)})</dt>
                <dd className="tabular-nums font-semibold text-slate-900">
                  {hasEstimatedItems ? '~' : ''}
                  {formatRon(subtotal)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-600">Livrare</dt>
                <dd className="text-xs font-medium text-slate-500">Se stabilește telefonic</dd>
              </div>
            </dl>

            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-bold text-slate-900">
                {hasEstimatedItems ? 'Total estimat' : 'Total'}
              </span>
              <span className="tabular-nums text-2xl font-extrabold text-slate-900">
                {hasEstimatedItems ? '~' : ''}
                {formatRon(subtotal)}
              </span>
            </div>

            {hasEstimatedItems && !isSlicingNow && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs leading-relaxed text-amber-800">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Coșul conține piese cu <strong>estimare orientativă</strong>. Poți calcula prețul
                  exact PrusaSlicer acum sau îl calculăm automat după trimiterea comenzii — de
                  obicei mai mic.
                </span>
              </div>
            )}

            <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
              <PhoneCall className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
              <span>
                Fără plată online în avans. Prețul final, costul livrării și detaliile de printare
                se confirmă telefonic.
              </span>
            </div>

            {/* Optional Pre-Checkout Exact Price Check (with 100s server cooldown) */}
            {hasCustomItems && (
              <div className="space-y-2">
                {isSlicingNow ? (
                  <>
                    <button
                      type="button"
                      disabled
                      className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-bold text-white opacity-80 shadow-xs"
                    >
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Se calculează prețul exact...
                    </button>
                    <p className="text-center text-[11px] leading-relaxed text-slate-500">
                      PrusaSlicer rulează acum în fundal (~10–40s). Poți aștepta rezultatul sau
                      continua direct spre comandă.
                    </p>
                  </>
                ) : hasSliceableCustomItems ? (
                  <>
                    <button
                      type="button"
                      disabled={cooldownRemainingSec > 0}
                      onClick={handleCheckExactPrice}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {cooldownRemainingSec > 0 ? (
                        <>
                          <Clock className="h-4 w-4" />
                          <span className="tabular-nums">
                            Calculează prețul exact ({cooldownRemainingSec}s)
                          </span>
                        </>
                      ) : (
                        <>
                          <Calculator className="h-4 w-4" />
                          Calculează prețul exact acum
                        </>
                      )}
                    </button>
                    <p className="text-center text-[11px] leading-relaxed text-slate-500">
                      {cooldownRemainingSec > 0
                        ? `Cooldown server activ — poți verifica din nou în ${cooldownRemainingSec} secunde.`
                        : 'Vezi prețul exact PrusaSlicer înainte de comandă (cooldown 100s între verificări).'}
                    </p>
                  </>
                ) : allCustomCompleted ? (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 text-xs leading-relaxed text-emerald-800">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <div>
                      <p className="font-semibold">
                        Preț exact PrusaSlicer calculat pentru toate piesele custom
                      </p>
                      {totalSavings > 0 && (
                        <p className="tabular-nums mt-0.5 text-[11px]">
                          Economie față de estimarea inițială:{' '}
                          <strong>{formatRon(totalSavings)}</strong>
                        </p>
                      )}
                    </div>
                  </div>
                ) : null}

                {sliceError && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                    <span>{sliceError}</span>
                  </div>
                )}
              </div>
            )}

            <Link
              to="/checkout"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent-600 px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-accent-700"
            >
              Continuă spre comandă
              <ArrowRight className="h-4 w-4" />
            </Link>

            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-1 text-xs font-semibold text-brand-600">
              <Link to="/catalog" className="transition hover:text-brand-700 hover:underline">
                Înapoi la catalog
              </Link>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <Link to="/print-custom" className="transition hover:text-brand-700 hover:underline">
                Încarcă alt fișier 3D
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
