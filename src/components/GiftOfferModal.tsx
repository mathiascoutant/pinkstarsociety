import { useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "framer-motion";
import GiftCardVisual from "./GiftCardVisual";
import { api } from "../lib/api";
import { fmtEUR, shiftDate, todayISO } from "../lib/adminShared";
import {
  GIFT_MAX_EUROS,
  GIFT_MIN_EUROS,
  GIFT_SUGGESTED_EUROS,
  GIFT_VALIDITY_MONTHS,
  formatFrenchDate,
  giftEurosToCents,
  giftExpiresOn,
  validityLabel,
} from "../lib/shop";
import { useBodyScrollLock } from "../lib/useBodyScrollLock";

const MESSAGE_MAX = 300;
const MESSAGE_IDEAS = ["Joyeux anniversaire !", "Joyeux Noël !", "Fais-toi plaisir", "Bonne fête !"];

type DatePreset = "today" | "tomorrow" | "custom";

/** Formulaire « Offrir » : la carte à gauche, les 4 étapes à droite. */
export default function GiftOfferModal({
  initialEuros,
  onClose,
}: {
  /** Montant présélectionné depuis la boutique (vide : à saisir). */
  initialEuros?: number;
  onClose: () => void;
}) {
  useBodyScrollLock(true);
  const today = todayISO();
  const [euros, setEuros] = useState(initialEuros ? String(initialEuros) : "");
  const amountCents = giftEurosToCents(euros);
  // La carte garde le dernier montant valide pendant la saisie.
  const lastValid = useRef(amountCents ?? (initialEuros ?? GIFT_SUGGESTED_EUROS[1]) * 100);
  if (amountCents != null) lastValid.current = amountCents;
  const shownCents = amountCents ?? lastValid.current;
  const customAmount = euros !== "" && !GIFT_SUGGESTED_EUROS.includes(Number(euros));
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [preset, setPreset] = useState<DatePreset>("today");
  const [date, setDate] = useState(today);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function pickPreset(p: DatePreset) {
    setPreset(p);
    if (p === "today") setDate(today);
    if (p === "tomorrow") setDate(shiftDate(today, 1));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (amountCents == null) {
      setErr(`Choisis un montant rond entre ${GIFT_MIN_EUROS} € et ${GIFT_MAX_EUROS} €.`);
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      const r = await api<{ url: string }>("/shop/gift-cards/checkout", {
        method: "POST",
        body: JSON.stringify({
          amountCents,
          recipientFirstName: firstName,
          recipientLastName: lastName,
          recipientEmail: email,
          deliveryDate: date,
          message,
        }),
      });
      window.location.href = r.url;
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Paiement indisponible");
      setBusy(false);
    }
  }

  const expiresOn = giftExpiresOn(date, GIFT_VALIDITY_MONTHS);
  const who = firstName.trim() || "La personne";

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 z-[120] flex items-end justify-center bg-black/75 backdrop-blur-md sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Offrir une carte cadeau"
      onClick={onClose}
    >
      <motion.form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        initial={{ opacity: 0, y: 40, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="relative grid max-h-[96vh] w-full max-w-5xl overflow-y-auto rounded-t-[2rem] border border-pss-pink/20 bg-[#0b0b0f] shadow-[0_40px_120px_-30px_rgba(244,63,155,0.45)] sm:rounded-[2rem] md:grid-cols-[1.05fr_1fr] md:overflow-hidden"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="absolute right-4 top-4 z-20 grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-black/40 text-white/70 backdrop-blur transition hover:border-pss-pink/50 hover:text-white"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path d="M6 6l12 12M6 18L18 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>

        {/* ===== Colonne carte ===== */}
        <div className="relative overflow-hidden px-6 pb-8 pt-8 sm:px-10 md:flex md:flex-col md:justify-center md:py-12">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_70%_at_30%_20%,rgba(244,63,155,0.28),transparent_65%),radial-gradient(70%_60%_at_90%_100%,rgba(214,30,124,0.22),transparent_60%)]" />
          <div className="pointer-events-none absolute inset-0 grid-noise opacity-40" />
          <Sparkles />

          <div className="relative">
            <span className="pill !border-pss-pink/30 !text-pss-pink">
              <span className="h-1.5 w-1.5 rounded-full bg-pss-pink shadow-[0_0_10px_#f43f9b]" />
              Offrir
            </span>
            <h2 className="mt-4 font-display text-3xl uppercase leading-[0.95] tracking-[-0.01em] sm:text-4xl">
              Carte cadeau{euros !== "" && ` ${fmtEUR(shownCents).replace(",00", "")}`}
            </h2>
            <p className="mt-2 font-serif text-[15px] text-white/60">
              Un cadeau qui brille, livré par e-mail.
            </p>
          </div>

          <TiltCard className="relative mx-auto mt-8 w-full max-w-[24rem] md:mt-10">
            <GiftCardVisual
              valueType="amount"
              valueAmount={shownCents}
              hideValue={euros === ""}
              recipientName={firstName}
              expiresOn={expiresOn}
            />
          </TiltCard>

          <ul className="relative mx-auto mt-8 grid w-full max-w-[24rem] grid-cols-3 gap-2 text-center">
            <Perk label="Montant" value={euros === "" ? "À choisir" : fmtEUR(shownCents)} />
            <Perk
              label="Utilisation"
              value={
                <>
                  <span className="mr-0.5 inline-block align-[-0.12em] text-[1.5em] leading-[0]">×</span>1
                </>
              }
            />
            <Perk label="Validité" value={validityLabel(GIFT_VALIDITY_MONTHS).replace("valable ", "")} />
          </ul>
        </div>

        {/* ===== Colonne formulaire ===== */}
        <div className="relative flex flex-col border-t border-white/10 md:max-h-[96vh] md:overflow-y-auto md:border-l md:border-t-0">
          <div className="flex-1 space-y-8 px-6 py-8 sm:px-10 md:py-12">
            <Step n="01" title="Quel montant ?">
              <div className="grid grid-cols-4 gap-2">
                {GIFT_SUGGESTED_EUROS.map((v) => {
                  const on = euros === String(v);
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        setEuros(String(v));
                        setErr(null);
                      }}
                      aria-pressed={on}
                      className={`rounded-xl border py-2.5 font-display text-lg leading-none transition ${
                        on
                          ? "border-pss-pink/60 bg-pss-pink/15 text-white shadow-[0_0_20px_-6px_rgba(244,63,155,0.7)]"
                          : "border-white/10 bg-white/[0.03] text-white/60 hover:border-white/25 hover:text-white"
                      }`}
                    >
                      {v} €
                    </button>
                  );
                })}
              </div>
              <label
                className={`flex items-center gap-3 rounded-xl border bg-black/30 px-4 py-2.5 transition focus-within:border-pss-pink/60 focus-within:shadow-[0_0_0_4px_rgba(244,63,155,0.12)] ${
                  customAmount ? "border-pss-pink/60" : "border-white/10"
                }`}
              >
                <span className="shrink-0 text-sm text-white/45">Autre montant</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={customAmount ? euros : ""}
                  onChange={(e) => {
                    // Euros entiers uniquement : pas de virgule ni de centimes.
                    setEuros(e.target.value.replace(/\D/g, "").slice(0, 4));
                    setErr(null);
                  }}
                  placeholder={`${GIFT_MIN_EUROS} à ${GIFT_MAX_EUROS}`}
                  aria-label="Autre montant en euros"
                  className="w-full min-w-0 bg-transparent text-right font-display text-lg leading-none text-white outline-none placeholder:font-body placeholder:text-sm placeholder:text-white/25"
                />
                <span className="font-display text-lg leading-none text-white/60">€</span>
              </label>
              {euros !== "" && amountCents == null && (
                <p className="text-xs text-red-300">
                  Un montant rond entre {GIFT_MIN_EUROS} € et {GIFT_MAX_EUROS} €.
                </p>
              )}
              <p className="rounded-xl border border-amber-300/25 bg-amber-400/[0.06] px-4 py-3 text-sm leading-relaxed text-white/70">
                <span className="font-medium text-amber-100">Utilisable en une seule fois.</span> Le
                montant restant ne pourra pas être utilisé plus tard.
              </p>
            </Step>

            <Step n="02" title="Pour qui ?">
              <div className="grid grid-cols-2 gap-3">
                <TextInput value={firstName} onChange={setFirstName} label="Prénom" required maxLength={60} />
                <TextInput value={lastName} onChange={setLastName} label="Nom" required maxLength={60} />
              </div>
              <TextInput
                value={email}
                onChange={setEmail}
                label="Son adresse e-mail"
                type="email"
                required
                icon={
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                    <rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M3 7l9 6 9-6" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                  </svg>
                }
              />
            </Step>

            <Step n="03" title="Quand l'envoyer ?" hint="Par e-mail">
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["today", "Aujourd'hui"],
                    ["tomorrow", "Demain"],
                    ["custom", "Choisir"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => pickPreset(k)}
                    aria-pressed={preset === k}
                    className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2 py-2.5 text-[13px] transition ${
                      preset === k
                        ? "border-pss-pink/60 bg-pss-pink/15 text-white shadow-[0_0_20px_-6px_rgba(244,63,155,0.7)]"
                        : "border-white/10 bg-white/[0.03] text-white/60 hover:border-white/25 hover:text-white"
                    }`}
                  >
                    {k === "custom" && (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                        <rect x="3" y="5" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.8" />
                        <path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                      </svg>
                    )}
                    {label}
                  </button>
                ))}
              </div>
              <AnimatePresence initial={false}>
                {preset === "custom" && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <input
                      type="date"
                      value={date}
                      min={today}
                      onChange={(e) => setDate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none transition [color-scheme:dark] focus:border-pss-pink/60 focus:shadow-[0_0_0_4px_rgba(244,63,155,0.12)]"
                      required
                    />
                  </motion.div>
                )}
              </AnimatePresence>
              <div className="flex items-start gap-3 rounded-xl border border-pss-pink/20 bg-pss-pink/[0.06] px-4 py-3">
                <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-pss-pink/15 text-pss-pink">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                    <rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M3 7l9 6 9-6" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                  </svg>
                </span>
                <p className="text-sm leading-relaxed text-white/70">
                  {/* Le jour même : envoi dès le paiement. Sinon le planificateur de l'API envoie à 8 h (Paris). */}
                  {date <= today ? (
                    <>
                      {who} reçoit l&apos;e-mail avec sa carte cadeau{" "}
                      <span className="text-white">juste après ton paiement</span>.
                    </>
                  ) : (
                    <>
                      {who} reçoit l&apos;e-mail avec sa carte cadeau le{" "}
                      <span className="text-white">{formatFrenchDate(date)}</span> vers{" "}
                      <span className="text-white">8 h</span>.
                    </>
                  )}
                  <span className="mt-0.5 block text-xs text-white/45">
                    Toi, tu reçois ta confirmation d&apos;achat tout de suite.
                  </span>
                </p>
              </div>
            </Step>

            <Step n="04" title="Un petit mot ?" hint="Facultatif">
              <div className="flex flex-wrap gap-2">
                {MESSAGE_IDEAS.map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    onClick={() => setMessage(idea)}
                    className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white/60 transition hover:border-pss-pink/40 hover:text-white"
                  >
                    {idea}
                  </button>
                ))}
              </div>
              <div className="relative">
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value.slice(0, MESSAGE_MAX))}
                  rows={3}
                  placeholder={`Écris quelque chose pour ${firstName.trim() || "elle ou lui"}…`}
                  className="w-full resize-none rounded-xl border border-white/10 bg-black/30 px-4 py-3 font-serif text-[15px] italic text-white outline-none transition placeholder:not-italic placeholder:font-body placeholder:text-sm placeholder:text-white/30 focus:border-pss-pink/60 focus:shadow-[0_0_0_4px_rgba(244,63,155,0.12)]"
                />
                <span className="pointer-events-none absolute bottom-3 right-4 text-[11px] text-white/30">
                  {message.length}/{MESSAGE_MAX}
                </span>
              </div>
            </Step>
          </div>

          {/* Barre de paiement, collée en bas */}
          <div className="sticky bottom-0 border-t border-white/10 bg-[#0b0b0f]/90 px-6 py-5 backdrop-blur-xl sm:px-10">
            {err && (
              <p className="mb-3 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
                {err}
              </p>
            )}
            <button
              type="submit"
              disabled={busy || amountCents == null}
              className="btn-pink w-full justify-center !py-4 text-base disabled:opacity-50"
            >
              {busy
                ? "Redirection…"
                : amountCents == null
                  ? "Choisis un montant"
                  : `Offrir pour ${fmtEUR(amountCents)}`}
              {!busy && (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <path d="M5 12h14M13 5l7 7-7 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[11px] text-white/40">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                <rect x="5" y="11" width="14" height="10" rx="2" stroke="currentColor" strokeWidth="2" />
                <path d="M8 11V8a4 4 0 118 0v3" stroke="currentColor" strokeWidth="2" />
              </svg>
              Paiement sécurisé par Stripe · le code reste une surprise
            </p>
          </div>
        </div>
      </motion.form>
    </motion.div>
  );
}

/** La carte suit la souris en 3D et flotte doucement. */
function TiltCard({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotateX = useSpring(useTransform(y, [-0.5, 0.5], [10, -10]), { stiffness: 180, damping: 18 });
  const rotateY = useSpring(useTransform(x, [-0.5, 0.5], [-14, 14]), { stiffness: 180, damping: 18 });

  function onMove(e: React.PointerEvent<HTMLDivElement>) {
    if (reduce || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    x.set((e.clientX - r.left) / r.width - 0.5);
    y.set((e.clientY - r.top) / r.height - 0.5);
  }

  return (
    <div className={className} style={{ perspective: 1000 }} onPointerMove={onMove} onPointerLeave={() => { x.set(0); y.set(0); }}>
      <motion.div
        style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}
        animate={reduce ? undefined : { y: [0, -8, 0] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
      >
        {children}
      </motion.div>
      <div className="mx-auto mt-4 h-4 w-3/4 rounded-[100%] bg-pss-pink/30 blur-xl" aria-hidden />
    </div>
  );
}

function Step({
  n,
  title,
  hint,
  children,
}: {
  n: string;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline gap-3">
        <span className="font-mono text-xs text-pss-pink">{n}</span>
        <h3 className="font-display text-lg uppercase tracking-[0.04em]">{title}</h3>
        {hint && <span className="text-[11px] uppercase tracking-[0.18em] text-white/35">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/** Champ avec libellé flottant. */
function TextInput({
  value,
  onChange,
  label,
  type = "text",
  required,
  maxLength,
  icon,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  type?: string;
  required?: boolean;
  maxLength?: number;
  icon?: React.ReactNode;
}) {
  return (
    <label className="group relative block">
      {icon && (
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/35 transition group-focus-within:text-pss-pink">
          {icon}
        </span>
      )}
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        maxLength={maxLength}
        autoComplete="off"
        placeholder=" "
        className={`peer w-full rounded-xl border border-white/10 bg-black/30 pb-2.5 pt-6 text-sm text-white outline-none transition focus:border-pss-pink/60 focus:shadow-[0_0_0_4px_rgba(244,63,155,0.12)] ${
          icon ? "pl-11 pr-4" : "px-4"
        }`}
      />
      <span
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-sm text-white/40 transition-all peer-focus:top-4 peer-focus:text-[10px] peer-focus:uppercase peer-focus:tracking-[0.18em] peer-focus:text-pss-pink peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:uppercase peer-[:not(:placeholder-shown)]:tracking-[0.18em] ${
          icon ? "left-11" : "left-4"
        }`}
      >
        {label}
      </span>
    </label>
  );
}

function Perk({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <li className="rounded-2xl border border-white/10 bg-white/[0.04] px-2 py-3 backdrop-blur">
      <p className="text-[10px] uppercase tracking-[0.18em] text-white/45">{label}</p>
      <p className="mt-1.5 font-display text-base leading-none text-white">{value}</p>
    </li>
  );
}

/** Petites étoiles qui scintillent autour de la carte. */
function Sparkles() {
  const stars = [
    { left: "12%", top: "22%", size: 10, delay: 0 },
    { left: "84%", top: "16%", size: 7, delay: 0.6 },
    { left: "78%", top: "62%", size: 12, delay: 1.1 },
    { left: "8%", top: "70%", size: 8, delay: 0.3 },
    { left: "50%", top: "8%", size: 6, delay: 1.4 },
  ];
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {stars.map((s, i) => (
        <svg
          key={i}
          viewBox="0 0 24 24"
          className="absolute animate-sparkle text-pss-pink"
          style={{ left: s.left, top: s.top, width: s.size, height: s.size, animationDelay: `${s.delay}s` }}
        >
          <path d="M12 0l2.5 9.5L24 12l-9.5 2.5L12 24l-2.5-9.5L0 12l9.5-2.5z" fill="currentColor" />
        </svg>
      ))}
    </div>
  );
}
