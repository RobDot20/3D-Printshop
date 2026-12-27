// apps/client/src/lib/format.js

const ronFormatter = new Intl.NumberFormat('ro-RO', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const weightFormatter = new Intl.NumberFormat('ro-RO', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

const dimensionFormatter = new Intl.NumberFormat('ro-RO', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

const orderDateFormatter = new Intl.DateTimeFormat('ro-RO', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatOrderDate(value) {
  if (!value) {
    return '—';
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return orderDateFormatter.format(date);
}

export function formatRon(price) {
  const num = Number(price);
  if (price === null || price === undefined || price === '' || !Number.isFinite(num)) {
    return '—';
  }
  return `${ronFormatter.format(num)} RON`;
}

export function formatDuration(seconds) {
  const sec = Number(seconds);
  if (seconds === null || seconds === undefined || !Number.isFinite(sec) || sec < 0) {
    return '—';
  }
  if (sec < 60) {
    return '< 1 min';
  }
  const totalMinutes = Math.round(sec / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) {
    return `${minutes} min`;
  }
  if (minutes === 0) {
    return `${hours} h`;
  }
  return `${hours} h ${minutes} min`;
}

export function formatWeight(grams) {
  const num = Number(grams);
  if (grams === null || grams === undefined || !Number.isFinite(num) || num < 0) {
    return '—';
  }
  return `${weightFormatter.format(num)} g`;
}

export function formatDimensions(dims) {
  if (!dims || typeof dims !== 'object') {
    return '—';
  }
  const x = Number(dims.x);
  const y = Number(dims.y);
  const z = Number(dims.z);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    return '—';
  }
  return `${dimensionFormatter.format(x)} × ${dimensionFormatter.format(y)} × ${dimensionFormatter.format(z)} mm`;
}

export const ORDER_STATUS_META = {
  NEW_REQUEST: {
    label: 'Cerere nouă',
    shortLabel: 'Nouă',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  CONFIRMED: {
    label: 'Confirmată telefonic',
    shortLabel: 'Confirmată',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    dotClass: 'bg-blue-500',
  },
  PRINTING: {
    label: 'În printare',
    shortLabel: 'În printare',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    dotClass: 'bg-indigo-500',
  },
  POST_PROCESSING: {
    label: 'Finisare',
    shortLabel: 'Finisare',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
    dotClass: 'bg-violet-500',
  },
  READY_FOR_PICKUP: {
    label: 'Gata de ridicare',
    shortLabel: 'Gata de ridicare',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  SHIPPED: {
    label: 'Expediată',
    shortLabel: 'Expediată',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
    dotClass: 'bg-teal-500',
  },
  CANCELLED: {
    label: 'Anulată',
    shortLabel: 'Anulată',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-500',
  },
};

export function getOrderStatusMeta(status) {
  return (
    ORDER_STATUS_META[status] || {
      label: status || 'Necunoscut',
      shortLabel: status || 'Necunoscut',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
      dotClass: 'bg-slate-400',
    }
  );
}

export const DELIVERY_METHOD_LABELS = {
  COURIER: 'Curier rapid',
  LOCAL_PICKUP: 'Ridicare personală',
};

export const QUOTE_STATUS_META = {
  ESTIMATED: {
    label: 'Estimare orientativă',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  QUEUED: {
    label: 'În coada de feliere',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  SLICING: {
    label: 'Se feliază...',
    badgeClass: 'bg-brand-50 text-brand-700 border-brand-200',
  },
  COMPLETED: {
    label: 'Preț exact PrusaSlicer',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  FAILED: {
    label: 'Feliere eșuată',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

export function getQuoteStatusMeta(status) {
  return (
    QUOTE_STATUS_META[status] || {
      label: status || 'Necunoscut',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    }
  );
}

export function formatFileSize(bytes) {
  const num = Number(bytes);
  if (bytes === null || bytes === undefined || !Number.isFinite(num) || num < 0) {
    return '—';
  }
  if (num < 1024) {
    return '< 1 KB';
  }
  const kb = num / 1024;
  if (kb < 1024) {
    return `${Math.round(kb)} KB`;
  }
  const mb = kb / 1024;
  return `${dimensionFormatter.format(mb)} MB`;
}

export function normalizePhoneDigits(phone) {
  return String(phone || '').replace(/\D+/g, '');
}

export function isValidPhone(phone) {
  const digits = normalizePhoneDigits(phone);
  return digits.length >= 9 && digits.length <= 15;
}
