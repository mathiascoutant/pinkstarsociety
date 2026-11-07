/* Timeline du reel « Carte cadeau ». Tout est calculé à partir du temps t
   (en secondes) : renderFrame(t) donne exactement la même image à chaque
   appel, ce qui permet un rendu image par image sans saccade.
   ?play dans l'URL : lecture en temps réel avec une barre de défilement. */
(() => {
  const FPS = 30;
  const DUR = 33;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];

  // ---------- Outils ----------
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const lerp = (a, b, p) => a + (b - a) * p;
  const bump = (t, a, b) => Math.sin(seg(t, a, b) * Math.PI);
  const E = {
    lin: (x) => x,
    outExpo: (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)),
    outCubic: (x) => 1 - Math.pow(1 - x, 3),
    outQuint: (x) => 1 - Math.pow(1 - x, 5),
    inCubic: (x) => x * x * x,
    inOutCubic: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
    outBack: (x) => {
      const c1 = 1.70158, c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    },
  };
  function bezier(x1, y1, x2, y2) {
    return (x) => {
      let u = x;
      for (let i = 0; i < 10; i++) {
        const bx = 3 * x1 * u * (1 - u) ** 2 + 3 * x2 * u * u * (1 - u) + u ** 3 - x;
        if (Math.abs(bx) < 1e-6) break;
        const d = 3 * x1 * (1 - u) ** 2 + 6 * (x2 - x1) * u * (1 - u) + 3 * (1 - x2) * u * u;
        u = clamp(u - bx / (d || 1e-6));
      }
      return 3 * y1 * u * (1 - u) ** 2 + 3 * y2 * u * u * (1 - u) + u ** 3;
    };
  }
  const cssEase = bezier(0.25, 0.1, 0.25, 1);
  const cssInOut = bezier(0.42, 0, 0.58, 1);
  const riseEase = bezier(0.22, 1, 0.36, 1);
  const tw = (t, a, b, from, to, e = E.outExpo) => lerp(from, to, e(seg(t, a, b)));

  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  function T(el, { x = 0, y = 0, s = 1, sx = 1, sy = 1, r = 0, rx = 0, ry = 0, o = 1, blur = 0, persp = 0 } = {}) {
    let tf = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)`;
    if (persp) tf += ` perspective(${persp}px)`;
    if (rx) tf += ` rotateX(${rx.toFixed(3)}deg)`;
    if (ry) tf += ` rotateY(${ry.toFixed(3)}deg)`;
    if (r) tf += ` rotate(${r.toFixed(3)}deg)`;
    if (s !== 1 || sx !== 1 || sy !== 1) tf += ` scale(${(s * sx).toFixed(4)},${(s * sy).toFixed(4)})`;
    el.style.transform = tf;
    el.style.opacity = clamp(o).toFixed(3);
    el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "";
    el.style.visibility = o <= 0.002 ? "hidden" : "visible";
  }
  const show = (el, on) => {
    const v = on ? "" : "none";
    if (el.style.display !== v) el.style.display = v;
  };
  const setText = (el, s) => {
    if (el.textContent !== s) el.textContent = s;
  };
  const setHTML = (el, s) => {
    if (el._h !== s) {
      el.innerHTML = s;
      el._h = s;
    }
  };
  const typed = (t, a, b, s) => {
    const chars = [...s];
    return chars.slice(0, Math.round(chars.length * seg(t, a, b))).join("");
  };
  const caretOn = (t) => Math.floor(t * 2.6) % 2 === 0;
  const CARET = '<span class="caret"></span>';
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const eur = (cents) => (cents / 100).toFixed(2).replace(".", ",") + " €";

  const STAR = "50,5 61,38 96,38 67,58 78,92 50,72 22,92 33,58 4,38 39,38";
  const SPARK =
    '<svg viewBox="0 0 24 24"><path d="M12 0l2.5 9.5L24 12l-9.5 2.5L12 24l-2.5-9.5L0 12l9.5-2.5z" fill="currentColor"/></svg>';
  const STAR_SVG = `<svg viewBox="0 0 100 100"><polygon fill="#f43f9b" points="${STAR}"/></svg>`;

  // ---------- Construction ----------
  // Barres d'état du téléphone
  for (const el of $$(".status")) {
    el.innerHTML = `<span>${el.dataset.time || ""}</span><span class="ic"><span class="bars"><i style="height:9px"></i><i style="height:14px"></i><i style="height:19px"></i><i style="height:24px"></i></span><svg width="34" height="26" viewBox="0 0 24 18" fill="#fff"><path d="M12 3.5c3.4 0 6.5 1.3 8.8 3.5l1.6-1.7C19.7 2.6 16 1 12 1S4.3 2.6 1.6 5.3L3.2 7C5.5 4.8 8.6 3.5 12 3.5zm0 5c2 0 3.8.8 5.2 2.1l1.6-1.7C17 7.2 14.6 6 12 6s-5 1.2-6.8 2.9l1.6 1.7C8.2 9.3 10 8.5 12 8.5zm0 5l3.4-3.5c-.9-.9-2.1-1.4-3.4-1.4s-2.5.5-3.4 1.4L12 13.5z"/></svg><span class="batt"><i></i></span></span>`;
  }

  // Carte « héros » (même rendu que GiftCardVisual)
  const hero = document.createElement("div");
  hero.className = "gc";
  hero.id = "hero";
  hero.innerHTML = `<div class="gc-bg"></div><div class="gc-grid"></div>
    <svg class="gc-star" viewBox="0 0 100 100"><defs><linearGradient id="gcs" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ffd4ee"/><stop offset=".55" stop-color="#f43f9b"/><stop offset="1" stop-color="#5a0028"/></linearGradient></defs><polygon fill="url(#gcs)" points="${STAR}"/></svg>
    <div class="gc-shine" id="hShine"></div>
    <div class="gc-in">
      <div class="gc-top"><div class="gc-brand"><svg viewBox="0 0 100 100"><polygon fill="#ff5cb6" stroke="#0c0010" stroke-width="4" stroke-linejoin="round" points="${STAR}"/></svg><span>PinkStar<b>.</b>Society</span></div><span class="gc-pill">Carte cadeau</span></div>
      <div><div class="gc-valwrap"><p class="gc-val" id="hv1"></p><p class="gc-val" id="hv2"></p></div><p class="gc-exp" id="hexp">Valable jusqu'au <span id="hexpd"></span></p></div>
      <div class="gc-bot"><div style="min-width:0"><p class="gc-lab">Pour</p><p class="gc-name" id="hname">Toi</p></div><div class="r"><p class="gc-lab">Code</p><p class="gc-code">PSS-••••-••••</p></div></div>
    </div>`;
  $("#heroShadow").after(hero);
  const HERO_W = 900;
  const HERO_H = HERO_W / 1.586;

  // Légendes
  const CAPS = [
    { a: 2.75, b: 5.8, k: "Carte cadeau", t: "Offre-lui des|[ongles de star]" },
    { a: 6.45, b: 8.7, k: "Étape <b>01</b> / 04", t: "Choisis|[le montant]" },
    { a: 8.7, b: 11.35, k: "Étape <b>02</b> / 04", t: "Dis-moi|[pour qui]" },
    { a: 11.35, b: 13.45, k: "Étape <b>03</b> / 04", t: "Choisis|[le jour J]" },
    { a: 13.45, b: 15.2, k: "Étape <b>04</b> / 04", t: "Ajoute|[un petit mot]" },
    { a: 15.2, b: 17.4, k: "Paiement sécurisé", t: "Et c'est|[offert] *" },
    { a: 17.4, b: 23.25, k: "Le 24 décembre · 8 h", t: "Léa reçoit|[sa carte]" },
    { a: 23.25, b: 24.5, k: "Comment l'utiliser · <b>1</b>/3", t: "Écris-moi|[en DM]" },
    { a: 24.5, b: 25.9, k: "Comment l'utiliser · <b>2</b>/3", t: "Je t'envoie|[ton lien]" },
    { a: 25.9, b: 29.0, k: "Comment l'utiliser · <b>3</b>/3", t: "Saisis|[ton code]" },
  ];
  const capsRoot = $("#caps");
  for (const c of CAPS) {
    const el = document.createElement("div");
    el.className = "cap";
    const lines = c.t.split("|").map((line) => {
      const words = [];
      const re = /\[([^\]]+)\]|(\S+)/g;
      let m;
      while ((m = re.exec(line))) {
        const pink = !!m[1];
        for (const w of (m[1] || m[2]).split(" ")) words.push({ w, pink });
      }
      return words
        .map(({ w, pink }) =>
          w === "*"
            ? `<span class="w">${STAR_SVG}</span>`
            : `<span class="w${pink ? " p" : ""}">${w}</span>`,
        )
        .join(" ");
    });
    el.innerHTML = `<div class="k"><i></i><span>${c.k}</span><i></i></div><div class="t">${lines.join("<br/>")}</div>`;
    capsRoot.appendChild(el);
    c.el = el;
    c.kEl = el.querySelector(".k");
    c.words = [...el.querySelectorAll(".w")];
  }

  // Taps du doigt : [temps, cible]
  const TAPS = [
    [7.45, "#c50"],
    [9.05, "#fFirst"],
    [9.8, "#fLast"],
    [10.42, "#fEmail"],
    [11.88, "#dCustom"],
    [13.98, "#iNoel"],
    [15.45, "#ctaOffer"],
    [18.95, "#notif"],
    [25.2, "#lcard"],
    [26.22, "#gbtn"],
    [27.45, "#gok"],
  ];

  // Gerbes d'étoiles
  const fx = $("#fx");
  const BURSTS = [
    { t: 7.5, sel: "#hero", k: 0.8 },
    { t: 16.85, sel: "#hero", k: 0.85 },
    { t: 20.45, sel: "#eCard", k: 0.9 },
    { t: 27.62, sel: "#gapp", k: 0.6 },
    { t: 30.25, sel: "#hero", k: 1.1 },
  ];
  const COLORS = ["#ff5cb6", "#ffb6dd", "#f43f9b", "#ffffff", "#ff5cb6", "#ffd4ee"];
  BURSTS.forEach((b, bi) => {
    const r = rng(100 + bi);
    b.parts = [];
    const n = 18;
    for (let i = 0; i < n; i++) {
      const el = document.createElement("div");
      el.className = "spk";
      el.innerHTML = SPARK;
      el.style.color = COLORS[i % COLORS.length];
      const size = 18 + r() * 34;
      el.style.width = el.style.height = size + "px";
      el.style.marginLeft = el.style.marginTop = -size / 2 + "px";
      fx.appendChild(el);
      b.parts.push({ el, a: (i / n) * Math.PI * 2 + r() * 0.35, d: 220 + r() * 300, spin: (r() - 0.5) * 90, delay: r() * 0.08 });
    }
  });

  // Étoiles scintillantes fixes par scène
  const TWINK = [
    { a: 0.2, b: 2.2, pts: [[120, 560, 46], [930, 640, 34], [180, 1260, 30], [890, 1300, 52], [520, 470, 26], [990, 1080, 24]] },
    { a: 2.9, b: 5.7, pts: [[110, 700, 40], [960, 650, 30], [70, 1290, 28], [1000, 1340, 46], [540, 640, 22], [980, 980, 20]] },
    { a: 29.6, b: 34, pts: [[120, 300, 40], [950, 330, 32], [80, 1000, 30], [1000, 980, 46], [140, 1500, 26], [960, 1560, 34], [540, 1700, 22]] },
  ];
  TWINK.forEach((g, gi) => {
    const r = rng(300 + gi);
    g.els = g.pts.map(([x, y, s]) => {
      const el = document.createElement("div");
      el.className = "tw";
      el.innerHTML = SPARK;
      Object.assign(el.style, { left: x - s / 2 + "px", top: y - s / 2 + "px", width: s + "px", height: s + "px" });
      $("#world").appendChild(el);
      return { el, ph: r() * Math.PI * 2, sp: 0.9 + r() * 0.8 };
    });
  });

  // Grain
  {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    const img = g.createImageData(256, 256);
    const r = rng(7);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = (r() * 255) | 0;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    $("#grain").style.backgroundImage = `url(${c.toDataURL()})`;
  }

  // ---------- Mesures (après chargement des polices) ----------
  let MAIL_SCROLL = 900;
  function measure() {
    const mb = $("#mbody").getBoundingClientRect();
    const cta = $("#eCta").getBoundingClientRect();
    MAIL_SCROLL = Math.max(0, cta.bottom - mb.top + 300 - 1090);
  }

  // ---------- Éléments ----------
  const el = {};
  for (const id of [
    "s1", "hStar", "hl1", "hl2", "hl3", "hsub", "s2sub", "pk1", "pk2", "pk3", "phoneFrame", "scr", "scrTop", "island",
    "vOffer", "vMerci", "oval", "fcol", "st1", "st2", "st3", "st4", "ctaBlk", "c50", "fFirst", "fLast", "fEmail",
    "dToday", "dCustom", "dateF", "dateV", "info", "infoTxt", "iNoel", "tarea", "msgV", "msgPh", "msgCnt",
    "ctaOffer", "ctaTxt", "ctaArr", "pay", "paySheet", "spin", "icLock", "icOk", "payT", "lock", "notif", "mail",
    "mbody", "ef1", "ef2", "ef3", "ef4", "eCard", "eShine", "eCta", "tw1", "tw2", "tw3", "chat", "b1", "bDots",
    "b2", "lcard", "resa", "gbtn", "gform", "gcode", "gph", "gok", "gapp", "rGift", "rTot", "rCtaTxt", "rCta",
    "outro", "oLogo", "oA", "oB", "oCta", "oHandle", "finger", "ripple", "flash", "grain", "world", "halo1",
    "halo2", "halo3", "bgGrid", "hv1", "hv2", "hexp", "hexpd", "hname", "hShine", "heroShadow",
  ]) el[id] = document.getElementById(id);

  // ---------- Carte héros ----------
  const VALUES = [
    [-1, ""], [3.33, "20 €"], [3.8, "50 €"], [4.27, "80 €"], [4.73, "100 €"], [5.85, ""], [7.5, "50 €"], [17.8, ""], [29.45, "50 €"],
  ];
  function heroValue(t) {
    let i = 0;
    while (i + 1 < VALUES.length && VALUES[i + 1][0] <= t) i++;
    const [t0, cur] = VALUES[i];
    const prev = i > 0 ? VALUES[i - 1][1] : "";
    const p = E.outExpo(seg(t, t0, t0 + 0.32));
    setText(el.hv1, cur);
    setText(el.hv2, prev);
    T(el.hv1, { y: (1 - p) * 70, o: cur ? p : 0, s: t0 === 7.5 ? 1 + 0.18 * bump(t, 7.5, 7.9) : 1 });
    T(el.hv2, { y: -p * 70, o: prev && p < 1 ? 1 - seg(p, 0, 0.45) : 0 });
  }
  const SLOT = { cx: 540, cy: 494 + 300 + (640 / 1.586) / 2, s: 640 / HERO_W };

  function phoneDY(t) {
    if (t < 6.5) return lerp(1500, 0, E.outExpo(seg(t, 5.7, 6.5)));
    return lerp(0, 1750, E.inCubic(seg(t, 29.0, 29.55)));
  }

  function heroS2(t) {
    const p = seg(t, 2.55, 3.55);
    const k = seg(t, 3.1, 3.9);
    return {
      cx: 540,
      cy: lerp(1000 + 1150, 1000, E.outExpo(p)) + 12 * Math.sin(t * 1.7) * k,
      rx: lerp(65, 0, E.outCubic(p)) + 5 * Math.sin((t - 3) * 1.2 + 0.8) * k,
      ry: 9 * Math.sin((t - 3) * 1.5) * k,
      r: lerp(-28, 0, E.outBack(p)),
      s: lerp(0.55, 1, E.outExpo(p)),
    };
  }
  function heroPhone(t) {
    return {
      cx: SLOT.cx,
      cy: SLOT.cy + phoneDY(t) + 8 * Math.sin(t * 1.05),
      rx: 3 * Math.sin(t * 1.05 + 1),
      ry: 5 * Math.sin(t * 1.3),
      r: 0,
      s: SLOT.s,
    };
  }
  function heroOutro(t) {
    const p = seg(t, 29.45, 30.45);
    const k = seg(t, 30.1, 30.9);
    return {
      cx: 540,
      cy: lerp(1110 + 1150, 1110, E.outExpo(p)) + 12 * Math.sin(t * 1.7) * k,
      rx: lerp(65, 0, E.outCubic(p)) + 5 * Math.sin((t - 30) * 1.2 + 0.8) * k,
      ry: 9 * Math.sin((t - 30) * 1.5) * k,
      r: lerp(28, 0, E.outBack(p)),
      s: lerp(0.5, 0.955, E.outExpo(p)),
    };
  }
  function renderHero(t) {
    let st = null;
    let shadow = 0;
    if (t >= 2.55 && t < 5.75) {
      st = heroS2(t);
      shadow = seg(t, 3.0, 3.6);
    } else if (t >= 5.75 && t < 6.5) {
      const a = heroS2(t), b = heroPhone(t), q = E.inOutCubic(seg(t, 5.75, 6.5));
      st = {};
      for (const k in a) st[k] = lerp(a[k], b[k], q);
      shadow = 1 - seg(t, 5.75, 6.1);
    } else if (t >= 6.5 && t < 17.8) {
      st = heroPhone(t);
    } else if (t >= 29.45) {
      st = heroOutro(t);
      shadow = seg(t, 30.0, 30.6);
    }
    if (!st) {
      T(hero, { o: 0 });
      T(el.heroShadow, { o: 0 });
      return;
    }
    T(hero, { x: st.cx - HERO_W / 2, y: st.cy - HERO_H / 2, rx: st.rx, ry: st.ry, r: st.r, s: st.s, persp: 2400 });
    T(el.heroShadow, { x: st.cx - 320, y: st.cy + HERO_H * st.s * 0.5 + 40, o: shadow * 0.9, s: st.s });
    heroValue(t);

    // Prénom / validité
    const first = typed(t, 9.15, 9.45, "Léa");
    setText(el.hname, t >= 9.15 && t < 17.8 && first ? first : "Toi");
    const inPhone = t >= 6.2 && t < 17.8;
    setText(el.hexpd, t < 12.6 ? "07/11/2027" : "24/12/2027");
    T(el.hexp, { o: inPhone ? seg(t, 6.2, 6.5) : 0, s: 1 + 0.08 * bump(t, 12.6, 13.0) });
    el.hexp.style.color = t > 12.6 && t < 13.2 ? "#ffd4ee" : "";

    // Reflet holographique
    const SHINES = [3.3, 4.85, 7.55, 12.65, 16.8, 30.2, 31.9];
    let sx = -110;
    for (const s0 of SHINES) if (t >= s0 && t < s0 + 1.1) sx = lerp(-100, 100, E.outCubic(seg(t, s0, s0 + 1.1)));
    el.hShine.style.transform = `translateX(${sx}%)`;
  }

  // ---------- Scènes ----------
  function renderBG(t) {
    T(el.halo1, { x: 540 - 450 + 220 * Math.sin(t * 0.35), y: 180 + 140 * Math.cos(t * 0.3) });
    T(el.halo2, { x: 620 - 380 + 200 * Math.cos(t * 0.27), y: 1200 + 160 * Math.sin(t * 0.33) });
    const ph = seg(t, 5.8, 6.6) - seg(t, 28.9, 29.5);
    T(el.halo3, { x: -60, y: 760 + 60 * Math.sin(t * 0.4), o: 0.6 + 0.4 * ph });
    T(el.bgGrid, { y: (t * 18) % 112, o: 0.9 - 0.4 * ph });
    const f = Math.floor(t * FPS);
    const r = rng(f + 11);
    el.grain.style.transform = `translate(${(r() * 200) | 0}px,${(r() * 200) | 0}px)`;
  }

  function slam(node, t, t0, from = 2.4) {
    const p = seg(t, t0, t0 + 0.34);
    return { s: lerp(from, 1, E.outExpo(p)), o: clamp(p * 3.5), blur: 26 * (1 - E.outExpo(p)) };
  }

  function renderHook(t) {
    if (t > 2.5) return T(el.s1, { o: 0 });
    T(el.s1, { o: 1 });
    const p = seg(t, -0.3, 0.5);
    const zoom = seg(t, 1.88, 2.42);
    T(el.hStar, {
      s: E.outBack(p) * 0.92 * lerp(1, 18, E.inCubic(zoom)),
      r: lerp(-60, 0, E.outExpo(p)) + t * 9 + 70 * E.inCubic(zoom),
      o: lerp(0.3, 1, seg(t, 1.88, 2.1)),
    });
    const out = seg(t, 1.85, 2.2);
    const lines = [[el.hl1, -0.04], [el.hl2, 0.435], [el.hl3, 0.905]];
    for (const [n, t0] of lines) {
      const sl = slam(n, t, t0);
      T(n, { s: sl.s * lerp(1, 0.85, E.inCubic(out)), o: sl.o * (1 - out), blur: sl.blur + 16 * out, y: -40 * out });
    }
    const sp = E.outExpo(seg(t, 1.25, 1.75));
    T(el.hsub, { y: lerp(40, 0, sp) - 40 * out, o: sp * (1 - out) });
    // Secousse à chaque mot
    let sh = 0;
    for (const ti of [0.046, 0.515, 0.984]) sh += 16 * (1 - seg(t, ti, ti + 0.2)) * (t >= ti ? 1 : 0);
    T(el.world, { x: sh * Math.sin(t * 90), y: sh * Math.cos(t * 77) });
  }

  function renderFlash(t) {
    const o = seg(t, 2.24, 2.39) - E.outCubic(seg(t, 2.48, 2.92));
    T(el.flash, { o: clamp(o) });
  }

  function renderS2(t) {
    const out = seg(t, 5.5, 5.8);
    const sp = E.outExpo(seg(t, 3.8, 4.4));
    T(el.s2sub, { y: lerp(30, 0, sp) + 40 * out, o: sp * (1 - out) });
    [el.pk1, el.pk2, el.pk3].forEach((n, i) => {
      const p = seg(t, 4.0 + i * 0.1, 4.55 + i * 0.1);
      T(n, { y: lerp(80, 0, E.outExpo(p)) + 60 * out, o: clamp(p * 2) * (1 - out), s: lerp(0.9, 1, E.outBack(p)) });
    });
  }

  function placePhone(t) {
    const vis = t >= 5.7 && t < 29.6;
    const dy = phoneDY(t);
    for (const n of [el.phoneFrame, el.scr, el.scrTop, el.island]) T(n, { y: dy, o: vis ? 1 : 0 });
  }

  // Défilement du formulaire d'une étape à l'autre
  const SCROLL = [
    { a: 8.6, b: 9.0, el: "st2" },
    { a: 11.25, b: 11.65, el: "st3" },
    { a: 13.35, b: 13.75, el: "st4" },
    { a: 15.0, b: 15.35, el: "ctaBlk", off: -380 },
  ];
  function renderOffer(t) {
    // Défilement
    let y = 0;
    let weights = [1, 0, 0, 0, 0];
    SCROLL.forEach((s, i) => {
      const target = el[s.el].offsetTop + (s.off || 0);
      const p = E.inOutCubic(seg(t, s.a, s.b));
      if (t >= s.a) {
        y = lerp(y, target, p);
        weights = weights.map((w, j) => (j === i + 1 ? p : w * (1 - p)));
      }
    });
    el.fcol.style.transform = `translateY(${-y.toFixed(1)}px)`;
    [el.st1, el.st2, el.st3, el.st4, el.ctaBlk].forEach((n, i) => (n.style.opacity = (0.28 + 0.72 * weights[i]).toFixed(3)));

    // 01 — montant
    el.c50.classList.toggle("on", t >= 7.5);
    T(el.c50, { s: 1 - 0.07 * bump(t, 7.4, 7.62) });
    setText(el.oval, t >= 7.5 ? " 50 €" : "");

    // 02 — pour qui
    const fields = [
      [el.fFirst, 9.05, 9.8, 9.15, 9.45, "Léa"],
      [el.fLast, 9.8, 10.42, 9.9, 10.25, "Martin"],
      [el.fEmail, 10.42, 11.4, 10.52, 11.15, "lea.martin@exemple.fr"],
    ];
    for (const [f, on0, on1, ty0, ty1, val] of fields) {
      const on = t >= on0 && t < on1;
      const v = typed(t, ty0, ty1, val);
      f.classList.toggle("on", on);
      f.classList.toggle("up", on || !!v);
      const typing = t >= ty0 && t < ty1 + 0.2;
      setHTML(f.querySelector(".vl"), esc(v) + (on && (typing || caretOn(t)) ? CARET : ""));
    }

    // 03 — date d'envoi
    const custom = t >= 11.92;
    el.dToday.classList.toggle("on", !custom);
    el.dCustom.classList.toggle("on", custom);
    T(el.dCustom, { s: 1 - 0.07 * bump(t, 11.84, 12.02) });
    const dh = E.outCubic(seg(t, 11.95, 12.3));
    el.dateF.style.height = (114 * dh).toFixed(1) + "px";
    el.dateF.style.opacity = dh.toFixed(3);
    setText(el.dateV, typed(t, 12.25, 12.55, "24/12/2026"));
    const who = typed(t, 9.15, 9.45, "Léa") || "La personne";
    const later = t >= 12.55;
    setHTML(
      el.infoTxt,
      (later
        ? `${who} reçoit l'e-mail avec sa carte cadeau le <b>24 décembre 2026</b> vers <b>8 h</b>.`
        : `${who} reçoit l'e-mail avec sa carte cadeau <b>juste après ton paiement</b>.`) +
        "<small>Toi, tu reçois ta confirmation d'achat tout de suite.</small>",
    );
    const glow = bump(t, 12.55, 13.2);
    el.info.style.borderColor = `rgba(244,63,155,${(0.2 + 0.5 * glow).toFixed(3)})`;
    el.info.style.boxShadow = glow > 0.01 ? `0 0 ${(50 * glow).toFixed(0)}px -10px rgba(244,63,155,.8)` : "";

    // 04 — petit mot
    el.iNoel.classList.toggle("on", t >= 13.98 && t < 14.6);
    T(el.iNoel, { s: 1 - 0.08 * bump(t, 13.9, 14.08) });
    const msg = t >= 14.0 ? "Joyeux Noël !" + typed(t, 14.25, 14.95, " Fais-toi plaisir ✨") : "";
    const msgOn = t >= 14.0 && t < 15.2;
    el.tarea.classList.toggle("on", msgOn);
    setHTML(el.msgV, esc(msg) + (msgOn && (t < 15.1 || caretOn(t)) ? CARET : ""));
    show(el.msgPh, !msg);
    setText(el.msgCnt, `${msg.length}/300`);

    // Bouton « Offrir »
    T(el.ctaOffer, { s: 1 - 0.05 * bump(t, 15.38, 15.6) });
    setText(el.ctaTxt, t >= 15.5 ? "Redirection…" : "Offrir pour 50,00 €");
    show(el.ctaArr, t < 15.5);

    // Offrir → Merci
    const m = seg(t, 16.45, 16.7);
    T(el.vOffer, { o: 1 - m });
    T(el.vMerci, { o: m });
  }

  function renderPay(t) {
    if (t < 15.7 || t > 16.95) return T(el.pay, { o: 0 });
    T(el.pay, { o: seg(t, 15.7, 15.9) * (1 - seg(t, 16.65, 16.95)) });
    el.pay.style.background = `rgba(5,5,7,${(0.6 * seg(t, 15.7, 15.9) * (1 - seg(t, 16.55, 16.85))).toFixed(3)})`;
    T(el.paySheet, { y: lerp(900, 0, E.outExpo(seg(t, 15.7, 16.1))) + lerp(0, 900, E.inCubic(seg(t, 16.55, 16.92))) });
    const done = t >= 16.25;
    T(el.spin, { r: t * 520, o: 1 - seg(t, 16.15, 16.25) });
    T(el.icLock, { o: done ? 0 : 1 });
    T(el.icOk, { o: done ? 1 : 0, s: E.outBack(seg(t, 16.25, 16.5)) });
    setText(el.payT, done ? "Paiement validé" : "Paiement sécurisé");
  }

  function renderLock(t) {
    if (t < 17.3 || t > 19.7) return T(el.lock, { o: 0 });
    const p = seg(t, 17.3, 17.62);
    T(el.lock, { o: p, s: lerp(1.08, 1, E.outCubic(p)) });
    const n = seg(t, 17.95, 18.5);
    T(el.notif, { y: lerp(-340, 0, E.outBack(n)), o: seg(t, 17.95, 18.15), s: 1 - 0.035 * bump(t, 18.88, 19.1) });
  }

  function mailFade(node, t, t0) {
    const p = cssEase(seg(t, t0, t0 + 0.8));
    T(node, { y: 28 * (1 - p), o: p });
  }
  function renderMail(t) {
    if (t < 19.1 || t > 25.9) return T(el.mail, { o: 0 });
    const away = E.outExpo(seg(t, 23.25, 23.7));
    T(el.mail, { y: lerp(1612, 0, E.outExpo(seg(t, 19.1, 19.65))), x: -260 * away, o: 1 - 0.6 * away });
    const T0 = 19.45;
    mailFade(el.ef1, t, T0 + 0.05);
    mailFade(el.ef2, t, T0 + 0.25);
    mailFade(el.ef3, t, T0 + 1.4);
    mailFade(el.ef4, t, T0 + 1.7);

    // pss-rise : chaque intervalle de keyframes a sa propre courbe (comme en CSS)
    const rp = seg(t, T0 + 0.45, T0 + 1.75);
    let c;
    if (rp < 0.6) {
      const k = riseEase(rp / 0.6);
      c = { o: k, y: lerp(92, -12, k), r: lerp(-7, 1.5, k), s: lerp(0.9, 1.02, k) };
    } else {
      const k = riseEase((rp - 0.6) / 0.4);
      c = { o: 1, y: lerp(-12, 0, k), r: lerp(1.5, 0, k), s: lerp(1.02, 1, k) };
    }
    T(el.eCard, c);
    const gt = t - (T0 + 2);
    const gp = gt > 0 ? cssInOut(Math.abs(((gt / 4) % 1) * 2 - 1)) : 1;
    const ga = lerp(0.75, 0.45, gp), gb = lerp(0.5, 0.25, gp), gs = lerp(-10, -20, gp), gbl = lerp(90, 70, gp);
    el.eCard.style.boxShadow = `0 60px ${gbl * 2}px ${gs * 2}px rgba(244,63,155,${ga}), 0 0 0 2px rgba(255,182,221,${gb})`;
    // pss-shine
    const st = t - (T0 + 1.6);
    let bp = 160;
    if (st > 0) {
      const ph = (st % 3.6) / 3.6;
      bp = ph < 0.55 ? lerp(160, -60, cssInOut(ph / 0.55)) : -60;
    }
    el.eShine.style.backgroundPosition = `${bp}% 0`;
    // pss-twinkle
    [[el.tw1, 0], [el.tw2, 0.7], [el.tw3, 1.4]].forEach(([n, d]) => {
      const x = t - T0 - d;
      const k = x > 0 ? cssInOut(1 - Math.abs(((x / 2.6) % 1) * 2 - 1)) : 0;
      n.style.display = "inline-block";
      T(n, { o: lerp(0.25, 1, k), s: lerp(0.7, 1.15, k) });
    });
    // pss-pulse du bouton
    const pt = t - (T0 + 2.4);
    const pk = pt > 0 ? cssInOut(1 - Math.abs(((pt / 2.4) % 1) * 2 - 1)) : 0;
    T(el.eCta, { s: 1 + 0.04 * pk });
    // Défilement
    el.mbody.style.transform = `translateY(${(-MAIL_SCROLL * E.inOutCubic(seg(t, 21.35, 22.75))).toFixed(1)}px)`;
  }

  function pop(node, t, t0, d = 0.32) {
    const p = seg(t, t0, t0 + d);
    show(node, t >= t0);
    T(node, { s: lerp(0.5, 1, E.outBack(p)), o: seg(t, t0, t0 + 0.12) });
  }
  function renderChat(t) {
    if (t < 23.25 || t > 26.0) return T(el.chat, { o: 0 });
    const away = E.outExpo(seg(t, 25.35, 25.8));
    T(el.chat, { x: lerp(772, 0, E.outExpo(seg(t, 23.25, 23.7))) - 260 * away, o: 1 - 0.6 * away });
    pop(el.b1, t, 23.55);
    show(el.bDots, t >= 23.95 && t < 24.45);
    T(el.bDots, { s: E.outBack(seg(t, 23.95, 24.15)) });
    [...el.bDots.children].forEach((d, i) => (d.style.transform = `translateY(${(-10 * Math.max(0, Math.sin(t * 9 - i * 0.9))).toFixed(1)}px)`));
    pop(el.b2, t, 24.45);
    pop(el.lcard, t, 24.62);
    if (t >= 24.95) T(el.lcard, { s: 1 - 0.035 * bump(t, 25.12, 25.32) });
  }

  function renderResa(t) {
    if (t < 25.35) return T(el.resa, { o: 0 });
    T(el.resa, { x: lerp(772, 0, E.outExpo(seg(t, 25.35, 25.8))) });
    show(el.gbtn, t < 26.3);
    T(el.gbtn, { s: 1 - 0.04 * bump(t, 26.14, 26.34) });
    show(el.gform, t >= 26.3 && t < 27.62);
    T(el.gform, { o: seg(t, 26.3, 26.42), s: lerp(0.96, 1, E.outExpo(seg(t, 26.3, 26.6))) });
    const code = typed(t, 26.55, 27.2, "PSS-7K2M-XQ9D");
    setHTML(el.gcode, esc(code) + (t < 27.4 && (t < 27.25 || caretOn(t)) ? CARET : ""));
    show(el.gph, !code);
    T(el.gok, { s: 1 - 0.08 * bump(t, 27.38, 27.56) });
    show(el.gapp, t >= 27.62);
    T(el.gapp, { s: lerp(0.85, 1, E.outBack(seg(t, 27.62, 27.95))), o: seg(t, 27.62, 27.75) });
    const gh = E.outCubic(seg(t, 27.62, 27.9));
    el.rGift.style.height = (48 * gh).toFixed(1) + "px";
    el.rGift.style.opacity = gh.toFixed(3);
    const cents = Math.round(lerp(7500, 2500, E.outCubic(seg(t, 27.65, 28.25))) / 100) * 100;
    setText(el.rTot, eur(cents));
    T(el.rTot, { s: 1 + 0.12 * bump(t, 27.65, 28.35) });
    el.rTot.style.color = t > 27.65 && t < 28.6 ? "#ff5cb6" : "";
    setText(el.rCtaTxt, t >= 27.65 ? "Payer · 25,00 €" : "Payer · 75,00 €");
  }

  function renderCaps(t) {
    for (const c of CAPS) {
      if (t < c.a - 0.01 || t > c.b + 0.1) {
        T(c.el, { o: 0 });
        continue;
      }
      T(c.el, { o: 1 });
      const out = seg(t, c.b - 0.22, c.b + 0.06);
      const kp = E.outExpo(seg(t, c.a, c.a + 0.45));
      T(c.kEl, { y: lerp(24, 0, kp) - 30 * E.inCubic(out), o: kp * (1 - out) });
      c.words.forEach((w, j) => {
        const p = seg(t, c.a + 0.05 + j * 0.06, c.a + 0.5 + j * 0.06);
        T(w, {
          y: lerp(80, 0, E.outExpo(p)) - 50 * E.inCubic(out),
          o: clamp(p * 2.5) * (1 - out),
          blur: 14 * (1 - E.outExpo(p)) + 10 * out,
          s: lerp(0.85, 1, E.outBack(p)),
        });
      });
    }
  }

  function center(sel) {
    const n = $(sel);
    if (!n || n.offsetParent === null) return null;
    const r = n.getBoundingClientRect();
    return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }
  function renderFinger(t) {
    const GAP = 1.4;
    let vis = 0, pos = null, press = 0, ripple = null;
    for (let i = 0; i < TAPS.length; i++) {
      const [ti, sel] = TAPS[i];
      const prev = TAPS[i - 1];
      const next = TAPS[i + 1];
      const chainedIn = prev && ti - prev[0] < GAP;
      const chainedOut = next && next[0] - ti < GAP;
      const start = chainedIn ? prev[0] : ti - 0.6;
      const end = chainedOut ? next[0] - 0.6 : ti + 0.5;
      if (t >= start && t <= Math.max(end, ti + 0.15)) {
        const tgt = center(sel);
        if (!tgt) continue;
        let from;
        if (chainedIn) {
          from = center(prev[1]) || tgt;
        } else {
          from = { x: tgt.x + 110, y: tgt.y + 190 };
        }
        const mv = E.inOutCubic(seg(t, Math.max(start + 0.12, ti - 0.55), ti - 0.06));
        pos = { x: lerp(from.x, tgt.x, mv) + 8, y: lerp(from.y, tgt.y, mv) + 8 };
        vis = chainedIn ? 1 : seg(t, ti - 0.6, ti - 0.4);
        if (!chainedOut) vis *= 1 - seg(t, ti + 0.3, ti + 0.5);
        press = bump(t, ti - 0.06, ti + 0.14);
      }
      if (t >= ti && t < ti + 0.5) {
        const c = center(sel);
        if (c) ripple = { x: c.x + 8, y: c.y + 8, p: seg(t, ti, ti + 0.5) };
      }
    }
    if (pos) T(el.finger, { x: pos.x, y: pos.y, s: 1 - 0.2 * press, o: vis });
    else T(el.finger, { o: 0 });
    if (ripple) T(el.ripple, { x: ripple.x, y: ripple.y, s: lerp(0.6, 2.8, E.outCubic(ripple.p)), o: 0.9 * (1 - ripple.p) });
    else T(el.ripple, { o: 0 });
  }

  function renderBursts(t) {
    for (const b of BURSTS) {
      const active = t >= b.t && t < b.t + 1.2;
      const c = active ? center(b.sel) : null;
      for (const p of b.parts) {
        if (!c) {
          T(p.el, { o: 0 });
          continue;
        }
        const q = seg(t, b.t + p.delay, b.t + p.delay + 1.05);
        const d = p.d * b.k * E.outExpo(q);
        const o = q < 0.12 ? q / 0.12 : 1 - seg(q, 0.45, 1);
        T(p.el, { x: c.x + Math.cos(p.a) * d, y: c.y + Math.sin(p.a) * d * 0.8, r: p.spin * q, s: lerp(1.1, 0.4, q), o });
      }
    }
  }

  function renderTwinkles(t) {
    for (const g of TWINK) {
      const vis = seg(t, g.a, g.a + 0.4) * (1 - seg(t, g.b - 0.3, g.b));
      for (const w of g.els) {
        const k = Math.pow((Math.sin(t * 2.4 * w.sp + w.ph) + 1) / 2, 1.6);
        T(w.el, { o: vis * (0.15 + 0.85 * k), s: 0.55 + 0.55 * k, r: 45 * k });
      }
    }
  }

  function renderOutro(t) {
    if (t < 29.4) return T(el.outro, { o: 0 });
    T(el.outro, { o: 1 });
    const lp = seg(t, 29.45, 30.05);
    T(el.oLogo, { s: E.outBack(lp), r: lerp(-25, 0, E.outExpo(lp)), o: seg(t, 29.45, 29.6), y: 8 * Math.sin(t * 2) * seg(t, 30, 30.5) });
    const a = slam(el.oA, t, 29.5, 2);
    T(el.oA, a);
    const b = slam(el.oB, t, 29.73, 2);
    T(el.oB, b);
    const cp = seg(t, 30.45, 30.8);
    T(el.oCta, { s: lerp(0.6, 1, E.outBack(cp)) * (1 + 0.025 * Math.sin((t - 30.8) * 4) * seg(t, 30.8, 31.2)), o: seg(t, 30.45, 30.6) });
    const hp = E.outExpo(seg(t, 30.7, 31.2));
    T(el.oHandle, { y: lerp(30, 0, hp), o: hp });
    if (t >= 29.5 && t < 30.3) {
      let sh = 0;
      for (const ti of [29.58, 29.81]) sh += 12 * (1 - seg(t, ti, ti + 0.2)) * (t >= ti ? 1 : 0);
      T(el.world, { x: sh * Math.sin(t * 90), y: sh * Math.cos(t * 77) });
    } else if (t >= 29.4) {
      T(el.world, {});
    }
  }

  function renderFrame(t) {
    t = clamp(t, 0, DUR);
    renderBG(t);
    renderHook(t);
    if (t > 2.62 && t < 29.4) T(el.world, {});
    renderFlash(t);
    renderS2(t);
    placePhone(t);
    renderHero(t);
    renderOffer(t);
    renderPay(t);
    renderLock(t);
    renderMail(t);
    renderChat(t);
    renderResa(t);
    renderOutro(t);
    renderCaps(t);
    renderTwinkles(t);
    renderBursts(t);
    renderFinger(t);
  }

  async function ready() {
    const faces = [
      '40px "Luckiest Guy"', '40px "Antic Didone"', '40px Anton', '400 40px "Space Grotesk"', '500 40px "Space Grotesk"',
      '600 40px "Space Grotesk"', '700 40px "Space Grotesk"', '400 40px "JetBrains Mono"', '500 40px "JetBrains Mono"', '600 40px "JetBrains Mono"',
    ];
    await Promise.all(faces.map((f) => document.fonts.load(f, "AÉéçàù€0123456789·—…").catch(() => {})));
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => (i.onload = i.onerror = r)))));
    measure();
    renderFrame(0);
    return true;
  }

  window.REEL = { FPS, DUR, renderFrame, ready: ready() };

  // Lecture en temps réel (aperçu)
  if (location.search.includes("play")) {
    window.REEL.ready.then(() => {
      const st = $("#stage");
      const fit = () => {
        const k = Math.min(innerWidth / 1080, (innerHeight - 50) / 1920);
        document.documentElement.style.cssText = "width:auto;height:auto;overflow:hidden;background:#000";
        document.body.style.cssText = "width:auto;height:auto;overflow:hidden;background:#000";
        st.style.transformOrigin = "0 0";
        st.style.transform = `scale(${k})`;
        st.style.margin = "0 auto";
      };
      fit();
      addEventListener("resize", fit);
      const bar = document.createElement("input");
      bar.type = "range";
      bar.min = 0;
      bar.max = DUR;
      bar.step = 1 / FPS;
      bar.style.cssText = "position:fixed;left:10px;right:10px;bottom:10px;width:calc(100% - 20px);z-index:999";
      document.body.appendChild(bar);
      let t0 = performance.now(), paused = false, cur = 0;
      bar.oninput = () => {
        cur = +bar.value;
        t0 = performance.now() - cur * 1000;
        renderFrame(cur);
      };
      addEventListener("keydown", (e) => {
        if (e.code === "Space") {
          paused = !paused;
          t0 = performance.now() - cur * 1000;
        }
      });
      const loop = () => {
        if (!paused) {
          cur = ((performance.now() - t0) / 1000) % DUR;
          bar.value = cur;
          renderFrame(cur);
        }
        requestAnimationFrame(loop);
      };
      loop();
    });
  }
})();
