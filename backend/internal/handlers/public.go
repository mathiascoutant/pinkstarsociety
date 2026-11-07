package handlers

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	qrcode "github.com/skip2/go-qrcode"
	"github.com/stripe/stripe-go/v76"

	"pinkstarsociety/internal/bookingtime"
	"pinkstarsociety/internal/models"
	"pinkstarsociety/internal/pdf"

	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo/options"
)

func (h *Handlers) GetPublicBooking(c *gin.Context) {
	token := strings.TrimSpace(c.Param("token"))
	if token == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "lien invalide"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	var b models.Booking
	if err := h.DB.Collection("bookings").FindOne(ctx, bson.M{"public_token": token}).Decode(&b); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "réservation introuvable"})
		return
	}

	// Si cette offre est encore en attente et qu'un AUTRE RDV confirmé chevauche
	// le créneau horaire, l'offre n'est plus valable — premier validé, premier servi.
	slotTaken := false
	if b.PaymentStatus == "pending" {
		h.pullUnpaidInspirationOffDisk(ctx, &b)
		slotTaken = h.hasConfirmedOverlap(ctx, b)
	}

	resp := publicBookingResponse(b)
	resp["slotTaken"] = slotTaken
	if slotTaken {
		// On désactive proprement les paiements côté API aussi,
		// au cas où le client tenterait de bypasser le front.
		resp["canPayDeposit"] = false
		resp["canPayFull"] = false
		resp["canPayBalance"] = false
		resp["canPayPartial"] = false
	}
	c.JSON(http.StatusOK, resp)
}

// GetPublicBookingQR sert le PNG du QR de présence pour une résa en mode invité.
// GET /api/public/bookings/:token/qr.png
// → 404 si pas de QR (résa client connecté ou pas encore payée).
func (h *Handlers) GetPublicBookingQR(c *gin.Context) {
	token := strings.TrimSpace(c.Param("token"))
	if token == "" {
		c.Status(http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 8*time.Second)
	defer cancel()
	var b models.Booking
	if err := h.DB.Collection("bookings").FindOne(ctx, bson.M{"public_token": token}).Decode(&b); err != nil {
		c.Status(http.StatusNotFound)
		return
	}
	if strings.TrimSpace(b.GuestQRToken) == "" {
		c.Status(http.StatusNotFound)
		return
	}
	payload := "PSS:" + b.GuestQRToken
	png, err := qrcode.Encode(payload, qrcode.Medium, 512)
	if err != nil {
		c.Status(http.StatusInternalServerError)
		return
	}
	c.Header("Cache-Control", "no-store")
	c.Data(http.StatusOK, "image/png", png)
}

func (h *Handlers) hasConfirmedOverlap(ctx context.Context, b models.Booking) bool {
	cur, err := h.DB.Collection("bookings").Find(ctx, bson.M{
		"date":           b.Date,
		"_id":            bson.M{"$ne": b.ID},
		"payment_status": bson.M{"$in": []string{"deposit_paid", "paid"}},
	})
	if err != nil {
		return false
	}
	defer cur.Close(ctx)
	var others []models.Booking
	if cur.All(ctx, &others) != nil {
		return false
	}
	for _, o := range others {
		if bookingtime.BookingsOverlap(b, o) {
			return true
		}
	}
	return false
}

// minPartialCents : montant minimum d'un paiement partiel en ligne.
// Avant tout paiement, l'acompte reste le plancher (il bloque le créneau) ;
// ensuite, n'importe quel montant à partir de 1 €.
func minPartialCents(b models.Booking) int64 {
	if b.PaidAmountCents() <= 0 {
		return b.DepositCents
	}
	return 100
}

func publicBookingResponse(b models.Booking) gin.H {
	paid := b.PaidAmountCents()
	remaining := b.RemainingCents()
	minPartial := minPartialCents(b)
	inspCount := len(b.InspirationImages)
	inspReady := !b.InspirationRequired || inspCount > 0
	canPayFirst := b.PaymentStatus == "pending" && inspReady
	// Une fois le split carte/espèces choisi et la part carte réglée, il ne reste
	// que le montant à régler en espèces le jour J : on ne repropose pas de split.
	canPayPartial := (canPayFirst || b.PaymentStatus == "deposit_paid") &&
		remaining > minPartial &&
		!b.CashOnSiteIntent
	out := gin.H{
		"serviceTypeName":        b.ServiceTypeName,
		"date":                   b.Date,
		"time":                   b.Time,
		"priceCents":             b.PriceCents,
		"depositCents":           b.DepositCents,
		"paidCents":              paid,
		"remainingCents":         remaining,
		"minPartialCents":        minPartial,
		"cashOnSiteIntent":       b.CashOnSiteIntent,
		"description":            b.Description,
		"inspirationRequired":    b.InspirationRequired,
		"inspirationImages":      inspirationImagesPublicJSON(b.PublicToken, b.InspirationImages),
		"inspirationImagesCount": inspCount,
		"inspirationReady":       inspReady,
		"paymentStatus":          b.PaymentStatus,
		"visitStatus":            b.VisitStatus,
		"visitLabelFR":           visitLabelForPublicPage(b),
		"canPayDeposit":          canPayFirst,
		"canPayFull":             canPayFirst,
		"canPayBalance":          b.PaymentStatus == "deposit_paid" && remaining > 0,
		"canPayPartial":          canPayPartial,
		"paidLabel":              paymentLabel(b),
		"instagram":              b.InstagramHandle,
	}
	if b.BalancePaidMethod != "" {
		out["balancePaidMethod"] = b.BalancePaidMethod
		out["balancePaidLabelFR"] = balancePaidMethodLabelFR(b.BalancePaidMethod)
	}
	return out
}

// GetPublicAvailability renvoie la grille publiée d'un mois avec les RDV
// confirmés appliqués. 404 si le mois n'est pas publié.
//
// GET /api/public/availability/:year/:month
// → { "year": 2025, "month": 5, "published": true, "days": [...] }
func (h *Handlers) GetPublicAvailability(c *gin.Context) {
	yearStr := c.Param("year")
	monthStr := c.Param("month")
	year, err1 := strconv.Atoi(yearStr)
	month, err2 := strconv.Atoi(monthStr)
	if err1 != nil || err2 != nil || year < 2000 || year > 2100 || month < 1 || month > 12 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "année / mois invalide"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	doc, found, err := h.loadMonthAvailability(ctx, year, month)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "indisponible"})
		return
	}
	if !found || !doc.Published {
		c.JSON(http.StatusNotFound, gin.H{"error": "mois non publié"})
		return
	}

	bookings, err := h.confirmedBookingsForMonth(ctx, year, month)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "indisponible"})
		return
	}
	applyBookingsToMonth(&doc, bookings)

	c.JSON(http.StatusOK, monthAvailabilityJSON(doc))
}

// GetPublicNextAvailability renvoie le premier jour avec un créneau libre
// (à partir de maintenant, heure de Paris) parmi les mois publiés, RDV
// confirmés appliqués.
//
// GET /api/public/availability/next
// → { "next": { "date": "2026-10-14", "slots": ["h14", "h17"] } }
// → { "next": null } si aucun créneau libre n'est publié
func (h *Handlers) GetPublicNextAvailability(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	now := time.Now()
	if loc, err := time.LoadLocation("Europe/Paris"); err == nil {
		now = now.In(loc)
	}

	cur, err := h.DB.Collection(availabilityCollection).Find(ctx, bson.M{
		"published": true,
		"$or": []bson.M{
			{"year": now.Year(), "month": bson.M{"$gte": int(now.Month())}},
			{"year": bson.M{"$gt": now.Year()}},
		},
	}, options.Find().SetSort(bson.D{{Key: "year", Value: 1}, {Key: "month", Value: 1}}).SetLimit(12))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "indisponible"})
		return
	}
	var months []models.MonthAvailability
	if err := cur.All(ctx, &months); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "indisponible"})
		return
	}

	for _, m := range months {
		bookings, err := h.confirmedBookingsForMonth(ctx, m.Year, m.Month)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "indisponible"})
			return
		}
		applyBookingsToMonth(&m, bookings)
		if next, ok := firstOpenDay(m, now); ok {
			c.JSON(http.StatusOK, gin.H{"next": next})
			return
		}
	}
	c.JSON(http.StatusOK, gin.H{"next": nil})
}

func paymentLabel(b models.Booking) string {
	switch b.PaymentStatus {
	case "paid":
		return "Payé intégralement"
	case "deposit_paid":
		paid := b.PaidAmountCents()
		if paid != b.DepositCents {
			return fmt.Sprintf("%s payés · reste %s", eurLabel(paid), eurLabel(b.RemainingCents()))
		}
		return "Acompte payé"
	default:
		return "En attente de paiement"
	}
}

type checkoutBody struct {
	Kind string `json:"kind" binding:"required"` // full | deposit | balance | partial
	// AmountCents : montant à régler en carte, uniquement pour kind="partial".
	AmountCents int64 `json:"amountCents,omitempty"`
	// Instagram : pseudo du client, obligatoire au premier paiement.
	Instagram string `json:"instagram,omitempty"`
	// GiftCardCode : carte cadeau PinkStar Society, déduite du prix de la prestation.
	GiftCardCode string `json:"giftCardCode,omitempty"`
	Guest        *struct {
		FirstName string `json:"firstName"`
		LastName  string `json:"lastName"`
		Email     string `json:"email"`
	} `json:"guest,omitempty"`
}

func (h *Handlers) CreateCheckout(c *gin.Context) {
	token := strings.TrimSpace(c.Param("token"))
	var body checkoutBody
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "données invalides"})
		return
	}
	kind := strings.ToLower(strings.TrimSpace(body.Kind))
	if kind != "full" && kind != "deposit" && kind != "balance" && kind != "partial" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "type de paiement invalide"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()
	var b models.Booking
	if err := h.DB.Collection("bookings").FindOne(ctx, bson.M{"public_token": token}).Decode(&b); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "réservation introuvable"})
		return
	}
	if b.PaymentStatus == "paid" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "déjà payé intégralement"})
		return
	}

	// Premier validé, premier servi : chevauchement horaire avec un RDV déjà confirmé.
	if b.PaymentStatus == "pending" && h.hasConfirmedOverlap(ctx, b) {
		c.JSON(http.StatusConflict, gin.H{
			"error":     "Ce créneau vient d'être réservé par quelqu'un d'autre.",
			"slotTaken": true,
		})
		return
	}

	// Premier paiement (acompte, totalité ou partiel) : pseudo Instagram obligatoire
	// pour savoir avec qui j'ai échangé en DM.
	instagram, instagramOK := normalizeInstagramHandle(body.Instagram)
	if b.PaymentStatus == "pending" && !instagramOK {
		c.JSON(http.StatusBadRequest, gin.H{"error": "renseigne ton compte Instagram (ex. @pinkstar_society)"})
		return
	}

	var amount int64
	var payKind string
	switch kind {
	case "full":
		if b.PaymentStatus != "pending" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "paiement total indisponible"})
			return
		}
		if b.InspirationRequired && len(b.InspirationImages) == 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "ajoute au moins une image d'inspiration avant de payer"})
			return
		}
		amount = b.PriceCents
		payKind = "full"
	case "deposit":
		if b.PaymentStatus != "pending" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "acompte indisponible"})
			return
		}
		if b.InspirationRequired && len(b.InspirationImages) == 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "ajoute au moins une image d'inspiration avant de payer"})
			return
		}
		amount = b.DepositCents
		payKind = "deposit"
	case "balance":
		if b.PaymentStatus != "deposit_paid" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "solde indisponible"})
			return
		}
		amount = b.RemainingCents()
		if amount <= 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "rien à payer"})
			return
		}
		payKind = "balance"
	case "partial":
		// Paiement partiel : une partie en carte maintenant, le reste en espèces le jour J.
		if b.PaymentStatus != "pending" && b.PaymentStatus != "deposit_paid" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "paiement partiel indisponible"})
			return
		}
		// Le split a déjà été fait : le reliquat est dû en espèces sur place.
		if b.CashOnSiteIntent {
			c.JSON(http.StatusBadRequest, gin.H{"error": "paiement partiel indisponible"})
			return
		}
		if b.PaymentStatus == "pending" && b.InspirationRequired && len(b.InspirationImages) == 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "ajoute au moins une image d'inspiration avant de payer"})
			return
		}
		remaining := b.RemainingCents()
		minAmount := minPartialCents(b)
		if remaining <= minAmount {
			c.JSON(http.StatusBadRequest, gin.H{"error": "paiement partiel indisponible"})
			return
		}
		amount = body.AmountCents
		if amount < minAmount {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": fmt.Sprintf("le montant minimum est de %s", eurLabel(minAmount)),
			})
			return
		}
		if amount > remaining {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": fmt.Sprintf("le montant maximum est de %s", eurLabel(remaining)),
			})
			return
		}
		payKind = "partial"
	}
	var giftMeta map[string]string
	var giftDiscount int64
	toPay := amount
	if strings.TrimSpace(body.GiftCardCode) != "" {
		g, err := h.findGiftCardByCode(ctx, body.GiftCardCode)
		if err == nil {
			giftDiscount, toPay, err = giftCheckoutSplit(g, b, amount)
		}
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		giftMeta = map[string]string{
			"gift_card_id":        g.ID.Hex(),
			"gift_discount_cents": strconv.FormatInt(giftDiscount, 10),
		}
	}
	success := fmt.Sprintf("%s/reservation/%s/merci?session_id={CHECKOUT_SESSION_ID}", h.Config.FrontendURL, token)
	cancelURL := fmt.Sprintf("%s/reservation/%s", h.Config.FrontendURL, token)
	title := "Réservation — " + b.ServiceTypeName
	if payKind == "partial" {
		title += " (paiement partiel)"
	}
	if giftDiscount > 0 {
		title += fmt.Sprintf(" — carte cadeau −%s", eurLabel(giftDiscount))
	}
	var userIDHex string
	if cl := optionalBearerClaims(c, h.Config.JWTSecret); cl != nil {
		userIDHex = cl.UserID
	}
	guestEmail := ""
	guestFirst := ""
	guestLast := ""
	if userIDHex == "" && body.Guest != nil {
		guestFirst = strings.TrimSpace(body.Guest.FirstName)
		guestLast = strings.TrimSpace(body.Guest.LastName)
		guestEmail = strings.TrimSpace(body.Guest.Email)
	}
	update := bson.M{
		"updated_at": time.Now().UTC(),
	}
	if guestFirst != "" {
		update["guest_first_name"] = guestFirst
	}
	if guestLast != "" {
		update["guest_last_name"] = guestLast
	}
	if guestEmail != "" {
		update["customer_email"] = guestEmail
	}
	if instagramOK {
		update["instagram_handle"] = instagram
	}

	// La carte cadeau couvre tout : pas de passage par Stripe, le paiement est
	// appliqué directement comme une session payée à 0 €.
	if toPay == 0 {
		_, _ = h.DB.Collection("bookings").UpdateOne(ctx, bson.M{"_id": b.ID}, bson.M{"$set": update})
		meta := map[string]string{"booking_token": token, "payment_kind": payKind}
		for k, v := range giftMeta {
			meta[k] = v
		}
		if userIDHex != "" {
			meta["user_id"] = userIDHex
		}
		free := &stripe.CheckoutSession{
			ID:            "gift_" + strings.ReplaceAll(uuid.NewString(), "-", ""),
			PaymentStatus: stripe.CheckoutSessionPaymentStatusPaid,
			CustomerEmail: guestEmail,
			Metadata:      meta,
		}
		if err := h.applyPaidCheckoutSession(ctx, free); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "paiement indisponible"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"paid": true})
		return
	}

	sessURL, sessID, err := h.newStripeCheckoutSession(toPay, title, success, cancelURL, token, payKind, userIDHex, guestEmail, giftMeta)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "paiement indisponible"})
		return
	}
	update["stripe_session_id"] = sessID
	_, _ = h.DB.Collection("bookings").UpdateOne(ctx, bson.M{"_id": b.ID}, bson.M{"$set": update})
	c.JSON(http.StatusOK, gin.H{"url": sessURL})
}

var instagramHandleRe = regexp.MustCompile(`^[A-Za-z0-9._]{1,30}$`)

// normalizeInstagramHandle accepte « @pseudo », « pseudo » ou un lien de profil
// (instagram.com/pseudo) et renvoie le pseudo seul, en minuscules.
func normalizeInstagramHandle(raw string) (string, bool) {
	s := strings.TrimSpace(raw)
	low := strings.ToLower(s)
	if i := strings.Index(low, "instagram.com/"); i >= 0 {
		s = s[i+len("instagram.com/"):]
		if j := strings.IndexAny(s, "/?#"); j >= 0 {
			s = s[:j]
		}
	}
	s = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(s), "@"))
	if !instagramHandleRe.MatchString(s) {
		return "", false
	}
	return s, true
}

type confirmBody struct {
	Token     string `json:"token" binding:"required"`
	SessionID string `json:"sessionId" binding:"required"`
}

func (h *Handlers) ConfirmCheckoutSession(c *gin.Context) {
	var body confirmBody
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "données invalides"})
		return
	}
	if err := h.verifyAndApplyStripeSession(c.Request.Context(), strings.TrimSpace(body.Token), strings.TrimSpace(body.SessionID)); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handlers) DownloadInvoice(c *gin.Context) {
	token := strings.TrimSpace(c.Param("token"))
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()
	var b models.Booking
	if err := h.DB.Collection("bookings").FindOne(ctx, bson.M{"public_token": token}).Decode(&b); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "réservation introuvable"})
		return
	}
	if b.PaymentStatus != "paid" && b.PaymentStatus != "deposit_paid" {
		c.JSON(http.StatusForbidden, gin.H{"error": "paiement requis pour la facture"})
		return
	}
	payForPDF := b.PaymentStatus
	if b.PaymentStatus == "paid" && strings.EqualFold(strings.TrimSpace(c.Query("variant")), "deposit") {
		payForPDF = "deposit_paid"
	}
	buf, err := pdf.Invoice(b, payForPDF)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "génération facture impossible"})
		return
	}
	c.Header("Content-Type", "application/pdf")
	c.Header("Content-Disposition", `attachment; filename="facture-pink-star-society.pdf"`)
	c.Data(http.StatusOK, "application/pdf", buf)
}

func (h *Handlers) CalendarICS(c *gin.Context) {
	token := strings.TrimSpace(c.Param("token"))
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	var b models.Booking
	if err := h.DB.Collection("bookings").FindOne(ctx, bson.M{"public_token": token}).Decode(&b); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "réservation introuvable"})
		return
	}
	ics := pdf.BuildICS(b)
	// inline : sur iOS/Android le tap ouvre directement l'écran d'ajout du
	// calendrier au lieu de télécharger le fichier dans Fichiers.
	c.Header("Content-Type", "text/calendar; charset=utf-8")
	c.Header("Content-Disposition", `inline; filename="rendez-vous-pink-star.ics"`)
	c.Header("Cache-Control", "no-store")
	c.String(http.StatusOK, ics)
}
