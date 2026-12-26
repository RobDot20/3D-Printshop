import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  ArrowRight,
  Layers,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import CatalogThumbnail from '../components/CatalogThumbnail.jsx';
import { apiGet } from '../lib/api.js';
import { formatDimensions, formatRon, formatWeight } from '../lib/format.js';

const SORT_OPTIONS = [
  { value: 'popular', label: 'Populare' },
  { value: 'price_asc', label: 'Preț crescător' },
  { value: 'price_desc', label: 'Preț descrescător' },
  { value: 'newest', label: 'Cele mai noi' },
];

const VALID_SORT_VALUES = new Set(SORT_OPTIONS.map((opt) => opt.value));

function formatResultCount(count) {
  if (count === 1) return '1 model';
  return `${count} modele`;
}

function deriveCategoryStats(allItems) {
  const map = new Map();
  for (const item of allItems) {
    if (!item?.category) continue;
    map.set(item.category, (map.get(item.category) || 0) + 1);
  }
  const categories = Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0], 'ro'))
    .map(([name, count]) => ({ name, count }));
  return { total: allItems.length, categories };
}

export default function CatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const urlSearch = searchParams.get('search') || '';
  const urlCategory = searchParams.get('category') || '';
  const rawSort = searchParams.get('sort') || 'popular';
  const urlSort = VALID_SORT_VALUES.has(rawSort) ? rawSort : 'popular';

  const [searchInput, setSearchInput] = useState(urlSearch);
  const [prevUrlSearch, setPrevUrlSearch] = useState(urlSearch);
  if (urlSearch !== prevUrlSearch) {
    setPrevUrlSearch(urlSearch);
    setSearchInput(urlSearch);
  }

  // Stable category index loaded once so filtering doesn't hide sibling categories
  const [categoryStats, setCategoryStats] = useState({ total: 0, categories: [] });

  // Filtered catalog results
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  // Only fetch a separate unfiltered index if landing directly on a filtered URL
  useEffect(() => {
    if (!urlCategory && !urlSearch) {
      return undefined;
    }
    const controller = new AbortController();
    apiGet('/api/catalog', {
      params: { limit: 50 },
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        const allItems = Array.isArray(data?.items) ? data.items : [];
        setCategoryStats(deriveCategoryStats(allItems));
      })
      .catch(() => {
        // Non-blocking: grid request handles errors
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounce live search typing into URL ?search=
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === urlSearch.trim()) {
      return undefined;
    }

    const timerId = window.setTimeout(() => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (trimmed) {
            next.set('search', trimmed);
          } else {
            next.delete('search');
          }
          return next;
        },
        { replace: true },
      );
    }, 250);

    return () => window.clearTimeout(timerId);
  }, [searchInput, urlSearch, setSearchParams]);

  // Fetch filtered catalog items whenever URL filters change
  useEffect(() => {
    const controller = new AbortController();

    apiGet('/api/catalog', {
      params: {
        category: urlCategory || undefined,
        search: urlSearch || undefined,
        sort: urlSort,
        limit: 50,
      },
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        const nextItems = Array.isArray(data?.items) ? data.items : [];
        setItems(nextItems);
        if (!urlCategory && !urlSearch) {
          setCategoryStats(deriveCategoryStats(nextItems));
        }
        setError('');
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        setError(err?.message || 'Nu am putut încărca catalogul de modele 3D.');
        setLoading(false);
      });

    return () => controller.abort();
  }, [urlCategory, urlSearch, urlSort, reloadToken]);

  const updateFilter = (key, value) => {
    setLoading(true);
    setError('');
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value && (key !== 'sort' || value !== 'popular')) {
        next.set(key, value);
      } else {
        next.delete(key);
      }
      return next;
    });
  };

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const trimmed = searchInput.trim();
    updateFilter('search', trimmed);
  };

  const handleClearSearch = () => {
    setSearchInput('');
    if (urlSearch) {
      updateFilter('search', '');
    }
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setLoading(true);
    setError('');
    setSearchParams(new URLSearchParams());
  };

  const handleRetry = () => {
    setLoading(true);
    setError('');
    setReloadToken((prev) => prev + 1);
  };

  const hasActiveFilters = Boolean(urlSearch || urlCategory);

  const visibleCategories = useMemo(() => {
    if (!urlCategory || categoryStats.categories.some((cat) => cat.name === urlCategory)) {
      return categoryStats.categories;
    }
    return [...categoryStats.categories, { name: urlCategory, count: items.length }];
  }, [categoryStats.categories, urlCategory, items.length]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      {/* Page Header */}
      <div className="mb-6 flex flex-col gap-3 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
            <Layers className="h-3.5 w-3.5" />
            Printate la comandă
          </span>
          <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Catalog Modele 3D
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">
            Modele preconfigurate pe care nu trebuie să le încarci sau să le feliezi. Fiecare
            piesă este printată la comandă în filamentul și culoarea aleasă de tine.
          </p>
        </div>

        <Link
          to="/print-custom"
          className="inline-flex w-fit shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700 sm:text-sm"
        >
          <Upload className="h-4 w-4 text-brand-600" />
          Ai propriul .STL / .3MF?
        </Link>
      </div>

      {/* Mobile Scrollable Category Chips */}
      {visibleCategories.length > 0 && (
        <div
          className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 lg:hidden"
          aria-label="Categorii modele"
        >
          <button
            type="button"
            onClick={() => updateFilter('category', '')}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
              !urlCategory
                ? 'border-brand-600 bg-brand-600 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300'
            }`}
          >
            Toate {categoryStats.total > 0 ? `(${categoryStats.total})` : ''}
          </button>
          {visibleCategories.map((cat) => {
            const isActive = urlCategory === cat.name;
            return (
              <button
                key={cat.name}
                type="button"
                onClick={() => updateFilter('category', cat.name)}
                className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300'
                }`}
              >
                {cat.name} ({cat.count})
              </button>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Desktop Category Sidebar */}
        <aside className="hidden lg:sticky lg:top-20 lg:col-span-3 lg:block">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
              <SlidersHorizontal className="h-4 w-4 text-brand-600" />
              Categorii
            </div>

            <nav aria-label="Filtrare categorii" className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => updateFilter('category', '')}
                className={`flex items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-medium transition ${
                  !urlCategory
                    ? 'bg-brand-50 font-semibold text-brand-700'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>Toate modelele</span>
                {categoryStats.total > 0 && (
                  <span className="tabular-nums rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                    {categoryStats.total}
                  </span>
                )}
              </button>

              {visibleCategories.map((cat) => {
                const isActive = urlCategory === cat.name;
                return (
                  <button
                    key={cat.name}
                    type="button"
                    onClick={() => updateFilter('category', cat.name)}
                    className={`flex items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-medium transition ${
                      isActive
                        ? 'bg-brand-50 font-semibold text-brand-700'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="truncate">{cat.name}</span>
                    <span className="tabular-nums rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                      {cat.count}
                    </span>
                  </button>
                );
              })}
            </nav>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" />
                Resetează filtrele
              </button>
            )}
          </div>
        </aside>

        {/* Main Content Area: Toolbar + Product Grid */}
        <div className="space-y-5 lg:col-span-9">
          {/* Top Search, Count & Sort Bar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <form
                onSubmit={handleSearchSubmit}
                className="relative flex-1 sm:max-w-md"
                role="search"
              >
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Caută după nume sau descriere..."
                  aria-label="Caută în catalog"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pr-9 pl-9 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    aria-label="Șterge căutarea"
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </form>

              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <span className="tabular-nums text-xs font-medium text-slate-500 sm:text-sm">
                  {loading ? 'Se caută...' : formatResultCount(items.length)}
                </span>

                <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                  <span className="hidden sm:inline">Sortează:</span>
                  <select
                    aria-label="Sortează modelele"
                    value={urlSort}
                    onChange={(e) => updateFilter('sort', e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 sm:text-sm"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {/* Active Filter Chips */}
            {hasActiveFilters && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <span className="text-xs font-medium text-slate-500">Filtre active:</span>
                {urlCategory && (
                  <button
                    type="button"
                    onClick={() => updateFilter('category', '')}
                    className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 transition hover:bg-brand-100"
                  >
                    <span>Categorie: {urlCategory}</span>
                    <X className="h-3 w-3" />
                  </button>
                )}
                {urlSearch && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 transition hover:bg-brand-100"
                  >
                    <span>Căutare: „{urlSearch}”</span>
                    <X className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="text-xs font-semibold text-slate-500 underline underline-offset-2 hover:text-slate-800"
                >
                  Resetează tot
                </button>
              </div>
            )}
          </div>

          {/* Product Grid States (Static thumbnails only — zero WebGL) */}
          {loading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div
                  key={idx}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                >
                  <div className="aspect-[4/3] animate-pulse bg-slate-200/80" />
                  <div className="space-y-3 p-4">
                    <div className="h-3.5 w-20 animate-pulse rounded bg-slate-200/80" />
                    <div className="h-5 w-3/4 animate-pulse rounded bg-slate-200/80" />
                    <div className="h-3.5 w-1/2 animate-pulse rounded bg-slate-200/80" />
                    <div className="flex items-center justify-between pt-2">
                      <div className="h-6 w-20 animate-pulse rounded bg-slate-200/80" />
                      <div className="h-8 w-28 animate-pulse rounded-lg bg-slate-200/80" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-rose-200 bg-rose-50/70 px-6 py-12 text-center">
              <p className="text-sm font-semibold text-rose-800">{error}</p>
              <button
                type="button"
                onClick={handleRetry}
                className="mt-4 inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50"
              >
                <RefreshCw className="h-4 w-4" />
                Încearcă din nou
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                <Layers className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-base font-bold text-slate-900">
                {hasActiveFilters
                  ? 'Nu am găsit modele pentru filtrele alese'
                  : 'Catalogul nu conține încă modele active'}
              </h2>
              <p className="mt-1.5 max-w-md text-sm text-slate-600">
                {hasActiveFilters
                  ? 'Încearcă să modifici termenul căutat sau să elimini categoria selectată.'
                  : 'Poți încărca propriul fișier .STL sau .3MF pentru o ofertă instant.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    Resetează filtrele
                  </button>
                )}
                <Link
                  to="/print-custom"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700"
                >
                  <Upload className="h-4 w-4" />
                  Printare Custom
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((item) => (
                <Link
                  key={item.id || item.slug}
                  to={`/catalog/${item.slug}`}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs transition duration-200 hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md"
                >
                  <div className="relative aspect-[4/3] overflow-hidden border-b border-slate-100 bg-slate-100">
                    <CatalogThumbnail src={item.thumbnailUrl} alt={item.title} />
                    <span className="absolute top-2.5 left-2.5 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 shadow-2xs backdrop-blur-xs">
                      Printat la comandă
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col p-4">
                    <span className="text-xs font-semibold text-brand-700">{item.category}</span>
                    <h2 className="mt-1 line-clamp-2 text-base font-bold text-slate-900 group-hover:text-brand-700">
                      {item.title}
                    </h2>
                    <p className="mt-1.5 text-xs text-slate-500">
                      {formatDimensions(item.dimensionsMm)} · {formatWeight(item.estimatedWeightG)}
                    </p>

                    <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                      <span className="tabular-nums text-lg font-extrabold text-slate-900">
                        {formatRon(item.basePrice)}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-xl bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 transition group-hover:bg-brand-600 group-hover:text-white">
                        Vezi produsul
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
