import { useState } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Info,
  Layers,
  Loader2,
  MapPin,
  PhoneCall,
  ShoppingCart,
  Store,
  Truck,
  Upload,
} from 'lucide-react';
import { useCart } from '../context/cartContext.js';
import { apiPost } from '../lib/api.js';
import { copyTextToClipboard } from '../lib/clipboard.js';
import {
  DELIVERY_METHOD_LABELS,
  formatRon,
  getOrderStatusMeta,
  getQuoteStatusMeta,
  isValidPhone,
} from '../lib/format.js';
import { saveRecentOrder } from '../lib/recentOrders.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function computeLineTotal(unitPrice, quantity) {
  const unitBani = Math.round((Number(unitPrice) || 0) * 100);
  const qty = Math.max(1, Math.floor(Number(quantity) || 1));
  return (unitBani * qty) / 100;
}

export default function CheckoutPage() {
  const { items, clearCart, itemCount, subtotal, hasEstimatedItems } = useCart();

  const [form, setForm] = useState({
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    deliveryMethod: 'COURIER',
    county: '',
    city: '',
    shippingAddress: '',
    postalCode: '',
    notes: '',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [submittedOrder, setSubmittedOrder] = useState(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const updateField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
    if (submitError) {
      setSubmitError('');
    }
  };

  const validateForm = () => {
    const errors = {};
    const trimmedName = form.customerName.trim();
    const trimmedPhone = form.customerPhone.trim();
    const trimmedEmail = form.customerEmail.trim();

    if (trimmedName.length < 2 || trimmedName.length > 120) {
      errors.customerName = 'Introdu numele complet (2–120 caractere).';
    }

    if (!trimmedPhone) {
      errors.customerPhone = 'Numărul de telefon este obligatoriu pentru confirmare.';
    } else if (!isValidPhone(trimmedPhone)) {
      errors.customerPhone = 'Număr de telefon invalid (ex: 0722 123 456).';
    }

    if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
      errors.customerEmail = 'Adresa de email introdusă nu este validă.';
    }

    if (form.deliveryMethod === 'COURIER') {
      if (!form.county.trim()) {
        errors.county = 'Județul este obligatoriu pentru livrarea prin curier.';
      }
      if (!form.city.trim()) {
        errors.city = 'Localitatea / orașul este obligatorie pentru livrarea prin curier.';
      }
      if (!form.shippingAddress.trim()) {
        errors.shippingAddress = 'Adresa completă este obligatorie pentru livrarea prin curier.';
      }
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting || items.length === 0) {
      return;
    }

    setSubmitError('');
    if (!validateForm()) {
      return;
    }

    setSubmitting(true);

    const payload = {
      customerName: form.customerName.trim(),
      customerPhone: form.customerPhone.trim(),
      ...(form.customerEmail.trim() ? { customerEmail: form.customerEmail.trim() } : {}),
      deliveryMethod: form.deliveryMethod,
      ...(form.deliveryMethod === 'COURIER'
        ? {
            county: form.county.trim(),
            city: form.city.trim(),
            shippingAddress: form.shippingAddress.trim(),
            ...(form.postalCode.trim() ? { postalCode: form.postalCode.trim() } : {}),
          }
        : {}),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      items: items.map((item) => ({
        ...(item.type === 'catalog'
          ? { catalogModelId: item.catalogModelId }
          : { customQuoteId: item.customQuoteId }),
        filamentId: item.filamentId,
        quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
      })),
    };

    try {
      const data = await apiPost('/api/orders', payload);
      const savedContact = form.customerPhone.trim();

      saveRecentOrder({
        orderCode: data.orderCode,
        contact: savedContact,
        createdAt: data.createdAt,
        totalPrice: data.totalPrice,
      });

      clearCart();
      setSubmittedOrder({
        order: data,
        contact: savedContact,
        customerName: form.customerName.trim(),
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSubmitError(err?.message || 'Nu am putut înregistra comanda. Încearcă din nou.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyCode = async () => {
    const code = submittedOrder?.order?.orderCode;
    if (!code) return;
    const ok = await copyTextToClipboard(code);
    if (ok) {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2500);
    }
  };

  // CRITICAL: Check submittedOrder BEFORE empty cart guard because checkout clears the cart
  if (submittedOrder) {
    const { order, contact } = submittedOrder;
    const statusMeta = getOrderStatusMeta(order.status);
    const orderItems = Array.isArray(order.items) ? order.items : [];
    const hasPendingSlicing = orderItems.some(
      (item) =>
        item.type === 'custom' &&
        ['QUEUED', 'SLICING', 'ESTIMATED'].includes(item.customQuote?.status),
    );

    return (
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-10">
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-9 w-9" />
            </div>
            <h1 className="mt-5 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              Cererea de comandă a fost trimisă!
            </h1>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-slate-600">
              Îți mulțumim, <strong className="text-slate-900">{submittedOrder.customerName}</strong>!
              Nu s-a efectuat nicio plată online. Te vom contacta telefonic la{' '}
              <strong className="tabular-nums text-slate-900">{contact}</strong> pentru confirmarea
              comenzii și a detaliilor de livrare.
            </p>
          </div>

          {/* Copyable Order Code Box */}
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-5 text-center sm:flex-row sm:justify-between sm:text-left">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wide text-brand-700">
                Codul comenzii tale
              </span>
              <p className="tabular-nums mt-0.5 text-3xl font-extrabold tracking-wider text-slate-900">
                {order.orderCode}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-2 rounded-xl border border-brand-200 bg-white px-4 py-2.5 text-xs font-bold text-brand-700 shadow-2xs transition hover:bg-brand-50/50"
            >
              {copiedCode ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" />
                  Copiat!
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  Copiază codul
                </>
              )}
            </button>
          </div>

          {hasPendingSlicing && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs leading-relaxed text-amber-800">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">Feliere exactă în curs pentru piesele personalizate</p>
                <p className="mt-1">
                  Modelele tale custom au fost adăugate în coada de feliere PrusaSlicer în fundal.
                  Pe pagina comenzii vei vedea automat actualizarea la prețul exact — de obicei mai
                  mic decât estimarea inițială — înainte de confirmarea telefonică.
                </p>
              </div>
            </div>
          )}

          {/* Compact Order Summary */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 text-sm">
              <span className="font-semibold text-slate-700">Status</span>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-slate-600">Livrare</span>
              <span className="font-semibold text-slate-900">
                {DELIVERY_METHOD_LABELS[order.deliveryMethod] || order.deliveryMethod}
              </span>
            </div>

            {orderItems.length > 0 && (
              <ul className="space-y-2 border-t border-slate-200 pt-3">
                {orderItems.map((item) => {
                  const isCustom = item.type === 'custom';
                  const title = isCustom
                    ? item.customQuote?.originalFileName || 'Model personalizat'
                    : item.catalogModel?.title || 'Model catalog';
                  const qStatus = isCustom ? item.customQuote?.status : null;
                  const qMeta = qStatus ? getQuoteStatusMeta(qStatus) : null;
                  const isItemEst =
                    isCustom && ['ESTIMATED', 'QUEUED', 'SLICING'].includes(qStatus);

                  return (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full border border-slate-300"
                          style={{ backgroundColor: item.filament?.colorHex || '#1d4ed8' }}
                          aria-hidden="true"
                        />
                        <span className="truncate font-medium text-slate-800">
                          {item.quantity}× {title}
                        </span>
                        {qMeta && (
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${qMeta.badgeClass}`}
                          >
                            {qMeta.label}
                          </span>
                        )}
                      </div>
                      <span className="tabular-nums font-bold text-slate-900">
                        {isItemEst ? '~' : ''}
                        {formatRon(item.lineTotal)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="flex items-baseline justify-between gap-2 border-t border-slate-200 pt-3">
              <span className="text-sm font-bold text-slate-900">
                {hasPendingSlicing ? 'Total estimat' : 'Total'}
              </span>
              <span className="tabular-nums text-xl font-extrabold text-slate-900">
                {hasPendingSlicing ? '~' : ''}
                {formatRon(order.totalPrice)}
              </span>
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              to={`/comanda/${encodeURIComponent(order.orderCode)}`}
              state={{ contact }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-brand-700 sm:w-auto"
            >
              Vezi comanda
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/catalog"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 sm:w-auto"
            >
              Înapoi la catalog
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Empty cart view when no order was just submitted
  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs sm:p-12">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
            <ShoppingCart className="h-8 w-8" />
          </div>
          <h1 className="mt-5 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Coșul tău este gol
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-slate-600">
            Pentru a trimite o cerere de comandă, adaugă mai întâi cel puțin un model din catalog
            sau o piesă 3D personalizată.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              to="/catalog"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700 sm:w-auto"
            >
              <Layers className="h-4 w-4" />
              Vezi catalogul
            </Link>
            <Link
              to="/print-custom"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 sm:w-auto"
            >
              <Upload className="h-4 w-4" />
              Încarcă model 3D
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      {/* Header */}
      <div className="mb-6 space-y-2 sm:mb-8">
        <Link
          to="/cos"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 transition hover:text-brand-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Înapoi la coș
        </Link>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Finalizare cerere de comandă
        </h1>
        <p className="max-w-2xl text-sm text-slate-600">
          Comandă rapid, fără cont și fără plată online. Completează datele de contact pentru a fi
          sunat de atelierul nostru.
        </p>
      </div>

      {/* Info Banners */}
      <div className="mb-6 space-y-3">
        <div className="flex items-start gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-700">
          <PhoneCall className="mt-0.5 h-5 w-5 shrink-0" />
          <p className="leading-relaxed">
            Nu se percepe plata online. După trimiterea cererii, te vom contacta telefonic pentru
            confirmarea comenzii și a detaliilor de livrare.
          </p>
        </div>

        {hasEstimatedItems && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-800">
            <Info className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="leading-relaxed">
              <strong>Preț hibrid pentru piesele custom:</strong> trimiterea comenzii pornește
              imediat felierea exactă PrusaSlicer în fundal (prioritate redusă) și actualizează
              prețul final — de obicei mai mic decât estimarea rotunjită la .00 / .50 RON — înainte
              de confirmarea telefonică.
            </p>
          </div>
        )}
      </div>

      {/* Form + Summary Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 lg:col-span-7"
        >
          {/* Contact Details */}
          <section className="space-y-4">
            <h2 className="text-base font-bold text-slate-900">1. Date de contact</h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="checkout-name"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Nume complet <span className="text-rose-600">*</span>
                </label>
                <input
                  id="checkout-name"
                  type="text"
                  autoComplete="name"
                  value={form.customerName}
                  onChange={(e) => updateField('customerName', e.target.value)}
                  placeholder="Ex: Andrei Popescu"
                  className={`w-full rounded-xl border bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:bg-white focus:outline-none focus:ring-2 ${
                    fieldErrors.customerName
                      ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/20'
                      : 'border-slate-300 focus:border-brand-500 focus:ring-brand-500/20'
                  }`}
                />
                {fieldErrors.customerName && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.customerName}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="checkout-phone"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Telefon <span className="text-rose-600">*</span>
                </label>
                <input
                  id="checkout-phone"
                  type="tel"
                  autoComplete="tel"
                  value={form.customerPhone}
                  onChange={(e) => updateField('customerPhone', e.target.value)}
                  placeholder="07xx xxx xxx"
                  className={`tabular-nums w-full rounded-xl border bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:bg-white focus:outline-none focus:ring-2 ${
                    fieldErrors.customerPhone
                      ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/20'
                      : 'border-slate-300 focus:border-brand-500 focus:ring-brand-500/20'
                  }`}
                />
                {fieldErrors.customerPhone && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.customerPhone}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="checkout-email"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Email <span className="font-normal text-slate-400">(opțional)</span>
                </label>
                <input
                  id="checkout-email"
                  type="email"
                  autoComplete="email"
                  value={form.customerEmail}
                  onChange={(e) => updateField('customerEmail', e.target.value)}
                  placeholder="nume@exemplu.ro"
                  className={`w-full rounded-xl border bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:bg-white focus:outline-none focus:ring-2 ${
                    fieldErrors.customerEmail
                      ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/20'
                      : 'border-slate-300 focus:border-brand-500 focus:ring-brand-500/20'
                  }`}
                />
                {fieldErrors.customerEmail && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.customerEmail}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Delivery Method */}
          <section className="space-y-4 border-t border-slate-100 pt-5">
            <h2 className="text-base font-bold text-slate-900">2. Livrare</h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                  form.deliveryMethod === 'COURIER'
                    ? 'border-brand-500 bg-brand-50/60 ring-2 ring-brand-500/20'
                    : 'border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="deliveryMethod"
                  value="COURIER"
                  checked={form.deliveryMethod === 'COURIER'}
                  onChange={(e) => updateField('deliveryMethod', e.target.value)}
                  className="mt-1 h-4 w-4 accent-brand-600"
                />
                <div className="min-w-0">
                  <span className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <Truck className="h-4 w-4 text-brand-600" />
                    Curier rapid
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    Livrare oriunde în țară; costul se confirmă telefonic
                  </span>
                </div>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                  form.deliveryMethod === 'LOCAL_PICKUP'
                    ? 'border-brand-500 bg-brand-50/60 ring-2 ring-brand-500/20'
                    : 'border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="deliveryMethod"
                  value="LOCAL_PICKUP"
                  checked={form.deliveryMethod === 'LOCAL_PICKUP'}
                  onChange={(e) => updateField('deliveryMethod', e.target.value)}
                  className="mt-1 h-4 w-4 accent-brand-600"
                />
                <div className="min-w-0">
                  <span className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <Store className="h-4 w-4 text-brand-600" />
                    Ridicare personală
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    Ridicare gratuită direct din atelier
                  </span>
                </div>
              </label>
            </div>

            {form.deliveryMethod === 'COURIER' ? (
              <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="checkout-county"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    Județ <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="checkout-county"
                    type="text"
                    autoComplete="address-level1"
                    value={form.county}
                    onChange={(e) => updateField('county', e.target.value)}
                    placeholder="Ex: Cluj / București"
                    className={`w-full rounded-xl border bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:bg-white focus:outline-none focus:ring-2 ${
                      fieldErrors.county
                        ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/20'
                        : 'border-slate-300 focus:border-brand-500 focus:ring-brand-500/20'
                    }`}
                  />
                  {fieldErrors.county && (
                    <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.county}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="checkout-city"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    Localitate / Oraș <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="checkout-city"
                    type="text"
                    autoComplete="address-level2"
                    value={form.city}
                    onChange={(e) => updateField('city', e.target.value)}
                    placeholder="Ex: Cluj-Napoca"
                    className={`w-full rounded-xl border bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:bg-white focus:outline-none focus:ring-2 ${
                      fieldErrors.city
                        ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/20'
                        : 'border-slate-300 focus:border-brand-500 focus:ring-brand-500/20'
                    }`}
                  />
                  {fieldErrors.city && (
                    <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.city}</p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="checkout-address"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    Adresă livrare <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="checkout-address"
                    type="text"
                    autoComplete="street-address"
                    value={form.shippingAddress}
                    onChange={(e) => updateField('shippingAddress', e.target.value)}
                    placeholder="Stradă, număr, bloc, scară, apartament"
                    className={`w-full rounded-xl border bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:bg-white focus:outline-none focus:ring-2 ${
                      fieldErrors.shippingAddress
                        ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/20'
                        : 'border-slate-300 focus:border-brand-500 focus:ring-brand-500/20'
                    }`}
                  />
                  {fieldErrors.shippingAddress && (
                    <p className="mt-1 text-xs font-medium text-rose-600">
                      {fieldErrors.shippingAddress}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="checkout-postal"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    Cod poștal <span className="font-normal text-slate-400">(opțional)</span>
                  </label>
                  <input
                    id="checkout-postal"
                    type="text"
                    autoComplete="postal-code"
                    value={form.postalCode}
                    onChange={(e) => updateField('postalCode', e.target.value)}
                    placeholder="Ex: 400001"
                    className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                <span>
                  Stabilim telefonic intervalul de ridicare și adresa exactă a atelierului imediat
                  după ce piesele sunt gata.
                </span>
              </div>
            )}
          </section>

          {/* Notes */}
          <section className="space-y-2 border-t border-slate-100 pt-5">
            <label
              htmlFor="checkout-notes"
              className="block text-base font-bold text-slate-900"
            >
              3. Observații <span className="text-xs font-normal text-slate-400">(opțional)</span>
            </label>
            <textarea
              id="checkout-notes"
              rows={3}
              value={form.notes}
              onChange={(e) => updateField('notes', e.target.value)}
              placeholder="Detalii utile despre orientare, toleranțe, interval preferat pentru apel..."
              className="w-full resize-y rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
          </section>

          {/* Server Error */}
          {submitError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div className="space-y-1">
                <p>{submitError}</p>
                <Link
                  to="/cos"
                  className="inline-block text-xs font-bold underline underline-offset-2"
                >
                  Revino la coș pentru a verifica produsele
                </Link>
              </div>
            </div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent-600 px-6 py-3.5 text-sm font-bold text-white shadow-xs transition hover:bg-accent-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Se trimite cererea...
              </>
            ) : (
              <>
                Trimite cererea de comandă
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        {/* Read-only Order Summary */}
        <aside className="lg:sticky lg:top-20 lg:col-span-5">
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                Rezumat produse ({itemCount === 1 ? '1 buc.' : `${itemCount} buc.`})
              </h2>
              <Link
                to="/cos"
                className="text-xs font-semibold text-brand-600 transition hover:text-brand-700 hover:underline"
              >
                Modifică coșul
              </Link>
            </div>

            <ul className="divide-y divide-slate-100">
              {items.map((item) => {
                const isCustom = item.type === 'custom';
                const isEstimated =
                  isCustom && (item.quoteStatus || 'ESTIMATED') !== 'COMPLETED';
                const lineTotal = computeLineTotal(item.unitPrice, item.quantity);
                const prefix = isEstimated ? '~' : '';
                const title = isCustom
                  ? item.originalFileName || 'Model personalizat'
                  : item.title || 'Model catalog';

                return (
                  <li key={item.key} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="truncate text-sm font-semibold text-slate-900" title={title}>
                        {title}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 rounded-full border border-slate-300"
                            style={{ backgroundColor: item.colorHex || '#1d4ed8' }}
                            aria-hidden="true"
                          />
                          {item.materialType || 'PLA'} · {item.filamentName}
                        </span>
                      </div>
                      <p className="tabular-nums text-xs text-slate-500">
                        {item.quantity} × {prefix}
                        {formatRon(item.unitPrice)}
                      </p>
                    </div>
                    <span className="tabular-nums shrink-0 text-sm font-bold text-slate-900">
                      {prefix}
                      {formatRon(lineTotal)}
                    </span>
                  </li>
                );
              })}
            </ul>

            <dl className="space-y-2 border-t border-slate-100 pt-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">Livrare</dt>
                <dd className="text-xs font-medium text-slate-500">
                  {form.deliveryMethod === 'LOCAL_PICKUP'
                    ? 'Ridicare personală (gratuit)'
                    : 'Se stabilește telefonic'}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-2 pt-1">
                <dt className="text-sm font-bold text-slate-900">
                  {hasEstimatedItems ? 'Total estimat' : 'Total'}
                </dt>
                <dd className="tabular-nums text-2xl font-extrabold text-slate-900">
                  {hasEstimatedItems ? '~' : ''}
                  {formatRon(subtotal)}
                </dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
}
