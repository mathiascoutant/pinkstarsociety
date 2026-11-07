# Reel Instagram — Carte cadeau

Vidéo 1080 × 1920, 30 i/s, 33 s, H.264 + AAC.

- `reel-carte-cadeau.mp4` : avec la musique originale (pop-house 128 BPM, `music.cjs`) et le sound design (`sfx.cjs`), mixés à −14 LUFS
- `reel-carte-cadeau-sans-son.mp4` : muette, pour mettre un son de la bibliothèque Instagram
- `couverture.jpg` : image de couverture du reel

## Déroulé

| Temps | Scène |
| --- | --- |
| 0 – 2,6 s | Accroche « En panne d'idée cadeau ? », l'étoile traverse l'écran |
| 2,6 – 5,8 s | La carte arrive en 3D, le montant défile, avantages (10 à 500 €, 1 an, e-mail) |
| 5,8 – 17,4 s | Parcours d'achat dans le téléphone : montant, pour qui, jour J, petit mot, paiement, merci |
| 17,4 – 23,3 s | Le 24 décembre à 8 h : notification puis l'e-mail animé avec le code |
| 23,3 – 29 s | Utilisation : DM, lien de réservation (Gel X), « J'ai une carte cadeau », code → −50 € |
| 29 – 33 s | Fin : logo, « Offre une carte cadeau », Boutique · lien en bio |

## Légende proposée

```
En panne d'idée cadeau ? 🎁✨

Offre-lui une carte cadeau PinkStar Society : tu choisis le montant (de 10 à 500 €),
tu me dis pour qui, et je l'envoie par e-mail le jour que tu veux, même le matin de Noël.

Ensuite, il suffit de m'écrire en DM pour réserver sa prestation et de saisir le code au paiement 💅

👉 Boutique : lien en bio

#cartecadeau #ideecadeau #cadeaunoel #nailart #nailartist #ongles #onglesgel #chromenails
```

## Relancer le rendu

Il faut Playwright (Chromium) et ffmpeg :

```bash
npm i playwright@1.49.1 ffmpeg-static@5.2.0 && npx playwright install chromium
node music.cjs music.wav && node sfx.cjs sfx.wav
ffmpeg -i music.wav -i sfx.wav -filter_complex "[1:a]volume=0.5[s];[0:a][s]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.2:LRA=9" -ar 48000 mix.wav
AUDIO=mix.wav node render.cjs reel-carte-cadeau.mp4
```

Aperçu en temps réel dans le navigateur : ouvrir `index.html?play` (espace = pause).
Les textes et le minutage sont dans `reel.js` (légendes : `CAPS`, taps : `TAPS`). La grille de la musique (`T0`, 128 BPM) est calée sur les temps forts de la vidéo : si tu déplaces une scène, garde les drops à 2,39 s, 19,27 s et 29,58 s.
