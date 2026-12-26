import { Link } from 'react-router';
import { Box, Clock, Mail, MapPin, Phone } from 'lucide-react';

const CURRENT_YEAR = new Date().getFullYear();

export default function Footer() {
  return (
    <footer className="mt-auto border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          {/* Workshop Summary */}
          <div>
            <Link to="/" className="inline-flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">
                <Box className="h-4 w-4" strokeWidth={2.2} />
              </span>
              <span className="text-base font-bold tracking-tight text-slate-900">
                Atelier <span className="text-brand-600">3D</span>
              </span>
            </Link>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-slate-600">
              Atelier local de printare 3D FDM. Atât fișierele încărcate de tine
              (.STL, .3MF), cât și modelele preconfigurate din catalog sunt
              printate exclusiv la comandă, după confirmarea telefonică.
            </p>
          </div>

          {/* Quick Links */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Linkuri utile</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              <li>
                <Link to="/" className="transition hover:text-brand-600">
                  Acasă
                </Link>
              </li>
              <li>
                <Link to="/print-custom" className="transition hover:text-brand-600">
                  Printare 3D la Comandă
                </Link>
              </li>
              <li>
                <Link to="/catalog" className="transition hover:text-brand-600">
                  Catalog Modele 3D
                </Link>
              </li>
              <li>
                <Link to="/comanda" className="transition hover:text-brand-600">
                  Verifică Comanda
                </Link>
              </li>
              <li>
                <Link to="/cos" className="transition hover:text-brand-600">
                  Coș de cumpărături
                </Link>
              </li>
            </ul>
          </div>

          {/* Contact Details */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Contact atelier</h3>
            <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
              <li className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 shrink-0 text-brand-600" />
                <a href="tel:+40700000000" className="transition hover:text-brand-600">
                  0700 000 000
                </a>
              </li>
              <li className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 shrink-0 text-brand-600" />
                <a
                  href="mailto:contact@atelier3d.ro"
                  className="transition hover:text-brand-600"
                >
                  contact@atelier3d.ro
                </a>
              </li>
              <li className="flex items-center gap-2.5">
                <Clock className="h-4 w-4 shrink-0 text-brand-600" />
                <span>Luni – Vineri, 09:00 – 18:00</span>
              </li>
              <li className="flex items-center gap-2.5">
                <MapPin className="h-4 w-4 shrink-0 text-brand-600" />
                <span>România · Curier / Ridicare personală</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-6 text-xs text-slate-500 sm:flex-row">
          <p>© {CURRENT_YEAR} Atelier 3D. Toate drepturile rezervate.</p>
          <Link
            to="/admin"
            className="text-slate-400 transition hover:text-slate-700"
          >
            Administrare
          </Link>
        </div>
      </div>
    </footer>
  );
}
