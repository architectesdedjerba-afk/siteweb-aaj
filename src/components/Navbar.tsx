/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Link, useLocation } from "react-router-dom";
import { UserCircle, Menu, X } from "lucide-react";
import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/AuthContext";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { NotificationBell } from "./notifications/NotificationBell";
import { isMobileApp } from "../lib/appMode";

export const Navbar = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();
  const { t } = useI18n();
  const { user, profile, loading } = useAuth();
  const isAuthed = Boolean(user && profile);
  // Masqué pendant la vérification de session (évite le flash « Connexion »)
  // et sur l'espace adhérents lui-même, où il pointerait vers la page courante.
  const inMemberSpace = location.pathname.startsWith("/espace-adherents");
  const showMemberButton = !loading && !inMemberSpace;
  // Sur l'espace adhérents, la barre d'outils de la page (menu, recherche,
  // statut, déconnexion) est injectée dans ces deux emplacements pour tenir
  // sur une seule ligne avec la navigation du site.
  const desktopLinks = inMemberSpace ? "hidden xl:flex items-center gap-5" : "hidden md:flex items-center gap-8";
  const burgerVisibility = inMemberSpace ? "xl:hidden" : "md:hidden";

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setIsOpen(false);
  }, [location.pathname]);

  const navLinks = [
    { name: t("nav.home"), path: "/" },
    { name: t("nav.about"), path: "/aaj" },
    { name: t("nav.events"), path: "/evennements" },
    { name: t("nav.partners"), path: "/partenaires" },
    { name: t("nav.jobs"), path: "/emplois" },
    { name: t("nav.directory"), path: "/annuaire" },
  ];

  // Application mobile : barre réduite au logo (+ notifications), sans les
  // liens du site public.
  if (isMobileApp()) {
    return (
      <nav
        className="fixed top-0 left-0 right-0 z-50 h-16 border-b border-aaj-border bg-white"
        aria-label="Navigation principale"
      >
        <div className="h-full w-full px-4 flex justify-between items-center">
          <Link to="/espace-adherents" className="flex items-center gap-2" aria-label="Espace adhérents">
            <span className="font-display font-extrabold text-xl tracking-widest text-aaj-dark">
              AA<span className="text-aaj-royal">J</span>
            </span>
            <span className="text-[11px] font-black uppercase tracking-[2px] text-aaj-gray">
              Adhérents
            </span>
          </Link>
          {isAuthed && <NotificationBell variant="mobile" />}
        </div>
      </nav>
    );
  }

  return (
    <nav
      className={`fixed top-0 left-0 right-0 z-50 h-16 border-b transition-all duration-300 ${
        scrolled
          ? "bg-white/90 backdrop-blur-lg border-aaj-border shadow-sm"
          : "bg-white/70 backdrop-blur-lg border-transparent"
      }`}
      aria-label="Navigation principale"
    >
      <div
        className={`h-full ${
          inMemberSpace
            ? "w-full px-3 sm:px-4 md:px-6 lg:px-8 xl:px-10"
            : "max-w-7xl mx-auto px-6"
        }`}
      >
        <div className={`flex justify-between items-center h-full ${inMemberSpace ? "gap-3 xl:gap-5" : ""}`}>
          <Link to="/" className="flex items-center gap-1 group shrink-0" aria-label="Accueil AAJ">
            <span className="font-display font-extrabold text-xl tracking-widest text-aaj-dark">AA<span className="text-aaj-royal">J</span></span>
          </Link>

          {inMemberSpace && (
            <div id="navbar-member-start" className="flex-1 min-w-0 flex items-center gap-2" />
          )}

          <div className={desktopLinks}>
            {navLinks.map((link) => {
              const active = location.pathname === link.path;
              return (
                <Link
                  key={link.path}
                  to={link.path}
                  aria-current={active ? "page" : undefined}
                  className={`${inMemberSpace ? "text-[12px] tracking-wider" : "text-[13px] tracking-widest"} font-bold uppercase whitespace-nowrap transition-all hover:text-aaj-royal ${
                    active ? "text-aaj-royal border-b-2 border-aaj-royal pb-1" : "text-aaj-dark"
                  }`}
                >
                  {link.name}
                </Link>
              );
            })}
            <LanguageSwitcher />
            {isAuthed && <NotificationBell />}
            {showMemberButton && (
            <Link
              to="/espace-adherents"
              aria-label={t(isAuthed ? "nav.memberSpace" : "nav.members")}
              className="flex items-center gap-2 bg-aaj-dark text-white px-5 py-2.5 rounded text-[13px] font-bold uppercase tracking-widest hover:bg-aaj-royal transition-all"
            >
              <UserCircle size={16} className="bg-white rounded-full text-aaj-dark p-0.5" aria-hidden="true" />
              <span>{t(isAuthed ? "nav.memberSpace" : "nav.members")}</span>
            </Link>
            )}
          </div>

          {inMemberSpace && (
            <div id="navbar-member-end" className="shrink-0 flex items-center gap-2" />
          )}

          <div className={burgerVisibility}>
            <button
              type="button"
              onClick={() => setIsOpen(!isOpen)}
              aria-expanded={isOpen}
              aria-controls="mobile-menu"
              aria-label={isOpen ? "Fermer le menu" : "Ouvrir le menu"}
              className="text-slate-600 hover:text-aaj-dark p-2"
            >
              {isOpen ? <X size={24} aria-hidden="true" /> : <Menu size={24} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            id="mobile-menu"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className={`${burgerVisibility} bg-white border-b border-slate-100 overflow-hidden`}
          >
            <div className="px-4 pt-2 pb-6 space-y-4">
              {navLinks.map((link) => (
                <Link
                  key={link.path}
                  to={link.path}
                  onClick={() => setIsOpen(false)}
                  className="block text-lg font-medium text-slate-900 hover:text-aaj-royal py-2"
                >
                  {link.name}
                </Link>
              ))}
              <div className="pt-2">
                <LanguageSwitcher />
              </div>
              {isAuthed && (
                <div className="pt-2 border-t border-slate-100">
                  <NotificationBell variant="mobile" onOpen={() => setIsOpen(false)} />
                </div>
              )}
              {showMemberButton && (
              <Link
                to="/espace-adherents"
                onClick={() => setIsOpen(false)}
                className="flex items-center gap-3 bg-aaj-dark text-white px-6 py-4 rounded-xl text-lg font-medium"
              >
                <UserCircle size={24} aria-hidden="true" />
                <span>{t(isAuthed ? "nav.memberSpace" : "nav.members")}</span>
              </Link>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </nav>
  );
};
