// apps/client/src/lib/recentOrders.js

export const RECENT_ORDERS_STORAGE_KEY = 'printshop_recent_orders_v1';
export const MAX_RECENT_ORDERS = 10;

function normalizeOrderCode(orderCode) {
  return String(orderCode || '').trim().toUpperCase();
}

function sanitizeEntry(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const orderCode = normalizeOrderCode(raw.orderCode);
  const contact = String(raw.contact || '').trim();
  if (!orderCode || !contact) {
    return null;
  }

  const parsedPrice = Number(raw.totalPrice);
  const totalPrice =
    raw.totalPrice !== null && raw.totalPrice !== undefined && raw.totalPrice !== '' && Number.isFinite(parsedPrice)
      ? parsedPrice
      : null;

  const createdAt =
    typeof raw.createdAt === 'string' && raw.createdAt.trim()
      ? raw.createdAt.trim()
      : new Date().toISOString();

  return {
    orderCode,
    contact,
    createdAt,
    totalPrice,
  };
}

function writeRecentOrders(entries) {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(RECENT_ORDERS_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

export function readRecentOrders() {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(RECENT_ORDERS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.map(sanitizeEntry).filter(Boolean).slice(0, MAX_RECENT_ORDERS);
  } catch {
    return [];
  }
}

export function saveRecentOrder({ orderCode, contact, createdAt, totalPrice }) {
  const normalizedCode = normalizeOrderCode(orderCode);
  const normalizedContact = String(contact || '').trim();
  const current = readRecentOrders();

  if (!normalizedCode || !normalizedContact) {
    return current;
  }

  const existing = current.find((entry) => entry.orderCode === normalizedCode);
  const parsedPrice = Number(totalPrice);
  const nextTotalPrice =
    totalPrice !== null && totalPrice !== undefined && totalPrice !== '' && Number.isFinite(parsedPrice)
      ? parsedPrice
      : (existing?.totalPrice ?? null);

  const nextEntry = {
    orderCode: normalizedCode,
    contact: normalizedContact,
    createdAt:
      typeof createdAt === 'string' && createdAt.trim()
        ? createdAt.trim()
        : existing?.createdAt || new Date().toISOString(),
    totalPrice: nextTotalPrice,
  };

  const nextList = [
    nextEntry,
    ...current.filter((entry) => entry.orderCode !== normalizedCode),
  ].slice(0, MAX_RECENT_ORDERS);

  writeRecentOrders(nextList);
  return nextList;
}

export function findRecentOrder(orderCode) {
  const normalizedCode = normalizeOrderCode(orderCode);
  if (!normalizedCode) {
    return null;
  }
  return readRecentOrders().find((entry) => entry.orderCode === normalizedCode) || null;
}

export function removeRecentOrder(orderCode) {
  const normalizedCode = normalizeOrderCode(orderCode);
  const current = readRecentOrders();
  if (!normalizedCode) {
    return current;
  }
  const nextList = current.filter((entry) => entry.orderCode !== normalizedCode);
  writeRecentOrders(nextList);
  return nextList;
}
