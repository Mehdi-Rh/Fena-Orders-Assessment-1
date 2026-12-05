import { Link, Outlet } from "react-router-dom";

export function Layout() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 md:px-12">
          <Link to="/" className="flex min-h-11 items-center gap-3 text-navy no-underline">
            <img src="/logo.svg" alt="Fena" height={24} className="h-6 w-auto" />
            <span className="text-lg font-bold">Orders demo</span>
          </Link>
          <nav aria-label="Main" className="flex items-center gap-2 text-sm font-semibold">
            <Link to="/shop" className="flex min-h-11 items-center px-3 text-navy no-underline">
              Shop
            </Link>
            <Link to="/orders" className="flex min-h-11 items-center px-3 text-navy no-underline">
              My orders
            </Link>
            <Link
              to="/simulator"
              className="flex min-h-11 items-center px-3 text-slate no-underline"
            >
              Demo tools
            </Link>
          </nav>
          <p className="w-full text-sm text-slate">
            Take-home demo for Fena by Mehdi · not an official Fena product
          </p>
        </div>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 py-10 md:items-center md:py-16">
        <Outlet />
      </main>
    </div>
  );
}
