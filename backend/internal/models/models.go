package models

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

const (
	RoleClient = "client"
	RoleAdmin  = "admin"

	VisitPendingValidation = "pending_validation"
	VisitInProgress        = "in_progress"
	VisitCompleted         = "completed"

	BalancePaidCash         = "cash"
	BalancePaidBankTransfer = "bank_transfer"
)

type User struct {
	ID                   primitive.ObjectID `json:"id" bson:"_id,omitempty"`
	FirstName            string             `json:"firstName" bson:"first_name"`
	LastName             string             `json:"lastName" bson:"last_name"`
	Email                string             `json:"email" bson:"email"`
	PasswordHash         string             `json:"-" bson:"password_hash"`
	Role                 string             `json:"role" bson:"role"`
	QRToken              string             `json:"qrToken,omitempty" bson:"qr_token,omitempty"`
	LoyaltyPoints            int `json:"loyaltyPoints" bson:"loyalty_points"`
	LoyaltyProgressCount     int `json:"loyaltyProgressCount" bson:"loyalty_progress_count"`
	TotalCompletedServices   int `json:"totalCompletedServices" bson:"total_completed_services"`
	CreatedAt            time.Time          `json:"createdAt" bson:"created_at"`
}

type ServiceType struct {
	ID        primitive.ObjectID `json:"id" bson:"_id,omitempty"`
	Name      string             `json:"name" bson:"name"`
	CreatedAt time.Time          `json:"createdAt" bson:"created_at"`
}

type LoyaltyCode struct {
	ID         primitive.ObjectID `json:"id" bson:"_id,omitempty"`
	Code       string             `json:"code" bson:"code"`
	Points     int                `json:"points" bson:"points"`
	MaxUses    int                `json:"maxUses" bson:"max_uses"`
	UsageCount int                `json:"usageCount" bson:"usage_count"`
	IsActive   bool               `json:"isActive" bson:"is_active"`
	CreatedAt  time.Time          `json:"createdAt" bson:"created_at"`
	UpdatedAt  time.Time          `json:"updatedAt" bson:"updated_at"`
}

// InspirationImage : métadonnées d'une image d'inspiration liée à une réservation.
// Fichiers sur disque (FullPath/ThumbPath, relatifs à FILES_ROOT). FullData/ThumbData :
// ancien stockage en Mongo, conservé en lecture pour les photos pas encore migrées.
// Après paiement : écrits dans FILES_ROOT, binaires Mongo vidés.
type InspirationImage struct {
	ID           string    `json:"id" bson:"id"`
	OriginalName string    `json:"originalName" bson:"original_name"`
	ContentType  string    `json:"contentType" bson:"content_type"`
	FullPath     string    `json:"-" bson:"full_path,omitempty"`
	ThumbPath    string    `json:"-" bson:"thumb_path,omitempty"`
	FullData     []byte    `json:"-" bson:"full_data,omitempty"`
	ThumbData    []byte    `json:"-" bson:"thumb_data,omitempty"`
	CreatedAt    time.Time `json:"createdAt" bson:"created_at"`
}

// PaymentStatus: pending | deposit_paid | paid
// VisitStatus: pending_validation | in_progress | completed (vide si pas de client lié)
type Booking struct {
	ID                    primitive.ObjectID `json:"id" bson:"_id,omitempty"`
	PublicToken           string             `json:"publicToken" bson:"public_token"`
	ServiceTypeID         primitive.ObjectID `json:"serviceTypeId" bson:"service_type_id"`
	ServiceTypeName       string             `json:"serviceTypeName" bson:"service_type_name"`
	Date                  string             `json:"date" bson:"date"`                            // YYYY-MM-DD
	Time                  string             `json:"time" bson:"time"`                            // HH:MM
	EndTime               string             `json:"endTime,omitempty" bson:"end_time,omitempty"` // HH:MM — planning admin uniquement
	PriceCents            int64              `json:"priceCents" bson:"price_cents"`
	DepositCents          int64              `json:"depositCents" bson:"deposit_cents"`
	Description           string             `json:"description" bson:"description"`
	InspirationRequired   bool               `json:"inspirationRequired" bson:"inspiration_required"`
	InspirationImages     []InspirationImage `json:"inspirationImages,omitempty" bson:"inspiration_images,omitempty"`
	PaymentStatus         string             `json:"paymentStatus" bson:"payment_status"`
	// PaidCents : total réellement encaissé en ligne (Stripe). Permet les paiements
	// partiels « une partie en carte, le reste en espèces le jour J ».
	// 0 sur les anciennes réservations → voir PaidAmountCents().
	PaidCents int64 `json:"paidCents" bson:"paid_cents,omitempty"`
	// CashOnSiteIntent : le client a choisi de régler le reliquat sur place le jour J.
	CashOnSiteIntent  bool   `json:"cashOnSiteIntent,omitempty" bson:"cash_on_site_intent,omitempty"`
	BalancePaidMethod string `json:"balancePaidMethod,omitempty" bson:"balance_paid_method,omitempty"` // cash | bank_transfer (solde réglé hors site)
	ClientUserID          primitive.ObjectID `json:"clientUserId,omitempty" bson:"client_user_id,omitempty"`
	VisitStatus           string             `json:"visitStatus,omitempty" bson:"visit_status,omitempty"`
	VisitPointsAwarded    bool               `json:"visitPointsAwarded" bson:"visit_points_awarded"`
	CustomerEmail         string             `json:"-" bson:"customer_email,omitempty"`
	GuestFirstName        string             `json:"-" bson:"guest_first_name,omitempty"`
	GuestLastName         string             `json:"-" bson:"guest_last_name,omitempty"`
	// InstagramHandle : pseudo Instagram du client (sans @), obligatoire au 1er
	// paiement pour relier la réservation à la conversation en DM.
	InstagramHandle string `json:"-" bson:"instagram_handle,omitempty"`
	NotifiedSessionIDs    []string           `json:"-" bson:"notified_session_ids,omitempty"`
	StripeSessionID       string             `json:"-" bson:"stripe_session_id,omitempty"`
	GoogleCalendarEventID string             `json:"-" bson:"google_calendar_event_id,omitempty"`
	CreatedByUserID       primitive.ObjectID `json:"createdByUserId" bson:"created_by_user_id"`
	CreatedAt             time.Time          `json:"createdAt" bson:"created_at"`
	UpdatedAt             time.Time          `json:"updatedAt" bson:"updated_at"`
	LastPaymentIntent     string             `json:"-" bson:"last_payment_intent,omitempty"`

	// QR de présence pour les paiements en mode INVITÉ (sans compte client).
	// Généré au 1er paiement (acompte ou totalité), reste identique tant que le
	// booking est en mode invité. Single-use : `GuestQRUsed` passe à true au
	// premier scan validé. Pour les clients connectés, on utilise `users.qr_token`
	// qui est multi-usage.
	GuestQRToken string `json:"-" bson:"guest_qr_token,omitempty"`
	GuestQRUsed  bool   `json:"-" bson:"guest_qr_used,omitempty"`
}

// PaidAmountCents renvoie le montant déjà encaissé en ligne. Les réservations
// créées avant les paiements partiels n'ont pas de paid_cents : on le déduit du
// statut (acompte = deposit_cents, payé = price_cents).
func (b Booking) PaidAmountCents() int64 {
	if b.PaidCents > 0 {
		if b.PaidCents > b.PriceCents {
			return b.PriceCents
		}
		return b.PaidCents
	}
	switch b.PaymentStatus {
	case "paid":
		return b.PriceCents
	case "deposit_paid":
		return b.DepositCents
	default:
		return 0
	}
}

// RemainingCents : reste à régler (0 minimum).
func (b Booking) RemainingCents() int64 {
	r := b.PriceCents - b.PaidAmountCents()
	if r < 0 {
		return 0
	}
	return r
}

// SlotStatus: open | blocked
// Créneaux : h08 (8h), h10 (10h), h14 (14h), h17 (17h).
// Morning/Afternoon conservés en lecture pour migrer d'anciennes grilles.
type DayAvailability struct {
	Day       int    `json:"day" bson:"day"`
	H08       string `json:"h08" bson:"h08"`
	H10       string `json:"h10" bson:"h10"`
	H14       string `json:"h14" bson:"h14"`
	H17       string `json:"h17" bson:"h17"`
	Morning   string `json:"morning,omitempty" bson:"morning,omitempty"`
	Afternoon string `json:"afternoon,omitempty" bson:"afternoon,omitempty"`
}

type MonthAvailability struct {
	Year      int               `json:"year" bson:"year"`
	Month     int               `json:"month" bson:"month"`
	Published bool              `json:"published" bson:"published"`
	Days      []DayAvailability `json:"days" bson:"days"`
	UpdatedAt time.Time         `json:"updatedAt" bson:"updated_at"`
}

// Cartes cadeaux achetées dans la boutique (une par commande, avec son code
// unique). Le montant est choisi par l'acheteur.
const (
	GiftValueAmount  = "amount"  // ValueAmount en centimes
	GiftValuePercent = "percent" // ValueAmount en pourcentage (1–100)
)

// GiftCardRedemption : une utilisation du code, au paiement en ligne d'une
// réservation. Ref rend l'opération idempotente.
type GiftCardRedemption struct {
	Ref         string    `json:"ref" bson:"ref"`
	AmountCents int64     `json:"amountCents" bson:"amount_cents"`
	BookingID   string    `json:"bookingId,omitempty" bson:"booking_id,omitempty"`
	Source      string    `json:"source" bson:"source"` // online | admin
	At          time.Time `json:"at" bson:"at"`
}

// GiftCard : carte achetée. PaymentStatus pending | paid.
// BalanceCents ne sert qu'aux cartes en euros (solde restant).
type GiftCard struct {
	ID                 primitive.ObjectID   `json:"id" bson:"_id,omitempty"`
	Code               string               `json:"code" bson:"code"`
	ProductID          primitive.ObjectID   `json:"productId" bson:"product_id"`
	ProductName        string               `json:"productName" bson:"product_name"`
	PriceCents         int64                `json:"priceCents" bson:"price_cents"`
	ValueType          string               `json:"valueType" bson:"value_type"`
	ValueAmount        int64                `json:"valueAmount" bson:"value_amount"`
	BalanceCents       int64                `json:"balanceCents" bson:"balance_cents"`
	MaxUses            int                  `json:"maxUses" bson:"max_uses"`
	UsageCount         int                  `json:"usageCount" bson:"usage_count"`
	IsActive           bool                 `json:"isActive" bson:"is_active"`
	PaymentStatus      string               `json:"paymentStatus" bson:"payment_status"`
	BuyerUserID        primitive.ObjectID   `json:"buyerUserId" bson:"buyer_user_id"`
	BuyerFirstName     string               `json:"buyerFirstName" bson:"buyer_first_name"`
	BuyerLastName      string               `json:"buyerLastName" bson:"buyer_last_name"`
	BuyerEmail         string               `json:"buyerEmail" bson:"buyer_email"`
	RecipientFirstName string               `json:"recipientFirstName" bson:"recipient_first_name"`
	RecipientLastName  string               `json:"recipientLastName" bson:"recipient_last_name"`
	RecipientEmail     string               `json:"recipientEmail" bson:"recipient_email"`
	Message            string               `json:"message,omitempty" bson:"message,omitempty"`
	DeliveryDate       string               `json:"deliveryDate" bson:"delivery_date"` // YYYY-MM-DD (Europe/Paris)
	ValidityMonths     int                  `json:"validityMonths" bson:"validity_months"`
	ExpiresOn          string               `json:"expiresOn,omitempty" bson:"expires_on,omitempty"` // dernier jour d'utilisation, vide = sans limite
	SentAt             *time.Time           `json:"sentAt,omitempty" bson:"sent_at,omitempty"`
	LastSendError      string               `json:"lastSendError,omitempty" bson:"last_send_error,omitempty"`
	StripeSessionID    string               `json:"-" bson:"stripe_session_id,omitempty"`
	PaidAt             *time.Time           `json:"paidAt,omitempty" bson:"paid_at,omitempty"`
	Redemptions        []GiftCardRedemption `json:"redemptions,omitempty" bson:"redemptions,omitempty"`
	CreatedAt          time.Time            `json:"createdAt" bson:"created_at"`
	UpdatedAt          time.Time            `json:"updatedAt" bson:"updated_at"`
}

// UsesLeft : utilisations restantes (0 minimum). Une carte en euros est aussi
// épuisée quand son solde tombe à 0.
func (g GiftCard) UsesLeft() int {
	if g.ValueType == GiftValueAmount && g.BalanceCents <= 0 {
		return 0
	}
	if n := g.MaxUses - g.UsageCount; n > 0 {
		return n
	}
	return 0
}

// GiftExpiresOn : dernier jour de validité d'une carte envoyée le deliveryDate.
func GiftExpiresOn(deliveryDate string, months int) string {
	if months <= 0 {
		return ""
	}
	d, err := time.Parse("2006-01-02", deliveryDate)
	if err != nil {
		return ""
	}
	return d.AddDate(0, months, 0).Format("2006-01-02")
}

// Expired : la date de validité est dépassée (heure de Paris).
func (g GiftCard) Expired() bool {
	if g.ExpiresOn == "" {
		return false
	}
	now := time.Now()
	if loc, err := time.LoadLocation("Europe/Paris"); err == nil {
		now = now.In(loc)
	}
	return now.Format("2006-01-02") > g.ExpiresOn
}

// Usable : payée, active, pas épuisée et pas expirée.
func (g GiftCard) Usable() bool {
	return g.PaymentStatus == "paid" && g.IsActive && g.UsesLeft() > 0 && !g.Expired()
}

// DiscountFor : réduction de la carte sur une prestation à priceCents dont il
// reste remainingCents à régler. Une carte en % porte sur le prix total, une
// carte en euros sur son solde ; dans les deux cas, plafonnée au reste à payer.
func (g GiftCard) DiscountFor(priceCents, remainingCents int64) int64 {
	if !g.Usable() || remainingCents <= 0 {
		return 0
	}
	var d int64
	if g.ValueType == GiftValuePercent {
		d = priceCents * g.ValueAmount / 100
	} else {
		d = g.BalanceCents
	}
	if d > remainingCents {
		d = remainingCents
	}
	if d < 0 {
		return 0
	}
	return d
}
