import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import GiftCardVisual from "../components/GiftCardVisual";
import { api } from "../lib/api";
import { todayISO } from "../lib/adminShared";
import { formatFrenchDate, type BoughtGiftCard } from "../lib/shop";

export default function ShopSuccessPage() {
  const [params] = useSearchParams();
  const sessionId = params.get("session_id");
  const [card, setCard] = useState<BoughtGiftCard | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) {
      setErr("Session de paiement introuvable.");
      return;
    }
    let cancelled = false;
    api<BoughtGiftCard>("/shop/gift-cards/confirm", {
      method: "POST",
      body: JSON.stringify({ sessionId }),
    })
      .then((c) => !cancelled && setCard(c))
      .catch((e) => !cancelled && setErr(e instanceof Error ? e.message : "Confirmation impossible"));
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const sentNow = card && card.deliveryDate <= todayISO();

  return (
    <div className="min-h-screen bg-[#050507] px-5 py-16 text-white">
      <div className="mx-auto max-w-md text-center">
        <p className="text-[10px] uppercase tracking-[0.3em] text-pss-pink/80">Boutique</p>
        <h1 className="mt-3 font-display text-3xl uppercase tracking-[0.08em]">Merci</h1>
        {!card && !err && <p className="mt-4 text-white/65">Confirmation du paiement…</p>}
        {err && <p className="mt-4 text-red-400">{err}</p>}
        {card && (
          <>
            <GiftCardVisual
              valueType={card.valueType}
              valueAmount={card.valueAmount}
              recipientName={card.recipientFirstName}
              expiresOn={card.expiresOn}
              className="mx-auto mt-8 max-w-sm"
            />
            <p className="mt-8 font-serif text-[17px] leading-relaxed text-white/75">
              {sentNow ? (
                <>
                  La carte part maintenant à{" "}
                  <span className="text-white">{card.recipientFirstName}</span>.
                </>
              ) : (
                <>
                  <span className="text-white">
                    {card.recipientFirstName} {card.recipientLastName}
                  </span>{" "}
                  la recevra par e-mail le{" "}
                  <span className="text-white">{formatFrenchDate(card.deliveryDate)}</span>.
                </>
              )}
            </p>
            <p className="mt-2 text-xs text-white/45">
              Envoi à {card.recipientEmail}. Je t&apos;ai aussi envoyé un récapitulatif par e-mail.
            </p>
          </>
        )}
        <div className="mt-10 flex flex-col items-center gap-3">
          <Link to="/boutique" className="text-sm text-pss-pink hover:underline">
            Retour à la boutique
          </Link>
          <Link to="/" className="text-sm text-white/50 hover:text-white">
            Accueil
          </Link>
        </div>
      </div>
    </div>
  );
}
