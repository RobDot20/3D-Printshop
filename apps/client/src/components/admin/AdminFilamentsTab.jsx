import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Thermometer,
  X,
} from 'lucide-react';
import { SUPPORTED_MATERIALS } from '@printshop/shared';
import { apiGet, apiPatch, apiPost } from '../../lib/api.js';

const MATERIAL_DEFAULTS = {
  PLA: { densityGPerCm3: '1.24', nozzleTempC: '210', bedTempC: '60' },
  PETG: { densityGPerCm3: '1.27', nozzleTempC: '240', bedTempC: '80' },
  ABS: { densityGPerCm3: '1.04', nozzleTempC: '245', bedTempC: '100' },
  TPU: { densityGPerCm3: '1.21', nozzleTempC: '225', bedTempC: '50' },
  ASA: { densityGPerCm3: '1.07', nozzleTempC: '250', bedTempC: '100' },
};

const ppgFormatter = new Intl.NumberFormat('ro-RO', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

const densityFormatter = new Intl.NumberFormat('ro-RO', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatPricePerGram(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return `${ppgFormatter.format(num)} RON/g`;
}

const EMPTY_FORM = {
  name: '',
  brand: '',
  materialType: 'PLA',
  colorHex: '#2563EB',
  pricePerGram: '0.15',
  densityGPerCm3: '1.24',
  nozzleTempC: '210',
  bedTempC: '60',
  spoolWeightG: '1000',
  inStock: true,
};

function buildFormFromFilament(filament) {
  return {
    name: filament?.name || '',
    brand: filament?.brand || '',
    materialType: filament?.materialType || 'PLA',
    colorHex: filament?.colorHex || '#2563EB',
    pricePerGram:
      filament?.pricePerGram !== undefined && filament?.pricePerGram !== null
        ? String(filament.pricePerGram)
        : '0.15',
    densityGPerCm3:
      filament?.densityGPerCm3 !== undefined && filament?.densityGPerCm3 !== null
        ? String(filament.densityGPerCm3)
        : '1.24',
    nozzleTempC:
      filament?.nozzleTempC !== undefined && filament?.nozzleTempC !== null
        ? String(filament.nozzleTempC)
        : '210',
    bedTempC:
      filament?.bedTempC !== undefined && filament?.bedTempC !== null
        ? String(filament.bedTempC)
        : '60',
    spoolWeightG:
      filament?.spoolWeightG !== undefined && filament?.spoolWeightG !== null
        ? String(filament.spoolWeightG)
        : '1000',
    inStock: Boolean(filament?.inStock),
  };
}

export default function AdminFilamentsTab({ onSessionExpired }) {
  const [filaments, setFilaments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState(null);

  const [materialFilter, setMaterialFilter] = useState('ALL');

  const [formOpen, setFormOpen] = useState(false);
  const [editingFilament, setEditingFilament] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [togglingIds, setTogglingIds] = useState({});
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    apiGet('/api/admin/filaments', { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setFilaments(Array.isArray(data?.items) ? data.items : []);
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
        setError(err?.message || 'Nu s-au putut încărca filamentele.');
        setLoading(false);
        setRefreshing(false);
      });

    return () => controller.abort();
  }, [reloadToken, onSessionExpired]);

  const handleRefreshFilaments = ({ silent = false } = {}) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError('');
    setReloadToken((prev) => prev + 1);
  };

  const inStockCount = useMemo(() => filaments.filter((f) => f.inStock).length, [filaments]);

  const filteredFilaments = useMemo(() => {
    if (materialFilter === 'ALL') return filaments;
    return filaments.filter((f) => f.materialType === materialFilter);
  }, [filaments, materialFilter]);

  const openCreateForm = () => {
    setEditingFilament(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setFormOpen(true);
  };

  const openEditForm = (filament) => {
    setEditingFilament(filament);
    setForm(buildFormFromFilament(filament));
    setFormError('');
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingFilament(null);
    setFormError('');
  };

  const updateField = (field, value) => {
    setForm((prev) => {
      if (field === 'materialType' && !editingFilament) {
        const defaults = MATERIAL_DEFAULTS[value];
        if (defaults) {
          return {
            ...prev,
            materialType: value,
            densityGPerCm3: defaults.densityGPerCm3,
            nozzleTempC: defaults.nozzleTempC,
            bedTempC: defaults.bedTempC,
          };
        }
      }
      return { ...prev, [field]: value };
    });
    if (formError) setFormError('');
  };

  const handleToggleStock = async (filament) => {
    setTogglingIds((prev) => ({ ...prev, [filament.id]: true }));
    setBanner(null);

    try {
      const updated = await apiPatch(`/api/admin/filaments/${encodeURIComponent(filament.id)}`, {
        inStock: !filament.inStock,
      });
      setFilaments((prev) => prev.map((f) => (f.id === filament.id ? updated : f)));
      setBanner({
        type: 'success',
        text: `${updated.brand} ${updated.name} (${updated.materialType}) este acum ${
          updated.inStock ? 'în stoc' : 'epuizat'
        }.`,
      });
    } catch (err) {
      if (err?.status === 401) {
        onSessionExpired?.();
        return;
      }
      setBanner({
        type: 'error',
        text: err?.message || 'Nu s-a putut actualiza stocul filamentului.',
      });
    } finally {
      setTogglingIds((prev) => ({ ...prev, [filament.id]: false }));
    }
  };

  const handleSubmitForm = async (event) => {
    event.preventDefault();
    if (saving) return;

    const name = form.name.trim();
    const brand = form.brand.trim();
    const materialType = form.materialType.trim().toUpperCase();
    const colorHex = form.colorHex.trim();
    const pricePerGram = Number.parseFloat(form.pricePerGram);
    const densityGPerCm3 = Number.parseFloat(form.densityGPerCm3);
    const nozzleTempC = Number.parseInt(form.nozzleTempC, 10);
    const bedTempC = Number.parseInt(form.bedTempC, 10);
    const spoolWeightG = Number.parseInt(form.spoolWeightG, 10);

    if (!name || !brand) {
      setFormError('Numele și brandul filamentului sunt obligatorii.');
      return;
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(colorHex)) {
      setFormError('Codul de culoare trebuie să fie în format #RRGGBB (ex: #FF6B00).');
      return;
    }
    if (!Number.isFinite(pricePerGram) || pricePerGram <= 0) {
      setFormError('Prețul per gram (RON/g) trebuie să fie un număr pozitiv.');
      return;
    }
    if (!Number.isFinite(densityGPerCm3) || densityGPerCm3 <= 0) {
      setFormError('Densitatea (g/cm³) trebuie să fie un număr pozitiv.');
      return;
    }
    if (!Number.isFinite(nozzleTempC) || nozzleTempC <= 0) {
      setFormError('Temperatura duzei (°C) trebuie să fie un număr pozitiv.');
      return;
    }
    if (!Number.isFinite(bedTempC) || bedTempC < 0) {
      setFormError('Temperatura patului (°C) trebuie să fie >= 0.');
      return;
    }
    if (!Number.isFinite(spoolWeightG) || spoolWeightG <= 0) {
      setFormError('Greutatea rolei (g) trebuie să fie un număr pozitiv.');
      return;
    }

    const payload = {
      name,
      brand,
      materialType,
      colorHex: colorHex.toUpperCase(),
      pricePerGram,
      densityGPerCm3,
      nozzleTempC,
      bedTempC,
      spoolWeightG,
      inStock: Boolean(form.inStock),
    };

    setSaving(true);
    setFormError('');
    setBanner(null);

    try {
      if (editingFilament) {
        const updated = await apiPatch(
          `/api/admin/filaments/${encodeURIComponent(editingFilament.id)}`,
          payload,
        );
        setFilaments((prev) =>
          prev
            .map((f) => (f.id === editingFilament.id ? updated : f))
            .sort(
              (a, b) =>
                a.materialType.localeCompare(b.materialType) ||
                a.name.localeCompare(b.name, 'ro'),
            ),
        );
        setBanner({ type: 'success', text: `Filamentul „${updated.name}” a fost actualizat.` });
      } else {
        const created = await apiPost('/api/admin/filaments', payload);
        setFilaments((prev) =>
          [...prev, created].sort(
            (a, b) =>
              a.materialType.localeCompare(b.materialType) || a.name.localeCompare(b.name, 'ro'),
          ),
        );
        setBanner({ type: 'success', text: `Filamentul „${created.name}” a fost adăugat.` });
      }
      closeForm();
    } catch (err) {
      if (err?.status === 401) {
        onSessionExpired?.();
        return;
      }
      setFormError(err?.message || 'Nu s-a putut salva filamentul.');
    } finally {
      setSaving(false);
    }
  };

  const validPickerColor = /^#[0-9a-fA-F]{6}$/.test(form.colorHex) ? form.colorHex : '#2563eb';

  return (
    <section className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMaterialFilter('ALL')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              materialFilter === 'ALL'
                ? 'border-brand-600 bg-brand-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700'
            }`}
          >
            <span>Toate</span>
            <span
              className={`tabular-nums rounded-full px-1.5 text-[11px] font-bold ${
                materialFilter === 'ALL'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-200/80 text-slate-600'
              }`}
            >
              {filaments.length}
            </span>
          </button>

          {SUPPORTED_MATERIALS.map((mat) => {
            const count = filaments.filter((f) => f.materialType === mat).length;
            const isActive = materialFilter === mat;
            return (
              <button
                key={mat}
                type="button"
                onClick={() => setMaterialFilter(mat)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700'
                }`}
              >
                <span>{mat}</span>
                <span
                  className={`tabular-nums rounded-full px-1.5 text-[11px] font-bold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-600'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}

          <span className="ml-1 hidden text-xs text-slate-500 md:inline">
            ({inStockCount} în stoc din {filaments.length})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleRefreshFilaments({ silent: true })}
            disabled={refreshing || loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Reîmprospătează
          </button>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-brand-700 sm:text-sm"
          >
            <Plus className="h-4 w-4" />
            Adaugă filament
          </button>
        </div>
      </div>

      {/* Banner */}
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm font-medium ${
            banner.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'error' ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Închide mesajul"
            className="rounded-lg p-1 opacity-70 transition hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Add / Edit Filament Form */}
      {formOpen && (
        <div className="rounded-2xl border border-brand-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="mb-5 flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {editingFilament
                  ? `Editează filament: ${editingFilament.name}`
                  : 'Adaugă rolă nouă de filament'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Filamentele marcate „În stoc” devin disponibile imediat pe /print-custom și /catalog.
              </p>
            </div>
            <button
              type="button"
              onClick={closeForm}
              aria-label="Închide formularul"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmitForm} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="filament-name"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Nume culoare / produs *
                </label>
                <input
                  id="filament-name"
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => updateField('name', e.target.value)}
                  placeholder="ex: Matte Navy Blue"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="filament-brand"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Brand *
                </label>
                <input
                  id="filament-brand"
                  type="text"
                  required
                  value={form.brand}
                  onChange={(e) => updateField('brand', e.target.value)}
                  placeholder="ex: Polymaker, Prusament, eSUN"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="filament-material"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Material *
                </label>
                <select
                  id="filament-material"
                  value={form.materialType}
                  onChange={(e) => updateField('materialType', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                >
                  {SUPPORTED_MATERIALS.map((mat) => (
                    <option key={mat} value={mat}>
                      {mat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="filament-color-hex"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Culoare (#RRGGBB) *
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Selector culoare filament"
                    value={validPickerColor}
                    onChange={(e) => updateField('colorHex', e.target.value.toUpperCase())}
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-xl border border-slate-300 bg-white p-1"
                  />
                  <input
                    id="filament-color-hex"
                    type="text"
                    required
                    value={form.colorHex}
                    onChange={(e) => updateField('colorHex', e.target.value.toUpperCase())}
                    placeholder="#2563EB"
                    maxLength={7}
                    className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold uppercase text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div>
                <label
                  htmlFor="filament-ppg"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Preț (RON/g) *
                </label>
                <input
                  id="filament-ppg"
                  type="number"
                  required
                  min="0.0001"
                  step="0.0001"
                  value={form.pricePerGram}
                  onChange={(e) => updateField('pricePerGram', e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="filament-density"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Densitate (g/cm³)
                </label>
                <input
                  id="filament-density"
                  type="number"
                  min="0.5"
                  max="3.0"
                  step="0.01"
                  value={form.densityGPerCm3}
                  onChange={(e) => updateField('densityGPerCm3', e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="filament-nozzle"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Duză (°C)
                </label>
                <input
                  id="filament-nozzle"
                  type="number"
                  min="150"
                  max="320"
                  step="5"
                  value={form.nozzleTempC}
                  onChange={(e) => updateField('nozzleTempC', e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="filament-bed"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Pat (°C)
                </label>
                <input
                  id="filament-bed"
                  type="number"
                  min="0"
                  max="130"
                  step="5"
                  value={form.bedTempC}
                  onChange={(e) => updateField('bedTempC', e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="filament-spool-weight"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Rolă (g)
                </label>
                <input
                  id="filament-spool-weight"
                  type="number"
                  min="100"
                  step="50"
                  value={form.spoolWeightG}
                  onChange={(e) => updateField('spoolWeightG', e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={form.inStock}
                onChange={(e) => updateField('inStock', e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-brand-600"
              />
              Disponibil în stoc (vizibil pentru clienți)
            </label>

            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={closeForm}
                disabled={saving}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
              >
                Anulează
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2 text-sm font-bold text-white shadow-xs transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Se salvează...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    {editingFilament ? 'Salvează modificările' : 'Adaugă filament'}
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Error State */}
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => handleRefreshFilaments()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reîncearcă
          </button>
        </div>
      )}

      {/* Filaments Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2.5 py-16 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-brand-600" />
            <p className="text-sm font-medium text-slate-600">Se încarcă lista de filamente...</p>
          </div>
        ) : filteredFilaments.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <Palette className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-bold text-slate-900">
              Nu există filamente pentru filtrul selectat
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Adaugă o rolă nouă pentru a o pune la dispoziția clienților.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    Filament & Culoare
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Brand
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Material
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Preț / gram
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Densitate
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Temperaturi
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Rolă
                  </th>
                  <th scope="col" className="px-4 py-3 text-center">
                    În stoc
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Acțiuni
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFilaments.map((filament) => {
                  const isToggling = Boolean(togglingIds[filament.id]);
                  return (
                    <tr
                      key={filament.id}
                      className={`transition hover:bg-slate-50 ${!filament.inStock ? 'opacity-75' : ''}`}
                    >
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span
                            className="h-8 w-8 shrink-0 rounded-full border border-slate-300 shadow-2xs"
                            style={{ backgroundColor: filament.colorHex || '#1d4ed8' }}
                            title={filament.colorHex}
                            aria-hidden="true"
                          />
                          <div>
                            <div className="font-bold text-slate-900">{filament.name}</div>
                            <div className="tabular-nums text-[11px] font-medium uppercase text-slate-500">
                              {filament.colorHex}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-xs font-medium text-slate-700">
                        {filament.brand}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="inline-flex rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-xs font-bold text-brand-700">
                          {filament.materialType}
                        </span>
                      </td>

                      <td className="tabular-nums whitespace-nowrap px-4 py-3 text-right font-bold text-slate-900">
                        {formatPricePerGram(filament.pricePerGram)}
                      </td>

                      <td className="tabular-nums whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                        {densityFormatter.format(Number(filament.densityGPerCm3 || 1.24))} g/cm³
                      </td>

                      <td className="tabular-nums whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <Thermometer className="h-3.5 w-3.5 text-slate-400" />
                          {filament.nozzleTempC}°C / {filament.bedTempC}°C
                        </span>
                      </td>

                      <td className="tabular-nums whitespace-nowrap px-4 py-3 text-right text-xs font-medium text-slate-600">
                        {filament.spoolWeightG} g
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-center">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(filament.inStock)}
                          aria-label={`În stoc pentru ${filament.name}`}
                          disabled={isToggling}
                          onClick={() => handleToggleStock(filament)}
                          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition disabled:opacity-60 ${
                            filament.inStock
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'border-slate-200 bg-slate-100 text-slate-600 hover:border-slate-300'
                          }`}
                        >
                          {isToggling ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <span
                              className={`h-2 w-2 rounded-full ${
                                filament.inStock ? 'bg-emerald-500' : 'bg-slate-400'
                              }`}
                              aria-hidden="true"
                            />
                          )}
                          <span>{filament.inStock ? 'În stoc' : 'Epuizat'}</span>
                        </button>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEditForm(filament)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Editează
                        </button>
                      </td>
                    </tr>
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
