package handlers

import (
	"context"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"pinkstarsociety/internal/filestore"
	"pinkstarsociety/internal/models"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo/options"
)

func inspirationImagePublicJSON(token string, img models.InspirationImage) gin.H {
	base := "/api/public/bookings/" + token + "/inspiration-images/" + img.ID
	return gin.H{
		"id":           img.ID,
		"originalName": img.OriginalName,
		"contentType":  img.ContentType,
		"createdAt":    img.CreatedAt,
		"thumbUrl":     base + "?variant=thumb",
		"fullUrl":      base + "?variant=full",
	}
}

func inspirationImagesPublicJSON(token string, images []models.InspirationImage) []gin.H {
	out := make([]gin.H, 0, len(images))
	for _, img := range images {
		out = append(out, inspirationImagePublicJSON(token, img))
	}
	return out
}

func findInspiration(b models.Booking, imageID string) (models.InspirationImage, bool) {
	for _, img := range b.InspirationImages {
		if img.ID == imageID {
			return img, true
		}
	}
	return models.InspirationImage{}, false
}

// persistInspirationImagesToDisk : filet de sécurité pour les anciennes photos
// encore stockées en Mongo (avant le passage au disque) — les écrit sur
// FILES_ROOT et vide leurs binaires Mongo. Appelé après paiement.
func (h *Handlers) persistInspirationImagesToDisk(ctx context.Context, b *models.Booking) {
	if h.Files == nil || len(b.InspirationImages) == 0 {
		return
	}
	changed := false
	for i := range b.InspirationImages {
		img := &b.InspirationImages[i]
		if img.FullPath != "" && img.ThumbPath != "" && len(img.FullData) == 0 {
			continue // déjà sur disque
		}
		if len(img.FullData) == 0 || len(img.ThumbData) == 0 {
			continue
		}
		stored, err := h.Files.PersistJPEGBytes(b.ID.Hex(), img.ID, img.FullData, img.ThumbData)
		if err != nil {
			log.Printf("inspiration persist booking=%s image=%s: %v", b.ID.Hex(), img.ID, err)
			continue
		}
		img.FullPath = stored.FullRelPath
		img.ThumbPath = stored.ThumbRelPath
		img.FullData = nil
		img.ThumbData = nil
		changed = true
	}
	if !changed {
		return
	}
	_, err := h.DB.Collection("bookings").UpdateOne(ctx, bson.M{"_id": b.ID}, bson.M{
		"$set": bson.M{
			"inspiration_images": b.InspirationImages,
			"updated_at":         time.Now().UTC(),
		},
	})
	if err != nil {
		log.Println("inspiration persist mongo:", err)
	}
}

// UploadPublicInspirationImages — POST multipart field "files" (1..n)
// Les photos sont écrites directement sur le disque (FILES_ROOT) ; Mongo ne
// garde que leurs métadonnées et chemins. Pas de repli en base : si le disque
// est indisponible, l'upload échoue.
func (h *Handlers) UploadPublicInspirationImages(c *gin.Context) {
	token := strings.TrimSpace(c.Param("token"))
	ctx, cancel := context.WithTimeout(c.Request.Context(), 60*time.Second)
	defer cancel()

	var b models.Booking
	if err := h.DB.Collection("bookings").FindOne(ctx, bson.M{"public_token": token}).Decode(&b); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "réservation introuvable"})
		return
	}
	if !b.InspirationRequired {
		c.JSON(http.StatusBadRequest, gin.H{"error": "images d'inspiration non demandées pour cette réservation"})
		return
	}
	if b.PaymentStatus != "pending" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "les images ne peuvent plus être modifiées après paiement"})
		return
	}
	if h.Files == nil {
		log.Println("inspiration upload: FILES_ROOT indisponible")
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "envoi d'images momentanément indisponible"})
		return
	}

	form, err := c.MultipartForm()
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "formulaire invalide"})
		return
	}
	files := form.File["files"]
	if len(files) == 0 {
		files = form.File["file"]
	}
	if len(files) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "aucune image fournie"})
		return
	}

	existing := len(b.InspirationImages)
	if existing+len(files) > filestore.MaxImages {
		c.JSON(http.StatusBadRequest, gin.H{"error": maxInspirationMsg()})
		return
	}

	added := make([]models.InspirationImage, 0, len(files))
	// En cas d'échec en cours de route, on retire les fichiers déjà écrits.
	rollback := func() {
		for _, a := range added {
			_ = h.Files.RemoveImage(b.ID.Hex(), a.ID)
		}
	}
	for _, fh := range files {
		if fh.Size > filestore.MaxUploadBytes {
			rollback()
			c.JSON(http.StatusBadRequest, gin.H{"error": "fichier trop volumineux (max 12 Mo)"})
			return
		}
		src, err := fh.Open()
		if err != nil {
			rollback()
			c.JSON(http.StatusBadRequest, gin.H{"error": "lecture fichier impossible"})
			return
		}
		raw, err := io.ReadAll(io.LimitReader(src, filestore.MaxUploadBytes+1))
		_ = src.Close()
		if err != nil {
			rollback()
			c.JSON(http.StatusBadRequest, gin.H{"error": "lecture fichier impossible"})
			return
		}
		if len(raw) > filestore.MaxUploadBytes {
			rollback()
			c.JSON(http.StatusBadRequest, gin.H{"error": "fichier trop volumineux (max 12 Mo)"})
			return
		}

		imageID := strings.ReplaceAll(uuid.NewString(), "-", "")
		encoded, err := filestore.EncodeJPEGVariants(imageID, fh.Filename, raw)
		if err != nil {
			rollback()
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		stored, err := h.Files.PersistJPEGBytes(b.ID.Hex(), encoded.ID, encoded.FullJPEG, encoded.ThumbJPEG)
		if err != nil {
			log.Printf("inspiration upload booking=%s: %v", b.ID.Hex(), err)
			rollback()
			c.JSON(http.StatusInternalServerError, gin.H{"error": "enregistrement de l'image impossible"})
			return
		}
		added = append(added, models.InspirationImage{
			ID:           encoded.ID,
			OriginalName: encoded.OriginalName,
			ContentType:  encoded.ContentType,
			FullPath:     stored.FullRelPath,
			ThumbPath:    stored.ThumbRelPath,
			CreatedAt:    time.Now().UTC(),
		})
	}

	newList := append(append([]models.InspirationImage{}, b.InspirationImages...), added...)
	// Blocage atomique de la limite : l'ajout ne passe que si la liste en base a
	// encore au plus MaxImages-len(added) photos (deux envois simultanés ne
	// peuvent pas la dépasser).
	limitIdx := fmt.Sprintf("inspiration_images.%d", filestore.MaxImages-len(added))
	res, err := h.DB.Collection("bookings").UpdateOne(ctx, bson.M{
		"_id":    b.ID,
		limitIdx: bson.M{"$exists": false},
	}, bson.M{
		"$push": bson.M{"inspiration_images": bson.M{"$each": added}},
		"$set":  bson.M{"updated_at": time.Now().UTC()},
	})
	if err != nil {
		rollback()
		c.JSON(http.StatusInternalServerError, gin.H{"error": "enregistrement impossible"})
		return
	}
	if res.MatchedCount == 0 {
		rollback()
		c.JSON(http.StatusBadRequest, gin.H{"error": maxInspirationMsg()})
		return
	}

	c.JSON(http.StatusCreated, gin.H{
		"images": inspirationImagesPublicJSON(token, newList),
		"count":  len(newList),
	})
}

// DeletePublicInspirationImage — DELETE /public/bookings/:token/inspiration-images/:imageId
func (h *Handlers) DeletePublicInspirationImage(c *gin.Context) {
	token := strings.TrimSpace(c.Param("token"))
	imageID := strings.TrimSpace(c.Param("imageId"))
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()

	var b models.Booking
	if err := h.DB.Collection("bookings").FindOne(ctx, bson.M{"public_token": token}).Decode(&b); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "réservation introuvable"})
		return
	}
	if b.PaymentStatus != "pending" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "les images ne peuvent plus être modifiées après paiement"})
		return
	}
	img, ok := findInspiration(b, imageID)
	if !ok {
		c.JSON(http.StatusNotFound, gin.H{"error": "image introuvable"})
		return
	}

	next := make([]models.InspirationImage, 0, len(b.InspirationImages))
	for _, x := range b.InspirationImages {
		if x.ID != imageID {
			next = append(next, x)
		}
	}
	_, err := h.DB.Collection("bookings").UpdateOne(ctx, bson.M{"_id": b.ID}, bson.M{
		"$set": bson.M{
			"inspiration_images": next,
			"updated_at":         time.Now().UTC(),
		},
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "suppression impossible"})
		return
	}
	if h.Files != nil {
		_ = h.Files.RemoveImage(b.ID.Hex(), img.ID)
	}
	c.JSON(http.StatusOK, gin.H{
		"ok":     true,
		"images": inspirationImagesPublicJSON(token, next),
		"count":  len(next),
	})
}

func (h *Handlers) writeInspirationVariant(c *gin.Context, b models.Booking, img models.InspirationImage, variant string) {
	if variant == "thumb" {
		if img.ThumbPath != "" && h.Files != nil {
			if f, err := h.Files.Open(img.ThumbPath); err == nil {
				defer f.Close()
				c.Header("Cache-Control", "private, max-age=3600")
				c.Header("Content-Type", "image/jpeg")
				http.ServeContent(c.Writer, c.Request, img.ThumbPath, img.CreatedAt, f)
				return
			}
		}
		if len(img.ThumbData) > 0 {
			c.Header("Cache-Control", "private, max-age=3600")
			c.Data(http.StatusOK, "image/jpeg", img.ThumbData)
			return
		}
	} else {
		if img.FullPath != "" && h.Files != nil {
			if f, err := h.Files.Open(img.FullPath); err == nil {
				defer f.Close()
				c.Header("Cache-Control", "private, max-age=3600")
				c.Header("Content-Type", "image/jpeg")
				http.ServeContent(c.Writer, c.Request, img.FullPath, img.CreatedAt, f)
				return
			}
		}
		if len(img.FullData) > 0 {
			c.Header("Cache-Control", "private, max-age=3600")
			c.Data(http.StatusOK, "image/jpeg", img.FullData)
			return
		}
	}
	c.Status(http.StatusNotFound)
}

// GetPublicInspirationImage — GET ?variant=thumb|full (défaut full)
func (h *Handlers) GetPublicInspirationImage(c *gin.Context) {
	token := strings.TrimSpace(c.Param("token"))
	imageID := strings.TrimSpace(c.Param("imageId"))
	variant := strings.ToLower(strings.TrimSpace(c.DefaultQuery("variant", "full")))
	if variant != "thumb" && variant != "full" {
		variant = "full"
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	b, img, ok := h.loadInspirationImage(ctx, bson.M{"public_token": token}, imageID)
	if !ok {
		c.Status(http.StatusNotFound)
		return
	}
	h.writeInspirationVariant(c, b, img, variant)
}

// GetAdminInspirationImage — même chose via id booking + auth admin
func (h *Handlers) GetAdminInspirationImage(c *gin.Context) {
	idHex := strings.TrimSpace(c.Param("id"))
	imageID := strings.TrimSpace(c.Param("imageId"))
	oid, err := primitive.ObjectIDFromHex(idHex)
	if err != nil {
		c.Status(http.StatusBadRequest)
		return
	}
	variant := strings.ToLower(strings.TrimSpace(c.DefaultQuery("variant", "full")))
	if variant != "thumb" && variant != "full" {
		variant = "full"
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	b, img, ok := h.loadInspirationImage(ctx, bson.M{"_id": oid}, imageID)
	if !ok {
		c.Status(http.StatusNotFound)
		return
	}
	h.writeInspirationVariant(c, b, img, variant)
}

// bookingListOpts : les listes de réservations n'ont besoin que des métadonnées
// des photos d'inspiration. Sans cette projection, les binaires (full_data /
// thumb_data, souvent plus d'1 Mo par résa) sont rapatriés à chaque liste et la
// requête finit par dépasser son délai.
func bookingListOpts() *options.FindOptions {
	return options.Find().SetProjection(bson.M{
		"inspiration_images.full_data":  0,
		"inspiration_images.thumb_data": 0,
	})
}

// loadInspirationImage lit une seule photo d'une réservation. La projection
// $elemMatch évite de rapatrier toutes les photos pour en afficher une.
func (h *Handlers) loadInspirationImage(ctx context.Context, filter bson.M, imageID string) (models.Booking, models.InspirationImage, bool) {
	var b models.Booking
	opts := options.FindOne().SetProjection(bson.M{
		"public_token":       1,
		"payment_status":     1,
		"inspiration_images": bson.M{"$elemMatch": bson.M{"id": imageID}},
	})
	if err := h.DB.Collection("bookings").FindOne(ctx, filter, opts).Decode(&b); err != nil {
		return b, models.InspirationImage{}, false
	}
	img, ok := findInspiration(b, imageID)
	return b, img, ok
}

func maxInspirationMsg() string {
	return fmt.Sprintf("%d images d'inspiration maximum par réservation", filestore.MaxImages)
}
