import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import GiftCardVisual from "../components/GiftCardVisual";
import { api } from "../lib/api";
import { fmtEUR } from "../lib/adminShared";
import { formatFrenchDate, type PublicGiftCard } from "../lib/shop";

/** Page du lien « Voir ma carte cadeau » de l'e-mail. */
export default function GiftCardPage() {
  const { code } = useParams<{ code: string }>();
  const [card, setCard] = useState<PublicGiftCard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!code) return;
    api<PublicGiftCard>(`/public/gift-cards/${encodeURIComponent(code)}`)
      .then(setCard)
      .catch((e) => setErr(e instanceof Error ? e.message : "Carte introuvable"));
  }, [code]);

  async function copy() {
    if (!card) return;
    try {
      await navigator.clipboard.writeText(card.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* presse-papiers indisponible : le code reste lisible sur la carte */
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#050507] px-5 py-16 text-white">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(244,63,155,0.22),transparent_55%)]" />
      </div>
      <div className="relative mx-auto max-w-md text-center">
        <Link
          to="/"
          className="font-display text-base uppercase tracking-[0.06em] text-white"
        >
          PinkStar<span className="text-pss-pink">.</span>Society
        </Link>

        {err && <p className="mt-16 text-red-400">{err}</p>}
        {!card && !err && <p className="mt-16 text-white/60">Chargement…</p>}

        {card && (
          <>
            <h1 className="mt-10 font-display text-3xl uppercase leading-tight tracking-[0.04em]">
              {card.recipientFirstName}, <span className="text-pss-pink">c&apos;est pour toi</span>
            </h1>
            {card.buyerFirstName && (
              <p className="mt-2 font-serif text-[16px] text-white/60">
                De la part de {card.buyerFirstName}
              </p>
            )}
            <motion.div
              initial={{ opacity: 0, y: 24, rotate: -4 }}
              animate={{ opacity: 1, y: 0, rotate: 0 }}
              transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
              className="mt-8"
            >
              <GiftCardVisual
                valueType={card.valueType}
                valueAmount={card.valueAmount}
                recipientName={card.recipientFirstName}
                code={card.code}
                expiresOn={card.expiresOn}
                className={card.usable ? "" : "opacity-50 grayscale"}
              />
            </motion.div>

            {card.message && (
              <blockquote className="mx-auto mt-8 max-w-sm border-l-2 border-pss-pink pl-4 text-left font-serif text-[16px] italic leading-relaxed text-white/80">
                « {card.message} »
              </blockquote>
            )}

            <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-left">
              {card.usable ? (
                <>
                  <p className="text-sm text-white/75">
                    {card.valueType === "amount" ? (
                      <>
                        Solde : <span className="text-white">{fmtEUR(card.balanceCents)}</span>
                      </>
                    ) : (
                      <>
                        Réduction : <span className="text-white">{card.valueAmount} %</span>
                      </>
                    )}
                    {" · "}
                    {card.usesLeft} utilisation{card.usesLeft > 1 ? "s" : ""} restante
                    {card.usesLeft > 1 ? "s" : ""}
                    {card.expiresOn && (
                      <>
                        {" · "}valable jusqu&apos;au{" "}
                        <span className="text-white">{formatFrenchDate(card.expiresOn)}</span>
                      </>
                    )}
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-white/60">
                    Écris-moi en DM Instagram pour réserver ta prestation, puis saisis
                    ton code au moment de payer ta réservation en ligne (« J&apos;ai une
                    carte cadeau »).
                  </p>
                  {card.valueType === "amount" && card.maxUses <= 1 && (
                    <p className="mt-3 rounded-xl border border-amber-300/25 bg-amber-400/[0.06] px-4 py-3 text-sm leading-relaxed text-white/70">
                      <span className="font-medium text-amber-100">Utilisable en une seule fois.</span>{" "}
                      Le montant restant ne pourra pas être utilisé plus tard.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-white/60">
                  {card.expired && card.expiresOn
                    ? `Cette carte cadeau a expiré le ${formatFrenchDate(card.expiresOn)}.`
                    : "Cette carte cadeau a déjà été utilisée."}
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={() => void copy()} className="btn-chrome">
                  {copied ? "Code copié" : "Copier le code"}
                </button>
                <a
                  href="https://instagram.com/pinkstar_society"
                  target="_blank"
                  rel="noreferrer"
                  className="btn-pink"
                >
                  DM Instagram
                </a>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
