import { BrowserRouter, Route, Routes } from 'react-router';
import {
  CreditCard,
  FileQuestion,
  PackageSearch,
  ShieldCheck,
  ShoppingCart,
} from 'lucide-react';
import Layout from './components/Layout.jsx';
import CatalogPage from './pages/CatalogPage.jsx';
import CustomPrintPage from './pages/CustomPrintPage.jsx';
import HomePage from './pages/HomePage.jsx';
import PlaceholderPage from './pages/PlaceholderPage.jsx';
import ProductDetailPage from './pages/ProductDetailPage.jsx';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />

          <Route path="print-custom" element={<CustomPrintPage />} />

          <Route path="catalog" element={<CatalogPage />} />

          <Route path="catalog/:slug" element={<ProductDetailPage />} />

          <Route
            path="cos"
            element={
              <PlaceholderPage
                title="Coș de cumpărături"
                description="Coșul partajat pentru modelele din catalog și ofertele personalizate va fi disponibil în Faza 4."
                phaseLabel="În lucru · Faza 4"
                icon={ShoppingCart}
                secondaryAction={{ to: '/catalog', label: 'Explorează modelele' }}
              />
            }
          />

          <Route
            path="checkout"
            element={
              <PlaceholderPage
                title="Finalizare cerere de comandă"
                description="Formularul de comandă fără cont (cu confirmare telefonică, fără plată online în avans) va fi disponibil în Faza 4."
                phaseLabel="În lucru · Faza 4"
                icon={CreditCard}
                primaryAction={{ to: '/cos', label: 'Înapoi la coș' }}
              />
            }
          />

          <Route
            path="comanda"
            element={
              <PlaceholderPage
                title="Verifică Comanda"
                description="Căutarea comenzilor după cod (ORD-XXXXXX) și date de contact, statusul printării și previzualizarea 3D a pieselor vor fi disponibile în Faza 4."
                phaseLabel="În lucru · Faza 4"
                icon={PackageSearch}
              />
            }
          />

          <Route
            path="comanda/:orderCode"
            element={
              <PlaceholderPage
                title="Detalii Comandă"
                description="Urmărirea în timp real a statusului comenzii și previzualizarea 3D a pieselor comandate vor fi disponibile în Faza 4."
                phaseLabel="În lucru · Faza 4"
                icon={PackageSearch}
                primaryAction={{ to: '/comanda', label: 'Caută altă comandă' }}
              />
            }
          />

          <Route
            path="admin"
            element={
              <PlaceholderPage
                title="Panou Administrare"
                description="Consola protejată pentru gestionarea comenzilor, descărcarea fișierelor .STL/.3MF/.GCODE, administrarea catalogului și a filamentelor va fi disponibilă în Faza 5."
                phaseLabel="În lucru · Faza 5"
                icon={ShieldCheck}
              />
            }
          />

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
  );
}
