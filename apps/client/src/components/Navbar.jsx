import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import {
  Box,
  Layers,
  Menu,
  Moon,
  PackageSearch,
  Search,
  ShoppingCart,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { CART_STORAGE_KEY, CART_UPDATED_EVENT, getCartItemCount } from '../lib/cartStorage.js';
import { applyTheme, getStoredTheme } from '../lib/theme.js';

const NAV_LINKS = [
  { to: '/print-custom', label: 'Printare Custom', icon: Upload },
  { to: '/catalog', label: 'Catalog Modele', icon: Layers },
  { to: '/comanda', label: 'Verifică Comanda', icon: PackageSearch },
];

export default function Navbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const urlSearch =
    location.pathname === '/catalog'
      ? new URLSearchParams(location.search).get('search') || ''
      : null;

  const [searchValue, setSearchValue] = useState(urlSearch ?? '');
  const [prevUrlSearch, setPrevUrlSearch] = useState(urlSearch);
  if (urlSearch !== prevUrlSearch) {
    setPrevUrlSearch(urlSearch);
    if (urlSearch !== null) {
      setSearchValue(urlSearch);
    }
  }

  const [menuOpenForKey, setMenuOpenForKey] = useState(null);
  const mobileMenuOpen = menuOpenForKey === location.key;
  const toggleMobileMenu = () =>
    setMenuOpenForKey((prev) => (prev === location.key ? null : location.key));
  const closeMobileMenu = () => setMenuOpenForKey(null);

  const [cartCount, setCartCount] = useState(() => getCartItemCount());
  const [theme, setTheme] = useState(() => getStoredTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    applyTheme(next);
  };

  useEffect(() => {
    const syncCartCount = () => setCartCount(getCartItemCount());
    const handleStorage = (event) => {
      if (event.key === null || event.key === CART_STORAGE_KEY) {
        syncCartCount();
      }
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener(CART_UPDATED_EVENT, syncCartCount);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(CART_UPDATED_EVENT, syncCartCount);
    };
  }, []);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const trimmed = searchValue.trim();
    if (trimmed) {
      navigate(`/catalog?search=${encodeURIComponent(trimmed)}`);
    } else {
      navigate('/catalog');
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-3 lg:gap-6">
          {/* Brand Logo */}
          <Link
            to="/"
            className="flex shrink-0 items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            aria-label="Atelier 3D — Acasă"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
              <Box className="h-5 w-5" strokeWidth={2.2} />
            </span>
            <span className="flex flex-col leading-tight">
              <span className="text-base font-bold tracking-tight text-slate-900">
                Atelier <span className="text-brand-600">3D</span>
              </span>
              <span className="hidden text-[11px] font-medium text-slate-500 sm:block">
                Printare 3D la comandă
              </span>
            </span>
          </Link>

          {/* Desktop Search Bar */}
          <form
            onSubmit={handleSearchSubmit}
            className="hidden max-w-md flex-1 md:flex"
            role="search"
          >
            <div className="relative flex w-full items-center">
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
                placeholder="Caută modele 3D în catalog..."
                aria-label="Caută modele 3D în catalog"
                className="w-full rounded-full border border-slate-300 bg-slate-50 py-2 pr-12 pl-9 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
              <button
                type="submit"
                aria-label="Caută"
                className="absolute right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-brand-600 text-white transition hover:bg-brand-700"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>

          {/* Desktop Navigation */}
          <nav
            aria-label="Navigație principală"
            className="hidden items-center gap-1 lg:flex"
          >
            {NAV_LINKS.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>

          {/* Right Actions: Theme Toggle + Cart + Mobile Menu Toggle */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-pressed={theme === 'dark'}
              aria-label={
                theme === 'dark'
                  ? 'Comută la modul luminos'
                  : 'Comută la fundal gri (mod întunecat)'
              }
              title={
                theme === 'dark'
                  ? 'Comută la modul luminos'
                  : 'Comută la fundal gri (mod întunecat)'
              }
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-xs transition hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-500" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            <Link
              to="/cos"
              aria-label={`Coș de cumpărături (${cartCount} produse)`}
              className="relative flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 shadow-xs transition hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700"
            >
              <ShoppingCart className="h-4 w-4 text-brand-600" />
              <span className="hidden sm:inline">Coș</span>
              <span
                className={`tabular-nums flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-bold ${
                  cartCount > 0
                    ? 'bg-accent-600 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {cartCount}
              </span>
            </Link>

            <button
              type="button"
              onClick={toggleMobileMenu}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Închide meniul' : 'Deschide meniul'}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Search Bar */}
        <form onSubmit={handleSearchSubmit} className="pb-3 md:hidden" role="search">
          <div className="relative flex w-full items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              placeholder="Caută modele 3D în catalog..."
              aria-label="Caută modele 3D în catalog"
              className="w-full rounded-full border border-slate-300 bg-slate-50 py-2 pr-12 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
            <button
              type="submit"
              aria-label="Caută"
              className="absolute right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-brand-600 text-white transition hover:bg-brand-700"
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Meniu mobil"
          className="border-t border-slate-200 bg-white px-4 py-3 shadow-sm lg:hidden"
        >
          <div className="flex flex-col gap-1">
            {NAV_LINKS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                onClick={closeMobileMenu}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                {label}
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
}
