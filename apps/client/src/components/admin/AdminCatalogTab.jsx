import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Star,
  Upload,
  X,
} from 'lucide-react';
import CatalogThumbnail from '../CatalogThumbnail.jsx';
import { apiDelete, apiGet, apiPatch, apiUpload } from '../../lib/api.js';
import {
  formatDimensions,
  formatDuration,
  formatRon,
  formatWeight,
} from '../../lib/format.js';

function slugifyTitle(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

const EMPTY_FORM = {
  title: '',
  slug: '',
  category: '',
  description: '',
  basePrice: '',
  estimatedWeightG: '',
  estimatedTimeMinutes: '',
  dimX: '',
  dimY: '',
  dimZ: '',
  popularityScore: '0',
  isFeatured: false,
  isActive: true,
};

function buildFormFromModel(model) {
  const dims = model?.dimensionsMm || {};
  return {
    title: model?.title || '',
    slug: model?.slug || '',
    category: model?.category || '',
    description: model?.description || '',
    basePrice:
      model?.basePrice !== undefined && model?.basePrice !== null ? String(model.basePrice) : '',
    estimatedWeightG:
      model?.estimatedWeightG !== undefined && model?.estimatedWeightG !== null
        ? String(model.estimatedWeightG)
        : '0',
    estimatedTimeMinutes:
      model?.estimatedTimeSec !== undefined && model?.estimatedTimeSec !== null
        ? String(Math.round(Number(model.estimatedTimeSec) / 60))
        : '0',
    dimX: dims.x !== undefined && dims.x !== null ? String(dims.x) : '0',
    dimY: dims.y !== undefined && dims.y !== null ? String(dims.y) : '0',
    dimZ: dims.z !== undefined && dims.z !== null ? String(dims.z) : '0',
    popularityScore:
      model?.popularityScore !== undefined && model?.popularityScore !== null
        ? String(model.popularityScore)
        : '0',
    isFeatured: Boolean(model?.isFeatured),
    isActive: model?.isActive !== false,
  };
}

export default function AdminCatalogTab({ onSessionExpired }) {
  const [models, setModels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState(null);

  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | ACTIVE | ARCHIVED

  // Form state (create / edit)
  const [formOpen, setFormOpen] = useState(false);
  const [editingModel, setEditingModel] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [slugTouched, setSlugTouched] = useState(false);
  const [modelFile, setModelFile] = useState(null);
  const [thumbnailFile, setThumbnailFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  // Row quick actions state
  const [busyRowIds, setBusyRowIds] = useState({});

  useEffect(() => {
    const controller = new AbortController();

    apiGet('/api/admin/catalog', { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setModels(Array.isArray(data?.items) ? data.items : []);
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
        setError(err?.message || 'Nu s-a putut încărca catalogul.');
        setLoading(false);
        setRefreshing(false);
      });

    return () => controller.abort();
  }, [reloadToken, onSessionExpired]);

  const handleRefreshCatalog = ({ silent = false } = {}) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError('');
    setReloadToken((prev) => prev + 1);
  };

  // Derive & clean up object URL for selected thumbnail preview
  const thumbnailPreviewUrl = useMemo(
    () => (thumbnailFile ? URL.createObjectURL(thumbnailFile) : ''),
    [thumbnailFile],
  );

  useEffect(() => {
    if (!thumbnailPreviewUrl) return undefined;
    return () => URL.revokeObjectURL(thumbnailPreviewUrl);
  }, [thumbnailPreviewUrl]);

  const existingCategories = useMemo(() => {
    const set = new Set();
    for (const item of models) {
      if (item.category) set.add(item.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ro'));
  }, [models]);

  const filteredModels = useMemo(() => {
    if (statusFilter === 'ACTIVE') return models.filter((m) => m.isActive);
    if (statusFilter === 'ARCHIVED') return models.filter((m) => !m.isActive);
    return models;
  }, [models, statusFilter]);

  const activeCount = useMemo(() => models.filter((m) => m.isActive).length, [models]);
  const archivedCount = models.length - activeCount;

  const openCreateForm = () => {
    setEditingModel(null);
    setForm(EMPTY_FORM);
    setSlugTouched(false);
    setModelFile(null);
    setThumbnailFile(null);
    setFormError('');
    setFormOpen(true);
  };

  const openEditForm = (model) => {
    setEditingModel(model);
    setForm(buildFormFromModel(model));
    setSlugTouched(true);
    setModelFile(null);
    setThumbnailFile(null);
    setFormError('');
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingModel(null);
    setModelFile(null);
    setThumbnailFile(null);
    setFormError('');
  };

  const updateField = (field, value) => {
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'title' && !editingModel && !slugTouched) {
        next.slug = slugifyTitle(value);
      }
      return next;
    });
    if (formError) setFormError('');
  };

  const handleSubmitForm = async (event) => {
    event.preventDefault();
    if (saving) return;

    const title = form.title.trim();
    const slug = form.slug.trim().toLowerCase();
    const category = form.category.trim();
    const description = form.description.trim();
    const basePrice = Number.parseFloat(form.basePrice);
    const estimatedWeightG = form.estimatedWeightG === '' ? 0 : Number.parseFloat(form.estimatedWeightG);
    const estimatedMinutes =
      form.estimatedTimeMinutes === '' ? 0 : Number.parseFloat(form.estimatedTimeMinutes);
    const estimatedTimeSec = Math.max(0, Math.round(estimatedMinutes * 60));
    const popularityScore =
      form.popularityScore === '' ? 0 : Number.parseInt(form.popularityScore, 10);
    const dimX = form.dimX === '' ? 0 : Number.parseFloat(form.dimX);
    const dimY = form.dimY === '' ? 0 : Number.parseFloat(form.dimY);
    const dimZ = form.dimZ === '' ? 0 : Number.parseFloat(form.dimZ);

    if (!title || !slug || !category || !description) {
      setFormError('Câmpurile Titlu, Slug, Categorie și Descriere sunt obligatorii.');
      return;
    }
    if (!Number.isFinite(basePrice) || basePrice <= 0) {
      setFormError('Prețul de bază (RON) trebuie să fie un număr pozitiv.');
      return;
    }
    if (
      !Number.isFinite(dimX) ||
      !Number.isFinite(dimY) ||
      !Number.isFinite(dimZ) ||
      dimX < 0 ||
      dimY < 0 ||
      dimZ < 0
    ) {
      setFormError('Dimensiunile X, Y, Z trebuie să fie numere valide (>= 0).');
      return;
    }
    if (!Number.isFinite(estimatedWeightG) || estimatedWeightG < 0) {
      setFormError('Greutatea estimată trebuie să fie un număr >= 0.');
      return;
    }
    if (!Number.isFinite(estimatedMinutes) || estimatedMinutes < 0) {
      setFormError('Timpul estimat (minute) trebuie să fie un număr >= 0.');
      return;
    }

    if (!editingModel && !modelFile) {
      setFormError('Încarcă un fișier 3D (.stl sau .3mf) pentru produsul nou.');
      return;
    }
    if (!editingModel && !thumbnailFile) {
      setFormError('Încarcă o imagine thumbnail (.webp, .png, .jpg) pentru produsul nou.');
      return;
    }

    const formData = new FormData();
    formData.append('title', title);
    formData.append('slug', slug);
    formData.append('category', category);
    formData.append('description', description);
    formData.append('basePrice', String(basePrice));
    formData.append('estimatedWeightG', String(estimatedWeightG));
    formData.append('estimatedTimeSec', String(estimatedTimeSec));
    formData.append('popularityScore', String(Number.isFinite(popularityScore) ? popularityScore : 0));
    formData.append('dimensionsMm', JSON.stringify({ x: dimX, y: dimY, z: dimZ }));
    formData.append('isFeatured', String(Boolean(form.isFeatured)));
    formData.append('isActive', String(Boolean(form.isActive)));
    if (modelFile) {
      formData.append('model', modelFile);
    }
    if (thumbnailFile) {
      formData.append('thumbnail', thumbnailFile);
    }

    setSaving(true);
    setFormError('');
    setBanner(null);

    try {
      if (editingModel) {
        const updated = await apiUpload(
          `/api/admin/catalog/${encodeURIComponent(editingModel.id)}`,
          formData,
          { method: 'PATCH' },
        );
        setModels((prev) => prev.map((m) => (m.id === editingModel.id ? updated : m)));
        setBanner({ type: 'success', text: `Produsul „${updated.title}” a fost actualizat.` });
      } else {
        const created = await apiUpload('/api/admin/catalog', formData, { method: 'POST' });
        setModels((prev) => [created, ...prev]);
        setBanner({ type: 'success', text: `Produsul „${created.title}” a fost adăugat în catalog.` });
      }
      closeForm();
    } catch (err) {
      if (err?.status === 401) {
        onSessionExpired?.();
        return;
      }
      setFormError(err?.message || 'Nu s-a putut salva produsul.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFeatured = async (model) => {
    setBusyRowIds((prev) => ({ ...prev, [model.id]: 'featured' }));
    setBanner(null);
    try {
      const updated = await apiPatch(`/api/admin/catalog/${encodeURIComponent(model.id)}`, {
        isFeatured: !model.isFeatured,
      });
      setModels((prev) => prev.map((m) => (m.id === model.id ? updated : m)));
    } catch (err) {
      if (err?.status === 401) {
        onSessionExpired?.();
        return;
      }
      setBanner({
        type: 'error',
        text: err?.message || 'Nu s-a putut actualiza marcajul Recomandat.',
      });
    } finally {
      setBusyRowIds((prev) => ({ ...prev, [model.id]: null }));
    }
  };

  const handleArchiveModel = async (model) => {
    if (!window.confirm(`Arhivezi produsul „${model.title}”? Nu va mai apărea în catalogul public.`)) {
      return;
    }
    setBusyRowIds((prev) => ({ ...prev, [model.id]: 'archive' }));
    setBanner(null);
    try {
      const archived = await apiDelete(`/api/admin/catalog/${encodeURIComponent(model.id)}`);
      setModels((prev) => prev.map((m) => (m.id === model.id ? archived : m)));
      setBanner({ type: 'success', text: `Produsul „${archived.title}” a fost arhivat.` });
    } catch (err) {
      if (err?.status === 401) {
        onSessionExpired?.();
        return;
      }
      setBanner({ type: 'error', text: err?.message || 'Nu s-a putut arhiva produsul.' });
    } finally {
      setBusyRowIds((prev) => ({ ...prev, [model.id]: null }));
    }
  };

  const handleRestoreModel = async (model) => {
    setBusyRowIds((prev) => ({ ...prev, [model.id]: 'restore' }));
    setBanner(null);
    try {
      const restored = await apiPatch(`/api/admin/catalog/${encodeURIComponent(model.id)}`, {
        isActive: true,
      });
      setModels((prev) => prev.map((m) => (m.id === model.id ? restored : m)));
      setBanner({ type: 'success', text: `Produsul „${restored.title}” a fost reactivat.` });
    } catch (err) {
      if (err?.status === 401) {
        onSessionExpired?.();
        return;
      }
      setBanner({ type: 'error', text: err?.message || 'Nu s-a putut reactiva produsul.' });
    } finally {
      setBusyRowIds((prev) => ({ ...prev, [model.id]: null }));
    }
  };

  const parsedMinutesPreview = Number.parseFloat(form.estimatedTimeMinutes);
  const durationPreview =
    Number.isFinite(parsedMinutesPreview) && parsedMinutesPreview >= 0
      ? formatDuration(Math.round(parsedMinutesPreview * 60))
      : '—';

  return (
    <section className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { key: 'ALL', label: 'Toate', count: models.length },
            { key: 'ACTIVE', label: 'Active', count: activeCount },
            { key: 'ARCHIVED', label: 'Arhivate', count: archivedCount },
          ].map((pill) => {
            const isActive = statusFilter === pill.key;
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
                  className={`tabular-nums rounded-full px-1.5 text-[11px] font-bold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-600'
                  }`}
                >
                  {pill.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleRefreshCatalog({ silent: true })}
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
            Adaugă model în catalog
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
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

      {/* Add / Edit Catalog Model Form Panel */}
      {formOpen && (
        <div className="rounded-2xl border border-brand-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="mb-5 flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {editingModel ? `Editează: ${editingModel.title}` : 'Adaugă model nou în catalog'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Modelele de catalog sunt printate la comandă în filamentul selectat de client.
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

          <form onSubmit={handleSubmitForm} className="space-y-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor="catalog-title"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Titlu produs *
                </label>
                <input
                  id="catalog-title"
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => updateField('title', e.target.value)}
                  placeholder="ex: Suport Căști Geometric"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="catalog-slug"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Slug URL *
                </label>
                <input
                  id="catalog-slug"
                  type="text"
                  required
                  value={form.slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    updateField('slug', e.target.value.toLowerCase());
                  }}
                  placeholder="ex: suport-casti-geometric"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="catalog-category"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Categorie *
                </label>
                <input
                  id="catalog-category"
                  type="text"
                  required
                  list="admin-catalog-categories"
                  value={form.category}
                  onChange={(e) => updateField('category', e.target.value)}
                  placeholder="ex: Organizers, Desk Toys, Accesorii Birou"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
                <datalist id="admin-catalog-categories">
                  {existingCategories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="catalog-price"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    Preț de bază (RON) *
                  </label>
                  <input
                    id="catalog-price"
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={form.basePrice}
                    onChange={(e) => updateField('basePrice', e.target.value)}
                    placeholder="45.00"
                    className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="catalog-popularity"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    Scor popularitate
                  </label>
                  <input
                    id="catalog-popularity"
                    type="number"
                    step="1"
                    value={form.popularityScore}
                    onChange={(e) => updateField('popularityScore', e.target.value)}
                    className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="catalog-description"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Descriere *
              </label>
              <textarea
                id="catalog-description"
                required
                rows={3}
                value={form.description}
                onChange={(e) => updateField('description', e.target.value)}
                placeholder="Descriere scurtă despre utilizare, rezistență, detalii de printare..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>

            {/* Weight, Time & Dimensions */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div>
                <label
                  htmlFor="catalog-weight"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Greutate (g)
                </label>
                <input
                  id="catalog-weight"
                  type="number"
                  min="0"
                  step="0.1"
                  value={form.estimatedWeightG}
                  onChange={(e) => updateField('estimatedWeightG', e.target.value)}
                  placeholder="65.0"
                  className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="catalog-time"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Timp print (min)
                </label>
                <input
                  id="catalog-time"
                  type="number"
                  min="0"
                  step="1"
                  value={form.estimatedTimeMinutes}
                  onChange={(e) => updateField('estimatedTimeMinutes', e.target.value)}
                  placeholder="150"
                  className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
                <span className="mt-1 block text-[11px] text-slate-500">≈ {durationPreview}</span>
              </div>

              <div>
                <label
                  htmlFor="catalog-dim-x"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Dimensiune X (mm)
                </label>
                <input
                  id="catalog-dim-x"
                  type="number"
                  min="0"
                  step="0.1"
                  value={form.dimX}
                  onChange={(e) => updateField('dimX', e.target.value)}
                  placeholder="120"
                  className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="catalog-dim-y"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Dimensiune Y (mm)
                </label>
                <input
                  id="catalog-dim-y"
                  type="number"
                  min="0"
                  step="0.1"
                  value={form.dimY}
                  onChange={(e) => updateField('dimY', e.target.value)}
                  placeholder="85"
                  className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="catalog-dim-z"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Dimensiune Z (mm)
                </label>
                <input
                  id="catalog-dim-z"
                  type="number"
                  min="0"
                  step="0.1"
                  value={form.dimZ}
                  onChange={(e) => updateField('dimZ', e.target.value)}
                  placeholder="40"
                  className="tabular-nums w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            </div>

            {/* File Uploads: 3D Model (.stl/.3mf) & Thumbnail */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <label
                  htmlFor="catalog-model-file"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                >
                  <Upload className="h-3.5 w-3.5 text-brand-600" />
                  Fișier 3D (.stl / .3mf) {editingModel ? '(opțional, înlocuiește)' : '*'}
                </label>
                <input
                  id="catalog-model-file"
                  type="file"
                  accept=".stl,.3mf"
                  onChange={(e) => {
                    setModelFile(e.target.files?.[0] || null);
                    if (formError) setFormError('');
                  }}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-brand-700"
                />
                {modelFile ? (
                  <p className="mt-1.5 truncate text-xs font-medium text-emerald-700">
                    Selectat: {modelFile.name}
                  </p>
                ) : editingModel?.stlFilePath ? (
                  <p className="mt-1.5 truncate text-xs text-slate-500">
                    Curent: {editingModel.stlFilePath}
                  </p>
                ) : (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Maxim 50 MB · .3mf este sanitizat automat (doar geometrie)
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <label
                  htmlFor="catalog-thumbnail-file"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-brand-600" />
                  Imagine Thumbnail (.webp/.png/.jpg) {editingModel ? '(opțional)' : '*'}
                </label>
                <div className="flex items-center gap-3">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <CatalogThumbnail
                      src={thumbnailPreviewUrl || editingModel?.thumbnailUrl || ''}
                      alt={form.title || 'Preview thumbnail'}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <input
                      id="catalog-thumbnail-file"
                      type="file"
                      accept=".webp,.png,.jpg,.jpeg,image/webp,image/png,image/jpeg"
                      onChange={(e) => {
                        setThumbnailFile(e.target.files?.[0] || null);
                        if (formError) setFormError('');
                      }}
                      className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-brand-700"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      {thumbnailFile
                        ? `Selectat: ${thumbnailFile.name}`
                        : 'Maxim 10 MB · WebP, PNG sau JPEG'}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Checkboxes: isFeatured & isActive */}
            <div className="flex flex-wrap items-center gap-6">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.isFeatured}
                  onChange={(e) => updateField('isFeatured', e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-brand-600"
                />
                Recomandat pe prima pagină (Featured)
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => updateField('isActive', e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-brand-600"
                />
                Activ în catalogul public
              </label>
            </div>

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
                    {editingModel ? 'Salvează modificările' : 'Creează produs'}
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
            onClick={() => handleRefreshCatalog()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reîncearcă
          </button>
        </div>
      )}

      {/* Catalog Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2.5 py-16 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-brand-600" />
            <p className="text-sm font-medium text-slate-600">Se încarcă produsele din catalog...</p>
          </div>
        ) : filteredModels.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <Layers className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-bold text-slate-900">
              Nu există modele pentru filtrul selectat
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Adaugă un model 3D nou (.stl / .3mf) pentru a-l publica în catalog.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    Produs
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Categorie
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Specificații
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Preț
                  </th>
                  <th scope="col" className="px-4 py-3 text-center">
                    Recomandat
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Acțiuni
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredModels.map((model) => {
                  const busyAction = busyRowIds[model.id];
                  const isBusy = Boolean(busyAction);
                  const formatBadge = String(model.fileFormat || 'stl').toUpperCase();

                  return (
                    <tr
                      key={model.id}
                      className={`transition hover:bg-slate-50 ${!model.isActive ? 'opacity-75' : ''}`}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                            <CatalogThumbnail
                              src={model.thumbnailUrl}
                              alt={model.title}
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-bold text-slate-900">
                                {model.title}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                                .{formatBadge}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                              <span className="truncate">/{model.slug}</span>
                              {model.isActive && (
                                <Link
                                  to={`/catalog/${encodeURIComponent(model.slug)}`}
                                  className="inline-flex items-center gap-0.5 font-semibold text-brand-600 hover:text-brand-700"
                                  title="Vezi în magazin"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                </Link>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-slate-700">
                        {model.category}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                        <div className="tabular-nums">{formatDimensions(model.dimensionsMm)}</div>
                        <div className="tabular-nums mt-0.5">
                          {formatWeight(model.estimatedWeightG)} ·{' '}
                          {formatDuration(model.estimatedTimeSec)}
                        </div>
                      </td>

                      <td className="tabular-nums whitespace-nowrap px-4 py-3 text-right font-extrabold text-slate-900">
                        {formatRon(model.basePrice)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-center">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleFeatured(model)}
                          aria-pressed={model.isFeatured}
                          title={
                            model.isFeatured
                              ? 'Elimină din recomandate'
                              : 'Marchează ca recomandat'
                          }
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50 ${
                            model.isFeatured
                              ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                              : 'border-slate-200 bg-white text-slate-500 hover:border-amber-200 hover:text-amber-700'
                          }`}
                        >
                          {busyAction === 'featured' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Star
                              className={`h-3.5 w-3.5 ${model.isFeatured ? 'fill-current' : ''}`}
                            />
                          )}
                          <span>{model.isFeatured ? 'Da' : 'Nu'}</span>
                        </button>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3">
                        {model.isActive ? (
                          <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                            Activ
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                            Arhivat
                          </span>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openEditForm(model)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700 disabled:opacity-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Editează
                          </button>

                          {model.isActive ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleArchiveModel(model)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                            >
                              {busyAction === 'archive' ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Archive className="h-3.5 w-3.5" />
                              )}
                              Arhivează
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRestoreModel(model)}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
                            >
                              {busyAction === 'restore' ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3.5 w-3.5" />
                              )}
                              Reactivează
                            </button>
                          )}
                        </div>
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
