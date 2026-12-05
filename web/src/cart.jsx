import { createContext, useContext, useEffect, useMemo, useState } from 'react';

const CART_KEY = 'bz_cart';
const CartContext = createContext(null);

export function CartProvider({ children }) {
  const [items, setItems] = useState(() => {
    try { return JSON.parse(localStorage.getItem(CART_KEY) || '[]'); } catch { return []; }
  });
  useEffect(() => localStorage.setItem(CART_KEY, JSON.stringify(items)), [items]);

  const value = useMemo(() => {
    const add = (product, qty = 1) => setItems((cur) => {
      const found = cur.find((i) => i.productId === product.id);
      const max = Math.max(product.stock, 1);
      if (found) return cur.map((i) => (i.productId === product.id ? { ...i, qty: Math.min(i.qty + qty, max) } : i));
      return [...cur, {
        productId: product.id, title: product.title, priceMinor: product.priceMinor, stock: product.stock,
        imageUrl: product.imageUrl, icon: product.category?.icon, qty: Math.min(qty, max),
      }];
    });
    const setQty = (productId, qty) => setItems((cur) => cur.map((i) => (i.productId === productId ? { ...i, qty: Math.max(1, Math.min(qty, i.stock || 99)) } : i)));
    const remove = (productId) => setItems((cur) => cur.filter((i) => i.productId !== productId));
    const clear = () => setItems([]);
    const count = items.reduce((s, i) => s + i.qty, 0);
    const totalMinor = items.reduce((s, i) => s + i.qty * i.priceMinor, 0);
    return { items, add, setQty, remove, clear, count, totalMinor };
  }, [items]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export const useCart = () => useContext(CartContext);
