import { BrowserRouter, Route, Routes } from 'react-router';
import { FileQuestion } from 'lucide-react';
import Layout from './components/Layout.jsx';
import { CartProvider } from './context/CartContext.jsx';
import AdminPage from './pages/AdminPage.jsx';
import CartPage from './pages/CartPage.jsx';
import CatalogPage from './pages/CatalogPage.jsx';
import CheckoutPage from './pages/CheckoutPage.jsx';
import CustomPrintPage from './pages/CustomPrintPage.jsx';
import HomePage from './pages/HomePage.jsx';
import OrderLookupPage from './pages/OrderLookupPage.jsx';
import PlaceholderPage from './pages/PlaceholderPage.jsx';
import ProductDetailPage from './pages/ProductDetailPage.jsx';

export default function App() {
  return (
    <CartProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />

            <Route path="print-custom" element={<CustomPrintPage />} />

            <Route path="catalog" element={<CatalogPage />} />

            <Route path="catalog/:slug" element={<ProductDetailPage />} />

            <Route path="cos" element={<CartPage />} />

            <Route path="checkout" element={<CheckoutPage />} />

            <Route path="comanda" element={<OrderLookupPage />} />

            <Route path="comanda/:orderCode" element={<OrderLookupPage />} />

            <Route path="admin" element={<AdminPage />} />

            <Route
              path="*"
              element={
                <PlaceholderPage
                  title="Pagina nu a fost găsită"
                  description="Adresa accesată nu există sau a fost mutată. Revino la pagina principală pentru a continua."
                  phaseLabel="Eroare 404"
                  icon={FileQuestion}
                  secondaryAction={{ to: '/catalog', label: 'Vezi catalogul' }}
                />
              }
            />
          </Route>
        </Routes>
      </BrowserRouter>
    </CartProvider>
  );
}
