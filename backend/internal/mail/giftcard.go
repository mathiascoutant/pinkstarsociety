package mail

import (
	"bytes"
	"fmt"
	"html/template"
	"strings"
	"time"

	"pinkstarsociety/internal/config"
	"pinkstarsociety/internal/models"
)

var giftMonthsFR = [...]string{"janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"}

func giftDateFR(iso string) string {
	d, err := time.Parse("2006-01-02", iso)
	if err != nil {
		return iso
	}
	return fmt.Sprintf("%d %s %d", d.Day(), giftMonthsFR[d.Month()-1], d.Year())
}

// GiftValueLabel : « 20 € » ou « −15 % ».
func GiftValueLabel(valueType string, valueAmount int64) string {
	if valueType == models.GiftValuePercent {
		return fmt.Sprintf("−%d %%", valueAmount)
	}
	if valueAmount%100 == 0 {
		return fmt.Sprintf("%d €", valueAmount/100)
	}
	return strings.Replace(fmt.Sprintf("%.2f €", float64(valueAmount)/100), ".", ",", 1)
}

// giftRestLostFR : avertissement d'une carte en euros à usage unique (le reste
// non dépensé est perdu), vide sinon.
func giftRestLostFR(g models.GiftCard) string {
	if g.ValueType != models.GiftValueAmount || g.MaxUses > 1 {
		return ""
	}
	return "Le montant restant ne pourra pas être utilisé plus tard."
}

func giftUsesFR(n int) string {
	if n <= 1 {
		return "utilisable 1 fois"
	}
	return fmt.Sprintf("utilisable %d fois", n)
}

type giftCardMailData struct {
	RecipientFirstName string
	BuyerName          string
	BuyerFirstName     string
	Value              string
	ValueNote          string
	Uses               string
	RestLost           string
	Code               string
	Message            string
	CardURL            string
	ExpiresOn          string
	ExpiresShort       string
	Preheader          string
}

// Le mail est construit en « amélioration progressive » : l'état final (carte
// visible) est celui des styles inline, et les animations du <style> (Apple
// Mail, iOS…) ne font que l'amener à l'écran. Un client qui ignore les
// animations affiche donc directement la carte.
var giftCardHTMLTmpl = template.Must(template.New("giftcard").Parse(`
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>Ta carte cadeau PinkStar Society</title>
  <style>
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    @keyframes pss-rise {
      0% { opacity: 0; transform: translateY(46px) rotate(-7deg) scale(0.9); }
      60% { opacity: 1; transform: translateY(-6px) rotate(1.5deg) scale(1.02); }
      100% { opacity: 1; transform: none; }
    }
    @keyframes pss-fade { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
    @keyframes pss-shine { 0% { background-position: 160% 0; } 55%, 100% { background-position: -60% 0; } }
    @keyframes pss-twinkle { 0%, 100% { opacity: 0.25; transform: scale(0.7); } 50% { opacity: 1; transform: scale(1.15); } }
    @keyframes pss-glow {
      0%, 100% { box-shadow: 0 30px 70px -20px rgba(244,63,155,0.45), 0 0 0 1px rgba(255,182,221,0.25); }
      50% { box-shadow: 0 30px 90px -10px rgba(244,63,155,0.75), 0 0 0 1px rgba(255,182,221,0.5); }
    }
    @keyframes pss-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.04); } }
    .pss-f1 { animation: pss-fade 0.8s ease 0.05s both; }
    .pss-f2 { animation: pss-fade 0.8s ease 0.25s both; }
    .pss-card { animation: pss-rise 1.3s cubic-bezier(0.22,1,0.36,1) 0.45s both, pss-glow 4s ease-in-out 2s infinite; }
    .pss-shine {
      background-image: linear-gradient(105deg, rgba(255,255,255,0) 38%, rgba(255,255,255,0.22) 48%, rgba(255,182,221,0.18) 52%, rgba(255,255,255,0) 62%);
      background-size: 260% 100%; background-repeat: no-repeat;
      animation: pss-shine 3.6s ease-in-out 1.6s infinite both;
    }
    .pss-f3 { animation: pss-fade 0.8s ease 1.4s both; }
    .pss-f4 { animation: pss-fade 0.8s ease 1.7s both; }
    .pss-tw { display: inline-block; animation: pss-twinkle 2.6s ease-in-out infinite both; }
    .pss-tw2 { animation-delay: 0.7s; }
    .pss-tw3 { animation-delay: 1.4s; }
    .pss-cta { animation: pss-pulse 2.4s ease-in-out 2.4s infinite; }
    @media (prefers-reduced-motion: reduce) {
      .pss-f1, .pss-f2, .pss-f3, .pss-f4, .pss-card, .pss-shine, .pss-tw, .pss-cta { animation: none !important; }
    }
    @media only screen and (max-width: 480px) {
      .pss-wrap { padding: 20px 10px !important; }
      .pss-pad { padding-left: 22px !important; padding-right: 22px !important; }
      .pss-cardpad { padding: 22px 20px !important; }
      .pss-h1 { font-size: 30px !important; }
      .pss-value { font-size: 58px !important; }
      .pss-bigstar { font-size: 64px !important; }
      .pss-code { font-size: 19px !important; letter-spacing: 0.1em !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#050507;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">{{.Preheader}}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#050507" style="background:#050507;background-image:radial-gradient(80% 50% at 50% 0%,rgba(244,63,155,0.28) 0%,rgba(244,63,155,0) 70%);">
    <tr>
      <td align="center" class="pss-wrap" style="padding:36px 16px 40px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;">

          <!-- En-tête -->
          <tr>
            <td align="center" class="pss-f1 pss-pad" style="padding:0 24px;">
              <p style="margin:0;font-size:11px;letter-spacing:0.32em;text-transform:uppercase;color:rgba(255,255,255,0.5);">
                <span class="pss-tw" style="color:#ff5cb6;">&#10022;</span>&nbsp;&nbsp;PinkStar Society&nbsp;&nbsp;<span class="pss-tw pss-tw2" style="color:#ff5cb6;">&#10022;</span>
              </p>
              <h1 class="pss-h1" style="margin:18px 0 0;font-size:38px;line-height:1.05;font-weight:800;letter-spacing:-0.01em;text-transform:uppercase;color:#ffffff;">
                {{.RecipientFirstName}},<br /><span style="color:#ff5cb6;">tu as reçu<br />un cadeau</span>
              </h1>
              <p style="margin:16px 0 0;font-size:16px;line-height:1.5;color:rgba(255,255,255,0.72);">
                <strong style="color:#ffffff;">{{.BuyerName}}</strong> t&apos;offre une carte cadeau.
              </p>
            </td>
          </tr>

          <!-- La carte -->
          <tr>
            <td class="pss-pad" style="padding:34px 24px 8px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="pss-card" style="border-radius:24px;border-collapse:separate;background:#1a0611;background-image:radial-gradient(120% 90% at 100% 0%,rgba(244,63,155,0.75) 0%,rgba(244,63,155,0) 55%),radial-gradient(90% 80% at 0% 100%,rgba(214,30,124,0.6) 0%,rgba(214,30,124,0) 62%),linear-gradient(135deg,#2a0819 0%,#0c0c10 100%);box-shadow:0 30px 70px -20px rgba(244,63,155,0.45),0 0 0 1px rgba(255,182,221,0.3);">
                <tr>
                  <td class="pss-shine" style="border-radius:24px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                      <tr>
                        <td class="pss-cardpad" style="padding:26px 28px;">
                          <p style="margin:0;white-space:nowrap;font-size:13px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#ffffff;">
                            <span style="color:#ff5cb6;font-size:17px;">&#9733;</span>&nbsp;PinkStar<span style="color:#ff5cb6;">.</span>Society
                          </p>
                          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:22px;">
                            <tr>
                              <td valign="middle">
                                <p style="margin:0;font-size:10px;letter-spacing:0.3em;text-transform:uppercase;color:rgba(255,255,255,0.65);white-space:nowrap;">Carte cadeau</p>
                                <p class="pss-value" style="margin:6px 0 0;font-size:68px;line-height:1;font-weight:900;letter-spacing:-0.03em;color:#ffffff;white-space:nowrap;text-shadow:0 6px 30px rgba(244,63,155,0.6);">{{.Value}}</p>
                                {{if .ValueNote}}<p style="margin:6px 0 0;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:rgba(255,255,255,0.7);">{{.ValueNote}}</p>{{end}}
                              </td>
                              <td valign="middle" align="right" width="90">
                                <span class="pss-bigstar pss-tw pss-tw3" style="font-size:80px;line-height:1;color:rgba(255,92,182,0.55);text-shadow:0 0 30px rgba(244,63,155,0.8);">&#9733;</span>
                              </td>
                            </tr>
                          </table>
                          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:22px;">
                            <tr>
                              <td valign="bottom">
                                <p style="margin:0;font-size:10px;letter-spacing:0.26em;text-transform:uppercase;color:rgba(255,255,255,0.55);">Pour</p>
                                <p style="margin:4px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:22px;color:#ffffff;">{{.RecipientFirstName}}</p>
                              </td>
                              {{if .ExpiresShort}}
                              <td valign="bottom" align="right">
                                <p style="margin:0;font-size:10px;letter-spacing:0.26em;text-transform:uppercase;color:rgba(255,255,255,0.55);white-space:nowrap;">Valable jusqu&apos;au</p>
                                <p style="margin:4px 0 0;font-size:15px;font-weight:600;letter-spacing:0.06em;color:#ffffff;white-space:nowrap;">{{.ExpiresShort}}</p>
                              </td>
                              {{end}}
                            </tr>
                          </table>
                          <!-- Bande du code, sur une ligne -->
                          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:22px;">
                            <tr>
                              <td align="center" style="padding:14px 10px;border-radius:14px;border:1px dashed rgba(255,182,221,0.55);background:rgba(0,0,0,0.38);">
                                <p style="margin:0;font-size:9px;letter-spacing:0.34em;text-transform:uppercase;color:rgba(255,255,255,0.55);">Ton code</p>
                                <p class="pss-code" style="margin:6px 0 0;white-space:nowrap;font-family:'SF Mono',SFMono-Regular,Menlo,Consolas,'Courier New',monospace;font-size:22px;font-weight:700;letter-spacing:0.14em;color:#ffffff;">{{.Code}}</p>
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          {{if .Message}}
          <!-- Le mot -->
          <tr>
            <td class="pss-f3 pss-pad" style="padding:30px 24px 0;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-radius:18px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);">
                <tr>
                  <td style="padding:22px 24px;">
                    <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:40px;line-height:0.6;color:#ff5cb6;">&ldquo;</p>
                    <p style="margin:8px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:19px;line-height:1.5;font-style:italic;color:#ffffff;">{{.Message}}</p>
                    <p style="margin:12px 0 0;font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:rgba(255,255,255,0.5);">— {{.BuyerFirstName}}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          {{end}}

          <!-- Comment l'utiliser -->
          <tr>
            <td class="pss-f4 pss-pad" style="padding:34px 24px 0;">
              <p style="margin:0 0 14px;font-size:11px;letter-spacing:0.28em;text-transform:uppercase;color:rgba(255,255,255,0.5);">Comment l&apos;utiliser</p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td width="38" valign="top" style="padding:0 0 14px;"><span style="display:inline-block;width:26px;height:26px;line-height:26px;border-radius:13px;background:rgba(244,63,155,0.18);color:#ff5cb6;font-size:12px;font-weight:700;text-align:center;">1</span></td>
                  <td valign="top" style="padding:3px 0 14px;font-size:15px;line-height:1.5;color:rgba(255,255,255,0.78);">Écris-moi en DM Instagram <strong style="color:#ffffff;">@pinkstar_society</strong> pour choisir ta prestation et ton créneau.</td>
                </tr>
                <tr>
                  <td width="38" valign="top" style="padding:0 0 14px;"><span style="display:inline-block;width:26px;height:26px;line-height:26px;border-radius:13px;background:rgba(244,63,155,0.18);color:#ff5cb6;font-size:12px;font-weight:700;text-align:center;">2</span></td>
                  <td valign="top" style="padding:3px 0 14px;font-size:15px;line-height:1.5;color:rgba(255,255,255,0.78);">Je t&apos;envoie ton lien de réservation.</td>
                </tr>
                <tr>
                  <td width="38" valign="top"><span style="display:inline-block;width:26px;height:26px;line-height:26px;border-radius:13px;background:rgba(244,63,155,0.18);color:#ff5cb6;font-size:12px;font-weight:700;text-align:center;">3</span></td>
                  <td valign="top" style="padding:3px 0 0;font-size:15px;line-height:1.5;color:rgba(255,255,255,0.78);">Au moment de payer en ligne, touche <strong style="color:#ffffff;white-space:nowrap;">«&nbsp;J&apos;ai une carte cadeau&nbsp;»</strong> et saisis ton code.</td>
                </tr>
              </table>
              {{if .RestLost}}<p style="margin:26px 0 0;padding:12px 16px;border-radius:12px;border:1px solid rgba(244,63,155,0.35);background:rgba(244,63,155,0.08);text-align:center;font-size:13px;line-height:1.5;color:#ffd4ee;">
                <strong style="color:#ffffff;">Utilisable en une seule fois.</strong> {{.RestLost}}
              </p>{{end}}
              <div style="text-align:center;margin:30px 0 0;">
                <a href="{{.CardURL}}" class="pss-cta" style="display:inline-block;padding:16px 36px;border-radius:999px;font-size:14px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;text-decoration:none;color:#ffffff;background:#f43f9b;background-image:linear-gradient(180deg,#ffb6dd 0%,#f43f9b 55%,#d61e7c 100%);box-shadow:0 0 30px rgba(244,63,155,0.55),0 10px 30px rgba(0,0,0,0.45);">
                  Voir ma carte cadeau
                </a>
              </div>
              <p style="margin:18px 0 0;text-align:center;font-size:12px;line-height:1.5;color:rgba(255,255,255,0.45);">
                Carte {{.Uses}}{{if .ExpiresOn}}, valable jusqu&apos;au {{.ExpiresOn}}{{end}}.<br />Utilisable uniquement lors du paiement en ligne de ta réservation.
              </p>
            </td>
          </tr>

          <tr>
            <td align="center" style="padding:36px 24px 0;">
              <p style="margin:0;font-size:16px;letter-spacing:0.5em;color:#ff5cb6;">
                <span class="pss-tw">&#10022;</span> <span class="pss-tw pss-tw2">&#9733;</span> <span class="pss-tw pss-tw3">&#10022;</span>
              </p>
              <p style="margin:14px 0 0;font-size:11px;line-height:1.5;color:rgba(255,255,255,0.32);">
                PinkStar Society — message automatique, merci de ne pas répondre directement à cet e-mail.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`))

func buyerDisplayName(g models.GiftCard) string {
	n := strings.TrimSpace(strings.TrimSpace(g.BuyerFirstName) + " " + strings.TrimSpace(g.BuyerLastName))
	if n == "" {
		return "Quelqu'un"
	}
	return n
}

// SendGiftCard envoie la carte cadeau (avec son code) à la personne qui la reçoit.
func SendGiftCard(cfg *config.Config, g models.GiftCard) error {
	if cfg.SMTPHost == "" || cfg.EmailFrom == "" || g.RecipientEmail == "" {
		return nil
	}
	cardURL := strings.TrimRight(cfg.FrontendURL, "/") + "/carte-cadeau/" + g.Code
	data := giftCardMailData{
		RecipientFirstName: strings.TrimSpace(g.RecipientFirstName),
		BuyerName:          buyerDisplayName(g),
		Value:              GiftValueLabel(g.ValueType, g.ValueAmount),
		Uses:               giftUsesFR(g.MaxUses),
		RestLost:           giftRestLostFR(g),
		Code:               g.Code,
		Message:            g.Message,
		CardURL:            cardURL,
		ExpiresOn:          expiresFR(g.ExpiresOn),
		ExpiresShort:       giftShortDateFR(g.ExpiresOn),
	}
	data.BuyerFirstName = strings.TrimSpace(g.BuyerFirstName)
	if data.BuyerFirstName == "" {
		data.BuyerFirstName = data.BuyerName
	}
	data.Preheader = fmt.Sprintf("%s rien que pour toi, ouvre vite ✨", data.Value)
	if g.ValueType == models.GiftValuePercent {
		data.ValueNote = "sur ta prestation"
	}
	var htmlBuf bytes.Buffer
	if err := giftCardHTMLTmpl.Execute(&htmlBuf, data); err != nil {
		return err
	}
	var plain strings.Builder
	fmt.Fprintf(&plain, "Bonjour %s,\n\n%s t'offre une carte cadeau PinkStar Society de %s (%s).\n\n",
		data.RecipientFirstName, data.BuyerName, data.Value, data.Uses)
	if g.Message != "" {
		fmt.Fprintf(&plain, "Son message : « %s »\n\n", g.Message)
	}
	fmt.Fprintf(&plain, "Ton code : %s\n", g.Code)
	if data.ExpiresOn != "" {
		fmt.Fprintf(&plain, "Valable jusqu'au %s.\n", data.ExpiresOn)
	}
	if data.RestLost != "" {
		fmt.Fprintf(&plain, "Utilisable en une seule fois. %s\n", data.RestLost)
	}
	plain.WriteString("\n")
	plain.WriteString("Comment l'utiliser :\n" +
		"1. Écris-moi en DM Instagram @pinkstar_society pour choisir ta prestation et ton créneau.\n" +
		"2. Je t'envoie ton lien de réservation.\n" +
		"3. Au moment de payer en ligne, touche « J'ai une carte cadeau » et saisis ton code.\n\n" +
		"La carte s'utilise uniquement lors du paiement en ligne de ta réservation.\n\n")
	fmt.Fprintf(&plain, "Voir ta carte : %s\n\n— PinkStar Society\n", cardURL)

	subject := fmt.Sprintf("🎁 %s t'offre une carte cadeau PinkStar Society", data.BuyerName)
	msg, err := buildMultipartMessage(cfg.EmailFrom, g.RecipientEmail, subject, plain.String(), htmlBuf.String())
	if err != nil {
		return err
	}
	return SendMessage(cfg, cfg.EmailFrom, g.RecipientEmail, msg)
}

type giftPurchaseMailData struct {
	BuyerFirstName string
	ProductName    string
	Price          string
	RecipientName  string
	RecipientEmail string
	DeliveryDate   string
	ExpiresOn      string
	RestLost       string
	SentToday      bool
}

var giftPurchaseHTMLTmpl = template.Must(template.New("giftpurchase").Parse(`
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Carte cadeau confirmée</title>
</head>
<body style="margin:0;padding:0;background:#08080c;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:linear-gradient(180deg,#08080c 0%,#12121a 50%,#08080c 100%);padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:560px;border-radius:20px;overflow:hidden;border:1px solid rgba(255,43,177,0.25);background:#0c0c12;box-shadow:0 24px 64px rgba(0,0,0,0.45),0 0 40px rgba(255,43,177,0.08);">
          <tr>
            <td style="padding:28px 32px 20px;background:linear-gradient(135deg,rgba(255,43,177,0.18) 0%,transparent 55%);border-bottom:1px solid rgba(255,255,255,0.06);">
              <p style="margin:0;font-size:11px;letter-spacing:0.28em;text-transform:uppercase;color:rgba(255,255,255,0.45);">PinkStar Society</p>
              <h1 style="margin:12px 0 0;font-size:26px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#fff;line-height:1.2;">
                Carte cadeau<br/><span style="background:linear-gradient(90deg,#fff,#ff8ecf,#ff2bb1);-webkit-background-clip:text;background-clip:text;color:transparent;">confirmée</span>
              </h1>
              <p style="margin:14px 0 0;font-size:15px;line-height:1.55;color:rgba(255,255,255,0.72);">
                Merci {{.BuyerFirstName}} ! Ton paiement est bien enregistré.
                {{if .SentToday}}La carte part aujourd&apos;hui à <strong style="color:#fff;">{{.RecipientName}}</strong>.{{else}}<strong style="color:#fff;">{{.RecipientName}}</strong> la recevra par e-mail le <strong style="color:#fff;">{{.DeliveryDate}}</strong>.{{end}}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-radius:14px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);">
                <tr><td style="padding:14px 18px;font-size:13px;color:rgba(255,255,255,0.5);">Article</td><td style="padding:14px 18px;font-size:14px;color:#fff;text-align:right;">{{.ProductName}}</td></tr>
                <tr><td style="padding:0 18px 14px;font-size:13px;color:rgba(255,255,255,0.5);">Montant payé</td><td style="padding:0 18px 14px;font-size:14px;color:#fff;text-align:right;">{{.Price}}</td></tr>
                <tr><td style="padding:0 18px 14px;font-size:13px;color:rgba(255,255,255,0.5);">Pour</td><td style="padding:0 18px 14px;font-size:14px;color:#fff;text-align:right;">{{.RecipientName}}<br/><span style="font-size:12px;color:rgba(255,255,255,0.5);">{{.RecipientEmail}}</span></td></tr>
                <tr><td style="padding:0 18px 14px;font-size:13px;color:rgba(255,255,255,0.5);">Envoi</td><td style="padding:0 18px 14px;font-size:14px;color:#fff;text-align:right;">{{.DeliveryDate}}</td></tr>
                <tr><td style="padding:0 18px 14px;font-size:13px;color:rgba(255,255,255,0.5);">Validité</td><td style="padding:0 18px 14px;font-size:14px;color:#fff;text-align:right;">{{if .ExpiresOn}}Jusqu&apos;au {{.ExpiresOn}}{{else}}Sans limite{{end}}</td></tr>
                {{if .RestLost}}<tr><td style="padding:0 18px 14px;font-size:13px;color:rgba(255,255,255,0.5);">Utilisation</td><td style="padding:0 18px 14px;font-size:14px;color:#fff;text-align:right;">En une seule fois</td></tr>{{end}}
              </table>
              {{if .RestLost}}<p style="margin:16px 0 0;padding:12px 16px;border-radius:12px;border:1px solid rgba(244,63,155,0.35);background:rgba(244,63,155,0.08);font-size:13px;line-height:1.5;color:#ffd4ee;">
                <strong style="color:#ffffff;">Utilisable en une seule fois.</strong> {{.RestLost}}
              </p>{{end}}
              <p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:rgba(255,255,255,0.45);">
                Le code reste une surprise : il n&apos;apparaît que dans l&apos;e-mail envoyé à {{.RecipientName}}. Une erreur dans l&apos;adresse ? Écris-moi en DM Instagram @pinkstar_society.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px 26px;border-top:1px solid rgba(255,255,255,0.06);">
              <p style="margin:0;font-size:11px;color:rgba(255,255,255,0.35);text-align:center;">
                PinkStar Society — message automatique, merci de ne pas répondre directement à cet e-mail.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`))

// giftShortDateFR : « 07/11/2027 » pour la carte (vide si sans limite).
func giftShortDateFR(iso string) string {
	d, err := time.Parse("2006-01-02", iso)
	if err != nil {
		return ""
	}
	return d.Format("02/01/2006")
}

func expiresFR(iso string) string {
	if iso == "" {
		return ""
	}
	return giftDateFR(iso)
}

// SendGiftCardPurchaseConfirmation : récapitulatif pour la personne qui offre.
func SendGiftCardPurchaseConfirmation(cfg *config.Config, g models.GiftCard) error {
	if cfg.SMTPHost == "" || cfg.EmailFrom == "" || g.BuyerEmail == "" {
		return nil
	}
	today := time.Now()
	if loc, err := time.LoadLocation("Europe/Paris"); err == nil {
		today = today.In(loc)
	}
	data := giftPurchaseMailData{
		BuyerFirstName: strings.TrimSpace(g.BuyerFirstName),
		ProductName:    g.ProductName,
		Price:          strings.Replace(fmt.Sprintf("%.2f €", float64(g.PriceCents)/100), ".", ",", 1),
		RecipientName:  strings.TrimSpace(g.RecipientFirstName + " " + g.RecipientLastName),
		RecipientEmail: g.RecipientEmail,
		DeliveryDate:   giftDateFR(g.DeliveryDate),
		ExpiresOn:      expiresFR(g.ExpiresOn),
		RestLost:       giftRestLostFR(g),
		SentToday:      g.DeliveryDate <= today.Format("2006-01-02"),
	}
	var htmlBuf bytes.Buffer
	if err := giftPurchaseHTMLTmpl.Execute(&htmlBuf, data); err != nil {
		return err
	}
	when := "le " + data.DeliveryDate
	if data.SentToday {
		when = "aujourd'hui"
	}
	plain := fmt.Sprintf("Merci %s !\n\nTon paiement de %s pour « %s » est bien enregistré.\n"+
		"%s (%s) recevra sa carte cadeau par e-mail %s.\n\n",
		data.BuyerFirstName, data.Price, data.ProductName, data.RecipientName, data.RecipientEmail, when)
	if data.RestLost != "" {
		plain += "Utilisable en une seule fois. " + data.RestLost + "\n\n"
	}
	plain += fmt.Sprintf("Le code reste une surprise : il n'apparaît que dans l'e-mail envoyé à %s.\n\n— PinkStar Society\n",
		data.RecipientName)

	msg, err := buildMultipartMessage(cfg.EmailFrom, g.BuyerEmail, "PinkStar Society — Carte cadeau confirmée", plain, htmlBuf.String())
	if err != nil {
		return err
	}
	return SendMessage(cfg, cfg.EmailFrom, g.BuyerEmail, msg)
}
