// Forge : petit moteur markdown pour le fil (titres, listes, tableaux GFM, code, liens, citations).
// Rendu sûr : tout le texte est échappé, seules les balises écrites ici sortent ;
// liens limités à http(s) et mailto, images jamais chargées (lien vers l'adresse à la place).
// Fonction pure du texte entier : un bloc de code pas encore fermé s'affiche comme code jusqu'au bout.
// Testable avec node : `const Markdown = require("./forge-markdown.js")`.
"use strict";

const Markdown = (() => {
  const ECHAPPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const echapper = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ECHAPPES[c]);
  const SENTINELLE = "\u0000";
  const ADRESSE_SURE = /^(?:https?:\/\/|mailto:)/i;

  // ——— En ligne ———
  // Les morceaux déjà rendus (code, liens) sont mis de côté sous un jeton \0n\0
  // pour que l'italique ou le gras ne les touchent pas.
  function enLigne(texte, reserve) {
    const racine = !reserve;
    if (racine) { reserve = []; texte = String(texte ?? "").replaceAll(SENTINELLE, ""); }
    const garder = (html) => `${SENTINELLE}${reserve.push(html) - 1}${SENTINELLE}`;

    let t = texte
      // Code en ligne : contenu pris tel quel.
      .replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, __, code) => {
        const c = /^ .* $/.test(code) && code.trim() ? code.slice(1, -1) : code;
        return garder(`<code>${echapper(c)}</code>`);
      })
      // Échappements markdown : \* reste une étoile.
      .replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, (_, c) => garder(echapper(c)))
      // <https://…> et <mailto:…>
      .replace(/<((?:https?:\/\/|mailto:)[^\s<>]+)>/gi, (_, url) => garder(lien(url, echapper(url))))
      // [texte](adresse "titre") et ![alt](adresse) : une image n'est jamais chargée.
      // Le libellé exclut « [ » : chaque essai s'arrête au crochet suivant, balayage linéaire.
      .replace(/(!?)\[([^[\]\n]*)\]\(\s*<?((?:[^\s()<>]|\([^\s()<>]*\))*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g,
        (_, image, libelle, url) => {
          const contenu = image ? echapper(libelle || url) : enLigne(libelle, reserve);
          return garder(lien(url, contenu || echapper(url), image ? "image" : ""));
        })
      // Adresses nues.
      .replace(/\bhttps?:\/\/[^\s<>\u0000]*[^\s<>\u0000.,:;"'!?*_~)\]]/gi, (url) => garder(lien(url, echapper(url))));

    t = echapper(t);
    t = entourer(t, "***", "<strong><em>", "</em></strong>");
    t = entourer(t, "**", "<strong>", "</strong>");
    // __gras__ mais pas __init__.py ni module.__name__ : collé à un mot ou à un point, il reste littéral.
    t = entourer(t, "__", "<strong>", "</strong>", (c) => c === undefined || !/[\w.]/.test(c));
    t = entourer(t, "~~", "<del>", "</del>");
    t = t
      .replace(/\*(?=[^\s*])([^*]*?[^\s*])\*/g, "<em>$1</em>")
      .replace(/(^|[^\w])_(?=[^\s_])([^_]*?[^\s_])_(?!\w)/g, "$1<em>$2</em>");

    if (!racine) return t;
    // Les jetons peuvent en contenir d'autres (lien avec du code dans son texte).
    const jeton = new RegExp(`${SENTINELLE}(\\d+)${SENTINELLE}`, "g");
    for (let tours = 0; t.includes(SENTINELLE) && tours < 10; tours++) t = t.replace(jeton, (_, n) => reserve[n] ?? "");
    return t.replaceAll(SENTINELLE, "");
  }

  // Équivalent linéaire de /M(?=\S)([\s\S]*?\S)M/g : une regex paresseuse rebalaie tout le reste
  // du texte à chaque ouvrant sans fermant (quadratique sur « **a **a … »).
  // `borne(c)` dit si le caractère juste avant l'ouvrant ou juste après le fermant est admis.
  function entourer(t, marque, debut, fin, borne = () => true) {
    const n = marque.length;
    const blanc = (c) => c === undefined || /\s/.test(c);
    const ouvrant = (o) => !blanc(t[o + n]) && borne(t[o - 1]);
    const fermant = (f) => !blanc(t[f - 1]) && borne(t[f + n]);
    let sortie = "", p = 0;
    for (;;) {
      let o = t.indexOf(marque, p);
      while (o !== -1 && !ouvrant(o)) o = t.indexOf(marque, o + 1);
      if (o === -1) break;
      // Les fermants possibles d'un ouvrant le sont aussi des suivants : sans fermant ici, plus aucun.
      let f = t.indexOf(marque, o + n + 1);
      while (f !== -1 && !fermant(f)) f = t.indexOf(marque, f + 1);
      if (f === -1) break;
      sortie += t.slice(p, o) + debut + t.slice(o + n, f) + fin;
      p = f + n;
    }
    return sortie + t.slice(p);
  }

  function lien(url, contenu, classe = "") {
    if (!ADRESSE_SURE.test(url)) return contenu; // javascript:, data:, chemins relatifs… : texte seul
    const c = classe ? ` class="${classe}"` : "";
    return `<a href="${echapper(url)}"${c} target="_blank" rel="noopener noreferrer">${contenu}</a>`;
  }

  // ——— Blocs ———
  const RE = {
    clot: /^( {0,3})(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/,
    titre: /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/,
    regle: /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/,
    citation: /^ {0,3}>/,
    puce: /^( *)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*)|[ \t]*$)/,
    separateur: /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/,
  };
  const indentation = (l) => l.match(/^ */)[0].length;
  const vide = (l) => !l.trim();
  const debutTableau = (lignes, i) =>
    i + 1 < lignes.length && lignes[i].includes("|") && RE.separateur.test(lignes[i + 1]) && lignes[i + 1].includes("-")
    && (lignes[i + 1].includes("|") || cellules(lignes[i]).length === 1);
  const debutBloc = (lignes, i) => {
    const l = lignes[i];
    return RE.clot.test(l) || RE.titre.test(l) || RE.regle.test(l) || RE.citation.test(l) || RE.puce.test(l) || debutTableau(lignes, i);
  };

  // Au-delà de cette profondeur (citations, listes imbriquées), le reste devient du texte :
  // la récursion de `blocs` ne peut plus déborder la pile.
  const PROFONDEUR_MAX = 20;

  function blocs(lignes, profondeur = 0) {
    if (profondeur > PROFONDEUR_MAX) {
      const texte = lignes.filter((l) => !vide(l)).map((l) => enLigne(l.trim()));
      return texte.length ? `<p>${texte.join("<br>")}</p>` : "";
    }
    let html = "";
    let i = 0;
    while (i < lignes.length) {
      const l = lignes[i];
      let m;
      if (vide(l)) { i++; continue; }

      if ((m = l.match(RE.clot))) {
        const [, retrait, barriere, langue] = m;
        const fin = new RegExp(`^ {0,3}${barriere[0] === "`" ? "`" : "~"}{${barriere.length},}[ \\t]*$`);
        const code = [];
        i++;
        while (i < lignes.length && !fin.test(lignes[i])) {
          code.push(lignes[i].replace(new RegExp(`^ {0,${retrait.length}}`), ""));
          i++;
        }
        const ferme = i < lignes.length;
        i++;
        html += blocCode(code.join("\n"), langue, ferme);
        continue;
      }
      if ((m = l.match(RE.titre))) {
        const niveau = m[1].length;
        // # → h3 : la page a déjà ses h1, h2 ; le fil reste sous eux.
        html += `<h${Math.min(niveau + 2, 6)} class="md-titre niveau-${niveau}">${enLigne(m[2] || "")}</h${Math.min(niveau + 2, 6)}>`;
        i++;
        continue;
      }
      if (RE.regle.test(l)) { html += "<hr>"; i++; continue; }
      if (RE.citation.test(l)) {
        const contenu = [];
        while (i < lignes.length && RE.citation.test(lignes[i])) contenu.push(lignes[i++].replace(/^ {0,3}> ?/, ""));
        html += `<blockquote>${blocs(contenu, profondeur + 1)}</blockquote>`;
        continue;
      }
      if (debutTableau(lignes, i)) { i = tableau(lignes, i, (h) => { html += h; }); continue; }
      if (RE.puce.test(l)) { i = liste(lignes, i, (h) => { html += h; }, profondeur); continue; }

      // Paragraphe : un saut de ligne simple reste un saut de ligne (habitude des messages).
      const para = [l.trim()];
      i++;
      while (i < lignes.length && !vide(lignes[i]) && !debutBloc(lignes, i)) para.push(lignes[i++].trim());
      html += `<p>${para.map((p) => enLigne(p)).join("<br>")}</p>`;
    }
    return html;
  }

  function blocCode(code, langue, ferme) {
    const nom = (langue || "").replace(/[^\w+#.-]/g, "").slice(0, 24).toLowerCase();
    const classe = nom ? ` class="langue-${nom}"` : "";
    const etiquette = nom ? ` data-langue="${echapper(nom)}"` : "";
    return `<pre class="md-code${ferme ? "" : " ouvert"}"${etiquette}><code${classe}>${echapper(code)}</code></pre>`;
  }

  // Découpe une ligne de tableau sur les | qui ne sont ni échappés ni dans du code.
  function cellules(ligne) {
    let l = ligne.trim();
    if (l.startsWith("|")) l = l.slice(1);
    if (l.endsWith("|") && !l.endsWith("\\|")) l = l.slice(0, -1);
    const sortie = [];
    let courant = "", dansCode = 0;
    for (let k = 0; k < l.length; k++) {
      const c = l[k];
      if (c === "\\" && l[k + 1] === "|") { courant += "|"; k++; continue; }
      if (c === "`") {
        let n = 1;
        while (l[k + n] === "`") n++;
        if (!dansCode) dansCode = n; else if (dansCode === n) dansCode = 0;
        courant += "`".repeat(n);
        k += n - 1;
        continue;
      }
      if (c === "|" && !dansCode) { sortie.push(courant.trim()); courant = ""; continue; }
      courant += c;
    }
    sortie.push(courant.trim());
    return sortie;
  }

  function tableau(lignes, i, ecrire) {
    const entete = cellules(lignes[i]);
    const alignements = cellules(lignes[i + 1]).map((d) =>
      d.startsWith(":") && d.endsWith(":") ? "center" : d.endsWith(":") ? "right" : d.startsWith(":") ? "left" : "");
    const style = (k) => (alignements[k] ? ` style="text-align:${alignements[k]}"` : "");
    let html = `<thead><tr>${entete.map((c, k) => `<th${style(k)}>${enLigne(c)}</th>`).join("")}</tr></thead><tbody>`;
    i += 2;
    while (i < lignes.length && !vide(lignes[i]) && lignes[i].includes("|") && !RE.clot.test(lignes[i])) {
      const ligne = cellules(lignes[i++]);
      html += `<tr>${entete.map((_, k) => `<td${style(k)}>${enLigne(ligne[k] ?? "")}</td>`).join("")}</tr>`;
    }
    ecrire(`<div class="md-tableau" tabindex="0" role="region" aria-label="Tableau"><table>${html}</tbody></table></div>`);
    return i;
  }

  function liste(lignes, i, ecrire, profondeur) {
    const premiere = lignes[i].match(RE.puce);
    const base = premiere[1].length;
    const ordonnee = /\d/.test(premiere[2]);
    const signe = ordonnee ? premiere[2].slice(-1) : premiere[2];
    const items = [];
    let aere = false;
    // Item frère : même genre de marque, au même retrait (à un espace près).
    const memeListe = (l) => {
      const m = l.match(RE.puce);
      if (!m || RE.regle.test(l) || indentation(l) > base + 1 || indentation(l) < base) return false;
      return /\d/.test(m[2]) === ordonnee && (ordonnee ? m[2].slice(-1) : m[2]) === signe;
    };

    while (i < lignes.length && memeListe(lignes[i])) {
      const m = lignes[i].match(RE.puce);
      const finMarque = m[1].length + m[2].length;
      const espaces = lignes[i].slice(finMarque).match(/^ */)[0].length;
      const retraitContenu = finMarque + (espaces >= 1 && espaces <= 4 ? espaces : 1);
      const contenu = [m[3] ?? ""];
      const item = { numero: ordonnee ? parseInt(m[2], 10) : null, contenu };
      i++;
      while (i < lignes.length) {
        const l = lignes[i];
        if (vide(l)) {
          // Ligne vide : l'item continue seulement si la suite est en retrait.
          let j = i + 1;
          while (j < lignes.length && vide(lignes[j])) j++;
          if (j < lignes.length && indentation(lignes[j]) > base && !(RE.puce.test(lignes[j]) && indentation(lignes[j]) <= base + 1)) {
            for (; i < j; i++) contenu.push("");
            aere = true;
            continue;
          }
          if (j < lignes.length && memeListe(lignes[j])) { i = j; aere = true; }
          break;
        }
        const retrait = indentation(l);
        if (retrait > base + 1 || (retrait > base && !RE.puce.test(l))) {
          contenu.push(l.slice(Math.min(retrait, retraitContenu)));
          i++;
          continue;
        }
        // Continuation paresseuse d'un paragraphe.
        if (!debutBloc(lignes, i) && !vide(contenu[contenu.length - 1])) { contenu.push(l.trim()); i++; continue; }
        break;
      }
      items.push(item);
    }

    // Liste aérée (lignes vides entre les items) : chaque item garde ses paragraphes.
    const balise = ordonnee ? "ol" : "ul";
    const debut = ordonnee && items[0].numero !== 1 ? ` start="${items[0].numero}"` : "";
    const html = items.map((item) => {
      let contenu = item.contenu;
      let caseACocher = "";
      const c = contenu[0].match(/^\[([ xX])\][ \t]+(.*)$/);
      if (c) {
        const coche = c[1] !== " ";
        caseACocher = `<input type="checkbox" disabled${coche ? " checked" : ""} aria-label="${coche ? "fait" : "à faire"}"> `;
        contenu = [c[2], ...contenu.slice(1)];
      }
      let rendu = blocs(contenu, profondeur + 1);
      if (!aere) rendu = rendu.replace(/^<p>([\s\S]*?)<\/p>/, "$1");
      return `<li${c ? ' class="tache"' : ""}>${caseACocher}${rendu}</li>`;
    }).join("");
    ecrire(`<${balise}${debut}>${html}</${balise}>`);
    return i;
  }

  /** Markdown → chaîne HTML sûre (à placer dans innerHTML). */
  function rendre(texte) {
    const propre = String(texte ?? "").replaceAll(SENTINELLE, "").replace(/\r\n?/g, "\n").replace(/\t/g, "    ");
    return blocs(propre.split("\n"));
  }

  return { rendre, enLigne: (texte) => enLigne(texte), echapper };
})();

if (typeof module !== "undefined" && module.exports) module.exports = Markdown;
