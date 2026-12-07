// The basket is just { productId: quantity }, kept in state and copied to localStorage (spec 10).
// The server never trusts it: it re-checks prices and stock when the order is created.
// One shared copy (React context) so the header badge and the pages always show the same count.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Basket = Record<string, number>;

const KEY = "orders-demo-basket";

function loadBasket(): Basket {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Basket;
    return typeof saved === "object" && saved !== null ? saved : {};
  } catch {
    return {};
  }
}

type BasketApi = {
  basket: Basket;
  setQuantity: (productId: string, quantity: number) => void;
  clearBasket: () => void;
};

const BasketContext = createContext<BasketApi | null>(null);

export function BasketProvider({ children }: { children: ReactNode }) {
  const [basket, setBasket] = useState<Basket>(loadBasket);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(basket));
  }, [basket]);

  // Quantity 0 removes the line.
  function setQuantity(productId: string, quantity: number) {
    setBasket((old) => {
      const next = { ...old };
      if (quantity <= 0) delete next[productId];
      else next[productId] = quantity;
      return next;
    });
  }

  const clearBasket = () => setBasket({});

  return (
    <BasketContext.Provider value={{ basket, setQuantity, clearBasket }}>
      {children}
    </BasketContext.Provider>
  );
}

export function useBasket(): BasketApi {
  const api = useContext(BasketContext);
  if (!api) throw new Error("useBasket must be used inside <BasketProvider>");
  return api;
}
