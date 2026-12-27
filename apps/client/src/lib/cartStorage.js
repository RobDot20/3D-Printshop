// apps/client/src/lib/cartStorage.js

export const CART_STORAGE_KEY = 'printshop_cart_v1';
export const CART_UPDATED_EVENT = 'printshop:cart-updated';
export const MAX_CART_ITEM_QUANTITY = 50;

export function readCartItems() {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeCartItems(items) {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new Event(CART_UPDATED_EVENT));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

export function getCartItemCount() {
  const items = readCartItems();
  return items.reduce((sum, item) => {
    const qty = Number(item?.quantity);
    return Number.isFinite(qty) && qty > 0 ? sum + Math.floor(qty) : sum;
  }, 0);
}

/**
 * Adds a catalog or custom item to printshop_cart_v1, merging quantities by item.key
 * and clamping to MAX_CART_ITEM_QUANTITY (50).
 */
export function addCartItem(item) {
  const qtyToAdd = Math.min(
    MAX_CART_ITEM_QUANTITY,
    Math.max(1, Math.floor(Number(item?.quantity) || 1)),
  );
  const key =
    item?.key ||
    (item?.type === 'catalog'
      ? `catalog:${item.catalogModelId}:${item.filamentId}`
      : `custom:${item.customQuoteId}`);

  const currentItems = readCartItems();
  const existingIndex = currentItems.findIndex((entry) => entry?.key === key);

  let nextItems;
  let addedItem;
  let capped = false;

  if (existingIndex >= 0) {
    const existing = currentItems[existingIndex];
    const currentQty = Math.max(1, Math.floor(Number(existing?.quantity) || 1));
    const combinedQty = currentQty + qtyToAdd;
    const finalQty = Math.min(MAX_CART_ITEM_QUANTITY, combinedQty);
    capped = combinedQty > MAX_CART_ITEM_QUANTITY;

    addedItem = {
      ...existing,
      ...item,
      key,
      quantity: finalQty,
    };
    nextItems = currentItems.map((entry, idx) => (idx === existingIndex ? addedItem : entry));
  } else {
    addedItem = {
      ...item,
      key,
      quantity: qtyToAdd,
    };
    nextItems = [...currentItems, addedItem];
  }

  writeCartItems(nextItems);
  return { items: nextItems, addedItem, capped };
}

export function updateCartItemQuantity(key, quantity) {
  const safeQty = Math.min(
    MAX_CART_ITEM_QUANTITY,
    Math.max(1, Math.floor(Number(quantity) || 1)),
  );
  const currentItems = readCartItems();
  const nextItems = currentItems.map((entry) =>
    entry?.key === key ? { ...entry, quantity: safeQty } : entry,
  );
  writeCartItems(nextItems);
  return nextItems;
}

export function removeCartItem(key) {
  const currentItems = readCartItems();
  const nextItems = currentItems.filter((entry) => entry?.key !== key);
  writeCartItems(nextItems);
  return nextItems;
}

export function clearCartItems() {
  writeCartItems([]);
  return [];
}

export function patchCartItems(patchByKey) {
  if (!patchByKey || typeof patchByKey !== 'object') {
    return readCartItems();
  }
  const currentItems = readCartItems();
  let changed = false;

  const nextItems = currentItems.map((entry) => {
    const patch = entry?.key ? patchByKey[entry.key] : null;
    if (!patch) {
      return entry;
    }
    const resolved = typeof patch === 'function' ? patch(entry) : patch;
    if (!resolved || typeof resolved !== 'object') {
      return entry;
    }
    changed = true;
    return { ...entry, ...resolved };
  });

  if (changed) {
    writeCartItems(nextItems);
    return nextItems;
  }
  return currentItems;
}
