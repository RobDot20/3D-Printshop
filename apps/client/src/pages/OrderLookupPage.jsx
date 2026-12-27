import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  AlertTriangle,
  Box,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  History,
  Info,
  Loader2,
  MapPin,
  PackageSearch,
  RefreshCw,
  Ruler,
  Scale,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import CatalogThumbnail from '../components/CatalogThumbnail.jsx';
import ModelViewer3D from '../components/ModelViewer3D.jsx';
import { apiPost } from '../lib/api.js';
import { copyTextToClipboard } from '../lib/clipboard.js';
import {
  DELIVERY_METHOD_LABELS,
  formatDimensions,
  formatDuration,
  formatOrderDate,
  formatRon,
  formatWeight,
  getOrderStatusMeta,
  getQuoteStatusMeta,
} from '../lib/format.js';
import {
  findRecentOrder,
  readRecentOrders,
  removeRecentOrder,
  saveRecentOrder,
} from '../lib/recentOrders.js';

const POLL_INTERVAL_MS = 5000;
const MAX_POLL_ATTEMPTS = 8;

const BASE_TIMELINE_STEPS = [
  { status: 'NEW_REQUEST', label: 'Cerere nouă' },
  { status: 'CONFIRMED', label: 'Confirmată telefonic' },
  { status: 'PRINTING', label: 'În printare' },
  { status: 'POST_PROCESSING', label: 'Finisare' },
];

function buildTimeline(order) {
  const finalStep =
    order.status === 'SHIPPED' ||
    (order.deliveryMethod === 'COURIER' && order.status !== 'READY_FOR_PICKUP')
      ? { status: 'SHIPPED', label: 'Expediată' }
      : { status: 'READY_FOR_PICKUP', label: 'Gata de ridicare' };

  const steps = [...BASE_TIMELINE_STEPS, finalStep];
  const currentIndex = steps.findIndex((step) => step.status === order.status);
  return { steps, currentIndex: currentIndex >= 0 ? currentIndex : 0 };
}

function isOrderActivelySlicing(order) {
  if (!order || !Array.isArray(order.items)) {
    return false;
  }
  return order.items.some(
    (item) =>
      item.type === 'custom' &&
      (item.customQuote?.status === 'QUEUED' || item.customQuote?.status === 'SLICING'),
  );
}

function hasPendingEstimateOrSlice(order) {
  if (!order || !Array.isArray(order.items)) {
    return false;
  }
  return order.items.some(
    (item) =>
      item.type === 'custom' &&
      ['ESTIMATED', 'QUEUED', 'SLICING'].includes(item.customQuote?.status),
  );
}

function CustomQuoteStatusNote({ customQuote }) {
  const status = customQuote?.status || 'ESTIMATED';
  const hasGcode = Boolean(customQuote?.hasGcode);

  if (status === 'COMPLETED') {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs leading-relaxed text-emerald-800">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
        <span>
          {hasGcode
            ? 'Preț exact calculat în PrusaSlicer (fișierul G-code este pregătit pentru printare și confirmare telefonică).'
            : 'Preț finalizat în PrusaSlicer, pregătit pentru confirmarea telefonică.'}
        </span>
      </div>
    );
  }

  if (status === 'SLICING') {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-xs leading-relaxed text-brand-700">
        <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" />
        <span>
          Se feliază acum în PrusaSlicer. Prețul afișat este estimarea inițială și se va actualiza
          automat în câteva momente.
        </span>
      </div>
    );
  }

  if (status === 'QUEUED') {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700">
        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
        <span>
          Piesa este în coada de feliere PrusaSlicer. Prețul afișat este estimarea conservatoare și
          scade de obicei după felierea exactă.
        </span>
      </div>
    );
  }

  if (status === 'FAILED') {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-relaxed text-rose-800">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
        <span>
          Felierea automată nu a putut fi finalizată. Atelierul va verifica manual fișierul 3D și
          îți va confirma prețul exact la telefon.
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs leading-relaxed text-amber-800">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>
        Preț estimat din geometrie, în așteptarea felierii exacte în PrusaSlicer înainte de
        confirmarea telefonică.
      </span>
    </div>
  );
}

export default function OrderLookupPage() {
  const { orderCode: routeOrderCode } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [recentOrders, setRecentOrders] = useState(() => readRecentOrders());
  const [orderCodeInput, setOrderCodeInput] = useState(() =>
    routeOrderCode ? routeOrderCode.trim().toUpperCase() : '',
  );
  const [contactInput, setContactInput] = useState(() => {
    const stateContact =
      typeof location.state?.contact === 'string' ? location.state.contact.trim() : '';
    if (stateContact) return stateContact;
    if (routeOrderCode) {
      return findRecentOrder(routeOrderCode)?.contact || '';
    }
    return '';
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState(null);
  const [activeLookup, setActiveLookup] = useState(null); // { orderCode, contact }
  const [expandedPreviewItemId, setExpandedPreviewItemId] = useState(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Sync lookup form inputs during render when routeOrderCode changes
  const [prevRouteOrderCode, setPrevRouteOrderCode] = useState(routeOrderCode);
  if (routeOrderCode !== prevRouteOrderCode) {
    setPrevRouteOrderCode(routeOrderCode);
    if (routeOrderCode) {
      const paramCode = routeOrderCode.trim().toUpperCase();
      const stateContact =
        typeof location.state?.contact === 'string' ? location.state.contact.trim() : '';
      const resolvedContact = stateContact || findRecentOrder(paramCode)?.contact || '';
      setOrderCodeInput(paramCode);
      if (resolvedContact) {
        setContactInput(resolvedContact);
      }
    }
  }

  // Capped lightweight polling state (only while any custom item is QUEUED or SLICING)
  const [pollAttempts, setPollAttempts] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pollError, setPollError] = useState('');
  const [priceRefinedNotice, setPriceRefinedNotice] = useState(null);

  const lastLoadedRef = useRef({ orderCode: '', contact: '' });
  const orderRef = useRef(order);
  useEffect(() => {
    orderRef.current = order;
  }, [order]);

  const lookupAbortRef = useRef(null);

  const performLookup = useCallback(
    async (rawCode, rawContact, { updateRoute = true, signal } = {}) => {
      const code = String(rawCode || '').trim().toUpperCase();
      const contact = String(rawContact || '').trim();

      if (!code || !contact) {
        setError('Introdu atât codul comenzii (ORD-XXXXXX), cât și numărul de telefon sau emailul.');
        return;
      }

      if (lookupAbortRef.current) {
        lookupAbortRef.current.abort();
      }
      const ownController = signal ? null : new AbortController();
      if (ownController) {
        lookupAbortRef.current = ownController;
      }
      const effectiveSignal = signal || ownController?.signal;

      setLoading(true);
      setError('');
      setPollError('');
      setPollAttempts(0);
      setPriceRefinedNotice(null);
      setExpandedPreviewItemId(null);

      try {
        const data = await apiPost(
          '/api/orders/lookup',
          { orderCode: code, contact },
          { signal: effectiveSignal },
        );

        if (effectiveSignal?.aborted) {
          return;
        }

        lastLoadedRef.current = { orderCode: data.orderCode, contact };
        setOrder(data);
        setActiveLookup({ orderCode: data.orderCode, contact });
        setOrderCodeInput(data.orderCode);
        setContactInput(contact);

        const nextRecent = saveRecentOrder({
          orderCode: data.orderCode,
          contact,
          createdAt: data.createdAt,
          totalPrice: data.totalPrice,
        });
        setRecentOrders(nextRecent);

        if (updateRoute && (routeOrderCode || '').trim().toUpperCase() !== data.orderCode) {
          navigate(`/comanda/${encodeURIComponent(data.orderCode)}`, {
            replace: true,
            state: { contact },
          });
        }
      } catch (err) {
        if (effectiveSignal?.aborted || err?.name === 'AbortError') {
          return;
        }
        setError(err?.message || 'Nu am găsit nicio comandă cu aceste date.');
        if (orderRef.current && orderRef.current.orderCode !== code) {
          setOrder(null);
          setActiveLookup(null);
          lastLoadedRef.current = { orderCode: '', contact: '' };
        }
      } finally {
        if (!effectiveSignal?.aborted) {
          setLoading(false);
        }
      }
    },
    [navigate, routeOrderCode],
  );

  // Auto-lookup when opening /comanda/:orderCode directly with route state or saved recent order
  useEffect(() => {
    if (!routeOrderCode) {
      return undefined;
    }

    const paramCode = routeOrderCode.trim().toUpperCase();
    if (!paramCode) {
      return undefined;
    }

    if (lastLoadedRef.current.orderCode === paramCode && orderRef.current) {
      return undefined;
    }

    const stateContact =
      typeof location.state?.contact === 'string' ? location.state.contact.trim() : '';
    const resolvedContact = stateContact || findRecentOrder(paramCode)?.contact || '';

    if (!resolvedContact) {
      return undefined;
    }

    const controller = new AbortController();
    Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        performLookup(paramCode, resolvedContact, {
          updateRoute: false,
          signal: controller.signal,
        });
      }
    });
    return () => controller.abort();
  }, [routeOrderCode, location.state, performLookup]);

  // Abort any pending manual lookup on unmount
  useEffect(() => {
    return () => {
      if (lookupAbortRef.current) {
        lookupAbortRef.current.abort();
      }
    };
  }, []);

  const refreshOrder = useCallback(
    async ({ resetCap = false, signal } = {}) => {
      if (!activeLookup) {
        return;
      }

      if (resetCap) {
        setPollAttempts(0);
        setPollError('');
      }

      setIsRefreshing(true);
      try {
        const previousTotal = Number(orderRef.current?.totalPrice);
        const data = await apiPost(
          '/api/orders/lookup',
          { orderCode: activeLookup.orderCode, contact: activeLookup.contact },
          { signal },
        );

        if (signal?.aborted) {
          return;
        }

        const nextTotal = Number(data.totalPrice);
        if (
          Number.isFinite(previousTotal) &&
          Number.isFinite(nextTotal) &&
          Math.abs(nextTotal - previousTotal) >= 0.01
        ) {
          setPriceRefinedNotice({ previousTotal, newTotal: nextTotal });
        }

        setOrder(data);
        setPollError('');
        setRecentOrders(
          saveRecentOrder({
            orderCode: data.orderCode,
            contact: activeLookup.contact,
            createdAt: data.createdAt,
            totalPrice: data.totalPrice,
          }),
        );
        if (!resetCap) {
          setPollAttempts((prev) => prev + 1);
        }
      } catch (err) {
        if (signal?.aborted || err?.name === 'AbortError') {
          return;
        }
        setPollError(
          err?.message || 'Actualizarea automată a fost oprită temporar. Poți încerca manual.',
        );
      } finally {
        if (!signal?.aborted) {
          setIsRefreshing(false);
        }
      }
    },
    [activeLookup],
  );

  const hasActiveSlicing = isOrderActivelySlicing(order);
  const hasPendingPrice = hasPendingEstimateOrSlice(order);

  // Lightweight capped polling (~5s) only while any custom item is QUEUED or SLICING
  useEffect(() => {
    if (!hasActiveSlicing || !activeLookup || pollAttempts >= MAX_POLL_ATTEMPTS || pollError || isRefreshing) {
      return undefined;
    }

    let timerId = null;
    let cancelled = false;
    const controller = new AbortController();

    const schedulePoll = () => {
      if (cancelled || timerId !== null) {
        return;
      }
      if (document.visibilityState === 'hidden') {
        return;
      }
      timerId = window.setTimeout(() => {
        timerId = null;
        if (!cancelled && document.visibilityState !== 'hidden') {
          refreshOrder({ signal: controller.signal });
        }
      }, POLL_INTERVAL_MS);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        schedulePoll();
      } else if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    schedulePoll();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      controller.abort();
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [hasActiveSlicing, activeLookup, pollAttempts, pollError, isRefreshing, refreshOrder]);

  const handleFormSubmit = (event) => {
    event.preventDefault();
    performLookup(orderCodeInput, contactInput, { updateRoute: true });
  };

  const handleSelectRecent = (entry) => {
    setOrderCodeInput(entry.orderCode);
    setContactInput(entry.contact);
    performLookup(entry.orderCode, entry.contact, { updateRoute: true });
  };

  const handleRemoveRecent = (event, code) => {
    event.stopPropagation();
    event.preventDefault();
    setRecentOrders(removeRecentOrder(code));
  };

  const handleCopyCode = async () => {
    if (!order?.orderCode) return;
    const ok = await copyTextToClipboard(order.orderCode);
    if (ok) {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2500);
    }
  };

  const statusMeta = order ? getOrderStatusMeta(order.status) : null;
  const timeline = order && order.status !== 'CANCELLED' ? buildTimeline(order) : null;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      {/* Header */}
      <div className="mb-6 space-y-2 sm:mb-8">
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
          <PackageSearch className="h-3.5 w-3.5" />
          Urmărire comandă
        </span>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Verifică comanda
        </h1>
        <p className="max-w-2xl text-sm text-slate-600">
          Introdu codul comenzii (<span className="font-semibold">ORD-XXXXXX</span>) și numărul de
          telefon sau adresa de email folosite la plasare.
        </p>
      </div>

      {/* Lookup Form Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <form onSubmit={handleFormSubmit} className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-4">
            <label
              htmlFor="lookup-order-code"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              Cod comandă
            </label>
            <input
              id="lookup-order-code"
              type="text"
              value={orderCodeInput}
              onChange={(e) => setOrderCodeInput(e.target.value.toUpperCase())}
              placeholder="ORD-XXXXXX"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold uppercase tracking-wide text-slate-900 placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 transition focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
          </div>

          <div className="md:col-span-5">
            <label
              htmlFor="lookup-contact"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              Telefon sau Email
            </label>
            <input
              id="lookup-contact"
              type="text"
              value={contactInput}
              onChange={(e) => setContactInput(e.target.value)}
              placeholder="07xx xxx xxx sau email@exemplu.ro"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
          </div>

          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Se caută...
                </>
              ) : (
                <>
                  <PackageSearch className="h-4 w-4" />
                  Verifică comanda
                </>
              )}
            </button>
          </div>
        </form>

        {/* Recent Order Pills */}
        {recentOrders.length > 0 && (
          <div className="mt-5 border-t border-slate-100 pt-4">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-500">
              <History className="h-3.5 w-3.5" />
              Comenzi recente pe acest dispozitiv
            </div>
            <div className="flex flex-wrap gap-2">
              {recentOrders.map((entry) => {
                const isActive = order?.orderCode === entry.orderCode;
                return (
                  <div
                    key={entry.orderCode}
                    className={`inline-flex items-center overflow-hidden rounded-full border text-xs transition ${
                      isActive
                        ? 'border-brand-300 bg-brand-50 text-brand-700'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-300 hover:bg-brand-50/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectRecent(entry)}
                      className="inline-flex items-center gap-2 py-1.5 pr-1.5 pl-3 font-semibold"
                    >
                      <span className="tabular-nums">{entry.orderCode}</span>
                      {entry.totalPrice !== null && (
                        <span className="tabular-nums font-normal text-slate-500">
                          {formatRon(entry.totalPrice)}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleRemoveRecent(e, entry.orderCode)}
                      aria-label={`Elimină ${entry.orderCode} din comenzile recente`}
                      title="Elimină din lista recentă"
                      className="mr-1 flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-200/80 hover:text-slate-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Error Alert */}
        {error && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Order Details */}
      {order && (
        <div className="mt-6 space-y-6">
          {/* Price Refined Banner */}
          {priceRefinedNotice && (
            <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 text-sm text-emerald-800">
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <p className="leading-relaxed">
                <strong>Prețul exact a fost actualizat!</strong> Felierea PrusaSlicer s-a încheiat:
                totalul comenzii a fost actualizat de la{' '}
                <span className="tabular-nums line-through opacity-75">
                  {formatRon(priceRefinedNotice.previousTotal)}
                </span>{' '}
                la{' '}
                <strong className="tabular-nums">
                  {formatRon(priceRefinedNotice.newTotal)}
                </strong>
                .
              </p>
            </div>
          )}

          {/* Metadata & Status Header Card */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="tabular-nums text-2xl font-extrabold tracking-wide text-slate-900">
                    {order.orderCode}
                  </h2>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-600 transition hover:border-brand-300 hover:text-brand-700"
                    title="Copiază codul comenzii"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        Copiat!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copiază
                      </>
                    )}
                  </button>
                  {statusMeta && (
                    <span
                      className={`rounded-full border px-3 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}
                    >
                      {statusMeta.label}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  Plasată la {formatOrderDate(order.createdAt)} · Client:{' '}
                  <strong className="font-semibold text-slate-700">{order.customerName}</strong>
                </p>
              </div>

              <div className="text-left sm:text-right">
                <span className="block text-xs font-medium text-slate-500">
                  {hasPendingPrice ? 'Total estimat' : 'Total comandă'}
                </span>
                <p className="tabular-nums text-2xl font-extrabold text-slate-900">
                  {hasPendingPrice ? '~' : ''}
                  {formatRon(order.totalPrice)}
                </p>
                <span className="block text-[11px] text-slate-500">
                  {hasPendingPrice
                    ? 'Se rafinează automat după felierea PrusaSlicer'
                    : 'Confirmare și detalii finale la telefon'}
                </span>
              </div>
            </div>

            {/* Order Status Timeline or Cancelled Alert */}
            {order.status === 'CANCELLED' ? (
              <div className="mt-5 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                <div>
                  <p className="font-bold">Comandă anulată</p>
                  <p className="mt-0.5 text-xs leading-relaxed">
                    Această cerere de comandă a fost anulată. Dacă dorești să reiei comanda sau ai
                    întrebări, ne poți contacta telefonic.
                  </p>
                </div>
              </div>
            ) : (
              timeline && (
                <div className="mt-5" aria-label="Evoluția comenzii">
                  <ol className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-0">
                    {timeline.steps.map((step, index) => {
                      const isCompleted = index < timeline.currentIndex;
                      const isCurrent = index === timeline.currentIndex;
                      const isLast = index === timeline.steps.length - 1;

                      return (
                        <li
                          key={step.status}
                          className="relative flex flex-1 items-center gap-3 md:flex-col md:items-center md:gap-2 md:text-center"
                        >
                          {/* Horizontal connector on md+ */}
                          {!isLast && (
                            <span
                              aria-hidden="true"
                              className={`hidden md:block md:absolute md:top-4 md:left-[calc(50%+18px)] md:right-[calc(-50%+18px)] md:h-0.5 ${
                                isCompleted ? 'bg-brand-600' : 'bg-slate-200'
                              }`}
                            />
                          )}
                          {/* Vertical connector on mobile */}
                          {!isLast && (
                            <span
                              aria-hidden="true"
                              className={`absolute top-8 bottom-[-12px] left-4 w-0.5 md:hidden ${
                                isCompleted ? 'bg-brand-600' : 'bg-slate-200'
                              }`}
                            />
                          )}

                          <span
                            className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold transition ${
                              isCompleted
                                ? 'border-brand-600 bg-brand-600 text-white'
                                : isCurrent
                                  ? 'border-brand-600 bg-brand-50 text-brand-700 ring-4 ring-brand-500/15'
                                  : 'border-slate-300 bg-white text-slate-400'
                            }`}
                          >
                            {isCompleted ? <Check className="h-4 w-4" /> : index + 1}
                          </span>

                          <span
                            className={`text-xs font-semibold md:max-w-[120px] ${
                              isCurrent
                                ? 'text-brand-700'
                                : isCompleted
                                  ? 'text-slate-800'
                                  : 'text-slate-400'
                            }`}
                          >
                            {step.label}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )
            )}

            {/* Delivery & Notes Metadata */}
            <div className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
              <div className="flex items-start gap-2.5 text-sm">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                <div>
                  <span className="block text-xs font-semibold text-slate-500">
                    Metodă de livrare
                  </span>
                  <p className="font-semibold text-slate-900">
                    {DELIVERY_METHOD_LABELS[order.deliveryMethod] || order.deliveryMethod}
                  </p>
                  {order.deliveryMethod === 'COURIER' && (
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                      {[order.shippingAddress, order.city, order.county, order.postalCode]
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                  )}
                </div>
              </div>

              {order.notes && (
                <div className="flex items-start gap-2.5 text-sm">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                  <div>
                    <span className="block text-xs font-semibold text-slate-500">Observații</span>
                    <p className="text-xs leading-relaxed text-slate-700">{order.notes}</p>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Active Slicing Polling Status Bar */}
          {hasActiveSlicing && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs text-brand-700">
              <div className="flex items-center gap-2.5">
                {pollError || pollAttempts >= MAX_POLL_ATTEMPTS ? (
                  <Clock className="h-4 w-4 shrink-0" />
                ) : (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                )}
                <span>
                  {pollError
                    ? pollError
                    : pollAttempts >= MAX_POLL_ATTEMPTS
                      ? 'Actualizarea automată s-a oprit după câteva verificări. Apasă pentru a verifica din nou statusul.'
                      : `Se verifică automat felierea PrusaSlicer la fiecare ~5 secunde (${pollAttempts}/${MAX_POLL_ATTEMPTS})...`}
                </span>
              </div>

              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => refreshOrder({ resetCap: true })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-white px-3 py-1.5 text-xs font-bold text-brand-700 transition hover:bg-brand-50/50 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                {pollAttempts >= MAX_POLL_ATTEMPTS || pollError
                  ? 'Verifică din nou'
                  : 'Actualizează acum'}
              </button>
            </div>
          )}

          {/* Ordered Items List */}
          <section className="space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Produse comandate ({Array.isArray(order.items) ? order.items.length : 0})
            </h3>

            {(Array.isArray(order.items) ? order.items : []).map((item) => {
              const isCustom = item.type === 'custom';
              const q = isCustom ? item.customQuote : null;
              const qStatus = q?.status || 'ESTIMATED';
              const qMeta = isCustom ? getQuoteStatusMeta(qStatus) : null;
              const isItemEstimated =
                isCustom && ['ESTIMATED', 'QUEUED', 'SLICING'].includes(qStatus);
              const pricePrefix = isItemEstimated ? '~' : '';
              const isPreviewOpen = expandedPreviewItemId === item.id;
              const fileExt = String(item.fileFormat || 'stl').toUpperCase();
              const title = isCustom
                ? q?.originalFileName || 'Model personalizat'
                : item.catalogModel?.title || 'Model din catalog';
              const layerHeightNum = Number(q?.layerHeightMm);
              const layerHeightLabel = Number.isFinite(layerHeightNum)
                ? layerHeightNum.toFixed(2)
                : '0.20';

              return (
                <article
                  key={item.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
                >
                  <div className="p-4 sm:p-5">
                    <div className="flex flex-col gap-4 sm:flex-row">
                      {/* Static Thumbnail or File Badge */}
                      {isCustom ? (
                        <div className="relative flex h-20 w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 sm:h-24 sm:w-24">
                          <span
                            className="absolute top-2 right-2 h-3 w-3 rounded-full border border-slate-300"
                            style={{ backgroundColor: item.filament?.colorHex || '#1d4ed8' }}
                            aria-hidden="true"
                          />
                          <Box className="h-7 w-7 text-brand-600" />
                          <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                            .{fileExt}
                          </span>
                        </div>
                      ) : (
                        <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 sm:h-24 sm:w-24">
                          <CatalogThumbnail
                            src={item.catalogModel?.thumbnailUrl}
                            alt={title}
                            className="h-full w-full object-cover"
                          />
                        </div>
                      )}

                      {/* Details */}
                      <div className="min-w-0 flex-1 space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              {isCustom ? (
                                <>
                                  <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-[11px] font-semibold text-brand-700">
                                    Printare custom
                                  </span>
                                  {qMeta && (
                                    <span
                                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${qMeta.badgeClass}`}
                                    >
                                      {qMeta.label}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                                  Catalog · Printat la comandă
                                </span>
                              )}
                            </div>

                            {!isCustom && item.catalogModel?.slug ? (
                              <h4 className="text-base font-bold text-slate-900">
                                <Link
                                  to={`/catalog/${encodeURIComponent(item.catalogModel.slug)}`}
                                  className="transition hover:text-brand-700"
                                >
                                  {title}
                                </Link>
                              </h4>
                            ) : (
                              <h4
                                className="truncate text-base font-bold text-slate-900"
                                title={title}
                              >
                                {title}
                              </h4>
                            )}

                            {item.filament && (
                              <div className="flex items-center gap-2 text-xs text-slate-600">
                                <span
                                  className="h-3 w-3 shrink-0 rounded-full border border-slate-300"
                                  style={{ backgroundColor: item.filament.colorHex || '#1d4ed8' }}
                                  aria-hidden="true"
                                />
                                <span>
                                  {item.filament.materialType} · {item.filament.name}
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="text-left sm:text-right">
                            <p className="tabular-nums text-xs text-slate-500">
                              {item.quantity} × {pricePrefix}
                              {formatRon(item.unitPrice)}
                            </p>
                            <p className="tabular-nums text-lg font-extrabold text-slate-900">
                              {pricePrefix}
                              {formatRon(item.lineTotal)}
                            </p>
                          </div>
                        </div>

                        {/* Custom quote settings & metrics */}
                        {isCustom && q && (
                          <>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="tabular-nums rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                Strat {layerHeightLabel} mm
                              </span>
                              <span className="tabular-nums rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                Infill {q.infillPercentage ?? 15}%
                              </span>
                              <span className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                {q.supportsEnabled ? 'Cu suporturi' : 'Fără suporturi'}
                              </span>
                              <span className="tabular-nums rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                Scalare {q.scalePercentage ?? 100}%
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                              {q.estimatedWeightG !== null && q.estimatedWeightG !== undefined && (
                                <span className="tabular-nums inline-flex items-center gap-1">
                                  <Scale className="h-3.5 w-3.5" />
                                  {qStatus === 'COMPLETED' ? '' : '~'}
                                  {formatWeight(q.estimatedWeightG)}
                                </span>
                              )}
                              {q.estimatedTimeSec !== null && q.estimatedTimeSec !== undefined && (
                                <span className="tabular-nums inline-flex items-center gap-1">
                                  <Clock className="h-3.5 w-3.5" />
                                  {qStatus === 'COMPLETED' ? '' : '~'}
                                  {formatDuration(q.estimatedTimeSec)}
                                </span>
                              )}
                              {q.dimensionsMm && (
                                <span className="tabular-nums inline-flex items-center gap-1">
                                  <Ruler className="h-3.5 w-3.5" />
                                  {formatDimensions(q.dimensionsMm)}
                                </span>
                              )}
                            </div>

                            <CustomQuoteStatusNote customQuote={q} />
                          </>
                        )}

                        {!isCustom && item.catalogModel?.dimensionsMm && (
                          <p className="tabular-nums inline-flex items-center gap-1 text-xs text-slate-500">
                            <Ruler className="h-3.5 w-3.5" />
                            {formatDimensions(item.catalogModel.dimensionsMm)}
                          </p>
                        )}

                        {/* 3D Preview Toggle */}
                        {item.modelPreviewUrl && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPreviewItemId((prev) =>
                                  prev === item.id ? null : item.id,
                                )
                              }
                              aria-expanded={isPreviewOpen}
                              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                                isPreviewOpen
                                  ? 'border-brand-300 bg-brand-50 text-brand-700'
                                  : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700'
                              }`}
                            >
                              {isPreviewOpen ? (
                                <>
                                  <EyeOff className="h-3.5 w-3.5" />
                                  Ascunde modelul 3D
                                </>
                              ) : (
                                <>
                                  <Eye className="h-3.5 w-3.5" />
                                  Vezi modelul 3D
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Expandable ModelViewer3D (frameloop="demand", max 1 canvas at a time) */}
                  {isPreviewOpen && item.modelPreviewUrl && (
                    <div className="border-t border-slate-100 bg-slate-50 p-4 sm:p-5">
                      <ModelViewer3D
                        source={item.modelPreviewUrl}
                        fileFormat={item.fileFormat || 'stl'}
                        colorHex={item.filament?.colorHex || '#1d4ed8'}
                        scalePercentage={isCustom ? (q?.scalePercentage ?? 100) : 100}
                        className="h-[320px] sm:h-[380px]"
                        emptyMessage="Modelul 3D nu este disponibil pentru previzualizare."
                      />
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        </div>
      )}
    </div>
  );
}
