import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  Info,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Ruler,
  Scale,
  Search,
  X,
} from 'lucide-react';
import { ORDER_STATUSES } from '@printshop/shared';
import CatalogThumbnail from '../CatalogThumbnail.jsx';
import ModelViewer3D from '../ModelViewer3D.jsx';
import { apiGet, apiPatch, apiPost } from '../../lib/api.js';
import {
  DELIVERY_METHOD_LABELS,
  formatDimensions,
  formatDuration,
  formatOrderDate,
  formatRon,
  formatWeight,
  getOrderStatusMeta,
  getQuoteStatusMeta,
} from '../../lib/format.js';

const STATUS_FILTER_PILLS = [
  { key: 'ALL', label: 'Toate', matches: () => true },
  { key: 'NEW_REQUEST', label: 'Cerere nouă', matches: (s) => s === 'NEW_REQUEST' },
  { key: 'CONFIRMED', label: 'Confirmată', matches: (s) => s === 'CONFIRMED' },
  { key: 'PRINTING', label: 'În printare', matches: (s) => s === 'PRINTING' },
  { key: 'POST_PROCESSING', label: 'Finisare', matches: (s) => s === 'POST_PROCESSING' },
  {
    key: 'READY_OR_SHIPPED',
    label: 'Gata / Expediată',
    matches: (s) => s === 'READY_FOR_PICKUP' || s === 'SHIPPED',
  },
  { key: 'CANCELLED', label: 'Anulată', matches: (s) => s === 'CANCELLED' },
];

const POLL_INTERVAL_MS = 4000;
const MAX_POLL_ATTEMPTS = 20;

function normalizeTelHref(phone) {
  const cleaned = String(phone || '').replace(/[^\d+]/g, '');
  return cleaned || String(phone || '').trim();
}

function computeLineTotal(unitPrice, quantity) {
  const unitBani = Math.round((Number(unitPrice) || 0) * 100);
  const qty = Math.max(1, Math.floor(Number(quantity) || 1));
  return (unitBani * qty) / 100;
}

function getOrderTotalUnits(items) {
  if (!Array.isArray(items)) return 0;
  return items.reduce((sum, item) => sum + Math.max(1, Number(item?.quantity) || 1), 0);
}

function orderHasActiveSlicing(order) {
  if (!order || !Array.isArray(order.items)) return false;
  return order.items.some(
    (item) =>
      item.customQuote &&
      (item.customQuote.status === 'QUEUED' || item.customQuote.status === 'SLICING'),
  );
}

export default function AdminOrdersTab({ onSessionExpired }) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [expandedOrderId, setExpandedOrderId] = useState(null);
  const [expandedPreviewItemId, setExpandedPreviewItemId] = useState(null);

  const [updatingStatusIds, setUpdatingStatusIds] = useState({});
  const [statusFeedback, setStatusFeedback] = useState({});
  const [slicingQuoteIds, setSlicingQuoteIds] = useState({});
  const [quoteFeedback, setQuoteFeedback] = useState({});

  const [pollAttempts, setPollAttempts] = useState(0);
  const isFetchingSingleRef = useRef(false);

  const [reloadToken, setReloadToken] = useState(0);

  // Debounce search input
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedSearch) return undefined;
    const timerId = window.setTimeout(() => {
      setLoading(true);
      setError('');
      setDebouncedSearch(trimmed);
    }, 250);
    return () => window.clearTimeout(timerId);
  }, [searchInput, debouncedSearch]);

  useEffect(() => {
    const controller = new AbortController();

    apiGet('/api/admin/orders', {
      params: debouncedSearch ? { search: debouncedSearch } : undefined,
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setOrders(Array.isArray(data?.items) ? data.items : []);
        setError('');
        setLoading(false);
        setRefreshing(false);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        if (err?.status === 401) {
          onSessionExpired?.();
          return;
        }
        setError(err?.message || 'Nu s-au putut încărca comenzile.');
        setLoading(false);
        setRefreshing(false);
      });

    return () => controller.abort();
  }, [debouncedSearch, reloadToken, onSessionExpired]);

  const handleRefreshOrders = ({ silent = false } = {}) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError('');
    setReloadToken((prev) => prev + 1);
  };

  const statusCounts = useMemo(() => {
    const counts = {};
    for (const pill of STATUS_FILTER_PILLS) {
      counts[pill.key] = 0;
    }
    for (const order of orders) {
      for (const pill of STATUS_FILTER_PILLS) {
        if (pill.matches(order.status)) {
          counts[pill.key] += 1;
        }
      }
    }
    return counts;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const activePill =
      STATUS_FILTER_PILLS.find((pill) => pill.key === statusFilter) || STATUS_FILTER_PILLS[0];
    return orders.filter((order) => activePill.matches(order.status));
  }, [orders, statusFilter]);

  const expandedOrder = useMemo(
    () => orders.find((order) => order.id === expandedOrderId) || null,
    [orders, expandedOrderId],
  );

  const expandedIsActivelySlicing = orderHasActiveSlicing(expandedOrder);

  const refreshSingleOrder = useCallback(
    async (orderId, signal) => {
      if (!orderId || isFetchingSingleRef.current) return;
      isFetchingSingleRef.current = true;
      try {
        const updatedOrder = await apiGet(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
          signal,
        });
        if (signal?.aborted) return;
        setOrders((prev) => prev.map((o) => (o.id === orderId ? updatedOrder : o)));
      } catch (err) {
        if (signal?.aborted || err?.name === 'AbortError') return;
        if (err?.status === 401) {
          onSessionExpired?.();
        }
      } finally {
        isFetchingSingleRef.current = false;
      }
    },
    [onSessionExpired],
  );

  // Poll expanded order while any of its custom quotes is QUEUED or SLICING
  useEffect(() => {
    if (!expandedOrderId || !expandedIsActivelySlicing || pollAttempts >= MAX_POLL_ATTEMPTS) {
      return undefined;
    }

    let timerId = null;
    let cancelled = false;
    const controller = new AbortController();

    const schedulePoll = () => {
      if (cancelled || timerId !== null || document.visibilityState === 'hidden') {
        return;
      }
      timerId = window.setTimeout(async () => {
        timerId = null;
        if (cancelled || document.visibilityState === 'hidden') return;
        await refreshSingleOrder(expandedOrderId, controller.signal);
        if (!cancelled) {
          setPollAttempts((prev) => prev + 1);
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
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [expandedOrderId, expandedIsActivelySlicing, pollAttempts, refreshSingleOrder]);

  const handleToggleExpand = (orderId) => {
    setExpandedOrderId((prev) => {
      const next = prev === orderId ? null : orderId;
      if (next !== prev) {
        setExpandedPreviewItemId(null);
        setPollAttempts(0);
      }
      return next;
    });
  };

  const handleStatusChange = async (orderId, nextStatus) => {
    setUpdatingStatusIds((prev) => ({ ...prev, [orderId]: true }));
    setStatusFeedback((prev) => ({ ...prev, [orderId]: null }));

    try {
      const updated = await apiPatch(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
        status: nextStatus,
      });
      setOrders((prev) => prev.map((order) => (order.id === orderId ? updated : order)));
      setStatusFeedback((prev) => ({
        ...prev,
        [orderId]: { type: 'success', text: 'Status actualizat.' },
      }));
      window.setTimeout(() => {
        setStatusFeedback((prev) =>
          prev[orderId]?.type === 'success' ? { ...prev, [orderId]: null } : prev,
        );
      }, 2500);
    } catch (err) {
      if (err?.status === 401) {
        onSessionExpired?.();
        return;
      }
      setStatusFeedback((prev) => ({
        ...prev,
        [orderId]: {
          type: 'error',
          text: err?.message || 'Nu s-a putut actualiza statusul comenzii.',
        },
      }));
    } finally {
      setUpdatingStatusIds((prev) => ({ ...prev, [orderId]: false }));
    }
  };

  const handleTriggerSlice = async (orderId, quoteId) => {
    setSlicingQuoteIds((prev) => ({ ...prev, [quoteId]: true }));
    setQuoteFeedback((prev) => ({ ...prev, [quoteId]: null }));

    try {
      const data = await apiPost(`/api/admin/quotes/${encodeURIComponent(quoteId)}/slice`);
      const updatedQuote = data?.quote;

      if (updatedQuote) {
        setOrders((prev) =>
          prev.map((order) => {
            if (order.id !== orderId) return order;
            return {
              ...order,
              items: (order.items || []).map((item) =>
                item.customQuote?.id === quoteId
                  ? {
                      ...item,
                      customQuote: {
                        ...item.customQuote,
                        ...updatedQuote,
                      },
                    }
                  : item,
              ),
            };
          }),
        );
      }

      setPollAttempts(0);
      setQuoteFeedback((prev) => ({
        ...prev,
        [quoteId]: {
          type: 'success',
          text: data?.message || 'Jobul PrusaSlicer a fost pus în coadă.',
        },
      }));
    } catch (err) {
      if (err?.status === 401) {
        onSessionExpired?.();
        return;
      }
      setQuoteFeedback((prev) => ({
        ...prev,
        [quoteId]: {
          type: 'error',
          text: err?.message || 'Nu s-a putut porni felierea PrusaSlicer.',
        },
      }));
    } finally {
      setSlicingQuoteIds((prev) => ({ ...prev, [quoteId]: false }));
    }
  };

  return (
    <section className="space-y-4">
      {/* Filters & Search Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Caută după cod (ORD-...), nume sau telefon..."
              aria-label="Caută comenzi"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pr-9 pl-10 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Șterge căutarea"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <span className="tabular-nums text-xs font-medium text-slate-500 sm:text-sm">
              {loading
                ? 'Se încarcă...'
                : filteredOrders.length === 1
                  ? '1 comandă'
                  : `${filteredOrders.length} comenzi`}
            </span>
            <button
              type="button"
              onClick={() => handleRefreshOrders({ silent: true })}
              disabled={refreshing || loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Reîmprospătează
            </button>
          </div>
        </div>

        {/* Status Filter Pills */}
        <div
          className="mt-3.5 flex flex-wrap gap-2 border-t border-slate-100 pt-3.5"
          aria-label="Filtrare după status comandă"
        >
          {STATUS_FILTER_PILLS.map((pill) => {
            const isActive = statusFilter === pill.key;
            const count = statusCounts[pill.key] ?? 0;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => setStatusFilter(pill.key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700'
                }`}
              >
                <span>{pill.label}</span>
                <span
                  className={`tabular-nums rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-600'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => handleRefreshOrders()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reîncearcă
          </button>
        </div>
      )}

      {/* Orders Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2.5 py-16 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-brand-600" />
            <p className="text-sm font-medium text-slate-600">Se încarcă lista de comenzi...</p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <ClipboardList className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-bold text-slate-900">
              Nu există comenzi care să corespundă filtrelor
            </h2>
            <p className="mt-1 max-w-md text-sm text-slate-600">
              {debouncedSearch || statusFilter !== 'ALL'
                ? 'Încearcă să modifici termenul căutat sau să selectezi statusul „Toate”.'
                : 'Comenzile noi plasate de clienți vor apărea aici imediat.'}
            </p>
            {(debouncedSearch || statusFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                  setStatusFilter('ALL');
                }}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Resetează filtrele
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    Cod comandă
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Client
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Telefon
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Livrare
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Produse
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Total
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Data
                  </th>
                  <th scope="col" className="w-10 px-3 py-3 text-right">
                    <span className="sr-only">Detalii</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((order) => {
                  const isExpanded = expandedOrderId === order.id;
                  const statusMeta = getOrderStatusMeta(order.status);
                  const orderItems = Array.isArray(order.items) ? order.items : [];
                  const totalUnits = getOrderTotalUnits(orderItems);
                  const isUpdatingStatus = Boolean(updatingStatusIds[order.id]);
                  const orderStatusMsg = statusFeedback[order.id];

                  return (
                    <Fragment key={order.id}>
                      <tr
                        onClick={() => handleToggleExpand(order.id)}
                        className={`cursor-pointer transition ${
                          isExpanded ? 'bg-brand-50/50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <span className="tabular-nums font-bold tracking-wide text-slate-900">
                            {order.orderCode}
                          </span>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-slate-900">{order.customerName}</div>
                          {order.customerEmail && (
                            <div className="max-w-[180px] truncate text-xs text-slate-500">
                              {order.customerEmail}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <a
                            href={`tel:${normalizeTelHref(order.customerPhone)}`}
                            onClick={(e) => e.stopPropagation()}
                            className="tabular-nums inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-brand-700 transition hover:border-brand-300 hover:bg-brand-50"
                          >
                            <Phone className="h-3.5 w-3.5 shrink-0" />
                            {order.customerPhone}
                          </a>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs font-medium text-slate-700">
                          {DELIVERY_METHOD_LABELS[order.deliveryMethod] || order.deliveryMethod}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <span className="tabular-nums text-xs font-semibold text-slate-700">
                            {orderItems.length === 1 ? '1 reper' : `${orderItems.length} repere`}
                          </span>
                          {totalUnits !== orderItems.length && (
                            <span className="tabular-nums ml-1 text-xs text-slate-500">
                              ({totalUnits} buc.)
                            </span>
                          )}
                        </td>
                        <td className="tabular-nums whitespace-nowrap px-4 py-3.5 text-right font-extrabold text-slate-900">
                          {formatRon(order.totalPrice)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`}
                              aria-hidden="true"
                            />
                            {statusMeta.shortLabel}
                          </span>
                        </td>
                        <td className="tabular-nums whitespace-nowrap px-4 py-3.5 text-xs text-slate-500">
                          {formatOrderDate(order.createdAt)}
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleExpand(order.id);
                            }}
                            aria-expanded={isExpanded}
                            aria-label={
                              isExpanded
                                ? `Restrânge detaliile comenzii ${order.orderCode}`
                                : `Extinde detaliile comenzii ${order.orderCode}`
                            }
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-brand-300 hover:text-brand-700"
                          >
                            {isExpanded ? (
                              <ChevronUp className="h-4 w-4" />
                            ) : (
                              <ChevronDown className="h-4 w-4" />
                            )}
                          </button>
                        </td>
                      </tr>

                      {/* Expandable Order Detail Panel */}
                      {isExpanded && (
                        <tr className="bg-slate-50">
                          <td colSpan={9} className="p-4 sm:p-6">
                            <div className="space-y-5">
                              {/* Top Bar: Status Control + Contact & Delivery Grid */}
                              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                                {/* Status Updater Card */}
                                <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-4">
                                  <label
                                    htmlFor={`order-status-${order.id}`}
                                    className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
                                  >
                                    Status comandă
                                  </label>
                                  <div className="mt-2 flex items-center gap-2">
                                    <select
                                      id={`order-status-${order.id}`}
                                      value={order.status}
                                      disabled={isUpdatingStatus}
                                      onChange={(e) =>
                                        handleStatusChange(order.id, e.target.value)
                                      }
                                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:opacity-60"
                                    >
                                      {ORDER_STATUSES.map((statusCode) => (
                                        <option key={statusCode} value={statusCode}>
                                          {getOrderStatusMeta(statusCode).label}
                                        </option>
                                      ))}
                                    </select>
                                    {isUpdatingStatus && (
                                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand-600" />
                                    )}
                                  </div>
                                  {orderStatusMsg && (
                                    <p
                                      className={`mt-2 flex items-center gap-1.5 text-xs font-semibold ${
                                        orderStatusMsg.type === 'error'
                                          ? 'text-rose-600'
                                          : 'text-emerald-600'
                                      }`}
                                    >
                                      {orderStatusMsg.type === 'error' ? (
                                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                      ) : (
                                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                      )}
                                      <span>{orderStatusMsg.text}</span>
                                    </p>
                                  )}
                                  <p className="mt-2.5 text-[11px] text-slate-500">
                                    Actualizat la: {formatOrderDate(order.updatedAt)}
                                  </p>
                                </div>

                                {/* Contact & Delivery Details Card */}
                                <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:col-span-8">
                                  <div className="space-y-2">
                                    <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                                      Date contact client
                                    </span>
                                    <p className="text-sm font-bold text-slate-900">
                                      {order.customerName}
                                    </p>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <a
                                        href={`tel:${normalizeTelHref(order.customerPhone)}`}
                                        className="tabular-nums inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 transition hover:bg-brand-100"
                                      >
                                        <Phone className="h-3.5 w-3.5" />
                                        Sună: {order.customerPhone}
                                      </a>
                                      {order.customerEmail && (
                                        <a
                                          href={`mailto:${order.customerEmail}`}
                                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-brand-300 hover:text-brand-700"
                                        >
                                          <Mail className="h-3.5 w-3.5" />
                                          {order.customerEmail}
                                        </a>
                                      )}
                                    </div>
                                  </div>

                                  <div className="space-y-2">
                                    <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                                      Livrare & observații
                                    </span>
                                    <div className="flex items-start gap-2 text-xs text-slate-700">
                                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" />
                                      <div>
                                        <p className="font-semibold text-slate-900">
                                          {DELIVERY_METHOD_LABELS[order.deliveryMethod] ||
                                            order.deliveryMethod}
                                        </p>
                                        {order.deliveryMethod === 'COURIER' && (
                                          <p className="mt-0.5 leading-relaxed text-slate-600">
                                            {[
                                              order.shippingAddress,
                                              order.city,
                                              order.county,
                                              order.postalCode,
                                            ]
                                              .filter(Boolean)
                                              .join(', ') || 'Adresă necompletată'}
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                    {order.notes && (
                                      <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-2 text-xs text-amber-800">
                                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                        <p className="leading-relaxed">
                                          <strong>Notă client:</strong> {order.notes}
                                        </p>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {/* Active Slicing Banner inside Expanded Order */}
                              {orderHasActiveSlicing(order) && (
                                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-xs text-brand-700">
                                  <div className="flex items-center gap-2">
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    <span>
                                      Cel puțin o piesă custom este în feliere PrusaSlicer. Statusul
                                      se actualizează automat.
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPollAttempts(0);
                                      refreshSingleOrder(order.id);
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-white px-2.5 py-1 font-semibold text-brand-700 transition hover:bg-brand-50/50"
                                  >
                                    <RefreshCw className="h-3.5 w-3.5" />
                                    Verifică acum
                                  </button>
                                </div>
                              )}

                              {/* Ordered Items */}
                              <div className="space-y-3">
                                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                                  Repere comandate ({orderItems.length})
                                </h3>

                                {orderItems.map((item) => {
                                  const isCustom = Boolean(item.customQuoteId || item.customQuote);
                                  const q = isCustom ? item.customQuote : null;
                                  const qStatus = q?.status || 'ESTIMATED';
                                  const qMeta = isCustom ? getQuoteStatusMeta(qStatus) : null;
                                  const hasGcode = Boolean(q?.gcodeFilePath);
                                  const isQueueBusy =
                                    qStatus === 'QUEUED' || qStatus === 'SLICING';
                                  const isSlicingReq = Boolean(q && slicingQuoteIds[q.id]);
                                  const itemFeedback = q ? quoteFeedback[q.id] : null;
                                  const lineTotal = computeLineTotal(item.unitPrice, item.quantity);

                                  const fileFormat = isCustom
                                    ? q?.fileFormat || 'stl'
                                    : item.catalogModel?.fileFormat || 'stl';
                                  const fileExt = String(fileFormat).toUpperCase();
                                  const previewUrl = isCustom
                                    ? q?.id
                                      ? `/api/admin/quotes/${encodeURIComponent(q.id)}/file`
                                      : null
                                    : item.catalogModel?.stlFilePath || null;
                                  const isPreviewOpen = expandedPreviewItemId === item.id;

                                  const layerHeightNum = Number(q?.layerHeightMm);
                                  const layerHeightLabel = Number.isFinite(layerHeightNum)
                                    ? layerHeightNum.toFixed(2)
                                    : '0.20';

                                  const itemTitle = isCustom
                                    ? q?.originalFileName || 'Model personalizat'
                                    : item.catalogModel?.title || 'Model catalog';

                                  return (
                                    <div
                                      key={item.id}
                                      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                                    >
                                      <div className="p-4">
                                        <div className="flex flex-col gap-4 sm:flex-row">
                                          {/* Thumbnail or Custom Mesh Icon */}
                                          {isCustom ? (
                                            <div className="relative flex h-18 w-18 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50">
                                              <span
                                                className="absolute top-1.5 right-1.5 h-3 w-3 rounded-full border border-slate-300"
                                                style={{
                                                  backgroundColor:
                                                    item.filament?.colorHex || '#1d4ed8',
                                                }}
                                                aria-hidden="true"
                                              />
                                              <Box className="h-6 w-6 text-brand-600" />
                                              <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                                                .{fileExt}
                                              </span>
                                            </div>
                                          ) : (
                                            <div className="h-18 w-18 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                                              <CatalogThumbnail
                                                src={item.catalogModel?.thumbnailUrl}
                                                alt={itemTitle}
                                                className="h-full w-full object-cover"
                                              />
                                            </div>
                                          )}

                                          {/* Item Information */}
                                          <div className="min-w-0 flex-1 space-y-2.5">
                                            <div className="flex flex-wrap items-start justify-between gap-3">
                                              <div className="min-w-0 space-y-1">
                                                <div className="flex flex-wrap items-center gap-1.5">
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
                                                      Catalog ·{' '}
                                                      {item.catalogModel?.category || 'Model 3D'}
                                                    </span>
                                                  )}
                                                </div>

                                                {!isCustom && item.catalogModel?.slug ? (
                                                  <Link
                                                    to={`/catalog/${encodeURIComponent(item.catalogModel.slug)}`}
                                                    className="block text-sm font-bold text-slate-900 transition hover:text-brand-700"
                                                  >
                                                    {itemTitle}
                                                  </Link>
                                                ) : (
                                                  <p
                                                    className="truncate text-sm font-bold text-slate-900"
                                                    title={itemTitle}
                                                  >
                                                    {itemTitle}
                                                  </p>
                                                )}

                                                {item.filament && (
                                                  <div className="flex items-center gap-2 text-xs text-slate-600">
                                                    <span
                                                      className="h-3 w-3 shrink-0 rounded-full border border-slate-300"
                                                      style={{
                                                        backgroundColor:
                                                          item.filament.colorHex || '#1d4ed8',
                                                      }}
                                                      aria-hidden="true"
                                                    />
                                                    <span>
                                                      {item.filament.materialType} ·{' '}
                                                      {item.filament.brand} {item.filament.name}
                                                    </span>
                                                  </div>
                                                )}
                                              </div>

                                              <div className="text-left sm:text-right">
                                                <p className="tabular-nums text-xs text-slate-500">
                                                  {item.quantity} × {formatRon(item.unitPrice)}
                                                </p>
                                                <p className="tabular-nums text-base font-extrabold text-slate-900">
                                                  {formatRon(lineTotal)}
                                                </p>
                                              </div>
                                            </div>

                                            {/* Custom Print Settings & Metrics */}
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
                                                    {q.supportsEnabled
                                                      ? 'Cu suporturi'
                                                      : 'Fără suporturi'}
                                                  </span>
                                                  <span className="tabular-nums rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                                    Scalare {q.scalePercentage ?? 100}%
                                                  </span>
                                                </div>

                                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                                                  {q.dimensionsMm && (
                                                    <span className="tabular-nums inline-flex items-center gap-1">
                                                      <Ruler className="h-3.5 w-3.5 text-slate-400" />
                                                      {formatDimensions(q.dimensionsMm)}
                                                    </span>
                                                  )}
                                                  {q.estimatedWeightG !== null &&
                                                    q.estimatedWeightG !== undefined && (
                                                      <span className="tabular-nums inline-flex items-center gap-1">
                                                        <Scale className="h-3.5 w-3.5 text-slate-400" />
                                                        {formatWeight(q.estimatedWeightG)}
                                                      </span>
                                                    )}
                                                  {q.estimatedTimeSec !== null &&
                                                    q.estimatedTimeSec !== undefined && (
                                                      <span className="tabular-nums inline-flex items-center gap-1">
                                                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                                                        {formatDuration(q.estimatedTimeSec)}
                                                      </span>
                                                    )}
                                                </div>

                                                {qStatus === 'FAILED' && q.errorMessage && (
                                                  <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                                                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                                                    <span>
                                                      <strong>Eroare PrusaSlicer:</strong>{' '}
                                                      {q.errorMessage}
                                                    </span>
                                                  </div>
                                                )}
                                              </>
                                            )}

                                            {/* Catalog Metrics */}
                                            {!isCustom && item.catalogModel && (
                                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                                                {item.catalogModel.dimensionsMm && (
                                                  <span className="tabular-nums inline-flex items-center gap-1">
                                                    <Ruler className="h-3.5 w-3.5 text-slate-400" />
                                                    {formatDimensions(
                                                      item.catalogModel.dimensionsMm,
                                                    )}
                                                  </span>
                                                )}
                                                <span className="tabular-nums inline-flex items-center gap-1">
                                                  <Scale className="h-3.5 w-3.5 text-slate-400" />
                                                  {formatWeight(item.catalogModel.estimatedWeightG)}
                                                </span>
                                                <span className="tabular-nums inline-flex items-center gap-1">
                                                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                                                  {formatDuration(
                                                    item.catalogModel.estimatedTimeSec,
                                                  )}
                                                </span>
                                              </div>
                                            )}

                                            {/* Action Buttons: Downloads, Manual Slice, 3D Preview */}
                                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                              {isCustom && q && (
                                                <>
                                                  <a
                                                    href={`/api/admin/quotes/${encodeURIComponent(q.id)}/file`}
                                                    download
                                                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700"
                                                  >
                                                    <Download className="h-3.5 w-3.5" />
                                                    Descarcă .{fileExt}
                                                  </a>

                                                  {hasGcode ? (
                                                    <a
                                                      href={`/api/admin/quotes/${encodeURIComponent(q.id)}/gcode`}
                                                      download
                                                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
                                                    >
                                                      <FileCode2 className="h-3.5 w-3.5" />
                                                      Descarcă .GCODE
                                                    </a>
                                                  ) : (
                                                    <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-400">
                                                      <FileCode2 className="h-3.5 w-3.5" />
                                                      G-code indisponibil
                                                    </span>
                                                  )}

                                                  {(qStatus === 'ESTIMATED' ||
                                                    qStatus === 'FAILED' ||
                                                    qStatus === 'COMPLETED') && (
                                                    <button
                                                      type="button"
                                                      disabled={isSlicingReq}
                                                      onClick={() =>
                                                        handleTriggerSlice(order.id, q.id)
                                                      }
                                                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                                                        qStatus === 'ESTIMATED' ||
                                                        qStatus === 'FAILED'
                                                          ? 'border-brand-600 bg-brand-600 text-white hover:bg-brand-700'
                                                          : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700'
                                                      }`}
                                                    >
                                                      {isSlicingReq ? (
                                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                      ) : (
                                                        <Cpu className="h-3.5 w-3.5" />
                                                      )}
                                                      Feliază / Refeliază (PrusaSlicer)
                                                    </button>
                                                  )}

                                                  {isQueueBusy && (
                                                    <span className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700">
                                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                      {qStatus === 'SLICING'
                                                        ? 'Se feliază...'
                                                        : 'În coada PrusaSlicer...'}
                                                    </span>
                                                  )}
                                                </>
                                              )}

                                              {!isCustom && item.catalogModel?.stlFilePath && (
                                                <a
                                                  href={item.catalogModel.stlFilePath}
                                                  download
                                                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700"
                                                >
                                                  <Download className="h-3.5 w-3.5" />
                                                  Descarcă .{fileExt}
                                                </a>
                                              )}

                                              {previewUrl && (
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
                                                      Ascunde 3D
                                                    </>
                                                  ) : (
                                                    <>
                                                      <Eye className="h-3.5 w-3.5" />
                                                      Previzualizare 3D
                                                    </>
                                                  )}
                                                </button>
                                              )}
                                            </div>

                                            {itemFeedback && (
                                              <p
                                                className={`flex items-center gap-1.5 text-xs font-semibold ${
                                                  itemFeedback.type === 'error'
                                                    ? 'text-rose-600'
                                                    : 'text-emerald-600'
                                                }`}
                                              >
                                                {itemFeedback.type === 'error' ? (
                                                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                                ) : (
                                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                                )}
                                                <span>{itemFeedback.text}</span>
                                              </p>
                                            )}
                                          </div>
                                        </div>
                                      </div>

                                      {/* Optional Expandable ModelViewer3D (max 1 mounted at once) */}
                                      {isPreviewOpen && previewUrl && (
                                        <div className="border-t border-slate-100 bg-slate-50 p-4">
                                          <ModelViewer3D
                                            source={previewUrl}
                                            fileFormat={fileFormat}
                                            colorHex={item.filament?.colorHex || '#1d4ed8'}
                                            scalePercentage={
                                              isCustom ? (q?.scalePercentage ?? 100) : 100
                                            }
                                            className="h-[300px] sm:h-[360px]"
                                            emptyMessage="Fișierul 3D nu este disponibil pentru previzualizare."
                                          />
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
