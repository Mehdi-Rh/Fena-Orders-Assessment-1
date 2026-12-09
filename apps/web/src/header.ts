// Pure rules for the header (docs/for-ai/ui-spec.md section 2). No React here, so they are easy to test.
import type { Basket } from "./basket.tsx";

// The badge on the basket button counts items, not lines: 2 tables + 1 lamp = 3.
export function basketCount(basket: Basket): number {
  return Object.values(basket).reduce((sum, quantity) => sum + quantity, 0);
}

export type HeaderSetup = {
  title: string; // mobile only: the page name next to the logo or back arrow (Mobile.png M1-M9)
  backTo: string | null; // mobile only: back arrow target; null = show the logo
  showNav: boolean; // links, email chip and basket. Hidden before login (01) and on the bank step (05).
};

export function headerFor(pathname: string): HeaderSetup {
  if (pathname === "/") return { title: "Orders demo", backTo: null, showNav: false };
  if (pathname === "/shop") return { title: "Products", backTo: null, showNav: true };
  if (pathname === "/review") return { title: "Review your order", backTo: "/shop", showNav: true };
  if (pathname === "/orders") return { title: "My orders", backTo: null, showNav: true };
  if (pathname === "/simulator") return { title: "Demo tools", backTo: null, showNav: true };

  const order = pathname.match(/^\/orders\/([^/]+)(\/bank|\/return)?$/);
  if (order) {
    const [, id, step] = order;
    if (step === "/bank") {
      return { title: "Choose your bank", backTo: `/orders/${id}`, showNav: false };
    }
    if (step === "/return") return { title: "Your order", backTo: null, showNav: true };
    return { title: "Your order", backTo: "/orders", showNav: true };
  }
  return { title: "Orders demo", backTo: null, showNav: true };
}
