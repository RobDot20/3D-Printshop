import { useMemo, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { SUPPORTED_MATERIALS } from '@printshop/shared';
import { formatRon } from '../lib/format.js';

export default function FilamentPicker({
  filaments = [],
  selectedFilamentId,
  onSelect,
  loading = false,
  error = '',
  onRetry,
  showAllMaterialTabs = true,
  showPricePerGram = false,
}) {
  const [activeMaterial, setActiveMaterial] = useState('ALL');

  const countsByMaterial = useMemo(() => {
    const counts = {};
    for (const mat of SUPPORTED_MATERIALS) {
      counts[mat] = 0;
    }
    for (const filament of filaments) {
      const mat = String(filament?.materialType || '').toUpperCase();
      counts[mat] = (counts[mat] || 0) + 1;
    }
    return counts;
  }, [filaments]);

  const tabs = useMemo(() => {
    const materials = showAllMaterialTabs
      ? SUPPORTED_MATERIALS
      : SUPPORTED_MATERIALS.filter((mat) => (countsByMaterial[mat] || 0) > 0);
    return [
      { key: 'ALL', label: 'Toate', count: filaments.length },
      ...materials.map((mat) => ({
        key: mat,
        label: mat,
        count: countsByMaterial[mat] || 0,
      })),
    ];
  }, [countsByMaterial, filaments.length, showAllMaterialTabs]);

  const effectiveTab = tabs.some((tab) => tab.key === activeMaterial) ? activeMaterial : 'ALL';

  const visibleFilaments = useMemo(() => {
    if (effectiveTab === 'ALL') {
      return filaments;
    }
    return filaments.filter(
      (item) => String(item?.materialType || '').toUpperCase() === effectiveTab,
    );
  }, [effectiveTab, filaments]);

  const selectedFilament = useMemo(
    () => filaments.find((item) => item.id === selectedFilamentId) || null,
    [filaments, selectedFilamentId],
  );

  const handleTabClick = (tabKey) => {
    setActiveMaterial(tabKey);
    if (tabKey === 'ALL' || !onSelect) {
      return;
    }
    const matching = filaments.filter(
      (item) => String(item?.materialType || '').toUpperCase() === tabKey,
    );
    if (matching.length > 0 && !matching.some((item) => item.id === selectedFilamentId)) {
      onSelect(matching[0]);
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-8 w-16 animate-pulse rounded-lg bg-slate-200/80" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {[0, 1].map((idx) => (
            <div key={idx} className="h-16 animate-pulse rounded-xl bg-slate-200/80" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-center">
        <p className="text-xs font-medium text-rose-800">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reîncearcă
          </button>
        )}
      </div>
    );
  }

  if (filaments.length === 0) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-800">
        Momentan nu există filamente în stoc. Te rugăm să revii în curând.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Material Filter Tabs */}
      {tabs.length > 2 && (
        <div
          className="flex flex-wrap gap-1.5"
          role="tablist"
          aria-label="Filtrare după material"
        >
          {tabs.map((tab) => {
            const isActive = effectiveTab === tab.key;
            const isEmpty = tab.key !== 'ALL' && tab.count === 0;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleTabClick(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? 'border-brand-600 bg-brand-600 text-white shadow-2xs'
                    : isEmpty
                      ? 'border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300 hover:text-slate-600'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300 hover:bg-brand-50/50'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`tabular-nums rounded px-1 py-0.2 text-[10px] font-bold ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : isEmpty
                        ? 'bg-slate-200/80 text-slate-400'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Swatch Cards Grid */}
      {visibleFilaments.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-center text-xs font-medium text-slate-600">
          Momentan nu avem filamente <strong className="font-semibold text-slate-800">{effectiveTab}</strong> în stoc.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          {visibleFilaments.map((filament) => {
            const isSelected = filament.id === selectedFilamentId;
            return (
              <button
                key={filament.id}
                type="button"
                onClick={() => onSelect && onSelect(filament)}
                aria-pressed={isSelected}
                className={`relative flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                  isSelected
                    ? 'border-brand-500 bg-brand-50/60 ring-2 ring-brand-500/20'
                    : 'border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50'
                }`}
              >
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-300/90 shadow-inner"
                  style={{ backgroundColor: filament.colorHex || '#1d4ed8' }}
                  aria-hidden="true"
                >
                  {isSelected && (
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/90 text-slate-900 shadow-2xs">
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </span>
                  )}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold leading-snug text-slate-900">
                    {filament.name}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-700">{filament.materialType}</span>
                    <span>·</span>
                    <span className="truncate">{filament.brand}</span>
                  </span>
                  {showPricePerGram && (
                    <span className="tabular-nums mt-0.5 block text-[11px] font-semibold text-brand-700">
                      {formatRon(filament.pricePerGram)}/g
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Filament Summary */}
      {selectedFilament && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <span className="text-slate-500">Selectat:</span>
          <span className="flex min-w-0 items-center gap-2 font-semibold text-slate-800">
            <span
              className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-300"
              style={{ backgroundColor: selectedFilament.colorHex || '#1d4ed8' }}
              aria-hidden="true"
            />
            <span className="truncate">
              {selectedFilament.materialType} · {selectedFilament.name}
            </span>
          </span>
        </div>
      )}
    </div>
  );
}
