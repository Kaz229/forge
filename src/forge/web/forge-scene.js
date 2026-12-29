// La forge en pixel art : chaque agent a son poste et s'anime selon ce qu'il fait vraiment.
// Tout est dessiné ici (aucune image) sur une toile de 384 × 216 agrandie sans lissage.
"use strict";

const Scene = (() => {
  const L = 384, H = 216, SOL = 98;
  const MOUVEMENT_REDUIT = matchMedia("(prefers-reduced-motion: reduce)");

  // ——— Palette « fer et braise » ———
  const C = {
    nuit: "#0d0a09", pierre: "#2c2521", pierreClair: "#3a312b", pierreSombre: "#221c19", joint: "#191412",
    poutre: "#4a2f20", poutreClair: "#5e3c29", bois: "#5a3a26", boisClair: "#68442d", boisSombre: "#3d271a",
    fer: "#6d7179", ferClair: "#9aa0a8", ferSombre: "#3a3d43", liege: "#8a6a43", papier: "#e8dcc0",
    braise: "#ff6b1f", flamme: "#ffb347", coeur: "#ffe39a", rouge: "#c2381b", vert: "#6fbf73",
    peau: ["#e8b58e", "#c98e64", "#9c6644", "#f0c9a5", "#7a4a2e"],
    cheveux: ["#2b1b12", "#6b3e1f", "#c9a25a", "#1d1d22", "#8c3a1c", "#d8d2c4"],
    tuniques: ["#4f6d8f", "#7a5c3c", "#5f7a4a", "#8a4f5a", "#6a5a8a", "#3f7a74", "#8a7a3c", "#5a6470"],
    eau: "#3d5d74", vitre: "#2f4660", vitreClair: "#4e6f8f",
  };

  // Postes connus : où l'agent se tient et quel meuble l'accompagne.
  const POSTES = {
    principal: { x: 262, y: 116, meuble: "tableau" },
    explorateur: { x: 62, y: 158, meuble: "carte" },
    codeur: { x: 172, y: 152, meuble: "enclume" },
    relecteur: { x: 112, y: 126, meuble: "pupitre" },
    testeur: { x: 296, y: 166, meuble: "etabli" },
    git: { x: 346, y: 124, meuble: "coffre" },
    design: { x: 34, y: 118, meuble: "chevalet" },
  };
  const LIBRES = [{ x: 226, y: 188 }, { x: 120, y: 190 }, { x: 330, y: 196 }, { x: 74, y: 196 }, { x: 276, y: 200 }, { x: 20, y: 172 }];

  // ——— Hasard reproductible (même forge à chaque chargement) ———
  function graine(n) { return () => { n |= 0; n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const hachage = (s) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);

  let ctx, toile, calque, fond;
  let agents = new Map();         // nom → personnage
  let ordre = [];                 // ordre d'affichage (profondeur)
  let feu = 0.35, feuCible = 0.35;
  let particules = [], parchemins = [];
  let plan = [];                  // états des tâches pour le tableau
  let image = 0, visible = false, boucle = null, dernier = 0;

  // ——— Dessin de base ———
  const r = (x, y, l, h, c) => { ctx.fillStyle = c; ctx.fillRect(x | 0, y | 0, l, h); };

  function dessinerFond() {
    fond = document.createElement("canvas");
    fond.width = L; fond.height = H;
    const sauve = ctx;
    ctx = fond.getContext("2d");
    const hasard = graine(29);

    // Mur de pierre
    r(0, 0, L, SOL, C.joint);
    for (let y = 6, rang = 0; y < SOL; y += 9, rang++) {
      for (let x = rang % 2 ? -10 : 0; x < L; x += 20) {
        const teinte = hasard() < 0.15 ? C.pierreSombre : hasard() < 0.25 ? C.pierreClair : C.pierre;
        r(x + 1, y + 1, 18, 7, teinte);
        r(x + 1, y + 1, 18, 1, C.pierreClair);
      }
    }
    // Poutres
    r(0, 0, L, 6, C.poutre); r(0, 5, L, 1, C.boisSombre);
    for (const x of [96, 288]) { r(x, 0, 6, SOL, C.poutre); r(x + 5, 0, 1, SOL, C.boisSombre); }

    // Plancher
    for (let y = SOL, rang = 0; y < H; y += 12, rang++) {
      r(0, y, L, 12, rang % 2 ? C.bois : C.boisClair);
      r(0, y, L, 1, C.boisSombre);
      let x = Math.floor(hasard() * 50);
      while (x < L) { r(x, y + 1, 1, 11, C.boisSombre); x += 40 + Math.floor(hasard() * 50); }
    }
    r(0, SOL - 3, L, 3, C.boisSombre); // plinthe

    // Étagères à gauche : fioles et livres
    for (const y of [26, 50]) {
      r(14, y + 12, 70, 3, C.poutreClair); r(14, y + 15, 70, 1, C.boisSombre);
      for (let x = 17; x < 80; x += 6 + Math.floor(hasard() * 3)) {
        if (hasard() < 0.5) {
          const c = [C.vert, C.braise, C.vitreClair, "#b07ac9", C.flamme][Math.floor(hasard() * 5)];
          r(x, y + 6, 4, 6, c); r(x + 1, y + 4, 2, 2, C.ferClair); r(x, y + 6, 1, 6, "#ffffff33");
        } else {
          const h = 8 + Math.floor(hasard() * 4);
          r(x, y + 12 - h, 4, h, [C.rouge, C.eau, "#6b5a2a", "#5a3a5a"][Math.floor(hasard() * 4)]);
          r(x, y + 12 - h, 4, 1, "#ffffff22");
        }
      }
    }

    // Râtelier d'outils (pinces, marteaux)
    r(112, 30, 52, 3, C.poutreClair);
    for (let i = 0; i < 5; i++) {
      const x = 116 + i * 10;
      r(x, 33, 2, 18, C.boisClair);
      if (i % 2) { r(x - 3, 49, 8, 5, C.fer); r(x - 3, 49, 8, 1, C.ferClair); }
      else { r(x - 1, 48, 1, 7, C.ferSombre); r(x + 2, 48, 1, 7, C.ferSombre); }
    }

    // Cheminée et foyer
    r(160, 0, 64, 70, "#3d342e");
    for (let y = 2; y < 70; y += 8) for (let x = y % 16 ? 160 : 164; x < 224; x += 12) r(x, y, 11, 7, y % 16 ? "#463c35" : "#41372f");
    r(152, 62, 80, 8, "#4d423a"); r(152, 62, 80, 1, "#5e5148"); // manteau
    r(158, 70, 68, 30, "#3a312b");
    r(168, 74, 48, 24, C.nuit); // ouverture
    r(166, 72, 52, 2, "#2a221e");

    // Tableau du plan (liège)
    r(236, 22, 54, 40, C.poutre); r(238, 24, 50, 36, C.liege);
    for (let i = 0; i < 20; i++) r(239 + Math.floor(hasard() * 48), 25 + Math.floor(hasard() * 34), 1, 1, "#7a5c38");

    // Fenêtre
    r(304, 24, 26, 30, C.poutre); r(306, 26, 22, 26, C.vitre);
    r(316, 26, 2, 26, C.poutre); r(306, 38, 22, 2, C.poutre);
    r(307, 27, 4, 1, C.vitreClair); r(319, 27, 3, 1, C.vitreClair);

    // Porte (vers « origin »)
    r(344, 30, 34, 68, C.boisSombre); r(346, 32, 30, 66, "#6a4630");
    for (let x = 350; x < 376; x += 7) r(x, 32, 1, 66, C.boisSombre);
    r(346, 44, 30, 3, C.ferSombre); r(346, 80, 30, 3, C.ferSombre);
    r(370, 62, 3, 4, C.ferClair);

    // Sacs de charbon, caisses et lingots
    for (const [x, y] of [[128, 100], [140, 102]]) { r(x, y, 12, 10, "#4b4038"); r(x + 1, y - 2, 10, 3, "#3b322c"); r(x + 3, y + 1, 6, 1, "#5d5047"); }
    for (let i = 0; i < 6; i++) r(126 + i * 3, 111, 2, 1, "#16110f");
    r(300, 100, 16, 13, C.poutreClair); r(300, 100, 16, 1, C.boisClair); r(307, 100, 1, 13, C.boisSombre);
    r(302, 89, 12, 11, C.poutre); r(302, 89, 12, 1, C.poutreClair);
    for (const [x, y] of [[196, 160], [201, 162], [198, 158]]) { r(x, y, 6, 2, "#b8862b"); r(x, y, 6, 1, "#e6b84a"); }
    // Tapis devant le tableau
    r(236, 120, 52, 14, "#5e2a1e"); r(238, 122, 48, 10, "#7a3524");
    for (let x = 240; x < 284; x += 6) r(x, 126, 3, 2, "#a5543a");

    // Tonneau de trempe
    r(228, 112, 18, 20, "#5a3a26"); r(228, 115, 18, 2, C.ferSombre); r(228, 127, 18, 2, C.ferSombre);
    r(229, 110, 16, 3, C.eau); r(231, 110, 5, 1, C.vitreClair);

    ctx = sauve;
  }

  function dessinerMeuble(type, x, y) {
    switch (type) {
      case "enclume":
        r(x - 2, y - 15, 26, 5, C.ferSombre); r(x - 6, y - 15, 6, 3, C.ferSombre);
        r(x + 3, y - 10, 14, 4, C.ferSombre); r(x, y - 6, 20, 6, "#4a3a2c");
        r(x - 2, y - 15, 26, 1, C.ferClair);
        break;
      case "carte":
        r(x + 8, y - 14, 30, 4, C.boisClair); r(x + 10, y - 10, 3, 10, C.boisSombre); r(x + 33, y - 10, 3, 10, C.boisSombre);
        r(x + 11, y - 16, 24, 3, C.papier); r(x + 15, y - 15, 6, 1, C.rouge); r(x + 24, y - 16, 1, 3, "#8a7a5a");
        break;
      case "pupitre":
        r(x + 9, y - 18, 14, 3, C.poutreClair); r(x + 14, y - 15, 4, 15, C.boisSombre); r(x + 11, y - 2, 10, 2, C.boisSombre);
        r(x + 10, y - 20, 12, 3, C.papier); r(x + 15, y - 20, 1, 3, "#8a7a5a");
        break;
      case "etabli":
        r(x - 30, y - 14, 26, 4, C.boisClair); r(x - 28, y - 10, 3, 10, C.boisSombre); r(x - 9, y - 10, 3, 10, C.boisSombre);
        r(x - 26, y - 19, 8, 5, C.ferSombre); r(x - 24, y - 18, 4, 3, C.coeur); // jauge
        r(x - 15, y - 18, 3, 4, C.vert);
        break;
      case "coffre":
        r(x - 26, y - 12, 18, 12, C.poutreClair); r(x - 26, y - 12, 18, 2, C.ferSombre); r(x - 18, y - 8, 2, 3, C.flamme);
        break;
      case "chevalet":
        r(x + 10, y - 26, 2, 26, C.boisSombre); r(x + 20, y - 26, 2, 26, C.boisSombre);
        r(x + 8, y - 26, 16, 14, C.papier); r(x + 10, y - 23, 5, 4, C.braise); r(x + 16, y - 20, 5, 5, C.eau); r(x + 11, y - 17, 8, 2, C.vert);
        break;
      case "banc":
        r(x - 26, y - 10, 20, 3, C.boisClair); r(x - 24, y - 7, 2, 7, C.boisSombre); r(x - 10, y - 7, 2, 7, C.boisSombre);
        break;
    }
  }

  function dessinerTableau() {
    const notes = plan.slice(0, 12);
    notes.forEach((etat, i) => {
      const x = 241 + (i % 4) * 12, y = 27 + Math.floor(i / 4) * 11;
      r(x, y, 9, 8, C.papier);
      r(x + 1, y + 2, 6, 1, "#9a8c6c"); r(x + 1, y + 4, 4, 1, "#9a8c6c");
      r(x + 4, y, 1, 1, C.rouge);
      if (etat === "fait") { r(x + 5, y + 5, 3, 2, C.vert); }
      if (etat === "en_cours") { r(x, y, 9, 1, C.braise); }
      if (etat === "echec") { r(x + 5, y + 5, 3, 2, C.rouge); }
    });
  }

  // ——— Feu, braises et lumière ———
  function dessinerFeu() {
    const f = feu;
    const hasard = Math.random;
    for (let x = 170; x < 214; x += 2) {
      const base = Math.sin((x + image * 3) / 5) * 2;
      const h = Math.max(2, (6 + hasard() * 12 + base) * f * 1.5);
      r(x, 96 - h, 2, h, C.rouge);
      r(x, 96 - h * 0.7, 2, h * 0.7, C.braise);
      r(x, 96 - h * 0.4, 2, h * 0.4, C.flamme);
      if (f > 0.6 && hasard() < 0.4) r(x, 96 - h * 0.2, 2, h * 0.2, C.coeur);
    }
    r(170, 94, 44, 3, "#2a1a12"); // bûches
    for (let x = 172; x < 212; x += 6) r(x, 93, 3, 1, hasard() < f ? C.flamme : C.rouge);
    // lueur
    const g = ctx.createRadialGradient(192, 100, 4, 192, 120, 120 + 40 * f);
    g.addColorStop(0, `rgba(255,120,40,${0.28 * f})`);
    g.addColorStop(1, "rgba(255,120,40,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, L, H);
    if (f > 0.5 && hasard() < f * 0.6) particules.push({ x: 175 + hasard() * 34, y: 72, vx: (hasard() - 0.5) * 0.6, vy: -0.6 - hasard(), vie: 18, c: C.flamme });
  }

  // Pénombre autour, lumière chaude autour du foyer (plus forte quand l'atelier travaille).
  let voile = null;
  function eclairage() {
    if (!voile) {
      voile = document.createElement("canvas");
      voile.width = L; voile.height = H;
    }
    const v = voile.getContext("2d");
    v.globalCompositeOperation = "source-over";
    v.clearRect(0, 0, L, H);
    v.fillStyle = `rgba(8,5,4,${0.5 - 0.15 * feu})`;
    v.fillRect(0, 0, L, H);
    v.globalCompositeOperation = "destination-out";
    const lumiere = (x, y, rayon, force) => {
      const g = v.createRadialGradient(x, y, 0, x, y, rayon);
      g.addColorStop(0, `rgba(0,0,0,${force})`); g.addColorStop(1, "rgba(0,0,0,0)");
      v.fillStyle = g; v.fillRect(x - rayon, y - rayon, rayon * 2, rayon * 2);
    };
    lumiere(192, 104, 150 + 40 * feu + Math.random() * 4, 0.95);
    lumiere(105, 34, 50, 0.6);
    lumiere(297, 34, 50, 0.6);
    lumiere(317, 40, 36, 0.35);
    for (const a of agents.values()) if (a.actif > 0) lumiere(a.x, a.y - 10, 34, 0.7);
    ctx.drawImage(voile, 0, 0);
  }

  function dessinerTorches() {
    for (const x of [104, 296]) {
      r(x, 36, 3, 10, C.poutreClair);
      const h = 4 + Math.random() * 3;
      r(x - 1, 36 - h, 5, h, C.braise); r(x, 36 - h * 0.6, 3, h * 0.6, C.coeur);
      const g = ctx.createRadialGradient(x + 1, 32, 1, x + 1, 32, 26);
      g.addColorStop(0, "rgba(255,170,80,0.22)"); g.addColorStop(1, "rgba(255,170,80,0)");
      ctx.fillStyle = g; ctx.fillRect(x - 26, 6, 54, 54);
    }
  }

  // ——— Personnages ———
  // L'équipe livrée a des têtes choisies, pour qu'on les distingue en petit ; les autres sont tirées de leur nom.
  const APPARENCES = {
    principal: { peau: "#e8b58e", cheveux: "#c4501f", tunique: "#4a3a34", coiffe: "barbe" },
    codeur: { peau: "#f0c9a5", cheveux: "#e0b04a", tunique: "#4f7fb0", coiffe: "bandeau" },
    design: { peau: "#9c6644", cheveux: "#1d1d22", tunique: "#9a62b8", coiffe: "beret" },
    explorateur: { peau: "#c98e64", cheveux: "#4a2c18", tunique: "#4f9a72", coiffe: "chapeau" },
    git: { peau: "#e8b58e", cheveux: "#7d8794", tunique: "#5c6672", coiffe: "casque" },
    relecteur: { peau: "#f0c9a5", cheveux: "#e6e0d2", tunique: "#a8475a", coiffe: "lunettes" },
    testeur: { peau: "#7a4a2e", cheveux: "#2b1b12", tunique: "#c79a2e", coiffe: "visiere" },
  };
  function apparence(nom) {
    if (APPARENCES[nom]) return APPARENCES[nom];
    const h = hachage(nom);
    const pal = (liste, k) => liste[Math.abs(h >> k) % liste.length];
    return { peau: pal(C.peau, 1), cheveux: pal(C.cheveux, 3), tunique: pal(C.tuniques, 5), coiffe: "" };
  }
  // Détails de la tête, en [x, y, largeur, hauteur, couleur] sur la grille 12 × 20 du corps.
  const COIFFES = {
    barbe: [[4, 6, 5, 2, "#b5451b"], [5, 8, 3, 1, "#8f3413"]],
    bandeau: [[2, 2, 8, 1, "#c2381b"]],
    beret: [[2, 0, 8, 2, "#c2381b"], [1, 1, 3, 1, "#c2381b"]],
    chapeau: [[1, 2, 10, 1, "#8a6a43"], [3, 0, 6, 2, "#a5814f"]],
    casque: [[2, 0, 8, 3, "#8f99a6"], [2, 0, 8, 1, "#c3cbd4"], [2, 3, 2, 3, "#6d7179"]],
    lunettes: [[5, 4, 2, 1, "#3a3d43"], [7, 4, 3, 1, "#6ea3c9"]],
    visiere: [[4, 3, 6, 2, "#ffb347"], [2, 3, 2, 1, "#3a3d43"]],
  };
  function dessinerCoiffe(coiffe, x, y, sens) {
    for (const [i, j, l, h, c] of COIFFES[coiffe] || []) r(sens > 0 ? x + i : x + 12 - i - l, y + j, l, h, c);
  }

  // Le portrait d'un agent (tête et épaules, 14 × 13 pixels) en image, réutilisé dans toute l'interface.
  const portraits = new Map();
  function portrait(nom) {
    if (portraits.has(nom)) return portraits.get(nom);
    const petite = document.createElement("canvas");
    petite.width = 14; petite.height = 13;
    const sauve = ctx;
    ctx = petite.getContext("2d");
    const a = apparence(nom);
    const couleurs = couleursDe(a);
    for (const contour of [true, false]) sprite(CORPS.slice(0, 12), 1, 1, 1, couleurs, contour);
    dessinerCoiffe(a.coiffe, 1, 1, 1);
    ctx = sauve;
    const url = petite.toDataURL();
    portraits.set(nom, url);
    return url;
  }

  function creerAgent(nom, i, poste) {
    const h = hachage(nom);
    return {
      nom, poste, x: poste.x, y: poste.y, cibleX: poste.x, ...apparence(nom),
      tablier: nom === "principal" || poste.meuble === "enclume",
      actif: 0, regard: 1, bulle: null, action: "", cout: 0, etat: "au repos",
      decalage: (h >>> 0) % 37,
    };
  }

  // Personnage de 12 × 20, tourné vers la droite (miroir pour la gauche).
  // H cheveux, S peau, s peau ombrée, E œil, T tunique, t tunique ombrée, A tablier, B ceinture, P pantalon, K bottes.
  const CORPS = [
    "....HHHH....",
    "...HHHHHH...",
    "..HHHHHHHH..",
    "..HHSSSSSH..",
    "..HSSSSESS..",
    "..HsSSSSSS..",
    "...sSSSSS...",
    "....ssss....",
    "..tTTTTTTT..",
    ".ttTTTTTTTT.",
    ".ttTTTTTTTT.",
    ".stTTTTTTTS.",
    ".s.TTTTTT.S.",
    "...BBBBBB...",
    "...tTTTTT...",
    "...tTTTTT...",
  ];
  const JAMBES = [
    ["...PP..PP...", "...PP..PP...", "...PP..PP...", "..KKK..KKK.."],
    ["...PP...PP..", "..PP....PP..", "..PP....PP..", ".KKK....KKK."],
  ];
  const assombrir = (hex, f) => {
    const n = parseInt(hex.slice(1), 16);
    const c = (v) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, "0");
    return `#${c(n >> 16)}${c((n >> 8) & 255)}${c(n & 255)}`;
  };

  function sprite(lignes, x, y, sens, couleurs, contour) {
    lignes.forEach((ligne, j) => {
      for (let i = 0; i < ligne.length; i++) {
        const k = ligne[i];
        if (k === ".") continue;
        const px = sens > 0 ? x + i : x + ligne.length - 1 - i;
        if (contour) { ctx.fillStyle = "#120d0b"; ctx.fillRect(px - 1, y + j, 3, 1); ctx.fillRect(px, y + j - 1, 1, 3); }
        else r(px, y + j, 1, 1, couleurs[k]);
      }
    });
  }

  const couleursDe = (a) => ({
    H: a.cheveux, S: a.peau, s: assombrir(a.peau, 0.8), E: "#1a1210",
    T: a.tunique, t: assombrir(a.tunique, 0.72), A: "#6b5240", B: "#2e1f16", P: "#2f2a33", K: "#1c1512",
  });

  function dessinerAgent(a) {
    const travail = a.actif > 0;
    const t = image + a.decalage;
    const souffle = travail ? 0 : (Math.floor(t / 12) % 2);
    const x = Math.round(a.x) - 6, y = Math.round(a.y) - 20;
    const couleurs = couleursDe(a);
    const corps = a.tablier ? CORPS.map((l, j) => (j >= 9 && j <= 15 ? l.slice(0, 4) + "AAAA" + l.slice(8) : l)) : CORPS;
    const jambes = JAMBES[a.marche ? Math.floor(t / 2) % 2 : 0];
    // ombre au sol
    ctx.fillStyle = "rgba(0,0,0,0.4)"; ctx.fillRect(x + 1, y + 19, 10, 2);
    // contour, puis couleurs
    for (const contour of [true, false]) {
      sprite(jambes, x, y + 16, a.regard, couleurs, contour);
      sprite(corps, x, y + souffle, a.regard, couleurs, contour);
    }
    dessinerCoiffe(a.coiffe, x, y + souffle, a.regard);
    // clignement
    if ((t % 80) < 2 && !["lunettes", "visiere"].includes(a.coiffe)) r(a.regard > 0 ? x + 7 : x + 4, y + 4 + souffle, 1, 1, a.peau);
    // geste de travail
    const devant = a.regard > 0 ? x + 11 : x - 1;
    if (travail && a.poste.meuble === "enclume") {
      const haut = Math.floor(t / 3) % 2 === 0;
      r(devant, y + (haut ? 6 : 10), 1, 4, a.peau);
      r(devant + (a.regard > 0 ? -1 : -2), y + (haut ? 2 : 13), 4, 3, C.ferClair);
      r(devant + (a.regard > 0 ? -1 : -2), y + (haut ? 2 : 13), 4, 1, "#ffffff");
      if (!haut && Math.floor(t / 3) % 4 === 1) etincelles(a.x + 12 * a.regard, a.y - 16);
    } else if (travail) {
      const lev = Math.floor(t / 4) % 2;
      r(devant, y + 10 - lev * 2, 1, 3, a.peau);
      if (a.poste.meuble === "chevalet" && lev) r(devant + a.regard, y + 7, 1, 2, C.braise); // pinceau
    }
    // marqueur de travail au-dessus de la tête
    if (travail) {
      const h = Math.floor(t / 5) % 2;
      r(x + 5, y - 5 - h, 2, 2, C.braise); r(x + 5, y - 5 - h, 1, 1, C.coeur);
    }
  }

  function etincelles(x, y) {
    for (let i = 0; i < 5; i++) particules.push({ x, y, vx: (Math.random() - 0.5) * 2.4, vy: -Math.random() * 1.8, vie: 10 + Math.random() * 6, c: Math.random() < 0.5 ? C.coeur : C.flamme, gravite: 0.18 });
  }

  function dessinerParticules() {
    particules = particules.filter((p) => p.vie > 0);
    for (const p of particules) {
      p.x += p.vx; p.y += p.vy; p.vy += p.gravite || 0; p.vie--;
      r(p.x, p.y, 1, 1, p.c);
    }
  }

  function dessinerParchemins() {
    parchemins = parchemins.filter((p) => p.t < 1);
    for (const p of parchemins) {
      p.t += 0.06;
      const x = p.x0 + (p.x1 - p.x0) * p.t;
      const y = p.y0 + (p.y1 - p.y0) * p.t - Math.sin(p.t * Math.PI) * 30;
      r(x - 3, y - 2, 6, 4, C.papier); r(x - 3, y - 2, 1, 4, C.rouge); r(x + 2, y - 2, 1, 4, C.rouge);
      if (p.t >= 1 && p.alArrivee) p.alArrivee();
    }
  }

  // ——— Bulles et zones cliquables (DOM, pour un texte net) ———
  function placer(el, x, y) {
    el.style.left = `${(x / L) * 100}%`;
    el.style.top = `${(y / H) * 100}%`;
  }

  function bulle(nom, texte, { duree = 2600, genre = "", collante = false } = {}) {
    const a = agents.get(nom);
    if (!a) return;
    if (a.bulle) a.bulle.remove();
    const el = document.createElement("div");
    el.className = `bulle-pixel ${genre}`;
    el.textContent = texte;
    calque.appendChild(el);
    placer(el, a.x, a.y - 24);
    a.bulle = el;
    clearTimeout(a.minuteur);
    if (!collante) a.minuteur = setTimeout(() => { if (a.bulle === el) { el.remove(); a.bulle = null; } }, duree);
    return el;
  }

  function zonesCliquables() {
    calque.querySelectorAll(".zone-agent, .plaque").forEach((e) => e.remove());
    for (const a of agents.values()) {
      const zone = document.createElement("button");
      zone.type = "button";
      zone.className = "zone-agent";
      zone.dataset.nom = a.nom;
      zone.setAttribute("aria-label", `${a.nom} : ${a.etat}`);
      zone.addEventListener("click", () => fiche(a));
      calque.appendChild(zone);
      placer(zone, a.x - 8, a.y - 24);
      const plaque = document.createElement("span");
      plaque.className = "plaque";
      plaque.dataset.nom = a.nom;
      plaque.textContent = a.nom;
      calque.appendChild(plaque);
      placer(plaque, a.x, a.y + 2);
    }
  }

  function majPlaques() {
    for (const a of agents.values()) {
      const p = calque.querySelector(`.plaque[data-nom="${CSS.escape(a.nom)}"]`);
      if (p) p.classList.toggle("active", a.actif > 0);
      const z = calque.querySelector(`.zone-agent[data-nom="${CSS.escape(a.nom)}"]`);
      if (z) z.setAttribute("aria-label", `${a.nom} : ${a.etat}`);
    }
  }

  let ficheOuverte = null;
  function fiche(a) {
    ficheOuverte?.remove();
    const el = document.createElement("div");
    el.className = "fiche-agent";
    const m = Scene.membres.find((x) => x.nom === a.nom);
    el.innerHTML = `<b>${a.nom}</b><span class="etat-fiche ${a.actif > 0 ? "actif" : ""}">${a.etat}</span>
      <p>${m ? m.description.replace(/[<>&]/g, "") : "Reçoit ta demande, la découpe et la répartit."}</p>
      <dl><dt>Coût</dt><dd>${Scene.cout(a.nom)}</dd><dt>Dernière action</dt><dd>${(a.action || "–").replace(/[<>&]/g, "")}</dd></dl>
      <button type="button" class="bouton">Fermer</button>`;
    el.querySelector("button").addEventListener("click", () => { el.remove(); ficheOuverte = null; });
    calque.appendChild(el);
    placer(el, Math.min(Math.max(a.x, 70), L - 70), Math.max(a.y - 30, 60));
    ficheOuverte = el;
  }

  // ——— Boucle ———
  function dessiner() {
    image++;
    feu += (feuCible - feu) * 0.05;
    ctx.drawImage(fond, 0, 0);
    dessinerTorches();
    dessinerTableau();
    dessinerFeu();
    // meubles et personnages, du fond vers l'avant
    const elements = [];
    for (const a of agents.values()) {
      elements.push({ y: a.poste.y - 1, faire: () => dessinerMeuble(a.poste.meuble, a.poste.x, a.poste.y) });
      elements.push({ y: a.y, faire: () => dessinerAgent(a) });
    }
    elements.sort((p, q) => p.y - q.y).forEach((e) => e.faire());
    dessinerParticules();
    dessinerParchemins();
    eclairage();
    // les personnages au repos regardent parfois ailleurs
    if (image % 40 === 0) for (const a of agents.values()) if (!a.actif && Math.random() < 0.3) a.regard *= -1;
  }

  function tourner(t) {
    // Mouvement réduit : une image fixe, pas de boucle (même si la préférence change en cours de route).
    if (!visible || MOUVEMENT_REDUIT.matches) { boucle = null; if (visible) dessiner(); return; }
    if (t - dernier > 1000 / 12) { dernier = t; dessiner(); }
    boucle = requestAnimationFrame(tourner);
  }
  function relancer() {
    if (MOUVEMENT_REDUIT.matches) { dessiner(); return; }
    if (visible && !boucle) boucle = requestAnimationFrame(tourner);
  }

  // ——— Réactions aux événements de l'atelier ———
  const court = (t, n = 20) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
  function action(ev) {
    const detail = String(ev.detail || "").split("/").pop();
    switch (ev.outil) {
      case "Read": return `lit ${court(detail, 16)}`;
      case "Edit": case "MultiEdit": case "Write": return `écrit ${court(detail, 15)}`;
      case "Bash": return `$ ${court(String(ev.detail || "").split(/\s+/).slice(0, 2).join(" "), 18)}`;
      case "Grep": case "Glob": return `cherche ${court(detail, 13)}`;
      case "WebFetch": case "WebSearch": return "consulte le web";
      default: return court(ev.outil, 18);
    }
  }

  function etat(nom, actif, texte) {
    const a = agents.get(nom);
    if (!a) return;
    a.actif = Math.max(0, a.actif + (actif ? 1 : -1));
    a.etat = texte || (a.actif > 0 ? "au travail" : "au repos");
    majPlaques();
  }

  return {
    portrait,
    membres: [],
    cout: () => "–",

    init(canvas, couche) {
      toile = canvas; calque = couche;
      ctx = toile.getContext("2d");
      ctx.imageSmoothingEnabled = false;
      dessinerFond();
      MOUVEMENT_REDUIT.addEventListener("change", relancer);
    },

    equipe(membres) {
      this.membres = membres;
      const noms = ["principal", ...membres.map((m) => m.nom)];
      const anciens = agents;
      agents = new Map();
      let libre = 0;
      noms.forEach((nom, i) => {
        const poste = POSTES[nom] || { ...LIBRES[libre++ % LIBRES.length], meuble: "banc" };
        const a = anciens.get(nom) || creerAgent(nom, i, poste);
        a.poste = poste; a.x = poste.x; a.y = poste.y;
        agents.set(nom, a);
      });
      for (const [nom, a] of anciens) if (!agents.has(nom)) a.bulle?.remove();
      zonesCliquables();
      if (MOUVEMENT_REDUIT.matches || !visible) dessiner();
    },

    reinitialiser() {
      plan = [];
      particules = []; parchemins = [];
      for (const a of agents.values()) { a.actif = 0; a.etat = "au repos"; a.action = ""; a.bulle?.remove(); a.bulle = null; }
      feuCible = 0.35;
      majPlaques();
      if (MOUVEMENT_REDUIT.matches && visible) dessiner();
    },

    actifs(carte) {
      for (const a of agents.values()) { a.actif = carte.get(a.nom) || 0; a.etat = a.actif ? "au travail" : "au repos"; }
      majPlaques();
      relancer();
    },

    travail(oui) { feuCible = oui ? 1 : 0.35; if (!oui) for (const a of agents.values()) { a.actif = 0; a.etat = "au repos"; } majPlaques(); relancer(); },

    visible(oui) {
      visible = oui;
      if (oui) { dessiner(); relancer(); }
    },

    // `rejeu` : on reconstruit l'état sans animation ni bulle.
    evenement(ev, rejeu = false) {
      const b = (nom, texte, opts) => { if (!rejeu) bulle(nom, texte, opts); };
      switch (ev.type) {
        case "demande":
          plan = [];
          b("principal", ev.plan_seul ? "Je planifie…" : "Voyons ça !");
          if (!rejeu) etat("principal", true, "réfléchit");
          break;
        case "plan":
          plan = ev.taches.map((t) => t.etat);
          b("principal", ev.propose ? "Voici le plan !" : "Plan !", { genre: "vif" });
          break;
        case "tache":
          if (plan[ev.id - 1] !== undefined) plan[ev.id - 1] = ev.etat;
          break;
        case "delegation": {
          const de = agents.get(ev.agent) || agents.get("principal");
          const vers = agents.get(ev.vers);
          if (!vers) break;
          vers.action = ev.consigne || "";
          if (rejeu) break;
          etat(ev.vers, true, "au travail");
          if (MOUVEMENT_REDUIT.matches) { bulle(ev.vers, "OK !", { genre: "vif" }); break; }
          parchemins.push({ x0: de.x, y0: de.y - 14, x1: vers.x, y1: vers.y - 14, t: 0, alArrivee: () => bulle(ev.vers, "OK !", { genre: "vif" }) });
          break;
        }
        case "outil": {
          const a = agents.get(ev.agent);
          if (!a) break;
          a.action = action(ev);
          b(ev.agent, a.action, { duree: 2200 });
          break;
        }
        case "retour":
          if (!rejeu) etat(ev.agent, false, ev.erreur ? "a échoué" : "a fini");
          b(ev.agent, ev.erreur ? "Raté…" : "Fini !", { genre: ev.erreur ? "alerte" : "ok" });
          break;
        case "accord": {
          if (rejeu) break;
          const el = bulle(agents.has(ev.agent) ? ev.agent : "principal", ev.commande.startsWith("git push") ? "git push ?" : "J'ai besoin de toi", { collante: true, genre: "accord" });
          if (el) { el.dataset.accord = ev.id; el.title = `${ev.raison}\n${ev.commande}\n(répondre dans le fil)`; }
          break;
        }
        case "accord_rendu": {
          const el = calque.querySelector(`.bulle-pixel[data-accord="${ev.id}"]`);
          if (el) { el.textContent = ev.ok ? "Merci !" : "Compris."; el.classList.remove("accord"); setTimeout(() => el.remove(), 1800); }
          break;
        }
        case "refus":
          b(agents.has(ev.agent) ? ev.agent : "principal", "Refusé !", { genre: "alerte" });
          break;
        case "fin":
          b("principal", ev.erreur ? "Interrompu." : `Fini · ${String(ev.cout_usd?.toFixed?.(2) ?? "0").replace(".", ",")} $`, { duree: 4000, genre: "ok" });
          break;
        case "erreur":
          b("principal", "Aïe…", { genre: "alerte" });
          break;
        case "plafond":
          b("principal", "Plafond atteint !", { genre: "alerte", duree: 4000 });
          break;
        case "nouvelle":
          this.reinitialiser();
          break;
      }
      if (!rejeu) relancer();
    },
  };
})();

window.Scene = Scene;
