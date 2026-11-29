import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Navbar from "../components/Navbar";
import { api } from "../lib/api";
import { compressImageFile } from "../lib/compressImage";
import { useBodyScrollLock } from "../lib/useBodyScrollLock";
import { useAuth } from "../context/AuthContext";
import { giftCheckoutSplit, type PublicGiftCard } from "../lib/shop";

/** Limite aussi appliquée côté API (filestore.MaxImages). */
const MAX_INSPIRATION_IMAGES = 2;

type InspirationImage = {
  id: string;
  originalName?: string;
  thumbUrl: string;
  fullUrl: string;
};

type PublicBooking = {
  serviceTypeName: string;
  date: string;
  time: string;
  priceCents: number;
  depositCents: number;
  /** Total déjà encaissé en ligne (acompte, paiements partiels…). */
  paidCents: number;
  remainingCents: number;
  /** Montant minimum d'un paiement partiel en carte. */
  minPartialCents: number;
  /** Le client a choisi de régler le reliquat en espèces le jour J. */
  cashOnSiteIntent?: boolean;
  description: string;
  inspirationRequired?: boolean;
  inspirationImages?: InspirationImage[];
  inspirationImagesCount?: number;
  inspirationReady?: boolean;
  paymentStatus: string;
  visitStatus?: string;
  visitLabelFR?: string;
  canPayDeposit: boolean;
  canPayFull: boolean;
  canPayBalance: boolean;
  canPayPartial: boolean;
  paidLabel: string;
  /** true si la même demi-journée a déjà été réservée par quelqu'un d'autre. */
  slotTaken?: boolean;
  /** Pseudo Instagram déjà renseigné (sans @). */
  instagram?: string;
};

type PayKind = "full" | "deposit" | "balance" | "partial";

function fmtEUR(cents: number) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
  }).format(cents / 100);
}

/** "12,50" / "12.5" → 1250 centimes. null si la saisie n'est pas un montant. */
function eurosInputToCents(raw: string): number | null {
  const s = raw.trim().replace(",", ".").replace(/\s/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(parseFloat(s) * 100);
}

/**
 * "@pseudo", "pseudo" ou lien instagram.com/pseudo → "pseudo".
 * null si ce n'est pas un pseudo Instagram valide. Même règle que l'API.
 */
function normalizeInstagram(raw: string): string | null {
  let s = raw.trim();
  const i = s.toLowerCase().indexOf("instagram.com/");
  if (i >= 0) s = s.slice(i + "instagram.com/".length).split(/[/?#]/)[0];
  s = s.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(s) ? s : null;
}

function centsToEurosInput(cents: number) {
  return (cents / 100).toFixed(2).replace(/\.00$/, "");
}

/** Proposition par défaut : la moitié du reste dû, bornée au minimum autorisé. */
function defaultPartialCents(d: {
  remainingCents: number;
  minPartialCents: number;
}) {
  const half = Math.round(d.remainingCents / 2 / 100) * 100;
  return Math.min(Math.max(half, d.minPartialCents), d.remainingCents);
}

function visitRowClass(label?: string, status?: string) {
  if (label === "Confirmé") return "text-emerald-400/95";
  if (status === "completed") return "text-sky-300/95";
  if (status === "in_progress") return "text-emerald-400/95";
  if (status === "pending_validation") return "text-amber-200/90";
  return "text-white/70";
}

export default function ReservationPage() {
  const { token } = useParams<{ token: string }>();
  const { user } = useAuth();
  const nav = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const instagramRef = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<PublicBooking | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState<string | null>(null);
  const [authModal, setAuthModal] = useState(false);
  const [guestModal, setGuestModal] = useState(false);
  const [guestFirst, setGuestFirst] = useState("");
  const [guestLast, setGuestLast] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestErr, setGuestErr] = useState<string | null>(null);
  const [pendingKind, setPendingKind] = useState<PayKind | null>(null);
  const [pendingAmount, setPendingAmount] = useState<number | null>(null);
  const [instagram, setInstagram] = useState("");
  const [instagramErr, setInstagramErr] = useState<string | null>(null);
  const [partialModal, setPartialModal] = useState(false);
  const [partialEuros, setPartialEuros] = useState("");
  const [partialErr, setPartialErr] = useState<string | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [giftOpen, setGiftOpen] = useState(false);
  const [giftInput, setGiftInput] = useState("");
  const [giftCard, setGiftCard] = useState<PublicGiftCard | null>(null);
  const [giftErr, setGiftErr] = useState<string | null>(null);
  const [giftBusy, setGiftBusy] = useState(false);
  const [payChoice, setPayChoice] = useState<"deposit" | "full">("deposit");
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const b = await api<PublicBooking>(`/public/bookings/${token}`);
        if (!cancelled) {
          setData(b);
          if (b.instagram) setInstagram(`@${b.instagram}`);
        }
      } catch (e) {
        if (!cancelled)
          setErr(e instanceof Error ? e.message : "Lien invalide");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  useBodyScrollLock(
    lightboxIndex !== null || authModal || guestModal || partialModal,
  );

  const lightboxCount = data?.inspirationImages?.length ?? 0;

  function stepLightbox(delta: number) {
    setLightboxIndex((i) =>
      i === null || lightboxCount === 0
        ? i
        : (i + delta + lightboxCount) % lightboxCount,
    );
  }

  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxIndex(null);
      if (e.key === "ArrowRight") stepLightbox(1);
      if (e.key === "ArrowLeft") stepLightbox(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxIndex, lightboxCount]);

  function onTouchStart(e: React.TouchEvent) {
    const t = e.changedTouches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
    swiped.current = false;
  }

  function onTouchEnd(e: React.TouchEvent) {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || lightboxCount < 2) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    // Swipe horizontal franc uniquement : on ignore les gestes verticaux.
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy)) return;
    swiped.current = true;
    stepLightbox(dx < 0 ? 1 : -1);
  }

  async function checkout(
    kind: PayKind,
    amountCents: number | null,
    guest?: { firstName: string; lastName: string; email: string },
  ) {
    if (!token) return;
    setPayBusy(kind);
    try {
      const body: Record<string, unknown> = { kind };
      if (kind === "partial" && amountCents != null) body.amountCents = amountCents;
      if (guest) body.guest = guest;
      const ig = normalizeInstagram(instagram);
      if (ig) body.instagram = ig;
      if (giftCard) body.giftCardCode = giftCard.code;
      const res = await api<{ url?: string; paid?: boolean }>(
        `/public/bookings/${token}/checkout`,
        { method: "POST", body: JSON.stringify(body) },
      );
      // Carte cadeau qui couvre tout le montant : rien à payer chez Stripe.
      if (res.paid) {
        window.location.reload();
        return;
      }
      if (res.url) window.location.href = res.url;
    } catch (e) {
      alert(e instanceof Error ? e.message : "Paiement indisponible");
    } finally {
      setPayBusy(null);
    }
  }

  async function applyGiftCard(e: React.FormEvent) {
    e.preventDefault();
    const code = giftInput.trim();
    if (!code) return;
    setGiftErr(null);
    setGiftBusy(true);
    try {
      const card = await api<PublicGiftCard>(
        `/public/gift-cards/${encodeURIComponent(code)}`,
      );
      if (!card.usable) {
        setGiftErr(
          card.expired
            ? "Cette carte cadeau a expiré."
            : "Cette carte cadeau a déjà été utilisée.",
        );
        return;
      }
      setGiftCard(card);
    } catch {
      setGiftErr("Code introuvable. Vérifie qu'il est bien recopié.");
    } finally {
      setGiftBusy(false);
    }
  }

  /**
   * Premier paiement : le pseudo Instagram est obligatoire (je dois savoir avec
   * qui j'ai échangé en DM). false + message sous le champ s'il manque.
   */
  function checkInstagram(): boolean {
    if (data?.paymentStatus !== "pending") return true;
    if (normalizeInstagram(instagram)) return true;
    setInstagramErr(
      instagram.trim()
        ? "Ce pseudo Instagram n'est pas valide."
        : "Ton compte Instagram est obligatoire pour payer.",
    );
    instagramRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    instagramRef.current?.focus({ preventScroll: true });
    return false;
  }

  function onPayClick(kind: PayKind, amountCents: number | null = null) {
    if (
      data?.inspirationRequired &&
      data.paymentStatus === "pending" &&
      !data.inspirationImages?.length
    ) {
      setUploadErr("Ajoute au moins une image d'inspiration avant de payer.");
      return;
    }
    if (!checkInstagram()) return;
    if (user) {
      void checkout(kind, amountCents);
      return;
    }
    setPendingKind(kind);
    setPendingAmount(amountCents);
    setAuthModal(true);
  }

  /** Ouvre la saisie du montant à régler en carte (le reste en espèces le jour J). */
  function openPartialModal() {
    if (!data) return;
    if (
      data.inspirationRequired &&
      data.paymentStatus === "pending" &&
      !data.inspirationImages?.length
    ) {
      setUploadErr("Ajoute au moins une image d'inspiration avant de payer.");
      return;
    }
    if (!checkInstagram()) return;
    setPartialErr(null);
    setPartialEuros(centsToEurosInput(defaultPartialCents(data)));
    setPartialModal(true);
  }

  function submitPartial() {
    if (!data) return;
    const cents = eurosInputToCents(partialEuros);
    if (cents == null) {
      setPartialErr("Montant invalide.");
      return;
    }
    if (cents < data.minPartialCents) {
      setPartialErr(`Le montant minimum est de ${fmtEUR(data.minPartialCents)}.`);
      return;
    }
    if (cents > data.remainingCents) {
      setPartialErr(`Le montant maximum est de ${fmtEUR(data.remainingCents)}.`);
      return;
    }
    setPartialModal(false);
    setPartialErr(null);
    onPayClick("partial", cents);
  }

  function goLogin() {
    if (!token) return;
    const redirect = `/reservation/${token}`;
    setAuthModal(false);
    nav(`/connexion?redirect=${encodeURIComponent(redirect)}`);
  }

  function continueAsGuest() {
    setAuthModal(false);
    setGuestErr(null);
    setGuestModal(true);
  }

  function submitGuest() {
    const first = guestFirst.trim();
    const last = guestLast.trim();
    const email = guestEmail.trim();
    if (!first || !last) {
      setGuestErr("Renseigne ton prénom et ton nom.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setGuestErr("Adresse e-mail invalide.");
      return;
    }
    const k = pendingKind;
    const amount = pendingAmount;
    setGuestModal(false);
    setPendingKind(null);
    setPendingAmount(null);
    if (k) void checkout(k, amount, { firstName: first, lastName: last, email });
  }

  async function onFilesSelected(files: FileList | null) {
    if (!token || !files?.length) return;
    const current = data?.inspirationImages?.length ?? 0;
    if (current + files.length > MAX_INSPIRATION_IMAGES) {
      const left = MAX_INSPIRATION_IMAGES - current;
      setUploadErr(
        left > 0
          ? `${MAX_INSPIRATION_IMAGES} images maximum par réservation : tu peux encore en ajouter ${left}.`
          : `${MAX_INSPIRATION_IMAGES} images maximum par réservation.`,
      );
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setUploadBusy(true);
    setUploadErr(null);
    try {
      const form = new FormData();
      for (const file of Array.from(files)) {
        const compressed = await compressImageFile(file);
        form.append("files", compressed);
      }
      const res = await api<{ images: InspirationImage[]; count: number }>(
        `/public/bookings/${token}/inspiration-images`,
        { method: "POST", body: form },
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              inspirationImages: res.images,
              inspirationImagesCount: res.count,
              inspirationReady: res.count > 0,
              canPayDeposit: prev.paymentStatus === "pending" && res.count > 0,
              canPayFull: prev.paymentStatus === "pending" && res.count > 0,
              canPayPartial:
                prev.paymentStatus === "pending" &&
                res.count > 0 &&
                prev.remainingCents > prev.minPartialCents,
            }
          : prev,
      );
    } catch (e) {
      setUploadErr(e instanceof Error ? e.message : "Upload impossible");
    } finally {
      setUploadBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function removeImage(imageId: string) {
    if (!token) return;
    setDeletingId(imageId);
    setUploadErr(null);
    try {
      const res = await api<{ images: InspirationImage[]; count: number }>(
        `/public/bookings/${token}/inspiration-images/${imageId}`,
        { method: "DELETE" },
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              inspirationImages: res.images,
              inspirationImagesCount: res.count,
              inspirationReady: !prev.inspirationRequired || res.count > 0,
              canPayDeposit:
                prev.paymentStatus === "pending" &&
                (!prev.inspirationRequired || res.count > 0),
              canPayFull:
                prev.paymentStatus === "pending" &&
                (!prev.inspirationRequired || res.count > 0),
              canPayPartial:
                prev.paymentStatus === "pending" &&
                (!prev.inspirationRequired || res.count > 0) &&
                prev.remainingCents > prev.minPartialCents,
            }
          : prev,
      );
    } catch (e) {
      setUploadErr(e instanceof Error ? e.message : "Suppression impossible");
    } finally {
      setDeletingId(null);
    }
  }

  if (err) return <ReservationNotFound message={err} />;
  if (!data) {
    return (
      <div className="min-h-screen bg-[#050507] px-5 pb-20 pt-28 text-white md:pt-36">
        <Navbar />
        <div className="mx-auto flex max-w-5xl items-center gap-3 text-sm text-white/50">
          <span className="h-2 w-2 animate-pulse rounded-full bg-pss-pink" />
          Chargement de ta réservation…
        </div>
      </div>
    );
  }

  const pending = data.paymentStatus === "pending";
  const fullyPaid = data.paymentStatus === "paid";
  const paid = fullyPaid || data.paymentStatus === "deposit_paid";
  const needsInspiration = !!data.inspirationRequired && pending;
  const images = data.inspirationImages ?? [];
  const hasInspiration = images.length > 0;
  const payBlockedByInspo = needsInspiration && !hasInspiration;
  // Les images ne sont modifiables qu'avant paiement (règle côté API).
  const canEditInspiration = pending;
  const showInspiration = needsInspiration || hasInspiration;
  const canPayNow = !data.slotTaken && (pending || data.canPayBalance);

  // Répartition carte cadeau / carte bancaire pour chaque façon de payer.
  const split = (amountCents: number) =>
    giftCard
      ? giftCheckoutSplit(giftCard, amountCents, data.priceCents, data.remainingCents)
      : { discount: 0, toPay: amountCents };
  const depositSplit = split(data.depositCents);
  const fullSplit = split(data.priceCents);
  const balanceSplit = split(data.remainingCents);
  // L'acompte n'a plus de sens quand la carte cadeau laisse moins que lui à payer.
  const offerDeposit = pending && depositSplit.toPay < fullSplit.toPay;
  const choice: "deposit" | "full" = offerDeposit ? payChoice : "full";
  const selected = pending
    ? choice === "deposit"
      ? depositSplit
      : fullSplit
    : balanceSplit;
  const giftDiscount = giftCard ? selected.discount : 0;
  const dueAfterGift = Math.max(0, data.remainingCents - giftDiscount);
  const dueOnSite = Math.max(0, dueAfterGift - selected.toPay);
  const coveredByGift = !!giftCard && selected.toPay === 0;
  const payKind: PayKind = pending ? choice : "balance";

  const ctaLabel =
    payBusy === payKind
      ? "Redirection…"
      : coveredByGift
        ? "Valider avec ma carte cadeau"
        : pending && choice === "deposit"
          ? `Payer l'acompte · ${fmtEUR(selected.toPay)}`
          : pending
            ? `Payer · ${fmtEUR(selected.toPay)}`
            : `Payer le solde · ${fmtEUR(selected.toPay)}`;

  const status = fullyPaid
    ? { dot: "bg-emerald-400", ring: "border-emerald-400/30 bg-emerald-400/[0.08] text-emerald-200" }
    : paid
      ? { dot: "bg-pss-pink", ring: "border-pss-pink/30 bg-pss-pink/[0.08] text-pss-pink" }
      : data.slotTaken
        ? { dot: "bg-red-400", ring: "border-red-400/30 bg-red-500/[0.08] text-red-200" }
        : { dot: "bg-amber-300", ring: "border-amber-300/30 bg-amber-300/[0.07] text-amber-100" };

  // Appelé comme fonction (pas <Composant />) pour que le champ garde le focus.
  const giftBlock = () => {
    if (giftCard) {
      // Carte à usage unique : ce qui dépasse le reste à payer est perdu.
      const giftLost =
        giftCard.valueType === "amount" ? Math.max(0, giftCard.balanceCents - giftDiscount) : 0;
      return (
        <div className="space-y-2">
          <div className="flex items-center gap-3 rounded-2xl border border-pss-pink/35 bg-pss-pink/[0.07] p-3">
            <MiniGiftCard />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] uppercase tracking-[0.2em] text-pss-pink/90">
                Carte appliquée
              </p>
              <p className="mt-0.5 flex items-baseline gap-2 text-sm text-white">
                <span className="font-medium">−{fmtEUR(giftDiscount)}</span>
                <span className="truncate font-mono text-[11px] tracking-[0.08em] text-white/50">
                  {giftCard.code}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setGiftCard(null);
                setGiftInput("");
                setGiftOpen(false);
              }}
              className="shrink-0 rounded-full px-2 py-1 text-xs text-white/50 underline decoration-white/20 underline-offset-4 transition hover:text-white"
            >
              Retirer
            </button>
          </div>
          {giftLost > 0 && (
            <p className="rounded-xl border border-amber-300/25 bg-amber-400/[0.06] px-3 py-2 text-xs leading-relaxed text-white/70">
              <span className="font-medium text-amber-100">
                {fmtEUR(giftLost)} de ta carte ne seront pas utilisés.
              </span>{" "}
              Utilisable en une seule fois, le montant restant ne pourra pas être utilisé plus tard.
            </p>
          )}
        </div>
      );
    }
    if (giftOpen) {
      return (
        <form
          onSubmit={applyGiftCard}
          className="rounded-2xl border border-white/12 bg-black/30 p-3"
        >
          <div className="flex items-center justify-between gap-3 px-1">
            <label
              htmlFor="gift-code"
              className="text-[10px] uppercase tracking-[0.2em] text-white/50"
            >
              Code carte cadeau
            </label>
            <button
              type="button"
              onClick={() => {
                setGiftOpen(false);
                setGiftErr(null);
              }}
              className="text-[11px] text-white/40 transition hover:text-white/70"
            >
              Annuler
            </button>
          </div>
          <div className="mt-2 flex gap-2">
            <input
              id="gift-code"
              autoFocus
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              placeholder="PSS-XXXX-XXXX"
              value={giftInput}
              onChange={(e) => {
                setGiftInput(e.target.value.toUpperCase());
                setGiftErr(null);
              }}
              aria-invalid={!!giftErr}
              className={`w-full min-w-0 rounded-xl border bg-black/40 px-3.5 py-2.5 font-mono text-sm tracking-[0.1em] text-white outline-none placeholder:text-white/25 focus:border-pss-pink/50 ${
                giftErr ? "border-red-400/60" : "border-white/15"
              }`}
            />
            <button
              type="submit"
              disabled={giftBusy || !giftInput.trim()}
              className="shrink-0 rounded-xl bg-white px-4 text-xs font-medium uppercase tracking-[0.12em] text-black transition hover:bg-pss-silver disabled:opacity-30"
            >
              {giftBusy ? "…" : "OK"}
            </button>
          </div>
          {giftErr && <p className="mt-2 px-1 text-xs text-red-400">{giftErr}</p>}
        </form>
      );
    }
    return (
      <button
        type="button"
        onClick={() => setGiftOpen(true)}
        className="group flex w-full items-center gap-3 rounded-2xl border border-dashed border-white/15 px-3 py-2.5 text-left transition hover:border-pss-pink/45 hover:bg-pss-pink/[0.04]"
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-pss-pink/25 bg-pss-pink/10 text-pss-pink">
          <GiftIcon />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-white">J&apos;ai une carte cadeau</span>
          <span className="block truncate text-xs text-white/45">
            Utilisable en une seule fois
          </span>
        </span>
        <span className="text-lg text-white/30 transition group-hover:translate-x-0.5 group-hover:text-pss-pink">
          ›
        </span>
      </button>
    );
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col overflow-hidden bg-[#050507] px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[5.5rem] text-white md:pt-28">
      <Navbar />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[480px] bg-[radial-gradient(ellipse_70%_60%_at_50%_0%,rgba(244,63,155,0.16),transparent_70%)]"
      />

      <div className="relative mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_auto] gap-4 lg:grid-rows-none lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-8">
        <div className="flex flex-col gap-4">
          {/* Sur mobile, l'en-tête prend la hauteur libre : le paiement reste calé en bas. */}
          <header className="relative isolate flex flex-1 flex-col justify-center py-2 lg:flex-none lg:py-0">
            <svg
              viewBox="0 0 100 100"
              aria-hidden="true"
              className="pointer-events-none absolute -right-10 top-1/2 -z-10 h-48 -translate-y-1/2 opacity-[0.14] lg:hidden"
            >
              <defs>
                <linearGradient id="reservation-star" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor="#ffd4ee" />
                  <stop offset="0.55" stopColor="#f43f9b" />
                  <stop offset="1" stopColor="#5a0028" />
                </linearGradient>
              </defs>
              <polygon
                fill="url(#reservation-star)"
                points="50,5 61,38 96,38 67,58 78,92 50,72 22,92 33,58 4,38 39,38"
              />
            </svg>
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${status.ring}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                  {data.slotTaken ? "Créneau plus disponible" : data.paidLabel}
                </span>
                {data.visitLabelFR ? (
                  <span
                    className={`inline-flex items-center rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-xs ${visitRowClass(data.visitLabelFR, data.visitStatus)}`}
                  >
                    Visite : {data.visitLabelFR}
                  </span>
                ) : null}
              </div>
              {paid && token && (
                <a
                  href={`/api/public/bookings/${token}/agenda.ics`}
                  title="Ajouter à l’agenda (.ics)"
                  className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 text-xs text-white/75 transition hover:border-pss-pink/50 hover:text-pss-pink"
                >
                  <CalendarIcon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Ajouter à l&apos;agenda</span>
                  <span className="sm:hidden">Agenda</span>
                </a>
              )}
            </div>
            <h1 className="mt-3 font-display text-3xl uppercase leading-[0.95] tracking-[0.03em] sm:text-5xl">
              {data.serviceTypeName}
            </h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-white/65 sm:text-base">
              <CalendarIcon className="h-4 w-4 text-pss-pink" />
              <span className="first-letter:uppercase">{longDate(data.date)}</span>
              <span className="text-white/25">·</span>
              <span className="font-medium text-white">{data.time}</span>
            </p>
          </header>

          {data.description && (
            <p className="whitespace-pre-line rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm leading-relaxed text-white/75">
              {data.description}
            </p>
          )}

          {showInspiration && (
            <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-[11px] uppercase tracking-[0.2em] text-white/50">
                  Images d&apos;inspiration
                  {needsInspiration && <span className="ml-1 text-pss-pink">*</span>}
                </h2>
                {canEditInspiration && (
                  <span className="text-xs text-white/40">
                    {images.length} / {MAX_INSPIRATION_IMAGES}
                  </span>
                )}
              </div>
              {needsInspiration && !hasInspiration && (
                <p className="mt-1 text-xs text-white/50">
                  Une ou deux images de ce que tu veux, avant de payer.
                </p>
              )}

              <div className="mt-3 grid grid-cols-5 gap-2 sm:grid-cols-6">
                {images.map((img, i) => (
                  <div
                    key={img.id}
                    className="relative aspect-square overflow-hidden rounded-lg border border-white/10 bg-black/40"
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxIndex(i)}
                      className="block h-full w-full"
                      title="Voir en grand"
                    >
                      <img
                        src={img.thumbUrl}
                        alt={img.originalName || "Inspiration"}
                        className="h-full w-full object-cover transition hover:scale-[1.04]"
                      />
                    </button>
                    {canEditInspiration && (
                      <button
                        type="button"
                        aria-label="Supprimer l'image"
                        disabled={deletingId === img.id || uploadBusy}
                        onClick={() => void removeImage(img.id)}
                        className="absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-[9px] text-white/90 hover:bg-red-500/80 disabled:opacity-50"
                      >
                        {deletingId === img.id ? "…" : "✕"}
                      </button>
                    )}
                  </div>
                ))}
                {canEditInspiration && images.length < MAX_INSPIRATION_IMAGES && (
                  <button
                    type="button"
                    disabled={uploadBusy}
                    onClick={() => fileRef.current?.click()}
                    className={`grid aspect-square place-items-center rounded-lg border border-dashed text-white/50 transition hover:border-pss-pink/50 hover:text-pss-pink disabled:opacity-50 ${
                      payBlockedByInspo ? "border-pss-pink/50 text-pss-pink" : "border-white/15"
                    }`}
                    title="Ajouter des images"
                    aria-label="Ajouter des images"
                  >
                    {uploadBusy ? (
                      <span className="h-2 w-2 animate-pulse rounded-full bg-pss-pink" />
                    ) : (
                      <span className="text-xl leading-none">+</span>
                    )}
                  </button>
                )}
              </div>

              {canEditInspiration && (
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => void onFilesSelected(e.target.files)}
                />
              )}
              {uploadBusy && (
                <p className="mt-2 text-xs text-white/50">Compression &amp; envoi…</p>
              )}
              {uploadErr && <p className="mt-2 text-xs text-red-400">{uploadErr}</p>}
            </section>
          )}

          {!data.slotTaken && pending && (
            <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <label htmlFor="instagram-handle" className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[11px] uppercase tracking-[0.2em] text-white/50">
                  Ton Instagram <span className="text-pss-pink">*</span>
                </span>
                <span className="text-xs text-white/40">
                  celui avec lequel tu m&apos;as écrit en DM
                </span>
              </label>
              <div
                className={`mt-2.5 flex items-center rounded-xl border bg-black/30 px-4 py-2.5 focus-within:border-pss-pink/50 ${
                  instagramErr ? "border-red-400/60" : "border-white/15"
                }`}
              >
                <span className="text-sm text-white/40">@</span>
                <input
                  ref={instagramRef}
                  id="instagram-handle"
                  type="text"
                  inputMode="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  aria-invalid={!!instagramErr}
                  placeholder="ton_pseudo"
                  value={instagram.replace(/^@/, "")}
                  onChange={(e) => {
                    setInstagram(e.target.value);
                    setInstagramErr(null);
                  }}
                  className="ml-0.5 w-full bg-transparent text-sm text-white outline-none placeholder:text-white/30"
                />
              </div>
              {instagramErr && <p className="mt-2 text-xs text-red-400">{instagramErr}</p>}
            </section>
          )}
        </div>

        <aside className="lg:sticky lg:top-28">
          {data.slotTaken ? (
            <section className="rounded-3xl border border-red-400/30 bg-red-500/[0.07] p-5">
              <p className="text-[11px] uppercase tracking-[0.22em] text-red-300/85">
                Offre plus valable
              </p>
              <h2 className="mt-2 font-display text-2xl uppercase leading-tight tracking-[0.04em] text-white">
                Désolé, ce créneau vient d&apos;être réservé.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-white/70">
                Une autre personne a confirmé un rendez-vous qui chevauche celui-ci,
                le paiement n&apos;est plus possible. Écris-moi en DM Instagram pour
                que je te propose un nouveau créneau.
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <a
                  href="https://instagram.com/pinkstar_society"
                  target="_blank"
                  rel="noreferrer"
                  className="btn-pink justify-center"
                >
                  DM @pinkstar_society
                </a>
                <Link to="/disponibilites" className="btn-chrome justify-center">
                  Voir d&apos;autres dates
                </Link>
              </div>
            </section>
          ) : (
            <section className="overflow-hidden rounded-3xl border border-white/10 bg-[#0c0c10] shadow-[0_40px_80px_-40px_rgba(244,63,155,0.35)]">
              <div className="p-4 sm:p-5">
                <dl className="space-y-1.5 text-sm">
                  <SummaryRow label="Prestation" value={fmtEUR(data.priceCents)} />
                  {data.paidCents > 0 && (
                    <SummaryRow
                      label="Déjà payé en ligne"
                      value={`−${fmtEUR(data.paidCents)}`}
                    />
                  )}
                  {giftDiscount > 0 && (
                    <SummaryRow label="Carte cadeau" value={`−${fmtEUR(giftDiscount)}`} accent />
                  )}
                </dl>
                <div className="mt-3 flex items-end justify-between gap-4 border-t border-white/[0.08] pt-3">
                  <span className="text-sm text-white/60">
                    {fullyPaid ? "Tout est réglé" : "Reste à régler"}
                  </span>
                  <span className="font-display text-2xl leading-none tracking-[0.02em] text-white sm:text-3xl">
                    {fullyPaid ? "✓" : fmtEUR(dueAfterGift)}
                  </span>
                </div>
              </div>

              {canPayNow && (
                <div className="space-y-3 border-t border-white/[0.08] bg-white/[0.02] p-4 sm:p-5">
                  {giftBlock()}

                  {offerDeposit && !coveredByGift && (
                    <div role="radiogroup" aria-label="Montant à payer" className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { key: "deposit", title: "Acompte", amount: depositSplit.toPay },
                          { key: "full", title: "Totalité", amount: fullSplit.toPay },
                        ] as const
                      ).map((o) => {
                        const on = choice === o.key;
                        return (
                          <button
                            key={o.key}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => setPayChoice(o.key)}
                            className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-left transition ${
                              on
                                ? "border-pss-pink/60 bg-pss-pink/[0.08]"
                                : "border-white/10 hover:border-white/25"
                            }`}
                          >
                            <span
                              className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border ${
                                on ? "border-pss-pink" : "border-white/30"
                              }`}
                            >
                              {on && <span className="h-2 w-2 rounded-full bg-pss-pink" />}
                            </span>
                            <span className="min-w-0">
                              <span className="block text-xs text-white/55">{o.title}</span>
                              <span className="block text-sm font-medium text-white">
                                {fmtEUR(o.amount)}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div>
                    <button
                      type="button"
                      disabled={payBusy !== null || payBlockedByInspo}
                      onClick={() => onPayClick(payKind)}
                      className="btn-pink w-full justify-center disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {ctaLabel}
                    </button>
                    {payBlockedByInspo ? (
                      <p className="mt-2 text-center text-xs text-amber-200/85">
                        Ajoute au moins une image d&apos;inspiration pour payer.
                      </p>
                    ) : (
                      <p className="mt-2 text-center text-xs text-white/40">
                        {coveredByGift
                          ? "Ta carte cadeau couvre tout, rien à payer."
                          : dueOnSite > 0
                            ? `${fmtEUR(selected.toPay)} maintenant · ${fmtEUR(dueOnSite)} le jour J`
                            : "Rien à régler le jour J · paiement sécurisé Stripe"}
                      </p>
                    )}
                  </div>

                  {data.canPayPartial && !coveredByGift && (
                    <button
                      type="button"
                      disabled={payBusy !== null || payBlockedByInspo}
                      onClick={openPartialModal}
                      className="block w-full text-center text-xs text-white/40 underline decoration-white/20 underline-offset-4 transition hover:text-white/70 hover:decoration-white/40 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {payBusy === "partial"
                        ? "Redirection…"
                        : "Payer une partie en carte, le reste en espèces"}
                    </button>
                  )}
                </div>
              )}

              {data.cashOnSiteIntent && data.remainingCents > 0 && !fullyPaid && (
                <p className="border-t border-amber-300/15 bg-amber-400/[0.05] px-4 py-3 text-sm leading-relaxed text-white/70 sm:px-5">
                  <span className="text-amber-200/90">Jour J :</span>{" "}
                  <span className="font-medium text-white">{fmtEUR(data.remainingCents)}</span>{" "}
                  en espèces sur place, ou en ligne avant.
                </p>
              )}

              {fullyPaid && (
                <Link
                  to="/boutique"
                  className="group flex items-center gap-3 border-t border-white/[0.08] p-4 text-left sm:px-5"
                >
                  <MiniGiftCard />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-white">Offrir une carte cadeau</span>
                    <span className="block text-xs text-white/45">
                      Fais plaisir à quelqu&apos;un, qui choisira sa prestation.
                    </span>
                  </span>
                  <span className="text-lg text-white/30 transition group-hover:translate-x-0.5 group-hover:text-pss-pink">
                    ›
                  </span>
                </Link>
              )}
            </section>
          )}
        </aside>
      </div>

      {lightboxIndex !== null && images[lightboxIndex] && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/90 p-4 touch-pan-y"
          role="dialog"
          aria-modal="true"
          aria-label="Image d'inspiration"
          onClick={() => {
            if (!swiped.current) setLightboxIndex(null);
          }}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          <img
            key={images[lightboxIndex].id}
            src={images[lightboxIndex].fullUrl}
            alt={images[lightboxIndex].originalName || "Inspiration"}
            className="max-h-[70vh] w-auto max-w-[min(90vw,26rem)] select-none rounded-xl object-contain"
            draggable={false}
            onClick={(e) => e.stopPropagation()}
          />

          {images.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Image précédente"
                onClick={(e) => {
                  e.stopPropagation();
                  stepLightbox(-1);
                }}
                className="absolute left-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-white/20 bg-black/60 text-xl text-white/85 transition hover:border-pss-pink/50 hover:text-pss-pink sm:grid"
              >
                ‹
              </button>
              <button
                type="button"
                aria-label="Image suivante"
                onClick={(e) => {
                  e.stopPropagation();
                  stepLightbox(1);
                }}
                className="absolute right-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-white/20 bg-black/60 text-xl text-white/85 transition hover:border-pss-pink/50 hover:text-pss-pink sm:grid"
              >
                ›
              </button>
              <span className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs text-white/70">
                {lightboxIndex + 1} / {images.length}
              </span>
            </>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxIndex(null);
            }}
            className="absolute right-4 top-4 rounded-lg border border-white/20 bg-black/60 px-3 py-1.5 text-sm text-white/85 hover:border-pss-pink/50"
          >
            Fermer
          </button>
        </div>
      )}

      {partialModal && (() => {
        const cents = eurosInputToCents(partialEuros);
        const valid =
          cents != null &&
          cents >= data.minPartialCents &&
          cents <= data.remainingCents;
        const cash = valid ? data.remainingCents - (cents as number) : null;
        const presets = [0.25, 0.5, 0.75]
          .map((r) => Math.round((data.remainingCents * r) / 100) * 100)
          .filter(
            (v, i, arr) =>
              v >= data.minPartialCents &&
              v <= data.remainingCents &&
              arr.indexOf(v) === i,
          );
        return (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 px-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="partial-pay-title"
          >
            <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0c0c10] p-6 shadow-xl shadow-pss-pink/10">
              <h2
                id="partial-pay-title"
                className="font-display text-lg uppercase tracking-[0.12em] text-white"
              >
                Carte + espèces
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-white/65">
                Choisis ce que tu règles{" "}
                <strong className="text-white">en carte maintenant</strong> — le
                reste se paie{" "}
                <strong className="text-white">en espèces le jour du RDV</strong>.
              </p>

              <div className="mt-5">
                <label
                  htmlFor="partial-amount"
                  className="text-[11px] uppercase tracking-[0.18em] text-white/45"
                >
                  Montant en carte
                </label>
                <div className="mt-2 flex items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-4 py-3 focus-within:border-pss-pink/50">
                  <input
                    id="partial-amount"
                    type="text"
                    inputMode="decimal"
                    value={partialEuros}
                    onChange={(e) => {
                      setPartialEuros(e.target.value);
                      setPartialErr(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") submitPartial();
                    }}
                    className="w-full bg-transparent text-lg text-white outline-none placeholder:text-white/30"
                    placeholder="0"
                  />
                  <span className="text-lg text-white/50">€</span>
                </div>
                <p className="mt-2 text-xs text-white/40">
                  Entre {fmtEUR(data.minPartialCents)} et{" "}
                  {fmtEUR(data.remainingCents)}
                </p>
              </div>

              {presets.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {presets.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        setPartialEuros(centsToEurosInput(v));
                        setPartialErr(null);
                      }}
                      className={`rounded-full border px-3 py-1.5 text-xs transition ${
                        cents === v
                          ? "border-pss-pink/60 bg-pss-pink/15 text-white"
                          : "border-white/15 text-white/60 hover:border-white/30"
                      }`}
                    >
                      {fmtEUR(v)}
                    </button>
                  ))}
                </div>
              )}

              <div className="mt-5 space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm">
                <div className="flex justify-between gap-4">
                  <span className="text-white/45">En carte maintenant</span>
                  <span className="font-medium text-white">
                    {valid ? fmtEUR(cents as number) : "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-white/45">En espèces le jour J</span>
                  <span className="font-medium text-pss-pink">
                    {cash != null ? fmtEUR(cash) : "—"}
                  </span>
                </div>
              </div>

              {partialErr && (
                <p className="mt-3 text-xs text-red-400">{partialErr}</p>
              )}

              <div className="mt-6 flex flex-col gap-3">
                <button
                  type="button"
                  disabled={!valid}
                  onClick={submitPartial}
                  className="btn-pink w-full justify-center disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Continuer vers le paiement
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPartialModal(false);
                    setPartialErr(null);
                  }}
                  className="text-center text-xs uppercase tracking-[0.16em] text-white/40 hover:text-white/60"
                >
                  Annuler
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {guestModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-form-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0c0c10] p-6 shadow-xl shadow-pss-pink/10">
            <h2
              id="guest-form-title"
              className="font-display text-lg uppercase tracking-[0.12em] text-white"
            >
              Tes informations
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/65">
              J&apos;en ai besoin pour t&apos;envoyer ta confirmation et ton QR de présence par e-mail.
            </p>
            <div className="mt-5 flex flex-col gap-3">
              <input
                type="text"
                placeholder="Prénom"
                value={guestFirst}
                onChange={(e) => setGuestFirst(e.target.value)}
                autoComplete="given-name"
                className="rounded-xl border border-white/15 bg-black/30 px-4 py-3 text-sm text-white placeholder:text-white/35 focus:border-pss-pink/50 focus:outline-none"
              />
              <input
                type="text"
                placeholder="Nom"
                value={guestLast}
                onChange={(e) => setGuestLast(e.target.value)}
                autoComplete="family-name"
                className="rounded-xl border border-white/15 bg-black/30 px-4 py-3 text-sm text-white placeholder:text-white/35 focus:border-pss-pink/50 focus:outline-none"
              />
              <input
                type="email"
                placeholder="Adresse e-mail"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                autoComplete="email"
                className="rounded-xl border border-white/15 bg-black/30 px-4 py-3 text-sm text-white placeholder:text-white/35 focus:border-pss-pink/50 focus:outline-none"
              />
              {guestErr && (
                <p className="text-xs text-red-400">{guestErr}</p>
              )}
              <button
                type="button"
                onClick={submitGuest}
                className="btn-pink w-full justify-center"
              >
                Continuer vers le paiement
              </button>
              <button
                type="button"
                onClick={() => {
                  setGuestModal(false);
                  setPendingKind(null);
                  setPendingAmount(null);
                  setGuestErr(null);
                }}
                className="text-center text-xs uppercase tracking-[0.16em] text-white/40 hover:text-white/60"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {authModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pay-auth-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0c0c10] p-6 shadow-xl shadow-pss-pink/10">
            <h2
              id="pay-auth-title"
              className="font-display text-lg uppercase tracking-[0.12em] text-white"
            >
              Avant le paiement
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/65">
              Connecte-toi pour <strong className="text-white">cumuler des points</strong>{" "}
              de fidélité sur ton compte client, ou continue{" "}
              <strong className="text-white">en tant que visiteur</strong> (sans points).
            </p>
            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => goLogin()}
                className="btn-pink w-full justify-center"
              >
                Se connecter
              </button>
              <button
                type="button"
                onClick={() => continueAsGuest()}
                className="rounded-xl border border-white/15 px-4 py-3 text-sm uppercase tracking-[0.14em] text-white/80 transition hover:border-white/30"
              >
                Continuer en visiteur
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthModal(false);
                  setPendingKind(null);
                  setPendingAmount(null);
                }}
                className="text-center text-xs uppercase tracking-[0.16em] text-white/40 hover:text-white/60"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Lien mort ou réservation supprimée. On distingue le 404 « ce lien ne mène
 * nulle part » d'une vraie panne API, le message d'action n'étant pas le même.
 */
function ReservationNotFound({ message }: { message: string }) {
  const notFound = /introuvable|invalide|not found/i.test(message);

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#050507] px-5 pb-24 pt-28 text-white md:pt-36">
      <Navbar />
      {/* Halo rose diffus, comme sur la home */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-24 h-[420px] w-[420px] -translate-x-1/2 rounded-full bg-pss-pink/20 blur-[120px]"
      />

      <div className="relative mx-auto max-w-lg text-center">
        <p className="text-[11px] uppercase tracking-[0.28em] text-white/40">
          PinkStar Society
        </p>

        <p
          aria-hidden="true"
          className="mt-6 select-none bg-gradient-to-b from-white via-pss-pink to-pss-pink/20 bg-clip-text font-display text-[5.5rem] leading-none text-transparent sm:text-[7rem]"
        >
          {notFound ? "404" : "!"}
        </p>

        <h1 className="mt-4 font-display text-2xl uppercase leading-tight tracking-[0.06em] sm:text-3xl">
          {notFound
            ? "Ce lien ne mène à aucune réservation"
            : "Réservation indisponible"}
        </h1>

        <p className="mt-4 text-sm leading-relaxed text-white/65">
          {notFound ? (
            <>
              Le lien est peut-être incomplet, expiré, ou le rendez-vous a été
              annulé. Vérifie le lien reçu par e-mail — ou écris-moi, je
              retrouve ça en deux minutes.
            </>
          ) : (
            <>
              Impossible de charger cette réservation pour le moment. Réessaie
              dans un instant.
            </>
          )}
        </p>

        <p className="mt-5 inline-flex max-w-full items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-4 py-1.5 text-xs text-white/45">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-pss-pink/70" />
          <span className="truncate">{message}</span>
        </p>

        <div className="mt-9 flex flex-wrap justify-center gap-3">
          {notFound ? (
            <Link to="/disponibilites" className="btn-pink">
              Voir les disponibilités
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-pink"
            >
              Réessayer
            </button>
          )}
          <Link to="/" className="btn-chrome">
            Accueil
          </Link>
        </div>

        <a
          href="https://instagram.com/pinkstar_society"
          target="_blank"
          rel="noreferrer"
          className="mt-8 inline-block text-xs uppercase tracking-[0.16em] text-white/40 underline decoration-white/20 underline-offset-4 transition hover:text-pss-pink hover:decoration-pss-pink/40"
        >
          M&apos;écrire en DM @pinkstar_society
        </a>
      </div>
    </div>
  );
}

/** « 2026-11-08 » → « dimanche 8 nov. 2026 ». */
function longDate(iso: string) {
  const d = new Date(iso + "T00:00:00");
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function SummaryRow({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="flex justify-between gap-4">
      <dt className={accent ? "text-pss-pink" : "text-white/50"}>{label}</dt>
      <dd className={`text-right font-medium ${accent ? "text-pss-pink" : "text-white"}`}>
        {value}
      </dd>
    </div>
  );
}

/** Version miniature de la carte cadeau (même dégradé que GiftCardVisual). */
function MiniGiftCard() {
  return (
    <span
      aria-hidden="true"
      className="relative h-9 w-14 shrink-0 overflow-hidden rounded-md border border-pss-pink/40 bg-[radial-gradient(120%_90%_at_100%_0%,rgba(244,63,155,0.75)_0%,rgba(244,63,155,0)_60%),linear-gradient(135deg,#1c0612_0%,#0b0b0f_100%)] shadow-[0_6px_16px_-6px_rgba(244,63,155,0.6)]"
    >
      <svg viewBox="0 0 100 100" className="absolute left-1.5 top-1.5 h-2.5 w-2.5">
        <polygon
          fill="#ff5cb6"
          points="50,5 61,38 96,38 67,58 78,92 50,72 22,92 33,58 4,38 39,38"
        />
      </svg>
      <span className="absolute bottom-1.5 left-1.5 h-[3px] w-6 rounded-full bg-white/40" />
    </span>
  );
}

function GiftIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5"
      aria-hidden="true"
    >
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M12 8v13M19 12v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8" />
      <path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" />
    </svg>
  );
}

function CalendarIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" />
    </svg>
  );
}
