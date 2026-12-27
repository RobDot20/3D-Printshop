import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  ClipboardList,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Palette,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import AdminCatalogTab from '../components/admin/AdminCatalogTab.jsx';
import AdminFilamentsTab from '../components/admin/AdminFilamentsTab.jsx';
import AdminOrdersTab from '../components/admin/AdminOrdersTab.jsx';
import { apiGet, apiPost } from '../lib/api.js';

const ADMIN_TABS = [
  { id: 'comenzi', label: 'Comenzi', icon: ClipboardList },
  { id: 'catalog', label: 'Catalog', icon: Layers },
  { id: 'filamente', label: 'Filamente', icon: Palette },
];

const VALID_TAB_IDS = new Set(ADMIN_TABS.map((tab) => tab.id));

export default function AdminPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') || 'comenzi';
  const activeTab = VALID_TAB_IDS.has(rawTab) ? rawTab : 'comenzi';

  // 'checking' | 'unauthenticated' | 'authenticated' | 'error'
  const [authState, setAuthState] = useState('checking');
  const [authCheckError, setAuthCheckError] = useState('');
  const [sessionMessage, setSessionMessage] = useState('');

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const checkSession = useCallback(async (signal) => {
    setAuthState('checking');
    setAuthCheckError('');
    try {
      const data = await apiGet('/api/admin/me', { signal });
      if (signal?.aborted) return;
      if (data?.authenticated) {
        setAuthState('authenticated');
        setSessionMessage('');
      } else {
        setAuthState('unauthenticated');
      }
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') return;
      if (err?.status === 401) {
        setAuthState('unauthenticated');
      } else {
        setAuthCheckError(
          err?.message || 'Nu am putut verifica sesiunea de administrare. Încearcă din nou.',
        );
        setAuthState('error');
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        checkSession(controller.signal);
      }
    });
    return () => controller.abort();
  }, [checkSession]);

  const handleSessionExpired = useCallback(() => {
    setAuthState('unauthenticated');
    setSessionMessage('Sesiunea de administrator a expirat. Te rugăm să te autentifici din nou.');
    setLoginError('');
  }, []);

  const handleLoginSubmit = async (event) => {
    event.preventDefault();
    if (loggingIn) return;

    if (!password) {
      setLoginError('Introdu parola de administrator.');
      return;
    }

    setLoggingIn(true);
    setLoginError('');
    setSessionMessage('');

    try {
      const data = await apiPost('/api/admin/login', { password });
      if (data?.authenticated) {
        setPassword('');
        setShowPassword(false);
        setAuthState('authenticated');
      } else {
        setLoginError('Autentificarea nu a reușit. Încearcă din nou.');
      }
    } catch (err) {
      setLoginError(err?.message || 'Parolă administrator incorectă.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await apiPost('/api/admin/logout');
    } catch {
      // Clear local authenticated view even if cookie was already invalidated
    } finally {
      setLoggingOut(false);
      setPassword('');
      setShowPassword(false);
      setLoginError('');
      setSessionMessage('Te-ai deconectat din panoul de administrare.');
      setAuthState('unauthenticated');
    }
  };

  const handleSelectTab = (tabId) => {
    if (!VALID_TAB_IDS.has(tabId)) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tabId === 'comenzi') {
          next.delete('tab');
        } else {
          next.set('tab', tabId);
        }
        return next;
      },
      { replace: true },
    );
  };

  if (authState === 'checking') {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center justify-center px-4 py-20 text-center sm:px-6">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-brand-200 bg-brand-50 text-brand-600 shadow-xs">
          <Loader2 className="h-7 w-7 animate-spin" />
        </div>
        <h1 className="mt-5 text-lg font-bold text-slate-900">Panou Administrare</h1>
        <p className="mt-1.5 text-sm text-slate-600">Se verifică sesiunea de administrator...</p>
      </div>
    );
  }

  if (authState === 'error') {
    return (
      <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
        <div className="rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-xs sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-bold text-slate-900">Eroare de conexiune</h1>
          <p className="mt-2 text-sm text-slate-600">{authCheckError}</p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => checkSession()}
              className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700"
            >
              <RefreshCw className="h-4 w-4" />
              Încearcă din nou
            </button>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Înapoi la magazin
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (authState === 'unauthenticated') {
    return (
      <div className="mx-auto max-w-md px-4 py-12 sm:px-6 sm:py-16">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
          <div className="text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Acces restricționat
            </span>
            <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">
              Panou Administrare
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Introdu parola de administrator pentru a gestiona comenzile, catalogul și filamentele.
            </p>
          </div>

          {sessionMessage && (
            <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{sessionMessage}</span>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="admin-password"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Parolă administrator
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (loginError) setLoginError('');
                  }}
                  autoComplete="current-password"
                  autoFocus
                  placeholder="••••••••••••"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-11 pl-10 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ascunde parola' : 'Arată parola'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {loginError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loggingIn ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Se autentifică...
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  Autentificare
                </>
              )}
            </button>
          </form>

          <div className="mt-6 border-t border-slate-100 pt-4 text-center">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition hover:text-brand-600"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Înapoi la magazin
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      {/* Admin Header & Tab Bar */}
      <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Sesiune administrator activă
            </span>
            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              Panou Administrare
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Gestionează cererile de comandă, fișierele 3D / G-code, modelele din catalog și stocul
              de filamente.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" />
              Magazin
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-60 sm:text-sm"
            >
              {loggingOut ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LogOut className="h-4 w-4" />
              )}
              Deconectare
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Secțiuni administrare"
          className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4"
        >
          {ADMIN_TABS.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleSelectTab(id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                  isActive
                    ? 'border-brand-600 bg-brand-600 text-white shadow-xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Tab Content */}
      <div>
        {activeTab === 'comenzi' && <AdminOrdersTab onSessionExpired={handleSessionExpired} />}
        {activeTab === 'catalog' && <AdminCatalogTab onSessionExpired={handleSessionExpired} />}
        {activeTab === 'filamente' && (
          <AdminFilamentsTab onSessionExpired={handleSessionExpired} />
        )}
      </div>
    </div>
  );
}
