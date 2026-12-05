// The basket is just { productId: quantity }, kept in state and copied to localStorage (spec 10).
// The server never trusts it: it re-checks prices and stock when the order is created.
import { useEffect, useState } from "react";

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

export function useBasket() {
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

  return { basket, setQuantity, clearBasket };
}
