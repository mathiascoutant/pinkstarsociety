import { useCallback, useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import GiftCardVisual from "../components/GiftCardVisual";
import { api } from "../lib/api";
import { Icon, Modal, fmtEUR } from "../lib/adminShared";
import { formatFrenchDate, type AdminGiftCard } from "../lib/shop";

export default function AdminShopPage() {
  const { openSidebar } = useOutletContext<{ openSidebar: () => void }>();
  const [cards, setCards] = useState<AdminGiftCard[]>([]);
  const [selectedCard, setSelectedCard] = useState<AdminGiftCard | null>(null);
  const [search, setSearch] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const c = await api<{ giftCards: AdminGiftCard[] }>("/admin/shop/gift-cards");
      setCards(c.giftCards);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erreur");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter((g) =>
      [
        g.code,
        g.recipientFirstName,
        g.recipientLastName,
        g.recipientEmail,
        g.buyerFirstName,
        g.buyerLastName,
        g.buyerEmail,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [cards, search]);

  const soldTotal = cards.reduce((s, g) => s + g.priceCents, 0);

  return (
    <>
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-white/10 bg-[#050507]/90 px-4 backdrop-blur md:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" onClick={openSidebar} className="shrink-0 text-white/70 lg:hidden">
            <Icon name="menu" />
          </button>
          <h1 className="truncate font-display text-base uppercase tracking-[0.14em] sm:text-lg">
            Boutique
          </h1>
        </div>
      </header>

      <main className="px-3 py-6 sm:px-4 md:px-8 md:py-8">
        {err && (
          <div className="mb-6 flex items-start justify-between gap-3 rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            <span>{err}</span>
            <button type="button" onClick={() => setErr(null)} className="text-red-200/70 hover:text-white">
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
        )}

        <p className="mb-6 max-w-2xl text-sm text-white/55">
          Les gens choisissent eux-mêmes le montant de leur carte (de 10 à 500 €, en
          euros ronds). Ici, tu retrouves toutes les cartes vendues.
        </p>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full max-w-sm">
                <Icon name="search" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Code, nom, e-mail…"
                  className="input !pl-9"
                />
              </div>
              <p className="text-xs text-white/50">
                {cards.length} vendue{cards.length > 1 ? "s" : ""} · {fmtEUR(soldTotal)} encaissés
              </p>
            </div>
            {filteredCards.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-sm text-white/55">
                {cards.length === 0 ? "Aucune carte vendue pour l'instant." : "Aucun résultat."}
              </div>
            ) : (
              <ul className="space-y-2">
                {filteredCards.map((g) => (
                  <li key={g.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedCard(g)}
                      className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3 text-left transition hover:border-pss-pink/40"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-sm tracking-[0.08em] text-pss-pink">{g.code}</p>
                        <p className="mt-1 truncate text-xs text-white/60">
                          {g.productName} · pour {g.recipientFirstName} {g.recipientLastName} · de{" "}
                          {g.buyerFirstName} {g.buyerLastName}
                        </p>
                      </div>
                      <span className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <CardStatus g={g} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
      </main>

      {selectedCard && (
        <GiftCardModal
          // Remonte la modale quand les dates changent pour resynchroniser les champs.
          key={`${selectedCard.id}-${selectedCard.deliveryDate}-${selectedCard.expiresOn ?? ""}`}
          card={selectedCard}
          onClose={() => setSelectedCard(null)}
          onChanged={async () => {
            const r = await api<{ giftCards: AdminGiftCard[] }>("/admin/shop/gift-cards");
            setCards(r.giftCards);
            setSelectedCard(r.giftCards.find((x) => x.id === selectedCard.id) ?? null);
          }}
        />
      )}
    </>
  );
}

function CardStatus({ g }: { g: AdminGiftCard }) {
  const pill = "rounded-full border px-2 py-0.5";
  return (
    <>
      {g.lastSendError ? (
        <span className={`${pill} border-red-400/30 bg-red-500/15 text-red-200`}>Envoi en échec</span>
      ) : g.sent ? (
        <span className={`${pill} border-emerald-400/30 bg-emerald-500/15 text-emerald-300`}>Envoyée</span>
      ) : (
        <span className={`${pill} border-amber-400/30 bg-amber-500/15 text-amber-200`}>
          Envoi le {formatFrenchDate(g.deliveryDate)}
        </span>
      )}
      {!g.isActive ? (
        <span className={`${pill} border-white/15 bg-white/5 text-white/50`}>Désactivée</span>
      ) : g.expired ? (
        <span className={`${pill} border-white/15 bg-white/5 text-white/50`}>Expirée</span>
      ) : g.usesLeft === 0 ? (
        <span className={`${pill} border-white/15 bg-white/5 text-white/50`}>Utilisée</span>
      ) : (
        <span className={`${pill} border-pss-pink/30 bg-pss-pink/10 text-pss-pink`}>
          {g.valueType === "amount" ? `Solde ${fmtEUR(g.balanceCents)}` : `${g.valueAmount} %`} ·{" "}
          {g.usesLeft}/{g.maxUses}
        </span>
      )}
    </>
  );
}

function GiftCardModal({
  card,
  onClose,
  onChanged,
}: {
  card: AdminGiftCard;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [email, setEmail] = useState(card.recipientEmail);
  const [date, setDate] = useState(card.deliveryDate);
  const [expires, setExpires] = useState(card.expiresOn ?? "");

  async function run(key: string, fn: () => Promise<unknown>) {
    setErr(null);
    setBusy(key);
    try {
      await fn();
      await onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erreur");
    } finally {
      setBusy(null);
    }
  }

  const patch = (body: Record<string, unknown>) =>
    api(`/admin/shop/gift-cards/${card.id}`, { method: "PATCH", body: JSON.stringify(body) });

  return (
    <Modal title={card.code} subtitle={card.productName} onClose={onClose} wide>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <GiftCardVisual
            valueType={card.valueType}
            valueAmount={card.valueAmount}
            recipientName={card.recipientFirstName}
            code={card.code}
            expiresOn={card.expiresOn}
            className={card.isActive && card.usesLeft > 0 && !card.expired ? "" : "opacity-50 grayscale"}
          />
          <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
            <CardStatus g={card} />
          </div>
          {card.message && (
            <p className="mt-3 border-l-2 border-pss-pink/60 pl-3 text-sm italic text-white/70">
              « {card.message} »
            </p>
          )}
        </div>
        <dl className="space-y-2 text-sm">
          <Row label="Offerte par" value={`${card.buyerFirstName} ${card.buyerLastName}`} sub={card.buyerEmail} />
          <Row label="Pour" value={`${card.recipientFirstName} ${card.recipientLastName}`} sub={card.recipientEmail} />
          <Row label="Payée" value={fmtEUR(card.priceCents)} sub={card.paidAt ? new Date(card.paidAt).toLocaleString("fr-FR") : undefined} />
          <Row
            label="Envoi"
            value={card.sent && card.sentAt ? `Envoyée le ${new Date(card.sentAt).toLocaleString("fr-FR")}` : `Prévu le ${formatFrenchDate(card.deliveryDate)}`}
            sub={card.lastSendError}
          />
          <Row
            label="Validité"
            value={card.expiresOn ? `Jusqu'au ${formatFrenchDate(card.expiresOn)}` : "Sans limite"}
            sub={card.expired ? "Expirée" : undefined}
          />
          <Row
            label="Utilisations"
            value={`${card.usageCount}/${card.maxUses}`}
            sub={card.valueType === "amount" ? `Solde restant ${fmtEUR(card.balanceCents)}` : `${card.valueAmount} % par utilisation`}
          />
        </dl>
      </div>

      {card.redemptions && card.redemptions.length > 0 && (
        <div className="mt-5">
          <p className="text-xs uppercase tracking-[0.14em] text-white/55">Historique</p>
          <ul className="mt-2 space-y-1 text-xs text-white/65">
            {card.redemptions.map((r) => (
              <li key={r.ref} className="flex justify-between gap-3 rounded-lg bg-white/[0.03] px-3 py-2">
                <span>
                  {new Date(r.at).toLocaleString("fr-FR")} · Paiement en ligne
                </span>
                <span className="text-white">{r.amountCents > 0 ? `−${fmtEUR(r.amountCents)}` : "—"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6 space-y-4 border-t border-white/10 pt-5">
        {!card.sent && (
          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="input [color-scheme:dark]"
            />
            <button
              type="button"
              disabled={busy !== null || (email === card.recipientEmail && date === card.deliveryDate)}
              onClick={() => void run("patch", () => patch({ recipientEmail: email, deliveryDate: date }))}
              className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white/80 hover:border-pss-pink/40 disabled:opacity-40"
            >
              {busy === "patch" ? "…" : "Modifier"}
            </button>
          </div>
        )}

        <div>
          <p className="mb-2 text-xs uppercase tracking-[0.14em] text-white/55">Validité</p>
          <div className="flex flex-wrap gap-2">
            <input
              type="date"
              value={expires}
              onChange={(e) => setExpires(e.target.value)}
              className="input max-w-[12rem] [color-scheme:dark]"
            />
            <button
              type="button"
              disabled={busy !== null || expires === (card.expiresOn ?? "")}
              onClick={() => void run("expires", () => patch({ expiresOn: expires }))}
              className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white/80 hover:border-pss-pink/40 disabled:opacity-40"
            >
              {busy === "expires" ? "…" : "Enregistrer"}
            </button>
            {card.expiresOn && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  setExpires("");
                  void run("expires", () => patch({ expiresOn: "" }));
                }}
                className="rounded-lg px-3 py-2 text-sm text-white/50 hover:text-white disabled:opacity-40"
              >
                Sans limite
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => {
              if (card.sent && !confirm(`Renvoyer la carte à ${card.recipientEmail} ?`)) return;
              void run("send", () => api(`/admin/shop/gift-cards/${card.id}/send`, { method: "POST" }));
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm text-white/80 hover:border-pss-pink/40 disabled:opacity-40"
          >
            <Icon name="mail" className="h-4 w-4" />
            {busy === "send" ? "Envoi…" : card.sent ? "Renvoyer l'e-mail" : "Envoyer maintenant"}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run("active", () => patch({ isActive: !card.isActive }))}
            className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white/80 hover:border-pss-pink/40 disabled:opacity-40"
          >
            {card.isActive ? "Désactiver le code" : "Réactiver le code"}
          </button>
        </div>
        {err && <p className="text-sm text-red-400">{err}</p>}
      </div>
    </Modal>
  );
}

function Row({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg bg-white/[0.03] px-3 py-2">
      <dt className="text-[11px] uppercase tracking-[0.14em] text-white/45">{label}</dt>
      <dd className="mt-0.5 text-white">{value}</dd>
      {sub && <dd className="mt-0.5 break-all text-xs text-white/50">{sub}</dd>}
    </div>
  );
}
