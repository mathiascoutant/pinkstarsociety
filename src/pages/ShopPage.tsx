import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import GiftCardVisual from "../components/GiftCardVisual";
import GiftOfferModal from "../components/GiftOfferModal";
import { useAuth } from "../context/AuthContext";
import { api } from "../lib/api";
import { todayISO } from "../lib/adminShared";
import {
  GIFT_VALIDITY_MONTHS,
  formatFrenchDate,
  giftExpiresOn,
  validityLabel,
  type BoughtGiftCard,
} from "../lib/shop";

/** Articles de la boutique : un clic ouvre le formulaire où tout se choisit. */
const SHOP_ITEMS = [
  {
    id: "carte-cadeau",
    title: "Carte cadeau",
    description:
      "Le montant de ton choix, à utiliser en une seule fois sur la prestation de son choix.",
    meta: `${validityLabel(GIFT_VALIDITY_MONTHS)} · 1 utilisation · envoi par e-mail`,
  },
] as const;

type ShopItemId = (typeof SHOP_ITEMS)[number]["id"];

export default function ShopPage() {
  const { user, loading: authLoading } = useAuth();
  const nav = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [open, setOpen] = useState<ShopItemId | null>(null);
  const [myCards, setMyCards] = useState<BoughtGiftCard[]>([]);

  useEffect(() => {
    if (!user) {
      setMyCards([]);
      return;
    }
    api<{ giftCards: BoughtGiftCard[] }>("/me/gift-cards")
      .then((r) => setMyCards(r.giftCards))
      .catch(() => setMyCards([]));
  }, [user]);

  // Retour de connexion : /boutique?offrir=<article> rouvre le formulaire.
  useEffect(() => {
    const raw = searchParams.get("offrir");
    if (!raw || authLoading || !user) return;
    const item = SHOP_ITEMS.find((x) => x.id === raw);
    if (item) setOpen(item.id);
    setSearchParams({}, { replace: true });
  }, [searchParams, user, authLoading, setSearchParams]);

  function onOpen(id: ShopItemId) {
    if (!user) {
      nav(`/connexion?redirect=${encodeURIComponent(`/boutique?offrir=${id}`)}`);
      return;
    }
    setOpen(id);
  }

  return (
    <div className="relative min-h-screen bg-[#050507] text-white">
      <Navbar />
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 grid-noise opacity-[0.18]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(244,63,155,0.18),transparent_55%)]" />
        <div className="absolute -left-40 top-[40%] h-[28rem] w-[28rem] rounded-full bg-pss-pink/[0.07] blur-[120px]" />
      </div>

      <main className="relative z-10 mx-auto w-full max-w-[1100px] px-5 pb-24 pt-32 md:px-10 md:pt-40">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
          className="mb-12 text-center md:mb-16"
        >
          <div className="flex items-center justify-center gap-3 text-[10px] uppercase tracking-[0.34em] text-white/50">
            <span className="h-px w-8 bg-gradient-to-r from-transparent to-pss-pink/70" />
            <span>Boutique</span>
            <span className="h-px w-8 bg-gradient-to-l from-transparent to-pss-pink/70" />
          </div>
          <h1 className="mt-5 font-display text-[2.6rem] uppercase leading-[0.95] tracking-[-0.03em] sm:text-5xl md:text-6xl">
            <span className="block text-white">Offre une</span>
            <span className="block text-pss-pink">carte cadeau</span>
          </h1>
          <p className="mx-auto mt-5 max-w-md font-serif text-[16px] leading-relaxed text-white/60 md:text-[17px]">
            Choisis ta carte et son montant, dis-moi pour qui, et je l&apos;envoie
            par e-mail le jour que tu veux.
          </p>
        </motion.div>

        <div className="flex flex-wrap justify-center gap-6">
          {SHOP_ITEMS.map((item, i) => (
            <motion.button
              key={item.id}
              type="button"
              onClick={() => onOpen(item.id)}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 + i * 0.07, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="group flex w-full max-w-[22rem] flex-col rounded-[1.75rem] border border-white/[0.08] bg-gradient-to-b from-white/[0.055] to-white/[0.015] p-4 text-left transition hover:-translate-y-1 hover:border-pss-pink/40 hover:shadow-[0_30px_70px_-40px_rgba(244,63,155,0.7)] sm:p-5"
            >
              <GiftCardVisual
                valueType="amount"
                valueAmount={0}
                hideValue
                expiresOn={giftExpiresOn(todayISO(), GIFT_VALIDITY_MONTHS)}
              />
              <div className="mt-5 flex flex-1 flex-col px-1">
                <h2 className="font-display text-xl uppercase leading-tight tracking-[0.04em]">
                  {item.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-white/60">{item.description}</p>
                <p className="mt-2 text-[11px] uppercase tracking-[0.18em] text-white/40">{item.meta}</p>
                <span className="btn-pink mt-5 justify-center">
                  Choisir
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                    <path d="M5 12h14M13 5l7 7-7 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </div>
            </motion.button>
          ))}
        </div>

        {!authLoading && !user && (
          <p className="mt-8 text-center text-xs text-white/45">
            Il faut être connecté pour offrir une carte.{" "}
            <Link to="/connexion?redirect=%2Fboutique" className="text-pss-pink hover:underline">
              Connexion
            </Link>{" "}
            ·{" "}
            <Link to="/inscription?redirect=%2Fboutique" className="text-pss-pink hover:underline">
              Inscription
            </Link>
          </p>
        )}

        {myCards.length > 0 && (
          <section className="mx-auto mt-16 max-w-2xl">
            <h2 className="text-[11px] uppercase tracking-[0.24em] text-white/50">
              Tes cartes offertes
            </h2>
            <ul className="mt-4 space-y-2">
              {myCards.map((g) => (
                <li
                  key={g.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm text-white">
                      {g.productName} · pour {g.recipientFirstName} {g.recipientLastName}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-white/45">{g.recipientEmail}</p>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-1 text-[11px] ${
                      g.sent
                        ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-300"
                        : "border-amber-400/30 bg-amber-500/15 text-amber-200"
                    }`}
                  >
                    {g.sent ? "Envoyée" : `Envoi le ${formatFrenchDate(g.deliveryDate)}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <Footer />

      {open === "carte-cadeau" && <GiftOfferModal onClose={() => setOpen(null)} />}
    </div>
  );
}
