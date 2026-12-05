import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout.tsx";
import { ChooseBankPage } from "./pages/ChooseBankPage.tsx";
import { PaymentReturnPage } from "./pages/PaymentReturnPage.tsx";
import { EmailPage } from "./pages/EmailPage.tsx";
import { ReviewPage } from "./pages/ReviewPage.tsx";
import { OrdersPage } from "./pages/OrdersPage.tsx";
import { OrderPayPage } from "./pages/OrderPayPage.tsx";
import { SimulatorPage } from "./pages/SimulatorPage.tsx";
import { ProductsPage } from "./pages/ProductsPage.tsx";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<EmailPage />} />
        <Route path="/shop" element={<ProductsPage />} />
        <Route path="/review" element={<ReviewPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/orders/:id" element={<OrderPayPage />} />
        <Route path="/orders/:id/bank" element={<ChooseBankPage />} />
        <Route path="/orders/:id/return" element={<PaymentReturnPage />} />
        <Route path="/simulator" element={<SimulatorPage />} />
      </Route>
    </Routes>
  );
}
