import { useQuery } from "@tanstack/react-query";
import { useLocation, useParams } from "react-router-dom";
import { fetchOrder } from "../api.ts";
import { InfoBox, Spinner } from "../components/ui.tsx";
import { AwaitingPayment } from "./AwaitingPayment.tsx";
import { OrderDetail } from "./OrderDetail.tsx";

// /orders/:id. While the order can be paid it is design 04 (AwaitingPayment);
// in every other status it is design 07 (OrderDetail). The server decides which (actions list).
export function OrderPayPage() {
  const { id = "" } = useParams();
  // Set by "Try again": price changes the customer must see before paying.
  const changes = (useLocation().state as { changes?: string[] } | null)?.changes ?? [];
  const orderQuery = useQuery({
    queryKey: ["order", id],
    queryFn: () => fetchOrder(id),
    refetchInterval: 2000, // the server decides when an order expires or is paid
  });
  const order = orderQuery.data;

  if (orderQuery.isError) {
    return (
      <InfoBox tone="red" role="alert">
        {orderQuery.error.message}
      </InfoBox>
    );
  }
  if (!order) {
    return (
      <p className="flex items-center gap-2 text-slate">
        <Spinner />
        Loading your order…
      </p>
    );
  }
  if (order.actions.includes("pay")) return <AwaitingPayment order={order} changes={changes} />;
  return <OrderDetail order={order} />;
}
