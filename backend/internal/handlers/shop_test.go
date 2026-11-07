package handlers

import (
	"testing"

	"pinkstarsociety/internal/models"
)

func paidCard(valueType string, value int64) models.GiftCard {
	g := models.GiftCard{PaymentStatus: "paid", IsActive: true, MaxUses: 1, ValueType: valueType, ValueAmount: value}
	if valueType == models.GiftValueAmount {
		g.BalanceCents = value
	}
	return g
}

// Prestation à 50 €, carte de 20 €, acompte de 10 € en ligne puis le solde le
// jour J sur le même lien : 50 € encaissés au total, sans doublon.
func TestGiftCardDepositThenBalance(t *testing.T) {
	b := models.Booking{PriceCents: 5000, DepositCents: 1000, PaymentStatus: "pending"}
	g := paidCard(models.GiftValueAmount, 2000)

	discount, toPay, err := giftCheckoutSplit(g, b, b.DepositCents)
	if err != nil || discount != 2000 || toPay != 1000 {
		t.Fatalf("acompte : discount=%d toPay=%d err=%v, attendu 2000 / 1000", discount, toPay, err)
	}
	b.PaidCents = applyStripePayment(&b, "deposit", toPay+discount)
	if b.PaymentStatus != "deposit_paid" || b.PaidCents != 3000 || b.RemainingCents() != 2000 {
		t.Fatalf("après acompte : statut=%s payé=%d reste=%d", b.PaymentStatus, b.PaidCents, b.RemainingCents())
	}

	b.PaidCents = applyStripePayment(&b, "balance", b.RemainingCents())
	if b.PaymentStatus != "paid" || b.PaidAmountCents() != 5000 {
		t.Fatalf("après solde : statut=%s payé=%d, attendu paid / 5000", b.PaymentStatus, b.PaidAmountCents())
	}
}

// Totalité avec la carte : 30 € en carte bancaire, prestation soldée.
func TestGiftCardFullPayment(t *testing.T) {
	b := models.Booking{PriceCents: 5000, DepositCents: 1000, PaymentStatus: "pending"}
	discount, toPay, err := giftCheckoutSplit(paidCard(models.GiftValueAmount, 2000), b, b.PriceCents)
	if err != nil || discount != 2000 || toPay != 3000 {
		t.Fatalf("discount=%d toPay=%d err=%v, attendu 2000 / 3000", discount, toPay, err)
	}
	b.PaidCents = applyStripePayment(&b, "full", toPay+discount)
	if b.PaymentStatus != "paid" || b.PaidAmountCents() != 5000 {
		t.Fatalf("statut=%s payé=%d", b.PaymentStatus, b.PaidAmountCents())
	}
}

// La carte couvre plus que le reste : rien à payer chez Stripe, prestation soldée.
func TestGiftCardCoversEverything(t *testing.T) {
	b := models.Booking{PriceCents: 1500, DepositCents: 500, PaymentStatus: "pending"}
	discount, toPay, err := giftCheckoutSplit(paidCard(models.GiftValueAmount, 2000), b, b.DepositCents)
	if err != nil || discount != 1500 || toPay != 0 {
		t.Fatalf("discount=%d toPay=%d err=%v, attendu 1500 / 0", discount, toPay, err)
	}
	b.PaidCents = applyStripePayment(&b, "deposit", toPay+discount)
	if b.PaymentStatus != "paid" || b.PaidAmountCents() != 1500 {
		t.Fatalf("statut=%s payé=%d", b.PaymentStatus, b.PaidAmountCents())
	}
}

// Carte −20 % : porte sur le prix total (10 € sur 50 €), pas sur l'acompte.
func TestGiftCardPercentOnTotal(t *testing.T) {
	b := models.Booking{PriceCents: 5000, DepositCents: 1000, PaymentStatus: "pending"}
	discount, toPay, err := giftCheckoutSplit(paidCard(models.GiftValuePercent, 20), b, b.DepositCents)
	if err != nil || discount != 1000 || toPay != 1000 {
		t.Fatalf("discount=%d toPay=%d err=%v, attendu 1000 / 1000", discount, toPay, err)
	}
}

// Carte de 100 € (une seule utilisation) sur une prestation à 60 € : tout est
// couvert, et les 40 € restants sont perdus, la carte n'est plus utilisable.
func TestGiftCardSingleUseLosesRest(t *testing.T) {
	g := paidCard(models.GiftValueAmount, 10000)
	b := models.Booking{PriceCents: 6000, DepositCents: 1000, PaymentStatus: "pending"}
	discount, toPay, err := giftCheckoutSplit(g, b, b.PriceCents)
	if err != nil || discount != 6000 || toPay != 0 {
		t.Fatalf("discount=%d toPay=%d err=%v, attendu 6000 / 0", discount, toPay, err)
	}

	g.BalanceCents -= discount
	g.UsageCount++
	if g.Usable() {
		t.Fatal("la carte ne doit plus être utilisable après une utilisation, même avec 40 € de solde")
	}
}
