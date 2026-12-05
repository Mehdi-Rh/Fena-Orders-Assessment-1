import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout.tsx";
import { EmailPage } from "./pages/EmailPage.tsx";
import { ReviewPage } from "./pages/ReviewPage.tsx";
import { OrderPayPage } from "./pages/OrderPayPage.tsx";
import { ProductsPage } from "./pages/ProductsPage.tsx";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<EmailPage />} />
        <Route path="/shop" element={<ProductsPage />} />
        <Route path="/review" element={<ReviewPage />} />
        <Route path="/orders/:id" element={<OrderPayPage />} />
      </Route>
    </Routes>
  );
}
