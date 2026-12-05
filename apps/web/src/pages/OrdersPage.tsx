import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { formatMoney } from "@orders/shared/src/money.ts";
import { fetchOrders, type OrderSummary } from "../api.ts";
import { getSavedEmail } from "../session.ts";
import { LabelBadge } from "../components/LabelBadge.tsx";

// Action shown at the end of each row. The server decides what is allowed (actions list).
function rowAction(order: OrderSummary): { text: string } {
  if (order.actions.includes("pay")) return { text: "Pay" };
  if (order.actions.includes("try_again")) return { text: "Try again" };
  return { text: "View" };
}

function createdText(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export function OrdersPage() {
  const email = getSavedEmail();
  const query = useQuery({
    queryKey: ["orders", email],
    queryFn: () => fetchOrders(email),
    enabled: email !== "",
    refetchInterval: 2000, // statuses change without the customer doing anything
  });

  if (email === "") {
    return (
      <p>
        Enter your email first. <Link to="/">Go to the email screen</Link>
      </p>
    );
  }
  if (query.isError) {
    return (
      <p role="alert" className="rounded-input bg-red-bg px-4 py-3 text-sm text-red-fg">
        {query.error.message}
      </p>
    );
  }
  if (!query.data) return <p className="text-slate">Loading your orders…</p>;

  const orders = query.data.orders;
  return (
    <div className="flex w-full max-w-4xl flex-col gap-6">
      <h1 className="m-0 text-3xl font-bold">My orders</h1>
      <p className="m-0 text-slate">Orders for {email}</p>

      {orders.length === 0 ? (
        <div className="rounded-card border border-line bg-white p-6">
          <p className="m-0 font-semibold">You have no orders yet.</p>
          <Link to="/shop" className="font-semibold text-navy">
            Start shopping
          </Link>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {orders.map((order) => (
            <li
              key={order.id}
              data-testid="order-row"
              className="grid grid-cols-2 items-center gap-3 rounded-card border border-line bg-white p-5 md:grid-cols-[1.2fr_1.2fr_1fr_1.5fr_auto]"
            >
              <Link
                to={`/orders/${order.id}`}
                className="min-h-11 content-center font-bold text-navy"
              >
                {order.reference}
              </Link>
              <span className="text-sm text-slate">{createdText(order.createdAt)}</span>
              <span className="font-semibold">{formatMoney(order.totalMinor, order.currency)}</span>
              <LabelBadge label={order.label} />
              <Link
                to={`/orders/${order.id}`}
                className="col-span-2 flex min-h-11 items-center justify-center rounded-full border-[1.5px] border-navy px-5 font-semibold text-navy no-underline md:col-span-1"
              >
                {rowAction(order).text}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
