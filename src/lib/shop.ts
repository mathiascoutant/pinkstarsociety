export type GiftValueType = "amount" | "percent";

/** Montant choisi par l'acheteur, en euros entiers (miroir de l'API). */
export const GIFT_MIN_EUROS = 10;
export const GIFT_MAX_EUROS = 500;
export const GIFT_SUGGESTED_EUROS = [20, 50, 80, 100];
export const GIFT_VALIDITY_MONTHS = 12;

/** "55" → 5500 centimes ; null si ce n'est pas un montant rond autorisé. */
export function giftEurosToCents(raw: string): number | null {
  const s = raw.trim();
  if (!/^\d{1,4}$/.test(s)) return null;
  const n = Number(s);
  return n >= GIFT_MIN_EUROS && n <= GIFT_MAX_EUROS ? n * 100 : null;
}

export type GiftCardRedemption = {
  ref: string;
  amountCents: number;
  bookingId?: string;
  source: "online";
  at: string;
};

/** Carte offerte, vue par la personne qui l'a achetée (sans le code). */
export type BoughtGiftCard = {
  id: string;
  productName: string;
  priceCents: number;
  valueType: GiftValueType;
  valueAmount: number;
  maxUses: number;
  recipientFirstName: string;
  recipientLastName: string;
  recipientEmail: string;
  message?: string;
  deliveryDate: string;
  validityMonths: number;
  /** Dernier jour d'utilisation (YYYY-MM-DD), absent = sans limite. */
  expiresOn?: string;
  expired: boolean;
  sent: boolean;
  sentAt?: string;
  createdAt: string;
};

export type AdminGiftCard = BoughtGiftCard & {
  code: string;
  balanceCents: number;
  usageCount: number;
  usesLeft: number;
  isActive: boolean;
  buyerFirstName: string;
  buyerLastName: string;
  buyerEmail: string;
  paidAt?: string;
  lastSendError?: string;
  redemptions?: GiftCardRedemption[];
};

/** Carte vue avec son code (lien du mail ou vérification avant paiement). */
export type PublicGiftCard = {
  code: string;
  productName: string;
  valueType: GiftValueType;
  valueAmount: number;
  balanceCents: number;
  maxUses: number;
  usesLeft: number;
  usable: boolean;
  expiresOn?: string;
  expired: boolean;
  recipientFirstName: string;
  buyerFirstName: string;
  message?: string;
};

/** « 20 € », « 12,50 € » ou « −15 % ». */
export function giftValueLabel(valueType: GiftValueType, valueAmount: number) {
  if (valueType === "percent") return `−${valueAmount} %`;
  const euros = valueAmount / 100;
  return Number.isInteger(euros)
    ? `${euros} €`
    : `${euros.toFixed(2).replace(".", ",")} €`;
}

export function validityLabel(months: number) {
  if (months <= 0) return "sans limite de validité";
  if (months % 12 === 0) {
    const y = months / 12;
    return `valable ${y} an${y > 1 ? "s" : ""}`;
  }
  return `valable ${months} mois`;
}

/** Dernier jour de validité (miroir de models.GiftExpiresOn côté API). */
export function giftExpiresOn(deliveryDate: string, months: number) {
  if (months <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) return undefined;
  const [y, m, d] = deliveryDate.split("-").map(Number);
  // Date.UTC normalise le débordement (31 janv. + 1 mois → 3 mars), comme Go.
  return new Date(Date.UTC(y, m - 1 + months, d)).toISOString().slice(0, 10);
}

/** « 24/12/2027 » pour la carte. */
export function shortFrenchDate(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Répartition carte cadeau / carte bancaire (miroir de giftCheckoutSplit côté
 * API) : la carte réduit le prix de la prestation, l'acompte reste un acompte.
 */
export function giftCheckoutSplit(
  card: PublicGiftCard,
  amountCents: number,
  priceCents: number,
  remainingCents: number,
) {
  if (!card.usable || remainingCents <= 0) return { discount: 0, toPay: amountCents };
  let discount =
    card.valueType === "percent"
      ? Math.floor((priceCents * card.valueAmount) / 100)
      : card.balanceCents;
  discount = Math.max(0, Math.min(discount, remainingCents));
  let toPay = Math.min(amountCents, remainingCents - discount);
  // Stripe refuse les paiements sous 0,50 € : on garde un peu de carte.
  if (toPay > 0 && toPay < 50) {
    discount -= 50 - toPay;
    toPay = 50;
  }
  return { discount, toPay };
}

export function formatFrenchDate(iso: string) {
  try {
    return new Date(iso + "T00:00:00").toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}
