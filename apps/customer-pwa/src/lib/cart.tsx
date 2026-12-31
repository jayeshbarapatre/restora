import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { PublicMenuItem } from '@restora/shared-types';

export interface CartItem {
  menuItem: PublicMenuItem;
  quantity: number;
}

interface CartContextValue {
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  getQuantity: (menuItemId: string) => number;
  addItem: (menuItem: PublicMenuItem) => void;
  updateQuantity: (menuItemId: string, quantity: number) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({
  restaurantSlug,
  children,
}: {
  restaurantSlug: string;
  children: React.ReactNode;
}) {
  const storageKey = `restora_cart_${restaurantSlug}`;

  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as CartItem[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(items));
    } catch {
      // ignore storage quota errors
    }
  }, [storageKey, items]);

  const value = useMemo<CartContextValue>(() => {
    const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
    const subtotal = items.reduce(
      (sum, i) => sum + Number(i.menuItem.price) * i.quantity,
      0
    );

    return {
      items,
      itemCount,
      subtotal,
      getQuantity: (menuItemId: string) =>
        items.find((i) => i.menuItem.id === menuItemId)?.quantity ?? 0,
      addItem: (menuItem: PublicMenuItem) => {
        setItems((prev) => {
          const existing = prev.find((i) => i.menuItem.id === menuItem.id);
          if (existing) {
            return prev.map((i) =>
              i.menuItem.id === menuItem.id
                ? { ...i, quantity: Math.min(50, i.quantity + 1) }
                : i
            );
          }
          return [...prev, { menuItem, quantity: 1 }];
        });
      },
      updateQuantity: (menuItemId: string, quantity: number) => {
        setItems((prev) => {
          if (quantity <= 0) {
            return prev.filter((i) => i.menuItem.id !== menuItemId);
          }
          return prev.map((i) =>
            i.menuItem.id === menuItemId
              ? { ...i, quantity: Math.min(50, quantity) }
              : i
          );
        });
      },
      clearCart: () => setItems([]),
    };
  }, [items]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within CartProvider');
  }
  return ctx;
}
