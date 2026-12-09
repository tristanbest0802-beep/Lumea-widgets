/* Carte QR code : un seul dessin pour l'éditeur (onglet « QR code »), le PNG et la page OBS (/widget/qr).
   Les modules du QR viennent du serveur (/api/qr/matrix) : aucune bibliothèque chargée depuis internet. */
"use strict";
const QR = (() => {
  const cache = new Map();

  async function matrix(c) {
    const data = c.url || " ";
    const key = c.ecc + "\n" + data;
    if (!cache.has(key)) {
      const r = await fetch("/api/qr/matrix?ecc=" + c.ecc + "&data=" + encodeURIComponent(data));
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof body.detail === "string" ? body.detail : "QR code impossible pour ce lien.");
      if (cache.size > 40) cache.clear();  // l'éditeur demande un QR à chaque lettre tapée
      cache.set(key, body.rows);
    }
    return cache.get(key);
  }

  /* Formes des points du QR, tracées autour du centre (x, y) d'une case de côté m. Chacune couvre le centre
     de sa case, c'est là que le téléphone lit : le QR reste lisible (correction H conseillée). */
  function sparkle(cx, x, y, s) {  // étoile à quatre branches du logo Lumea
    const k = s * 0.18;
    cx.moveTo(x, y - s);
    cx.quadraticCurveTo(x + k, y - k, x + s, y);
    cx.quadraticCurveTo(x + k, y + k, x, y + s);
    cx.quadraticCurveTo(x - k, y + k, x - s, y);
    cx.quadraticCurveTo(x - k, y - k, x, y - s);
  }
  function polygon(cx, x, y, points, angle) {
    points.forEach(([d, a], i) => cx[i ? "lineTo" : "moveTo"](x + d * Math.cos(a + angle), y + d * Math.sin(a + angle)));
    cx.closePath();
  }
  const star5 = s => Array.from({ length: 10 }, (_, i) => [i % 2 ? s * 0.46 : s, -Math.PI / 2 + i * Math.PI / 5]);
  const SHAPES = {
    rounded: (cx, x, y, m) => cx.roundRect(x - m * 0.51, y - m * 0.51, m * 1.02, m * 1.02, m * 0.32),
    dots: (cx, x, y, m) => cx.arc(x, y, m * 0.46, 0, Math.PI * 2),
    diamond: (cx, x, y, m) => polygon(cx, x, y, [0, 1, 2, 3].map(i => [m * 0.62, i * Math.PI / 2]), 0),
    plus: (cx, x, y, m) => { cx.rect(x - m * 0.2, y - m * 0.51, m * 0.4, m * 1.02); cx.rect(x - m * 0.51, y - m * 0.2, m * 1.02, m * 0.4); },
    cross: (cx, x, y, m) => {
      const a = m * 0.17, b = m * 0.52;  // deux barres en diagonale
      polygon(cx, x, y, [[b, -Math.PI / 4 - 0.33], [b, -Math.PI / 4 + 0.33], [a * 1.4, 0], [b, Math.PI / 4 - 0.33],
        [b, Math.PI / 4 + 0.33], [a * 1.4, Math.PI / 2], [b, 3 * Math.PI / 4 - 0.33], [b, 3 * Math.PI / 4 + 0.33],
        [a * 1.4, Math.PI], [b, 5 * Math.PI / 4 - 0.33], [b, 5 * Math.PI / 4 + 0.33], [a * 1.4, 3 * Math.PI / 2]], 0);
    },
    heart: (cx, x, y, m) => {
      const t = y - m * 0.2, b = y + m * 0.48;
      cx.moveTo(x, b);
      cx.bezierCurveTo(x - m * 0.62, y + m * 0.02, x - m * 0.42, t - m * 0.42, x, t);
      cx.bezierCurveTo(x + m * 0.42, t - m * 0.42, x + m * 0.62, y + m * 0.02, x, b);
    },
    star: (cx, x, y, m) => polygon(cx, x, y, star5(m * 0.6), 0),
    lumea: (cx, x, y, m) => sparkle(cx, x, y, m * 0.62),
    // étoiles Lumea de tailles variées, toujours les mêmes pour un même QR (pas de hasard d'un dessin à l'autre)
    lumeaMix: (cx, x, y, m, r, col) => sparkle(cx, x, y, m * (0.5 + ((r * 7 + col * 13) % 5) * 0.06)),
  };

  // Polices chargées avant de dessiner : un canvas dessiné trop tôt garde la police de secours.
  function fonts(c) {
    return Promise.all([
      document.fonts.load('900 40px "' + c.font + '"'),
      document.fonts.load('400 20px "IBM Plex Mono"'),
    ]).catch(() => {});
  }

  /* Dessine la carte. layer : "all" (PNG), "base" (tout sauf le QR) ou "qr" (le QR et sa plaque seuls,
     calque à part pour que le CSS puisse l'animer). Renvoie la géométrie pour placer le calque QR. */
  const rgb = hex => [1, 3, 5].map(i => parseInt(String(hex).slice(i, i + 2), 16));
  const isLight = hex => { const v = rgb(hex); return (0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2]) > 150; };
  const rgba = (hex, a) => "rgba(" + rgb(hex).join(",") + "," + a + ")";

  function panel(canvas, c, W, layer, rows) {
    const ctx = canvas.getContext("2d");
    const P = W * 0.077, plateW = W * 0.62, platePad = W * 0.035;
    const subSize = W * 0.038, urlSize = W * 0.026;
    const cardR = W * 0.02 * (c.radius || 0) / 3;
    const family = '"' + c.font + '", "Montserrat Black", sans-serif';
    const titleFont = s => "900 " + s + "px " + family;
    const t1 = c.title ? c.title + " " : "";
    const t2 = c.titleAccent || "";
    let titleSize = W * 0.088, tw;
    do {
      ctx.font = titleFont(titleSize);
      tw = ctx.measureText(t1 + t2).width;
      if (tw > W - 2 * P) titleSize -= 2;
    } while (tw > W - 2 * P && titleSize > 10);
    const titleH = (t1 || t2) ? titleSize * 1.16 : 0;
    const gap1 = titleH ? W * 0.05 : 0;
    const subH = c.subtitle ? subSize * 2.1 : W * 0.02;
    const urlH = c.showUrl ? urlSize * 2.2 : 0;
    const plateFull = plateW + 2 * platePad;
    const plateX = (W - plateFull) / 2, plateY = P + titleH + gap1;
    const H = Math.round(P + titleH + gap1 + plateFull + subH + urlH + P * 0.6);
    const geom = { W: Math.round(W), H: H, plateX: plateX, plateY: plateY, plateFull: plateFull, cardR: cardR };

    function drawQR(cx, ox, oy) {
      cx.beginPath(); cx.roundRect(ox, oy, plateFull, plateFull, W * 0.046);
      cx.fillStyle = c.plate; cx.fill();
      const n = rows.length, m = plateW / n;
      cx.fillStyle = c.fg;
      const shape = SHAPES[c.qrStyle];
      for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) {
        if (rows[r][col] !== "1") continue;
        const X = ox + platePad + col * m, Y = oy + platePad + r * m;
        // les trois coins (repères de visée) restent carrés : c'est eux que le téléphone cherche
        const finder = (r < 7 && col < 7) || (r < 7 && col >= n - 7) || (r >= n - 7 && col < 7);
        if (shape && !finder) {
          cx.beginPath(); shape(cx, X + m / 2, Y + m / 2, m, r, col); cx.fill();
        } else {
          cx.fillRect(X, Y, m * 1.02, m * 1.02);
        }
      }
    }

    if (layer === "qr") {
      canvas.width = Math.round(plateFull); canvas.height = Math.round(plateFull);
      ctx.clearRect(0, 0, plateFull, plateFull);
      drawQR(ctx, 0, 0);
      return geom;
    }
    canvas.width = Math.round(W); canvas.height = H;
    ctx.clearRect(0, 0, W, H);
    if (!c.transparent) {
      const g = ctx.createLinearGradient(W * 0.15, 0, W * 0.55, H);
      g.addColorStop(0, c.bgFrom); g.addColorStop(1, c.bgTo);
      ctx.beginPath(); ctx.roundRect(0, 0, W, H, cardR); ctx.fillStyle = g; ctx.fill();
    }
    if (titleH) {
      ctx.font = titleFont(titleSize); ctx.textBaseline = "top";
      const w1 = ctx.measureText(t1).width, w2 = ctx.measureText(t2).width;
      let x = (W - (w1 + w2)) / 2;
      ctx.fillStyle = c.transparent ? c.accentFrom : (isLight(c.bgFrom) ? "#141019" : "#ffffff");
      if (t1) { ctx.fillText(t1, x, P); x += w1; }
      if (t2) {
        const ag = ctx.createLinearGradient(x, 0, x + w2, 0);
        ag.addColorStop(0, c.accentFrom); ag.addColorStop(1, c.accentTo);
        ctx.fillStyle = ag; ctx.fillText(t2, x, P);
      }
    }
    if (layer === "all") drawQR(ctx, plateX, plateY);
    const yText = plateY + plateFull + subSize * 0.5;
    const onLight = c.transparent ? false : isLight(c.bgTo);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    if (c.subtitle) {
      ctx.font = "800 " + subSize + "px " + family;
      ctx.fillStyle = c.transparent ? c.accentTo : (onLight ? "#141019" : "#ffffff");
      ctx.fillText(c.subtitle, W / 2, yText);
    }
    if (c.showUrl) {
      ctx.font = "400 " + urlSize + 'px "IBM Plex Mono", monospace';
      ctx.fillStyle = onLight ? "rgba(20,16,25,.62)" : "rgba(255,255,255,.55)";
      ctx.fillText(String(c.url).replace(/^https?:\/\//, ""), W / 2, yText + subH * 0.72);
    }
    ctx.textAlign = "left";
    return geom;
  }

  const appliedCss = c => [c.cssApplied].concat(c.blocks.filter(b => b.type === "css").map(b => b.applied))
    .filter(Boolean).join("\n");
  const appliedHtml = c => c.blocks.filter(b => b.type === "html" || b.type === "svg")
    .map(b => b.applied).filter(Boolean).join("\n");

  /* JS des blocs : chaque rendu arrête d'abord les minuteurs du précédent (api.onCleanup).
     Script inséré plutôt que new Function : la politique de sécurité des pages Lumea interdit eval. */
  let cleanups = [];
  let running = null;
  const errors = {};
  window.addEventListener("error", ev => { if (running) errors[running.id] = ev.message; });
  function runJs(c, api) {
    cleanups.forEach(f => { try { f(); } catch (e) { /* bloc déjà arrêté */ } });
    cleanups = [];
    document.querySelectorAll("script[data-qr-block]").forEach(s => s.remove());
    window.__qrApi = Object.assign({}, api, { config: c, onCleanup: f => cleanups.push(f) });
    window.__qrErr = (id, e) => { errors[id] = String((e && e.message) || e); };
    c.blocks.forEach(b => {
      delete errors[b.id];
      if (b.type !== "js" || !b.applied) return;
      const s = document.createElement("script");
      s.dataset.qrBlock = String(b.id);
      s.textContent = "(function(api){try{\n" + b.applied + "\n}catch(e){window.__qrErr(" + b.id + ",e)}})(window.__qrApi);";
      running = b;
      document.body.append(s);  // un script inséré s'exécute tout de suite
      running = null;
    });
    return errors;
  }

  /* Dessine la carte dans els = {card, base, qr, html, fx, css} à la largeur W, puis lance les blocs JS. */
  function draw(els, c, rows, W) {
    const g = panel(els.base, c, W, "base", rows);
    panel(els.qr, c, W, "qr", rows);
    els.qr.style.left = (g.plateX / g.W * 100) + "%";
    els.qr.style.top = (g.plateY / g.H * 100) + "%";
    els.qr.style.width = (g.plateFull / g.W * 100) + "%";
    els.css.textContent = appliedCss(c);
    els.html.innerHTML = appliedHtml(c);
    const anim = ["pulse", "float", "glow"].indexOf(c.animation) >= 0 ? " anim-" + c.animation : "";
    els.card.className = "card" + anim;
    els.card.style.setProperty("--glow", c.accentFrom);
    els.card.style.borderRadius = (els.card.clientWidth * g.cardR / g.W) + "px";
    els.fx.className = "fx" + (["scan", "shine"].indexOf(c.animation) >= 0 ? " fx-" + c.animation : "");
    return runJs(c, { card: els.card, qr: els.qr, fx: els.fx, html: els.html, base: els.base });
  }

  /* ---- Scène Aurora : calques du kit, textes modifiables, vrai QR à la place de l'emplacement du kit ---- */
  const A = "/widgets/qr/aurora/";
  const SCENE = '<div class="scene"><div class="sky"></div>' +
    '<section class="don-panel"><img class="panel-aurora" src="' + A + 'aurore.svg" alt=""><div class="panel-top" data-m="top"><img class="brand-star" src="' + A + 'etoile-lumea.svg" alt="">' +
    '<p data-t="aTop"></p><span class="eyebrow" data-m="eyebrow" data-t="aEyebrow"></span></div>' +
    '<div class="panel-bottom"><div class="message"><h1 data-m="title"><span data-t="aLine1"></span><br><em data-t="aLine2"></em></h1>' +
    '<p data-m="text" data-t="aText"></p><span class="rule"></span><small data-m="foot" data-t="aFoot"></small></div>' +
    '<div class="aq-wrap" data-m="qr"><canvas></canvas><div class="fx"></div></div></div></section>' +
    '<img class="layer shooting-star" src="' + A + 'etoile-filante.svg" alt="">' +
    '<img class="layer shooting-star s2" src="' + A + 'etoile-filante.svg" alt="">' +
    '<img class="layer logo-star" src="' + A + 'etoile-lumea.svg" alt=""><div class="html"></div></div>';

  /* Ciel : 170 étoiles, toujours au même endroit (tirage à graine fixe), dont 26 grandes étoiles Lumea.
     Chacune scintille à son rythme ; l'animation est en CSS (opacité, échelle), légère pour OBS. */
  // box : zone du panneau en % de la scène [gauche, haut, droite, bas] ; les logos flottants restent autour.
  function sky(el, portrait, decor, box) {
    let seed = portrait ? 7 : 3;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const colors = ["#ffffff", "#bff7ff", "#9fdcff", "#d6e6ff", "#7ff0e6"];
    let out = "";
    const sparkles = decor === "logos" || decor === "none" ? 0 : 26;
    for (let i = 0; i < (decor === "none" ? 0 : 144 + sparkles); i++) {  // tirées loin des bords : rien n'est coupé
      const big = i < sparkles, size = big ? 16 + rnd() * 26 : 3 + rnd() * 5;
      out += '<i class="star' + (big ? " big" : "") + '" style="left:' + (2 + rnd() * 95).toFixed(2) + "%;top:" +
        (2 + rnd() * 95).toFixed(2) + "%;width:" + size.toFixed(1) + "px;height:" + size.toFixed(1) + "px;--o:" +
        (0.45 + rnd() * 0.55).toFixed(2) + ";--c:" + colors[Math.floor(rnd() * colors.length)] + ";--d:" +
        (2.4 + rnd() * 4.5).toFixed(2) + "s;--w:-" + (rnd() * 6).toFixed(2) + 's"></i>';
    }
    if (decor === "logos" || decor === "both") {  // logos Lumea qui flottent, tirés hors du panneau
      const [x1, y1, x2, y2] = box, W = portrait ? 1080 : 1920, H = portrait ? 1920 : 1080;
      let placed = 0;
      for (let tries = 0; placed < 22 && tries < 600; tries++) {
        const w = portrait ? 60 + rnd() * 90 : 70 + rnd() * 110, wp = w / W * 100, hp = w * 0.7 / H * 100;
        const x = 1.5 + rnd() * (97 - wp), y = 2 + rnd() * (96 - hp);
        if (x < x2 + 1 && x + wp > x1 - 1 && y < y2 + 1 && y + hp > y1 - 1) continue;  // sur le panneau
        placed++;
        out += '<img class="logo-float" src="' + A + 'logo-lumea.png" alt="" style="left:' + x.toFixed(2) + "%;top:" +
          y.toFixed(2) + "%;width:" + w.toFixed(0) + "px;--o:" + (0.5 + rnd() * 0.45).toFixed(2) + ";--r:" +
          (-25 + rnd() * 50).toFixed(1) + "deg;--d:" + (6 + rnd() * 6).toFixed(2) + "s;--w:-" + (rnd() * 8).toFixed(2) + 's">';
      }
    }
    el.innerHTML = out;
    el.dataset.key = el.dataset.want;
  }

  function fit(box) {  // la scène garde sa taille réelle (1920 ou 1080 de large) et suit la largeur du bloc
    const s = box.firstElementChild;
    s.style.transform = "scale(" + box.clientWidth / (s.classList.contains("portrait") ? 1080 : 1920) + ")";
  }

  function scene(box, c, rows, cssEl) {
    if (!box.firstElementChild) {
      box.innerHTML = SCENE;
      new ResizeObserver(() => fit(box)).observe(box);
    }
    const s = box.firstElementChild, portrait = c.format === "portrait";
    box.className = "scene-box" + (portrait ? " portrait" : "");
    s.className = "scene v-" + c.variant + (portrait ? " portrait" : "");
    s.querySelectorAll("[data-t]").forEach(el => { el.textContent = c[el.dataset.t]; });
    // taille (%) et décalage (pixels de la scène) de chaque texte et du QR, réglés dans l'éditeur
    s.querySelectorAll("[data-m]").forEach(el => {
      const m = el.dataset.m, p = (c.pos || {})[m] || [0, 0];
      el.style.setProperty("--k", ((c.sizes || {})[m] || 100) / 100);
      el.style.left = p[0] + "px"; el.style.top = p[1] + "px";
    });
    // couleurs du style prêt choisi (fond, dégradé, accent), opacités selon la variante du kit
    const [a1, a2, line, glow] = { signature: [.9, .96, .45, .16], aurora: [.82, .91, .45, .24],
      premium: [.96, .98, .3, .08] }[c.variant];
    const light = isLight(c.bgFrom);
    Object.entries({ "--bg1": rgba(c.bgFrom, a1), "--bg2": rgba(c.bgTo, a2), "--line": rgba(c.accentTo, line),
      "--line2": rgba(c.accentTo, .28), "--glow": rgba(c.accentTo, glow), "--acc": c.accentFrom, "--acc2": c.accentTo,
      "--ink": light ? "#141019" : "#f5f8ff", "--ink2": light ? "#3a3550" : "#c3d6f5", "--ink3": light ? "#5a5470" : "#8aaedb",
    }).forEach(([k, v]) => s.style.setProperty(k, v));
    const skyEl = s.querySelector(".sky"), pn = s.querySelector(".don-panel");
    skyEl.dataset.want = [c.format, c.decor, c.variant, c.aTop, c.aEyebrow, c.aLine1, c.aLine2, c.aText, c.aFoot,
      JSON.stringify(c.sizes)].join("|");
    if (skyEl.dataset.key !== skyEl.dataset.want) {  // taille réelle du panneau (il est centré par translate -50 %)
      const W = portrait ? 1080 : 1920, H = portrait ? 1920 : 1080;
      const l = pn.offsetLeft - pn.offsetWidth / 2, t = pn.offsetTop - pn.offsetHeight / 2;
      sky(skyEl, portrait, c.decor, [l / W * 100, t / H * 100, (l + pn.offsetWidth) / W * 100, (t + pn.offsetHeight) / H * 100]);
    }
    const wrap = s.querySelector(".aq-wrap"), canvas = wrap.querySelector("canvas"), fx = wrap.querySelector(".fx");
    const html = s.querySelector(".html");
    panel(canvas, c, 900, "qr", rows);
    wrap.className = "aq-wrap" + (["pulse", "float", "glow"].indexOf(c.animation) >= 0 ? " anim-" + c.animation : "");
    wrap.style.setProperty("--glow", c.accentFrom);
    fx.className = "fx" + (["scan", "shine"].indexOf(c.animation) >= 0 ? " fx-" + c.animation : "");
    cssEl.textContent = appliedCss(c);
    html.innerHTML = appliedHtml(c);
    fit(box);
    return runJs(c, { card: s, qr: canvas, fx: fx, html: html, base: null });
  }

  return { matrix: matrix, fonts: fonts, panel: panel, draw: draw, scene: scene };
})();
