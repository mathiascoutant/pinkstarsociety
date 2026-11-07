import { useId } from "react";
import { giftValueLabel, shortFrenchDate, type GiftValueType } from "../lib/shop";

/**
 * Design de la carte cadeau PinkStar Society, au format carte bancaire.
 * Même visuel dans la boutique, l'aperçu du formulaire et la page du code.
 */
export default function GiftCardVisual({
  valueType,
  valueAmount,
  recipientName,
  code,
  expiresOn,
  hideValue = false,
  className = "",
}: {
  valueType: GiftValueType;
  valueAmount: number;
  recipientName?: string;
  /** Absent : code masqué (aperçu avant achat). */
  code?: string;
  /** Dernier jour de validité (YYYY-MM-DD). */
  expiresOn?: string;
  /** Masque le montant (boutique, ou formulaire avant le choix du montant). */
  hideValue?: boolean;
  className?: string;
}) {
  const gid = useId().replace(/:/g, "");
  return (
    <div
      className={`group relative aspect-[1.586] w-full overflow-hidden rounded-[1.35rem] border border-pss-pink/30 bg-[#12040c] shadow-[0_30px_70px_-30px_rgba(244,63,155,0.55),inset_0_1px_0_rgba(255,255,255,0.12)] ${className}`}
      style={{ containerType: "inline-size" }}
    >
      {/* Fond : halos roses + grain */}
      <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_100%_0%,rgba(244,63,155,0.6)_0%,rgba(244,63,155,0)_55%),radial-gradient(90%_80%_at_0%_100%,rgba(214,30,124,0.5)_0%,rgba(214,30,124,0)_60%),linear-gradient(135deg,#1c0612_0%,#0b0b0f_100%)]" />
      <div className="absolute inset-0 grid-noise opacity-30" />

      {/* Étoile en filigrane */}
      <svg
        viewBox="0 0 100 100"
        className="absolute -right-[12%] top-1/2 h-[118%] -translate-y-1/2 opacity-[0.22] transition-transform duration-700 group-hover:rotate-[8deg]"
        aria-hidden
      >
        <defs>
          <linearGradient id={`gcs-${gid}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#ffd4ee" />
            <stop offset="0.55" stopColor="#f43f9b" />
            <stop offset="1" stopColor="#5a0028" />
          </linearGradient>
        </defs>
        <polygon
          fill={`url(#gcs-${gid})`}
          points="50,5 61,38 96,38 67,58 78,92 50,72 22,92 33,58 4,38 39,38"
        />
      </svg>

      {/* Reflet holographique qui balaie la carte au survol */}
      <div className="pointer-events-none absolute inset-0 -translate-x-full bg-[linear-gradient(105deg,transparent_35%,rgba(255,255,255,0.16)_48%,rgba(255,182,221,0.12)_52%,transparent_65%)] transition-transform duration-[1100ms] ease-out group-hover:translate-x-full" />

      <div className="relative flex h-full flex-col justify-between p-[6.5cqw] text-white">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-[2cqw]">
            <svg viewBox="0 0 100 100" className="h-[7cqw] w-[7cqw]" aria-hidden>
              <polygon
                fill="#ff5cb6"
                stroke="#0c0010"
                strokeWidth="4"
                strokeLinejoin="round"
                points="50,5 61,38 96,38 67,58 78,92 50,72 22,92 33,58 4,38 39,38"
              />
            </svg>
            <span className="whitespace-nowrap font-display text-[4.4cqw] uppercase leading-none tracking-[0.08em]">
              PinkStar<span className="text-pss-pink">.</span>Society
            </span>
          </div>
          <span className="whitespace-nowrap rounded-full border border-white/25 bg-white/10 px-[2.6cqw] py-[1cqw] text-[2.6cqw] uppercase leading-none tracking-[0.24em] text-white/80 backdrop-blur">
            Carte cadeau
          </span>
        </div>

        <div>
          {!hideValue && (
            <p className="font-display text-[17cqw] leading-[0.9] tracking-[-0.02em] drop-shadow-[0_6px_24px_rgba(244,63,155,0.45)]">
              {giftValueLabel(valueType, valueAmount)}
            </p>
          )}
          {!hideValue && valueType === "percent" && (
            <p className="mt-[1cqw] text-[2.8cqw] uppercase tracking-[0.2em] text-white/65">
              sur la prestation
            </p>
          )}
          {expiresOn && (
            <p className="mt-[1.4cqw] text-[2.6cqw] uppercase tracking-[0.2em] text-white/70">
              Valable jusqu&apos;au {shortFrenchDate(expiresOn)}
            </p>
          )}
        </div>

        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[2.4cqw] uppercase tracking-[0.24em] text-white/50">Pour</p>
            <p className="mt-[0.8cqw] truncate font-serif text-[5cqw] leading-tight">
              {recipientName?.trim() || "Toi"}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[2.4cqw] uppercase tracking-[0.24em] text-white/50">Code</p>
            <p className="mt-[0.8cqw] font-mono text-[3.8cqw] font-semibold tracking-[0.12em]">
              {code ?? "PSS-••••-••••"}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
