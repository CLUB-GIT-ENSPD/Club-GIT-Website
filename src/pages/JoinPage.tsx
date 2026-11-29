import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Clock3, Sparkles, UserPlus } from 'lucide-react';

// Add the application form URL here when it is ready.
const JOIN_FORM_URL = '';

export const JoinPage: React.FC = () => (
  <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
    <header className="border-b border-slate-200 bg-white/95 shadow-xs backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link
          to="/"
          className="flex items-center gap-3 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#261c72]"
          aria-label="Retour à l'accueil du Club GIT"
        >
          <img
            src="/images/logo-version-2.png"
            alt="Logo Club GIT"
            className="h-9 w-auto object-contain"
            onError={(event) => {
              event.currentTarget.src = '/images/logo_couleur.png';
            }}
          />
          <span className="font-display text-base font-bold text-slate-900">
            <span className="text-[#261c72]">Club GIT</span>{' '}
            <span className="text-[#ff7f00]">·</span>{' '}
            <span className="text-[#261c72]">ENSPD</span>
          </span>
        </Link>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-[#261c72]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Retour au site</span>
        </Link>
      </div>
    </header>

    <main className="relative flex flex-1 items-center justify-center overflow-hidden px-4 py-16">
      <div className="pointer-events-none absolute -top-32 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-[#261c72]/10 blur-3xl" />
      <section className="relative w-full max-w-2xl rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-lg sm:p-12">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-orange-50 text-[#ff7f00]">
          <Clock3 className="h-8 w-8" aria-hidden="true" />
        </div>
        <p className="mt-6 inline-flex items-center gap-1.5 rounded-full bg-[#261c72]/5 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#261c72]">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Coming soon
        </p>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Rejoignez-nous très bientôt
        </h1>
        <p className="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-slate-600 sm:text-base">
          La prochaine campagne d'adhésion au Club GIT se prépare. Le formulaire de candidature sera
          disponible ici dès l'ouverture des inscriptions.
        </p>

        {JOIN_FORM_URL.trim() ? (
          <a
            href={JOIN_FORM_URL}
            className="mt-8 inline-flex items-center justify-center gap-2 rounded-xl bg-[#ff7f00] px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#e67200]"
          >
            <UserPlus className="h-4 w-4" />
            Accéder au formulaire
            <ArrowRight className="h-4 w-4" />
          </a>
        ) : (
          <p className="mt-8 text-sm font-medium text-[#261c72]">
            Les inscriptions ouvriront prochainement.
          </p>
        )}

        <Link
          to="/"
          className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-slate-600 transition-colors hover:text-[#261c72]"
        >
          <ArrowLeft className="h-4 w-4" />
          Découvrir le site en attendant
        </Link>
      </section>
    </main>

    <footer className="border-t border-slate-200 bg-white px-4 py-5 text-center text-xs text-slate-500">
      © 2026 Club GIT · École Nationale Supérieure Polytechnique de Douala. Tous droits réservés.
    </footer>
  </div>
);
