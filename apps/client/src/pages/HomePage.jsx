import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  Layers,
  Maximize2,
  PackageSearch,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { PRINTER_BED_MM } from '@printshop/shared';
import CatalogThumbnail from '../components/CatalogThumbnail.jsx';
import { apiGet } from '../lib/api.js';
import { formatDimensions, formatRon, formatWeight } from '../lib/format.js';

const STEPS = [
  {
    number: '1',
    title: 'Încarci sau alegi modelul',
    description:
      'Încarci propriul fișier .STL / .3MF pentru calcul instant sau selectezi un model preconfigurat din catalog și culoarea de filament.',
  },
  {
    number: '2',
    title: 'Trimiți cererea de comandă',
    description:
      'Adaugi piesele în coș și completezi datele de contact. Nu ai nevoie de cont și nu se percepe plata online în avans.',
  },
  {
    number: '3',
    title: 'Confirmăm telefonic & printăm',
    description:
      'Te contactăm telefonic pentru confirmarea finală, printăm piesele la comandă și le livrăm prin curier sau ridicare personală.',
  },
];

export default function HomePage() {
  const [featured, setFeatured] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    apiGet('/api/catalog', {
      params: { featured: 'true', limit: 4 },
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) {
          setFeatured(Array.isArray(data?.items) ? data.items : []);
          setError('');
          setLoading(false);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') {
          return;
        }
        setError(err?.message || 'Nu am putut încărca modelele populare.');
        setLoading(false);
      });
    return () => controller.abort();
  }, [reloadToken]);

  const handleRetry = () => {
    setLoading(true);
    setError('');
    setReloadToken((prev) => prev + 1);
  };

  return (
    <div className="pb-16">
      {/* Hero Banner */}
      <section className="border-b border-slate-200 bg-gradient-to-b from-white via-white to-brand-50/40">
        <div className="mx-auto max-w-7xl px-4 pt-10 pb-12 sm:px-6 sm:pt-14 sm:pb-16 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3.5 py-1 text-xs font-semibold text-brand-700">
              <Sparkles className="h-3.5 w-3.5" />
              Atelier de printare 3D la comandă · România
            </span>

            <h1 className="mt-5 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl sm:leading-[1.12]">
              Imprimare 3D de calitate, livrare rapidă în România
            </h1>

            <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg">
              Încarcă propriul fișier <strong className="font-semibold text-slate-800">.STL</strong> sau{' '}
              <strong className="font-semibold text-slate-800">.3MF</strong> pentru preț estimat instant,
              sau alege un model preconfigurat din catalog — printat la comandă în culoarea dorită, fără să faci slicing.
            </p>

            {/* Trust Strip Chips */}
            <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5 text-xs font-medium text-slate-700 sm:text-sm">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 shadow-2xs">
                <PhoneCall className="h-3.5 w-3.5 text-brand-600" />
                Confirmare telefonică
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 shadow-2xs">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Fără plată online în avans
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 shadow-2xs">
                <Maximize2 className="h-3.5 w-3.5 text-accent-600" />
                Volum {PRINTER_BED_MM.x} × {PRINTER_BED_MM.y} × {PRINTER_BED_MM.z} mm
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 shadow-2xs">
                PLA · PETG · ABS · TPU · ASA
              </span>
            </div>
          </div>

          {/* 3 Prominent Graphic Navigation Cards */}
          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-3 lg:mt-12">
            {/* Card 1: Custom Print */}
            <Link
              to="/print-custom"
              className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md"
            >
              <div className="flex h-28 items-center justify-center rounded-xl bg-gradient-to-br from-brand-50 to-blue-100/80 transition group-hover:from-brand-100/80 group-hover:to-blue-100">
                <svg
                  viewBox="0 0 120 80"
                  className="h-20 w-auto"
                  aria-hidden="true"
                >
                  <rect
                    x="18"
                    y="58"
                    width="84"
                    height="8"
                    rx="4"
                    fill="#bfdbfe"
                  />
                  <path
                    d="M60 12L86 27V55L60 70L34 55V27L60 12Z"
                    fill="#dbeafe"
                    stroke="#1d4ed8"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M60 41L86 27M60 41L34 27M60 41V70"
                    stroke="#1d4ed8"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx="90" cy="22" r="14" fill="#1d4ed8" />
                  <path
                    d="M90 28V16M85 21L90 16L95 21"
                    stroke="#ffffff"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <div className="mt-5 flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 text-white">
                  <Upload className="h-4 w-4" />
                </span>
                <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
                  .STL &amp; .3MF
                </span>
              </div>
              <h2 className="mt-3 text-xl font-bold text-slate-900">
                Printare 3D la Comandă
              </h2>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">
                Încarcă fișierul tău .STL sau .3MF, previzualizează-l 3D pe platan, alege materialul și primește prețul estimat instant.
              </p>
              <div className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 transition group-hover:text-brand-700">
                Configurează printul
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
              </div>
            </Link>

            {/* Card 2: Pre-Configured Catalog */}
            <Link
              to="/catalog"
              className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-accent-500/50 hover:shadow-md"
            >
              <div className="flex h-28 items-center justify-center rounded-xl bg-gradient-to-br from-orange-50 to-amber-100/80 transition group-hover:from-orange-100/80 group-hover:to-amber-100">
                <svg
                  viewBox="0 0 120 80"
                  className="h-20 w-auto"
                  aria-hidden="true"
                >
                  <rect x="16" y="14" width="26" height="24" rx="5" fill="#ffffff" stroke="#fdba74" strokeWidth="2" />
                  <circle cx="29" cy="26" r="6" fill="#f97316" fillOpacity="0.85" />
                  <rect x="47" y="14" width="26" height="24" rx="5" fill="#ffffff" stroke="#fdba74" strokeWidth="2" />
                  <path d="M60 19L67 23V31L60 35L53 31V23L60 19Z" fill="#ea580c" fillOpacity="0.8" />
                  <rect x="78" y="14" width="26" height="24" rx="5" fill="#ffffff" stroke="#fdba74" strokeWidth="2" />
                  <rect x="85" y="21" width="12" height="10" rx="2" fill="#1d4ed8" fillOpacity="0.8" />
                  <rect x="16" y="44" width="88" height="22" rx="6" fill="#ffffff" stroke="#fed7aa" strokeWidth="2" />
                  <circle cx="30" cy="55" r="5" fill="#1e293b" />
                  <circle cx="44" cy="55" r="5" fill="#ea580c" />
                  <circle cx="58" cy="55" r="5" fill="#1d4ed8" />
                  <circle cx="72" cy="55" r="5" fill="#10b981" />
                  <rect x="83" y="51" width="14" height="8" rx="4" fill="#ea580c" />
                </svg>
              </div>
              <div className="mt-5 flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-accent-600 text-white">
                  <Layers className="h-4 w-4" />
                </span>
                <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-xs font-semibold text-accent-700">
                  Printate la comandă
                </span>
              </div>
              <h2 className="mt-3 text-xl font-bold text-slate-900">
                Catalog Modele 3D
              </h2>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">
                Alege din modelele noastre preconfigurate, fără să încarci fișiere sau să faci slicing. Selectezi culoarea, vezi preview 3D și noi îl printăm pentru tine.
              </p>
              <div className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-accent-600 transition group-hover:text-accent-700">
                Explorează catalogul
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
              </div>
            </Link>

            {/* Card 3: Order Lookup */}
            <Link
              to="/comanda"
              className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md"
            >
              <div className="flex h-28 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-50 to-teal-100/75 transition group-hover:from-emerald-100/80 group-hover:to-teal-100">
                <svg
                  viewBox="0 0 120 80"
                  className="h-20 w-auto"
                  aria-hidden="true"
                >
                  <rect
                    x="18"
                    y="16"
                    width="84"
                    height="48"
                    rx="10"
                    fill="#ffffff"
                    stroke="#6ee7b7"
                    strokeWidth="2"
                  />
                  <line x1="32" y1="36" x2="88" y2="36" stroke="#a7f3d0" strokeWidth="4" strokeLinecap="round" />
                  <line x1="32" y1="36" x2="62" y2="36" stroke="#059669" strokeWidth="4" strokeLinecap="round" />
                  <circle cx="32" cy="36" r="6" fill="#059669" />
                  <circle cx="60" cy="36" r="6" fill="#059669" />
                  <circle cx="88" cy="36" r="6" fill="#d1fae5" stroke="#10b981" strokeWidth="2" />
                  <rect x="30" y="48" width="60" height="8" rx="4" fill="#f1f5f9" />
                </svg>
              </div>
              <div className="mt-5 flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white">
                  <PackageSearch className="h-4 w-4" />
                </span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  Cod ORD-XXXXXX
                </span>
              </div>
              <h2 className="mt-3 text-xl font-bold text-slate-900">
                Verifică Comanda
              </h2>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">
                Introdu codul comenzii și telefonul sau emailul pentru a urmări statusul printării și a inspecta modelele 3D comandate.
              </p>
              <div className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 transition group-hover:text-emerald-800">
                Urmărește comanda
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
              </div>
            </Link>
          </div>
        </div>
      </section>

      {/* How It Works Strip */}
      <section className="mx-auto max-w-7xl px-4 pt-12 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              Cum funcționează
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Simplu și transparent — în 3 pași de la model la piesa printată.
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
          {STEPS.map((step) => (
            <div
              key={step.number}
              className="flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
            >
              <span className="tabular-nums flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-base font-bold text-white">
                {step.number}
              </span>
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {step.title}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  {step.description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Featured Catalog Preview */}
      <section className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              Modele populare din catalog
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Preconfigurate, printate la comandă în culoarea și filamentul ales de tine.
            </p>
          </div>
          <Link
            to="/catalog"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 transition hover:text-brand-700"
          >
            Vezi tot catalogul
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-6">
          {loading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                >
                  <div className="aspect-[4/3] animate-pulse bg-slate-200/80" />
                  <div className="space-y-3 p-4">
                    <div className="h-4 w-24 animate-pulse rounded bg-slate-200/80" />
                    <div className="h-5 w-3/4 animate-pulse rounded bg-slate-200/80" />
                    <div className="h-4 w-1/2 animate-pulse rounded bg-slate-200/80" />
                    <div className="flex items-center justify-between pt-2">
                      <div className="h-6 w-20 animate-pulse rounded bg-slate-200/80" />
                      <div className="h-8 w-24 animate-pulse rounded-lg bg-slate-200/80" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-rose-200 bg-rose-50/70 px-6 py-10 text-center">
              <p className="text-sm font-medium text-rose-800">{error}</p>
              <button
                type="button"
                onClick={handleRetry}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-rose-700 border border-rose-200 transition hover:bg-rose-50"
              >
                <RefreshCw className="h-4 w-4" />
                Încearcă din nou
              </button>
            </div>
          ) : featured.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center">
              <p className="text-sm text-slate-600">
                Momentan nu există modele promovate în catalog.
              </p>
              <Link
                to="/print-custom"
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700"
              >
                Încarcă propriul model 3D
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {featured.map((item) => (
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
                    <span className="text-xs font-medium text-brand-700">
                      {item.category}
                    </span>
                    <h3 className="mt-1 line-clamp-2 text-base font-semibold text-slate-900 group-hover:text-brand-700">
                      {item.title}
                    </h3>
                    <p className="mt-1.5 text-xs text-slate-500">
                      {formatDimensions(item.dimensionsMm)} · {formatWeight(item.estimatedWeightG)}
                    </p>

                    <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                      <span className="tabular-nums text-lg font-bold text-slate-900">
                        {formatRon(item.basePrice)}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs font-semibold text-brand-700 transition group-hover:bg-brand-600 group-hover:text-white">
                        Vezi detalii
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
