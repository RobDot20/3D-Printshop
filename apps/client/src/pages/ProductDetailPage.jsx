import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileQuestion,
  PhoneCall,
  RefreshCw,
  Ruler,
  Scale,
  ShoppingCart,
} from 'lucide-react';
import FilamentPicker from '../components/FilamentPicker.jsx';
import ModelViewer3D from '../components/ModelViewer3D.jsx';
import QuantitySelector from '../components/QuantitySelector.jsx';
import { apiGet } from '../lib/api.js';
import { addCartItem, MAX_CART_ITEM_QUANTITY } from '../lib/cartStorage.js';
import { formatDimensions, formatDuration, formatRon, formatWeight } from '../lib/format.js';

export default function ProductDetailPage() {
  const { slug } = useParams();

  const [model, setModel] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  const [filaments, setFilaments] = useState([]);
  const [filamentsLoading, setFilamentsLoading] = useState(true);
  const [filamentsError, setFilamentsError] = useState('');
  const [filamentsReloadToken, setFilamentsReloadToken] = useState(0);

  const [selectedFilamentId, setSelectedFilamentId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [addedFeedback, setAddedFeedback] = useState(null);

  // Reset per-product transient state when slug changes
  const [prevSlug, setPrevSlug] = useState(slug);
  if (slug !== prevSlug) {
    setPrevSlug(slug);
    setModel(null);
    setLoading(true);
    setNotFound(false);
    setError('');
    setQuantity(1);
    setAddedFeedback(null);
  }

  // Fetch catalog model details
  useEffect(() => {
    const controller = new AbortController();

    apiGet(`/api/catalog/${encodeURIComponent(slug || '')}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setModel(data);
        setNotFound(false);
        setError('');
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        if (err?.status === 404) {
          setNotFound(true);
          setError('');
        } else {
          setError(err?.message || 'Nu am putut încărca detaliile produsului.');
        }
        setLoading(false);
      });

    return () => controller.abort();
  }, [slug, reloadToken]);

  // Fetch available in-stock filaments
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
        setFilamentsError(err?.message || 'Nu am putut încărca filamentele disponibile.');
        setFilamentsLoading(false);
      });

    return () => controller.abort();
  }, [filamentsReloadToken]);

  const selectedFilament = useMemo(
    () => filaments.find((item) => item.id === selectedFilamentId) || null,
    [filaments, selectedFilamentId],
  );

  const handleRetryModel = () => {
    setLoading(true);
    setNotFound(false);
    setError('');
    setReloadToken((prev) => prev + 1);
  };

  const handleRetryFilaments = () => {
    setFilamentsLoading(true);
    setFilamentsError('');
    setFilamentsReloadToken((prev) => prev + 1);
  };

  const handleAddToCart = () => {
    if (!model || !selectedFilament) return;

    const result = addCartItem({
      key: `catalog:${model.id}:${selectedFilament.id}`,
      type: 'catalog',
      catalogModelId: model.id,
      slug: model.slug,
      title: model.title,
      thumbnailUrl: model.thumbnailUrl,
      filamentId: selectedFilament.id,
      filamentName: selectedFilament.name,
      materialType: selectedFilament.materialType,
      colorHex: selectedFilament.colorHex,
      unitPrice: Number(model.basePrice),
      quantity,
    });

    setAddedFeedback({
      quantity: result.addedItem.quantity,
      capped: result.capped,
      filamentName: selectedFilament.name,
    });
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <div className="mb-6 h-4 w-64 animate-pulse rounded bg-slate-200/80" />
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="h-[400px] animate-pulse rounded-2xl bg-slate-200/80 lg:col-span-7 lg:h-[520px]" />
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-5">
            <div className="h-5 w-32 animate-pulse rounded bg-slate-200/80" />
            <div className="h-8 w-3/4 animate-pulse rounded bg-slate-200/80" />
            <div className="h-9 w-36 animate-pulse rounded bg-slate-200/80" />
            <div className="h-16 w-full animate-pulse rounded bg-slate-200/80" />
            <div className="grid grid-cols-3 gap-2">
              <div className="h-16 animate-pulse rounded-xl bg-slate-200/80" />
              <div className="h-16 animate-pulse rounded-xl bg-slate-200/80" />
              <div className="h-16 animate-pulse rounded-xl bg-slate-200/80" />
            </div>
            <div className="h-24 animate-pulse rounded-xl bg-slate-200/80" />
            <div className="h-12 animate-pulse rounded-xl bg-slate-200/80" />
          </div>
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center px-4 py-20 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
          <FileQuestion className="h-7 w-7" />
        </div>
        <h1 className="mt-5 text-2xl font-bold text-slate-900">Produsul nu a fost găsit</h1>
        <p className="mt-2 text-sm text-slate-600">
          Modelul solicitat nu există sau nu mai este disponibil în catalog.
        </p>
        <Link
          to="/catalog"
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Înapoi la catalog
        </Link>
      </div>
    );
  }

  if (error || !model) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16">
        <div className="flex flex-col items-center rounded-2xl border border-rose-200 bg-rose-50/70 px-6 py-12 text-center">
          <p className="text-sm font-semibold text-rose-800">
            {error || 'Nu am putut încărca produsul.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleRetryModel}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50"
            >
              <RefreshCw className="h-4 w-4" />
              Încearcă din nou
            </button>
            <Link
              to="/catalog"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700"
            >
              Înapoi la catalog
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      {/* Breadcrumb Navigation */}
      <nav aria-label="Breadcrumb" className="mb-6">
        <ol className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-500 sm:text-sm">
          <li>
            <Link to="/" className="transition hover:text-brand-700">
              Acasă
            </Link>
          </li>
          <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
          <li>
            <Link to="/catalog" className="transition hover:text-brand-700">
              Catalog
            </Link>
          </li>
          <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
          <li>
            <Link
              to={`/catalog?category=${encodeURIComponent(model.category)}`}
              className="transition hover:text-brand-700"
            >
              {model.category}
            </Link>
          </li>
          <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
          <li className="truncate font-semibold text-slate-900">{model.title}</li>
        </ol>
      </nav>

      {/* Split Product Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start lg:gap-8">
        {/* Left: Interactive 3D Viewer */}
        <div className="space-y-3 lg:sticky lg:top-20 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs sm:p-4">
            <ModelViewer3D
              source={model.stlFilePath}
              fileFormat={model.fileFormat || 'stl'}
              colorHex={selectedFilament?.colorHex || '#1d4ed8'}
              scalePercentage={100}
              className="h-[360px] sm:h-[460px] lg:h-[520px]"
              emptyMessage="Modelul 3D nu este disponibil pentru previzualizare."
            />

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600">
              {selectedFilament ? (
                <span className="inline-flex items-center gap-2 font-medium">
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-slate-300"
                    style={{ backgroundColor: selectedFilament.colorHex }}
                    aria-hidden="true"
                  />
                  Previzualizare în{' '}
                  <strong className="font-semibold text-slate-800">
                    {selectedFilament.materialType} · {selectedFilament.name}
                  </strong>
                </span>
              ) : (
                <span>Previzualizare 3D interactivă</span>
              )}
              <span className="text-[11px] text-slate-500">
                Piesa se printează la comandă în culoarea aleasă
              </span>
            </div>
          </div>
        </div>

        {/* Right: Product Info, Specs, Filament Picker & Cart */}
        <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 lg:col-span-5">
          {/* Badges & Title */}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={`/catalog?category=${encodeURIComponent(model.category)}`}
                className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700 transition hover:bg-brand-100"
              >
                {model.category}
              </Link>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                Printat la comandă
              </span>
            </div>

            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              {model.title}
            </h1>

            <div className="mt-4">
              <p className="tabular-nums text-3xl font-extrabold text-slate-900">
                {formatRon(model.basePrice)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Preț per bucată · același preț pentru orice filament disponibil
              </p>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-slate-600">{model.description}</p>
          </div>

          {/* Specifications Grid */}
          <div className="grid grid-cols-3 gap-2.5 border-t border-slate-100 pt-5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                <Ruler className="h-3.5 w-3.5" />
                Dimensiuni
              </div>
              <p className="tabular-nums mt-1 text-xs font-bold leading-snug text-slate-900">
                {formatDimensions(model.dimensionsMm)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                <Scale className="h-3.5 w-3.5" />
                Greutate est.
              </div>
              <p className="tabular-nums mt-1 text-sm font-bold text-slate-900">
                {formatWeight(model.estimatedWeightG)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                <Clock className="h-3.5 w-3.5" />
                Timp est.
              </div>
              <p className="tabular-nums mt-1 text-sm font-bold text-slate-900">
                {formatDuration(model.estimatedTimeSec)}
              </p>
            </div>
          </div>

          {/* Filament Color Picker */}
          <section className="space-y-2.5 border-t border-slate-100 pt-5">
            <h2 className="text-sm font-bold text-slate-900">Alege filamentul și culoarea</h2>
            <FilamentPicker
              filaments={filaments}
              selectedFilamentId={selectedFilamentId}
              onSelect={(filament) => {
                setSelectedFilamentId(filament.id);
                setAddedFeedback(null);
              }}
              loading={filamentsLoading}
              error={filamentsError}
              onRetry={handleRetryFilaments}
              showAllMaterialTabs={false}
            />
          </section>

          {/* Quantity & Add to Cart */}
          <section className="space-y-4 border-t border-slate-100 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <label htmlFor="product-qty" className="block text-xs font-medium text-slate-500">
                  Cantitate
                </label>
                <QuantitySelector
                  id="product-qty"
                  value={quantity}
                  onChange={(nextQty) => {
                    setQuantity(nextQty);
                    setAddedFeedback(null);
                  }}
                />
              </div>

              <div className="text-right">
                <span className="block text-xs font-medium text-slate-500">Subtotal</span>
                <span className="tabular-nums text-xl font-extrabold text-slate-900">
                  {formatRon(Number(model.basePrice) * quantity)}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={!selectedFilament}
              onClick={handleAddToCart}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent-600 px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-accent-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ShoppingCart className="h-4 w-4" />
              Adaugă în coș
            </button>

            {addedFeedback && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs text-emerald-800">
                <span className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  {addedFeedback.capped
                    ? `Adăugat (limitat la max. ${MAX_CART_ITEM_QUANTITY} buc. în coș).`
                    : `Adăugat în coș (${addedFeedback.quantity} buc., ${addedFeedback.filamentName}).`}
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

            <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
              <PhoneCall className="h-3.5 w-3.5 shrink-0 text-brand-600" />
              <span>Confirmare telefonică înainte de printare · Fără plată online în avans</span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
