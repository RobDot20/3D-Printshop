// apps/client/src/context/CartContext.jsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CART_STORAGE_KEY,
  CART_UPDATED_EVENT,
  addCartItem,
  clearCartItems,
  patchCartItems,
  readCartItems,
  removeCartItem,
  updateCartItemQuantity,
} from '../lib/cartStorage.js';
import { CartContext } from './cartContext.js';

export function CartProvider({ children }) {
  const [items, setItems] = useState(() => readCartItems());

  useEffect(() => {
    const syncCart = () => setItems(readCartItems());
    const handleStorage = (event) => {
      if (event.key === null || event.key === CART_STORAGE_KEY) {
        syncCart();
      }
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener(CART_UPDATED_EVENT, syncCart);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(CART_UPDATED_EVENT, syncCart);
    };
  }, []);

  const addItem = useCallback((item) => {
    const result = addCartItem(item);
    setItems(result.items);
    return result;
  }, []);

  const updateQuantity = useCallback((key, quantity) => {
    const nextItems = updateCartItemQuantity(key, quantity);
    setItems(nextItems);
    return nextItems;
  }, []);

  const removeItem = useCallback((key) => {
    const nextItems = removeCartItem(key);
    setItems(nextItems);
    return nextItems;
  }, []);

  const clearCart = useCallback(() => {
    const nextItems = clearCartItems();
    setItems(nextItems);
    return nextItems;
  }, []);

  const syncCustomQuotes = useCallback((quotes) => {
    if (!Array.isArray(quotes) || quotes.length === 0) {
      return readCartItems();
    }
    const patchByKey = {};
    for (const quote of quotes) {
      if (!quote?.id) continue;
      patchByKey[`custom:${quote.id}`] = (item) => {
        const prevStatus = item.quoteStatus || 'ESTIMATED';
        const nextStatus = quote.status || prevStatus;
        const parsedInitial = Number(item.initialEstimatedPrice);
        const existingInitial =
          item.initialEstimatedPrice !== undefined &&
          item.initialEstimatedPrice !== null &&
          Number.isFinite(parsedInitial)
            ? parsedInitial
            : null;
        const prevUnitPrice = Number(item.unitPrice);
        const capturedInitial =
          existingInitial !== null
            ? existingInitial
            : prevStatus === 'ESTIMATED' && nextStatus !== 'ESTIMATED' && Number.isFinite(prevUnitPrice)
              ? prevUnitPrice
              : null;

        const nextPrice =
          quote.calculatedPrice !== null && quote.calculatedPrice !== undefined
            ? Number(quote.calculatedPrice)
            : prevUnitPrice;

        return {
          quoteStatus: nextStatus,
          ...(capturedInitial !== null ? { initialEstimatedPrice: capturedInitial } : {}),
          unitPrice: Number.isFinite(nextPrice) ? nextPrice : item.unitPrice,
          estimatedWeightG: quote.estimatedWeightG ?? item.estimatedWeightG,
          estimatedTimeSec: quote.estimatedTimeSec ?? item.estimatedTimeSec,
          dimensionsMm: quote.dimensionsMm ?? item.dimensionsMm,
          errorMessage: quote.errorMessage || null,
        };
      };
    }
    const nextItems = patchCartItems(patchByKey);
    setItems(nextItems);
    return nextItems;
  }, []);

  const itemCount = useMemo(
    () =>
      items.reduce((sum, item) => {
        const qty = Number(item?.quantity);
        return Number.isFinite(qty) && qty > 0 ? sum + Math.floor(qty) : sum;
      }, 0),
    [items],
  );

  const subtotal = useMemo(() => {
    const totalBani = items.reduce((sum, item) => {
      const qty = Number(item?.quantity);
      const validQty = Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : 0;
      const unitBani = Math.round((Number(item?.unitPrice) || 0) * 100);
      return sum + unitBani * validQty;
    }, 0);
    return totalBani / 100;
  }, [items]);

  const hasEstimatedItems = useMemo(
    () =>
      items.some(
        (item) => item?.type === 'custom' && (item.quoteStatus || 'ESTIMATED') !== 'COMPLETED',
      ),
    [items],
  );

  const value = useMemo(
    () => ({
      items,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
      syncCustomQuotes,
      itemCount,
      subtotal,
      hasEstimatedItems,
    }),
    [
      items,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
      syncCustomQuotes,
      itemCount,
      subtotal,
      hasEstimatedItems,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
