import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';

export default function QuantitySelector({
  value = 1,
  onChange,
  min = 1,
  max = 50,
  disabled = false,
  id,
  label = 'Cantitate',
}) {
  const safeValue = Math.min(max, Math.max(min, Math.floor(Number(value) || min)));
  const [inputValue, setInputValue] = useState(String(safeValue));
  const [prevSafeValue, setPrevSafeValue] = useState(safeValue);

  if (safeValue !== prevSafeValue) {
    setPrevSafeValue(safeValue);
    setInputValue(String(safeValue));
  }

  const commitValue = (next) => {
    const clamped = Math.min(max, Math.max(min, Math.floor(next)));
    setInputValue(String(clamped));
    if (onChange && clamped !== safeValue) {
      onChange(clamped);
    }
  };

  const handleInputChange = (event) => {
    const raw = event.target.value;
    if (raw === '') {
      setInputValue('');
      return;
    }
    const digitsOnly = raw.replace(/\D+/g, '');
    setInputValue(digitsOnly);
    const parsed = Number.parseInt(digitsOnly, 10);
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max && onChange) {
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    const parsed = Number.parseInt(inputValue, 10);
    if (!Number.isFinite(parsed)) {
      setInputValue(String(safeValue));
      return;
    }
    commitValue(parsed);
  };

  return (
    <div className="inline-flex items-center overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xs">
      <button
        type="button"
        disabled={disabled || safeValue <= min}
        onClick={() => commitValue(safeValue - 1)}
        aria-label={`Scade ${label.toLowerCase()}`}
        className="flex h-10 w-10 items-center justify-center text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Minus className="h-4 w-4" />
      </button>

      <input
        id={id}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label={label}
        disabled={disabled}
        value={inputValue}
        onChange={handleInputChange}
        onBlur={handleBlur}
        className="tabular-nums h-10 w-12 border-x border-slate-200 bg-white text-center text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-brand-500/40 disabled:opacity-50"
      />

      <button
        type="button"
        disabled={disabled || safeValue >= max}
        onClick={() => commitValue(safeValue + 1)}
        aria-label={`Crește ${label.toLowerCase()}`}
        className="flex h-10 w-10 items-center justify-center text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}
