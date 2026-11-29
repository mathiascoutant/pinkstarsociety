// migrate-inspiration : déplace les photos d'inspiration stockées en Mongo
// (full_data / thumb_data) vers le disque (FILES_ROOT).
//
// À lancer dans le conteneur de prod (mêmes variables d'environnement) :
//
//	migrate-inspiration copy    écrit les fichiers et renseigne full_path/thumb_path (ne supprime rien)
//	migrate-inspiration verify  vérifie, octet par octet, que chaque photo en base a son fichier identique
//	migrate-inspiration purge   retire full_data/thumb_data uniquement des photos dont le fichier est identique
package main

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"strings"
	"time"

	"pinkstarsociety/internal/filestore"
	"pinkstarsociety/internal/models"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

func main() {
	if len(os.Args) != 2 || (os.Args[1] != "copy" && os.Args[1] != "verify" && os.Args[1] != "purge") {
		fmt.Fprintln(os.Stderr, "usage: migrate-inspiration copy|verify|purge")
		os.Exit(2)
	}
	mode := os.Args[1]

	uri := strings.TrimSpace(os.Getenv("MONGODB_URI"))
	dbName := strings.TrimSpace(os.Getenv("MONGODB_DATABASE"))
	if uri == "" || dbName == "" {
		fail("MONGODB_URI / MONGODB_DATABASE manquants")
	}
	store, err := filestore.New(os.Getenv("FILES_ROOT"))
	if err != nil {
		fail("FILES_ROOT: " + err.Error())
	}

	ctx := context.Background()
	client, err := mongo.Connect(ctx, options.Client().ApplyURI(uri))
	if err != nil {
		fail("mongo: " + err.Error())
	}
	defer client.Disconnect(ctx)
	coll := client.Database(dbName).Collection("bookings")

	// Seules les résas qui ont encore au moins une photo en base.
	filter := bson.M{"$or": bson.A{
		bson.M{"inspiration_images.full_data": bson.M{"$exists": true}},
		bson.M{"inspiration_images.thumb_data": bson.M{"$exists": true}},
	}}
	findCtx, cancel := context.WithTimeout(ctx, 30*time.Minute)
	defer cancel()
	cur, err := coll.Find(findCtx, filter, options.Find().SetBatchSize(10))
	if err != nil {
		fail("find: " + err.Error())
	}
	defer cur.Close(findCtx)

	var bookings, images, done, ok, bad, skipped int
	for cur.Next(findCtx) {
		var b models.Booking
		if err := cur.Decode(&b); err != nil {
			fail("decode: " + err.Error())
		}
		bookings++
		bid := b.ID.Hex()
		for _, img := range b.InspirationImages {
			if len(img.FullData) == 0 && len(img.ThumbData) == 0 {
				continue
			}
			images++
			if len(img.FullData) == 0 || len(img.ThumbData) == 0 {
				skipped++
				fmt.Printf("IGNORÉE  booking=%s image=%s : une des deux versions manque en base\n", bid, img.ID)
				continue
			}
			sel := bson.M{"_id": b.ID, "inspiration_images.id": img.ID}
			switch mode {
			case "copy":
				stored, err := store.PersistJPEGBytes(bid, img.ID, img.FullData, img.ThumbData)
				if err != nil {
					bad++
					fmt.Printf("ERREUR   booking=%s image=%s : %v\n", bid, img.ID, err)
					continue
				}
				uctx, ucancel := context.WithTimeout(ctx, 30*time.Second)
				_, err = coll.UpdateOne(uctx, sel, bson.M{"$set": bson.M{
					"inspiration_images.$.full_path":  stored.FullRelPath,
					"inspiration_images.$.thumb_path": stored.ThumbRelPath,
				}})
				ucancel()
				if err != nil {
					bad++
					fmt.Printf("ERREUR   booking=%s image=%s : mongo %v\n", bid, img.ID, err)
					continue
				}
				done++
			case "verify", "purge":
				if !sameOnDisk(store, img) {
					bad++
					fmt.Printf("ÉCART    booking=%s image=%s : fichier absent ou différent (path=%q)\n", bid, img.ID, img.FullPath)
					continue
				}
				ok++
				if mode == "purge" {
					uctx, ucancel := context.WithTimeout(ctx, 30*time.Second)
					_, err := coll.UpdateOne(uctx, sel, bson.M{"$unset": bson.M{
						"inspiration_images.$.full_data":  "",
						"inspiration_images.$.thumb_data": "",
					}})
					ucancel()
					if err != nil {
						bad++
						fmt.Printf("ERREUR   booking=%s image=%s : mongo %v\n", bid, img.ID, err)
						continue
					}
					done++
				}
			}
		}
	}
	if err := cur.Err(); err != nil {
		fail("curseur: " + err.Error())
	}
	fmt.Printf("\n[%s] réservations=%d photos en base=%d | identiques sur disque=%d traitées=%d ignorées=%d erreurs/écarts=%d\n",
		mode, bookings, images, ok, done, skipped, bad)
	if bad > 0 {
		os.Exit(1)
	}
}

// sameOnDisk : les deux fichiers existent et sont identiques aux données Mongo.
func sameOnDisk(store *filestore.Store, img models.InspirationImage) bool {
	if img.FullPath == "" || img.ThumbPath == "" {
		return false
	}
	full, err := store.ReadFile(img.FullPath)
	if err != nil || !bytes.Equal(full, img.FullData) {
		return false
	}
	thumb, err := store.ReadFile(img.ThumbPath)
	if err != nil || !bytes.Equal(thumb, img.ThumbData) {
		return false
	}
	return true
}

func fail(msg string) {
	fmt.Fprintln(os.Stderr, msg)
	os.Exit(1)
}
