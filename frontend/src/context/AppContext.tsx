"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { ApiError, api } from "@/lib/api";
import type { CartResponse, UserSummary } from "@/lib/types";

const TOKEN_STORAGE_KEY = "twiggy_genie_token";

interface ToastMessage {
  id: number;
  text: string;
  tone: "success" | "error" | "info";
}

interface AppContextValue {
  token: string | null;
  user: UserSummary | null;
  cart: CartResponse | null;
  authReady: boolean;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  setSession: (token: string, user: UserSummary) => Promise<void>;
  refreshUser: () => Promise<void>;
  refreshCart: () => Promise<void>;
  logout: () => Promise<void>;
  addToCart: (
    dishId: string,
    quantity?: number,
    clearExisting?: boolean
  ) => Promise<boolean>;
  updateCartQuantity: (dishId: string, quantity: number) => Promise<void>;
  removeCartItem: (dishId: string) => Promise<void>;
  clearCart: () => Promise<void>;
  toast: ToastMessage | null;
  showToast: (text: string, tone?: ToastMessage["tone"]) => void;
  clearToast: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserSummary | null>(null);
  const [cart, setCart] = useState<CartResponse | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback(
    (text: string, tone: ToastMessage["tone"] = "info") => {
      const id = Date.now();
      setToast({ id, text, tone });
      window.setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, 3600);
    },
    []
  );

  const clearToast = useCallback(() => setToast(null), []);

  const hydrate = useCallback(async (rawToken: string) => {
    try {
      const [me, currentCart] = await Promise.all([
        api.me(rawToken),
        api.getCart(rawToken),
      ]);
      setToken(rawToken);
      setUser(me);
      setCart(currentCart);
    } catch {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      setToken(null);
      setUser(null);
      setCart(null);
    }
  }, []);

  useEffect(() => {
    const stored = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!stored) {
      setAuthReady(true);
      return;
    }
    hydrate(stored).finally(() => setAuthReady(true));
  }, [hydrate]);

  const setSession = useCallback(
    async (newToken: string, newUser: UserSummary) => {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
      setToken(newToken);
      setUser(newUser);
      try {
        const currentCart = await api.getCart(newToken);
        setCart(currentCart);
      } catch {
        setCart(null);
      }
    },
    []
  );

  const refreshUser = useCallback(async () => {
    if (!token) return;
    try {
      const me = await api.me(token);
      setUser(me);
    } catch {
      // keep existing state on transient error
    }
  }, [token]);

  const refreshCart = useCallback(async () => {
    if (!token) return;
    try {
      const currentCart = await api.getCart(token);
      setCart(currentCart);
    } catch {
      // ignore transient refresh failure
    }
  }, [token]);

  const logout = useCallback(async () => {
    if (token) {
      try {
        await api.logout(token);
      } catch {
        // clear locally regardless
      }
    }
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setCart(null);
    setCartOpen(false);
    showToast("Signed out", "info");
  }, [token, showToast]);

  const addToCart = useCallback(
    async (dishId: string, quantity = 1, clearExisting = false) => {
      if (!token) {
        showToast("Please sign in to add dishes to your cart.", "error");
        return false;
      }
      try {
        const updated = await api.addToCart(token, {
          dish_id: dishId,
          quantity,
          clear_existing: clearExisting,
        });
        setCart(updated);
        showToast("Added to cart", "success");
        return true;
      } catch (err) {
        if (err instanceof ApiError) {
          showToast(err.message, "error");
        } else {
          showToast("Could not reach backend API.", "error");
        }
        return false;
      }
    },
    [token, showToast]
  );

  const updateCartQuantity = useCallback(
    async (dishId: string, quantity: number) => {
      if (!token) return;
      try {
        const updated = await api.updateCartItem(token, dishId, quantity);
        setCart(updated);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Failed to update quantity.",
          "error"
        );
      }
    },
    [token, showToast]
  );

  const removeCartItem = useCallback(
    async (dishId: string) => {
      if (!token) return;
      try {
        const updated = await api.removeCartItem(token, dishId);
        setCart(updated);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Failed to remove item.",
          "error"
        );
      }
    },
    [token, showToast]
  );

  const clearCart = useCallback(async () => {
    if (!token) return;
    try {
      const updated = await api.clearCart(token);
      setCart(updated);
      showToast("Cart cleared", "info");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Failed to clear cart.",
        "error"
      );
    }
  }, [token, showToast]);

  return (
    <AppContext.Provider
      value={{
        token,
        user,
        cart,
        authReady,
        cartOpen,
        setCartOpen,
        setSession,
        refreshUser,
        refreshCart,
        logout,
        addToCart,
        updateCartQuantity,
        removeCartItem,
        clearCart,
        toast,
        showToast,
        clearToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used inside AppProvider");
  }
  return ctx;
}
