package handlers

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log"
	"math/big"
	"net/http"
	netmail "net/mail"
	"strconv"
	"strings"
	"time"

	"pinkstarsociety/internal/mail"
	"pinkstarsociety/internal/models"

	"github.com/gin-gonic/gin"
	"github.com/stripe/stripe-go/v76"
	checkoutsession "github.com/stripe/stripe-go/v76/checkout/session"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

const (
	giftCardsCollection = "gift_cards"

	// stripeMinCents : Stripe refuse les paiements sous 0,50 €.
	stripeMinCents = 50
	// giftCardSendHour : heure (Paris) à partir de laquelle les cartes du jour partent.
	giftCardSendHour = 8

	// Montant choisi par l'acheteur, en euros entiers (miroir de src/lib/shop.ts).
	giftMinCents       = 1000
	giftMaxCents       = 50000
	giftValidityMonths = 12
)

var (
	errGiftCardInvalid = errors.New("carte cadeau invalide ou déjà utilisée")
	errGiftCardExpired = errors.New("cette carte cadeau a expiré")
)

// Sans 0/O/1/I/L pour que le code se lise sans ambiguïté dans un e-mail.
const giftCodeAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

func newGiftCode() (string, error) {
	var sb strings.Builder
	sb.WriteString("PSS-")
	max := big.NewInt(int64(len(giftCodeAlphabet)))
	for i := 0; i < 8; i++ {
		if i == 4 {
			sb.WriteByte('-')
		}
		n, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", err
		}
		sb.WriteByte(giftCodeAlphabet[n.Int64()])
	}
	return sb.String(), nil
}

// normalizeGiftCode accepte « pss-abcd-efgh », « PSS ABCD EFGH », « abcdefgh »…
func normalizeGiftCode(raw string) string {
	s := strings.ToUpper(strings.TrimSpace(raw))
	s = strings.NewReplacer(" ", "", "-", "").Replace(s)
	s = strings.TrimPrefix(s, "PSS")
	if len(s) != 8 {
		return ""
	}
	return "PSS-" + s[:4] + "-" + s[4:]
}

func parisNow() time.Time {
	now := time.Now()
	if loc, err := time.LoadLocation("Europe/Paris"); err == nil {
		now = now.In(loc)
	}
	return now
}

// ===== Produits (admin) =====

type giftCardCheckoutBody struct {
	AmountCents        int64  `json:"amountCents" binding:"required"`
	RecipientFirstName string `json:"recipientFirstName"`
	RecipientLastName  string `json:"recipientLastName"`
	RecipientEmail     string `json:"recipientEmail"`
	DeliveryDate       string `json:"deliveryDate"`
	Message            string `json:"message"`
}

// validateDeliveryDate : entre aujourd'hui et dans un an (heure de Paris).
func validateDeliveryDate(raw string) (string, error) {
	d, err := time.Parse("2006-01-02", strings.TrimSpace(raw))
	if err != nil {
		return "", errors.New("date d'envoi invalide")
	}
	today := parisNow().Format("2006-01-02")
	day := d.Format("2006-01-02")
	if day < today {
		return "", errors.New("la date d'envoi ne peut pas être passée")
	}
	if day > parisNow().AddDate(1, 0, 0).Format("2006-01-02") {
		return "", errors.New("la date d'envoi doit être dans moins d'un an")
	}
	return day, nil
}

func (h *Handlers) CreateGiftCardCheckout(c *gin.Context) {
	uid, err := primitive.ObjectIDFromHex(c.GetString("userID"))
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "connecte-toi pour offrir une carte cadeau"})
		return
	}
	var body giftCardCheckoutBody
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "données invalides"})
		return
	}
	amount := body.AmountCents
	if amount%100 != 0 || amount < giftMinCents || amount > giftMaxCents {
		c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf(
			"choisis un montant rond entre %d € et %d €", giftMinCents/100, giftMaxCents/100)})
		return
	}
	first := strings.TrimSpace(body.RecipientFirstName)
	last := strings.TrimSpace(body.RecipientLastName)
	if first == "" || last == "" || len(first) > 60 || len(last) > 60 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "renseigne le prénom et le nom de la personne"})
		return
	}
	addr, err := netmail.ParseAddress(strings.TrimSpace(body.RecipientEmail))
	if err != nil || !strings.Contains(addr.Address, ".") {
		c.JSON(http.StatusBadRequest, gin.H{"error": "adresse e-mail de la personne invalide"})
		return
	}
	delivery, err := validateDeliveryDate(body.DeliveryDate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	message := strings.TrimSpace(body.Message)
	if len([]rune(message)) > 300 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "message trop long (300 caractères max)"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()
	var buyer models.User
	if err := h.DB.Collection("users").FindOne(ctx, bson.M{"_id": uid}).Decode(&buyer); err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "session invalide"})
		return
	}

	now := time.Now().UTC()
	name := fmt.Sprintf("Carte cadeau %d €", amount/100)
	// Utilisable une seule fois : ce qui n'est pas dépensé ce jour-là est perdu.
	card := models.GiftCard{
		ProductName:        name,
		PriceCents:         amount,
		ValueType:          models.GiftValueAmount,
		ValueAmount:        amount,
		BalanceCents:       amount,
		MaxUses:            1,
		IsActive:           true,
		PaymentStatus:      "pending",
		BuyerUserID:        buyer.ID,
		BuyerFirstName:     buyer.FirstName,
		BuyerLastName:      buyer.LastName,
		BuyerEmail:         buyer.Email,
		RecipientFirstName: first,
		RecipientLastName:  last,
		RecipientEmail:     strings.ToLower(addr.Address),
		Message:            message,
		DeliveryDate:       delivery,
		ValidityMonths:     giftValidityMonths,
		ExpiresOn:          models.GiftExpiresOn(delivery, giftValidityMonths),
		CreatedAt:          now,
		UpdatedAt:          now,
	}
	coll := h.DB.Collection(giftCardsCollection)
	for attempt := 0; ; attempt++ {
		code, err := newGiftCode()
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "création impossible"})
			return
		}
		card.Code = code
		res, err := coll.InsertOne(ctx, card)
		if err == nil {
			card.ID = res.InsertedID.(primitive.ObjectID)
			break
		}
		if !mongo.IsDuplicateKeyError(err) || attempt >= 4 {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "création impossible"})
			return
		}
	}

	stripe.Key = h.Config.StripeSecretKey
	params := &stripe.CheckoutSessionParams{
		Locale: stripe.String("fr"),
		Mode:   stripe.String(string(stripe.CheckoutSessionModePayment)),
		LineItems: []*stripe.CheckoutSessionLineItemParams{{
			Quantity: stripe.Int64(1),
			PriceData: &stripe.CheckoutSessionLineItemPriceDataParams{
				Currency:   stripe.String("eur"),
				UnitAmount: stripe.Int64(amount),
				ProductData: &stripe.CheckoutSessionLineItemPriceDataProductDataParams{
					Name:        stripe.String(name),
					Description: stripe.String("Pour " + first + " " + last + " · envoi le " + frenchDate(delivery)),
				},
			},
		}},
		SuccessURL:    stripe.String(h.Config.FrontendURL + "/boutique/merci?session_id={CHECKOUT_SESSION_ID}"),
		CancelURL:     stripe.String(h.Config.FrontendURL + "/boutique"),
		CustomerEmail: stripe.String(buyer.Email),
		Metadata: map[string]string{
			"purchase_kind": "gift_card",
			"gift_card_id":  card.ID.Hex(),
			"user_id":       buyer.ID.Hex(),
		},
	}
	sess, err := checkoutsession.New(params)
	if err != nil {
		log.Println("stripe gift card checkout:", err)
		_, _ = coll.DeleteOne(ctx, bson.M{"_id": card.ID, "payment_status": "pending"})
		c.JSON(http.StatusInternalServerError, gin.H{"error": "paiement indisponible"})
		return
	}
	_, _ = coll.UpdateOne(ctx, bson.M{"_id": card.ID}, bson.M{"$set": bson.M{"stripe_session_id": sess.ID}})
	c.JSON(http.StatusOK, gin.H{"url": sess.URL})
}

type giftCardConfirmBody struct {
	SessionID string `json:"sessionId" binding:"required"`
}

// ConfirmGiftCardCheckout : appelé par la page merci (en plus du webhook).
func (h *Handlers) ConfirmGiftCardCheckout(c *gin.Context) {
	var body giftCardConfirmBody
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "données invalides"})
		return
	}
	stripe.Key = h.Config.StripeSecretKey
	sess, err := checkoutsession.Get(strings.TrimSpace(body.SessionID), nil)
	if err != nil || sess.Metadata["purchase_kind"] != "gift_card" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "session introuvable"})
		return
	}
	if sess.Metadata["user_id"] != c.GetString("userID") {
		c.JSON(http.StatusForbidden, gin.H{"error": "cette commande ne t'appartient pas"})
		return
	}
	if err := h.applyPaidGiftCardSession(c.Request.Context(), sess); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	oid, _ := primitive.ObjectIDFromHex(sess.Metadata["gift_card_id"])
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	var card models.GiftCard
	if err := h.DB.Collection(giftCardsCollection).FindOne(ctx, bson.M{"_id": oid}).Decode(&card); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "carte introuvable"})
		return
	}
	c.JSON(http.StatusOK, giftCardBuyerJSON(card))
}

func (h *Handlers) applyPaidGiftCardSession(ctx context.Context, sess *stripe.CheckoutSession) error {
	if sess.PaymentStatus != stripe.CheckoutSessionPaymentStatusPaid {
		return errors.New("paiement non confirmé")
	}
	oid, err := primitive.ObjectIDFromHex(sess.Metadata["gift_card_id"])
	if err != nil {
		return errors.New("métadonnées de session invalides")
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	now := time.Now().UTC()
	var card models.GiftCard
	// Un seul passage pending → paid (webhook et page merci arrivent en parallèle).
	err = h.DB.Collection(giftCardsCollection).FindOneAndUpdate(ctx,
		bson.M{"_id": oid, "payment_status": "pending"},
		bson.M{"$set": bson.M{
			"payment_status":    "paid",
			"paid_at":           now,
			"stripe_session_id": sess.ID,
			"updated_at":        now,
		}},
		options.FindOneAndUpdate().SetReturnDocument(options.After),
	).Decode(&card)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return nil
	}
	if err != nil {
		return err
	}
	cfg := h.Config
	go func() {
		if err := mail.SendGiftCardPurchaseConfirmation(cfg, card); err != nil {
			log.Println("email gift card buyer:", err)
		}
	}()
	if card.DeliveryDate <= parisNow().Format("2006-01-02") {
		go h.deliverGiftCard(context.Background(), card.ID)
	}
	return nil
}

func giftCardBuyerJSON(g models.GiftCard) gin.H {
	return gin.H{
		"id":                 g.ID.Hex(),
		"productName":        g.ProductName,
		"priceCents":         g.PriceCents,
		"valueType":          g.ValueType,
		"valueAmount":        g.ValueAmount,
		"maxUses":            g.MaxUses,
		"paymentStatus":      g.PaymentStatus,
		"recipientFirstName": g.RecipientFirstName,
		"recipientLastName":  g.RecipientLastName,
		"recipientEmail":     g.RecipientEmail,
		"message":            g.Message,
		"deliveryDate":       g.DeliveryDate,
		"validityMonths":     g.ValidityMonths,
		"expiresOn":          g.ExpiresOn,
		"expired":            g.Expired(),
		"sent":               g.SentAt != nil,
		"sentAt":             g.SentAt,
		"createdAt":          g.CreatedAt,
	}
}

// ListMyGiftCards : cartes offertes par l'utilisateur connecté (sans le code,
// réservé à la personne qui reçoit la carte).
func (h *Handlers) ListMyGiftCards(c *gin.Context) {
	uid, err := primitive.ObjectIDFromHex(c.GetString("userID"))
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "session invalide"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	cur, err := h.DB.Collection(giftCardsCollection).Find(ctx,
		bson.M{"buyer_user_id": uid, "payment_status": "paid"},
		options.Find().SetSort(bson.D{{Key: "created_at", Value: -1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "liste impossible"})
		return
	}
	defer cur.Close(ctx)
	var cards []models.GiftCard
	_ = cur.All(ctx, &cards)
	out := make([]gin.H, 0, len(cards))
	for _, g := range cards {
		out = append(out, giftCardBuyerJSON(g))
	}
	c.JSON(http.StatusOK, gin.H{"giftCards": out})
}

func (h *Handlers) findGiftCardByCode(ctx context.Context, raw string) (models.GiftCard, error) {
	var g models.GiftCard
	code := normalizeGiftCode(raw)
	if code == "" {
		return g, errGiftCardInvalid
	}
	if err := h.DB.Collection(giftCardsCollection).FindOne(ctx, bson.M{"code": code, "payment_status": "paid"}).Decode(&g); err != nil {
		return g, errGiftCardInvalid
	}
	return g, nil
}

// GetPublicGiftCard : vue de la carte pour la personne qui l'a reçue (lien du
// mail) et vérification du code avant paiement d'une réservation.
func (h *Handlers) GetPublicGiftCard(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	g, err := h.findGiftCardByCode(ctx, c.Param("code"))
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "carte cadeau introuvable"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"code":               g.Code,
		"productName":        g.ProductName,
		"valueType":          g.ValueType,
		"valueAmount":        g.ValueAmount,
		"balanceCents":       g.BalanceCents,
		"maxUses":            g.MaxUses,
		"usesLeft":           g.UsesLeft(),
		"usable":             g.Usable(),
		"expiresOn":          g.ExpiresOn,
		"expired":            g.Expired(),
		"recipientFirstName": g.RecipientFirstName,
		"buyerFirstName":     g.BuyerFirstName,
		"message":            g.Message,
	})
}

// ===== Utilisation du code =====

func (h *Handlers) giftCardHasRef(ctx context.Context, id primitive.ObjectID, ref string) bool {
	n, err := h.DB.Collection(giftCardsCollection).CountDocuments(ctx, bson.M{"_id": id, "redemptions.ref": ref})
	return err == nil && n > 0
}

// consumeGiftCard décompte une utilisation (et le montant pour une carte en
// euros). La carte ne s'utilise qu'au paiement en ligne d'une réservation. Idempotent sur ref : rejouer la même ref renvoie true sans rien
// décompter une deuxième fois.
func (h *Handlers) consumeGiftCard(ctx context.Context, g models.GiftCard, ref string, amountCents int64, bookingID, source string) (bool, error) {
	if h.giftCardHasRef(ctx, g.ID, ref) {
		return true, nil
	}
	filter := bson.M{
		"_id":             g.ID,
		"payment_status":  "paid",
		"is_active":       true,
		"redemptions.ref": bson.M{"$ne": ref},
		"$expr":           bson.M{"$lt": []any{"$usage_count", "$max_uses"}},
	}
	inc := bson.M{"usage_count": 1}
	if g.ValueType == models.GiftValueAmount {
		filter["balance_cents"] = bson.M{"$gte": amountCents, "$gt": 0}
		inc["balance_cents"] = -amountCents
	}
	res, err := h.DB.Collection(giftCardsCollection).UpdateOne(ctx, filter, bson.M{
		"$inc": inc,
		"$set": bson.M{"updated_at": time.Now().UTC()},
		"$push": bson.M{"redemptions": models.GiftCardRedemption{
			Ref:         ref,
			AmountCents: amountCents,
			BookingID:   bookingID,
			Source:      source,
			At:          time.Now().UTC(),
		}},
	})
	if err != nil {
		return false, err
	}
	if res.ModifiedCount == 1 {
		return true, nil
	}
	// Traitement concurrent de la même ref (webhook + page merci).
	return h.giftCardHasRef(ctx, g.ID, ref), nil
}

// giftCheckoutSplit répartit un paiement de réservation entre la carte cadeau
// et la carte bancaire. La carte réduit le prix de la prestation : avec une
// prestation à 50 € et une carte de 20 €, il reste 30 € à payer, et un acompte
// de 10 € reste un acompte de 10 € (la carte compte en plus). Renvoie la
// réduction et le montant à payer chez Stripe (0 si la carte couvre tout).
func giftCheckoutSplit(g models.GiftCard, b models.Booking, amountCents int64) (discount, toPay int64, err error) {
	if g.Expired() {
		return 0, 0, errGiftCardExpired
	}
	if !g.Usable() {
		return 0, 0, errGiftCardInvalid
	}
	remaining := b.RemainingCents()
	discount = g.DiscountFor(b.PriceCents, remaining)
	if discount <= 0 {
		return 0, 0, errors.New("cette carte cadeau ne s'applique pas à cette réservation")
	}
	toPay = amountCents
	if limit := remaining - discount; toPay > limit {
		toPay = limit
	}
	// Minimum Stripe : on garde un peu de carte pour laisser 0,50 € à payer.
	if toPay > 0 && toPay < stripeMinCents {
		discount -= stripeMinCents - toPay
		toPay = stripeMinCents
		if discount <= 0 {
			return 0, 0, errors.New("cette carte cadeau ne s'applique pas à ce montant")
		}
	}
	return discount, toPay, nil
}

// redeemGiftForSession applique la carte cadeau attachée à une session de
// paiement de réservation. Renvoie la réduction réellement décomptée.
func (h *Handlers) redeemGiftForSession(ctx context.Context, sess *stripe.CheckoutSession, b models.Booking) int64 {
	idHex := sess.Metadata["gift_card_id"]
	if idHex == "" {
		return 0
	}
	discount, _ := strconv.ParseInt(sess.Metadata["gift_discount_cents"], 10, 64)
	oid, err := primitive.ObjectIDFromHex(idHex)
	if err != nil || discount <= 0 {
		return 0
	}
	var g models.GiftCard
	if err := h.DB.Collection(giftCardsCollection).FindOne(ctx, bson.M{"_id": oid}).Decode(&g); err != nil {
		log.Println("gift card redeem: carte introuvable", idHex)
		return 0
	}
	ok, err := h.consumeGiftCard(ctx, g, "stripe:"+sess.ID, discount, b.ID.Hex(), "online")
	if err != nil || !ok {
		log.Printf("gift card redeem: échec carte=%s session=%s err=%v\n", g.Code, sess.ID, err)
		return 0
	}
	return discount
}

// ===== Cartes vendues (admin) =====

func (h *Handlers) AdminListGiftCards(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()
	cur, err := h.DB.Collection(giftCardsCollection).Find(ctx,
		bson.M{"payment_status": "paid"},
		options.Find().SetSort(bson.D{{Key: "paid_at", Value: -1}}).SetLimit(500))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "liste impossible"})
		return
	}
	defer cur.Close(ctx)
	cards := []models.GiftCard{}
	_ = cur.All(ctx, &cards)
	out := make([]gin.H, 0, len(cards))
	for _, g := range cards {
		j := giftCardBuyerJSON(g)
		j["code"] = g.Code
		j["balanceCents"] = g.BalanceCents
		j["usageCount"] = g.UsageCount
		j["usesLeft"] = g.UsesLeft()
		j["isActive"] = g.IsActive
		j["buyerFirstName"] = g.BuyerFirstName
		j["buyerLastName"] = g.BuyerLastName
		j["buyerEmail"] = g.BuyerEmail
		j["paidAt"] = g.PaidAt
		j["lastSendError"] = g.LastSendError
		j["redemptions"] = g.Redemptions
		out = append(out, j)
	}
	c.JSON(http.StatusOK, gin.H{"giftCards": out})
}

type patchGiftCardBody struct {
	IsActive       *bool   `json:"isActive"`
	RecipientEmail *string `json:"recipientEmail"`
	DeliveryDate   *string `json:"deliveryDate"`
	// ExpiresOn : "" pour retirer la limite, sinon YYYY-MM-DD.
	ExpiresOn *string `json:"expiresOn"`
}

func (h *Handlers) AdminPatchGiftCard(c *gin.Context) {
	oid, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id invalide"})
		return
	}
	var body patchGiftCardBody
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "données invalides"})
		return
	}
	set := bson.M{}
	if body.IsActive != nil {
		set["is_active"] = *body.IsActive
	}
	if body.RecipientEmail != nil {
		addr, err := netmail.ParseAddress(strings.TrimSpace(*body.RecipientEmail))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "adresse e-mail invalide"})
			return
		}
		set["recipient_email"] = strings.ToLower(addr.Address)
	}
	if body.DeliveryDate != nil {
		d, err := validateDeliveryDate(*body.DeliveryDate)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		set["delivery_date"] = d
		// La validité court à partir de l'envoi : décaler l'envoi décale l'échéance.
		if body.ExpiresOn == nil {
			var g models.GiftCard
			ctxG, cancelG := context.WithTimeout(c.Request.Context(), 5*time.Second)
			err := h.DB.Collection(giftCardsCollection).FindOne(ctxG, bson.M{"_id": oid}).Decode(&g)
			cancelG()
			if err == nil && g.ValidityMonths > 0 {
				set["expires_on"] = models.GiftExpiresOn(d, g.ValidityMonths)
			}
		}
	}
	unset := bson.M{}
	if body.ExpiresOn != nil {
		e := strings.TrimSpace(*body.ExpiresOn)
		if e == "" {
			unset["expires_on"] = ""
		} else if _, err := time.Parse("2006-01-02", e); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "date de validité invalide"})
			return
		} else {
			set["expires_on"] = e
		}
	}
	if len(set) == 0 && len(unset) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "aucun champ à modifier"})
		return
	}
	set["updated_at"] = time.Now().UTC()
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	update := bson.M{"$set": set}
	if len(unset) > 0 {
		update["$unset"] = unset
	}
	res, err := h.DB.Collection(giftCardsCollection).UpdateOne(ctx, bson.M{"_id": oid}, update)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "mise à jour impossible"})
		return
	}
	if res.MatchedCount == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "carte introuvable"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// AdminSendGiftCard envoie (ou renvoie) tout de suite la carte à la personne.
func (h *Handlers) AdminSendGiftCard(c *gin.Context) {
	oid, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id invalide"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
	defer cancel()
	var g models.GiftCard
	if err := h.DB.Collection(giftCardsCollection).FindOne(ctx, bson.M{"_id": oid, "payment_status": "paid"}).Decode(&g); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "carte introuvable"})
		return
	}
	if err := mail.SendGiftCard(h.Config, g); err != nil {
		_, _ = h.DB.Collection(giftCardsCollection).UpdateOne(ctx, bson.M{"_id": oid},
			bson.M{"$set": bson.M{"last_send_error": err.Error()}})
		c.JSON(http.StatusBadGateway, gin.H{"error": "envoi impossible : " + err.Error()})
		return
	}
	now := time.Now().UTC()
	_, _ = h.DB.Collection(giftCardsCollection).UpdateOne(ctx, bson.M{"_id": oid}, bson.M{
		"$set":   bson.M{"sent_at": now, "updated_at": now},
		"$unset": bson.M{"last_send_error": ""},
	})
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// ===== Envoi programmé =====

// deliverGiftCard réserve l'envoi (sent_at) avant d'envoyer pour qu'une carte
// ne parte qu'une fois, même si plusieurs déclencheurs tombent en même temps.
func (h *Handlers) deliverGiftCard(ctx context.Context, id primitive.ObjectID) {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	coll := h.DB.Collection(giftCardsCollection)
	now := time.Now().UTC()
	var g models.GiftCard
	err := coll.FindOneAndUpdate(ctx,
		bson.M{"_id": id, "payment_status": "paid", "sent_at": bson.M{"$exists": false}},
		bson.M{"$set": bson.M{"sent_at": now, "updated_at": now}},
		options.FindOneAndUpdate().SetReturnDocument(options.After),
	).Decode(&g)
	if err != nil {
		return
	}
	if err := mail.SendGiftCard(h.Config, g); err != nil {
		log.Printf("email gift card %s: %v\n", g.Code, err)
		_, _ = coll.UpdateOne(ctx, bson.M{"_id": id}, bson.M{
			"$unset": bson.M{"sent_at": ""},
			"$set":   bson.M{"last_send_error": err.Error()},
		})
		return
	}
	_, _ = coll.UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$unset": bson.M{"last_send_error": ""}})
	log.Printf("carte cadeau %s envoyée à %s\n", g.Code, g.RecipientEmail)
}

func (h *Handlers) deliverDueGiftCards(ctx context.Context) {
	now := parisNow()
	today := now.Format("2006-01-02")
	maxDay := now.AddDate(0, 0, -1).Format("2006-01-02")
	if now.Hour() >= giftCardSendHour {
		maxDay = today
	}
	qctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	cur, err := h.DB.Collection(giftCardsCollection).Find(qctx, bson.M{
		"payment_status": "paid",
		"sent_at":        bson.M{"$exists": false},
		"delivery_date":  bson.M{"$lte": maxDay},
	}, options.Find().SetProjection(bson.M{"_id": 1}).SetLimit(50))
	if err != nil {
		log.Println("gift card scheduler:", err)
		return
	}
	var due []struct {
		ID primitive.ObjectID `bson:"_id"`
	}
	_ = cur.All(qctx, &due)
	for _, d := range due {
		h.deliverGiftCard(ctx, d.ID)
	}
}

// StartGiftCardScheduler envoie les cartes dont la date d'envoi est arrivée
// (à partir de 8 h, heure de Paris), au démarrage puis toutes les 5 minutes.
func (h *Handlers) StartGiftCardScheduler(ctx context.Context) {
	go func() {
		t := time.NewTicker(5 * time.Minute)
		defer t.Stop()
		for {
			h.deliverDueGiftCards(ctx)
			select {
			case <-ctx.Done():
				return
			case <-t.C:
			}
		}
	}()
}

var frenchMonths = [...]string{"janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"}

func frenchDate(iso string) string {
	d, err := time.Parse("2006-01-02", iso)
	if err != nil {
		return iso
	}
	return fmt.Sprintf("%d %s %d", d.Day(), frenchMonths[d.Month()-1], d.Year())
}
