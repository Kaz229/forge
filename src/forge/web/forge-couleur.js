// Coloration du code, ligne par ligne, selon le langage du fichier. Volontairement petite : assez pour
// lire un diff, pas un analyseur. Limite connue : une chaîne ou un commentaire sur plusieurs lignes
// n'est coloré que sur sa première ligne.
"use strict";

const Couleur = (() => {
  const EXTENSIONS = {
    py: "python", pyi: "python", js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "js", tsx: "js", json: "json",
    css: "css", scss: "css", html: "html", htm: "html", xml: "html", svg: "html", vue: "html", md: "markdown",
    sh: "shell", bash: "shell", zsh: "shell", kt: "kotlin", kts: "kotlin", java: "kotlin", sql: "sql",
    toml: "toml", ini: "toml", cfg: "toml", yml: "toml", yaml: "toml",
  };
  const ALIAS = { python: "python", javascript: "js", typescript: "js", kotlin: "kotlin", shell: "shell", console: "shell", markdown: "markdown" };
  const NOMS = { python: "Python", js: "JavaScript", json: "JSON", css: "CSS", html: "HTML", markdown: "Markdown", shell: "Shell", kotlin: "Kotlin", sql: "SQL", toml: "Config" };

  const mots = (liste) => `\\b(?:${liste.split(" ").join("|")})\\b`;
  const CHAINE = String.raw`"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?`;
  const NOMBRE = String.raw`\b\d[\d_]*(?:\.\d+)?\b`;
  const APPEL = String.raw`\b[A-Za-z_]\w*(?=\()`;
  // Chaque langage : [classe, motif], du plus prioritaire au moins prioritaire.
  const REGLES = {
    python: [["com", "#.*"], ["cha", String.raw`\b[rbfuRBFU]{0,2}(?:"""[^]*|'''[^]*)|\b[rbfuRBFU]{1,2}(?=["'])|` + CHAINE], ["mot", mots("and as assert async await break class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield None True False self")], ["fon", String.raw`@[\w.]+|` + APPEL], ["nom", NOMBRE]],
    js: [["com", String.raw`\/\/.*|\/\*.*?(?:\*\/|$)`], ["cha", CHAINE + "|`(?:\\\\.|[^`\\\\])*`?"], ["mot", mots("as async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof interface let new null of return static super switch this throw true try type typeof undefined var void while yield")], ["fon", APPEL], ["nom", NOMBRE]],
    kotlin: [["com", String.raw`\/\/.*|\/\*.*?(?:\*\/|$)`], ["cha", CHAINE], ["mot", mots("abstract as break by class companion const continue data do else enum extends false final for fun if implements import in interface internal is lateinit new null object open override package private protected public return sealed static super suspend this throw true try val var void when while")], ["fon", String.raw`@\w+|` + APPEL], ["nom", NOMBRE]],
    json: [["fon", String.raw`"(?:\\.|[^"\\])*"(?=\s*:)`], ["cha", CHAINE], ["mot", mots("true false null")], ["nom", NOMBRE]],
    css: [["com", String.raw`\/\*.*?(?:\*\/|$)`], ["cha", CHAINE], ["mot", String.raw`@[\w-]+|!important`], ["fon", String.raw`--[\w-]+|\b[a-z-]+(?=\s*:\s)`], ["nom", String.raw`#[0-9a-fA-F]{3,8}\b|-?\b\d*\.?\d+(?:px|em|rem|%|s|ms|vh|vw|fr|deg|ch)?`]],
    html: [["com", "<!--.*?(?:-->|$)"], ["mot", String.raw`<\/?[\w:-]+|\/?>`], ["cha", CHAINE], ["fon", String.raw`\b[\w:-]+(?==)`]],
    markdown: [["mot", "^#{1,6} .*"], ["cha", "`[^`]*`"], ["fon", String.raw`\*\*[^*]+\*\*|\[[^\]]*\]\([^)]*\)`], ["nom", String.raw`^\s*(?:[-*+]|\d+\.)(?=\s)`]],
    shell: [["com", String.raw`(?:^|(?<=\s))#.*`], ["cha", CHAINE], ["mot", mots("if then else elif fi for in do done while case esac function return export local")], ["fon", String.raw`\$\{?\w+\}?|(?<=\s)--?[\w-]+`], ["nom", NOMBRE]],
    sql: [["com", "--.*"], ["cha", CHAINE], ["mot", "(?:" + mots("select from where join left right inner outer full cross on group order by having limit as and or not in is null case when then else end with union all distinct insert into values update set delete create table view partition over between like") + ")"], ["fon", APPEL], ["nom", NOMBRE]],
    toml: [["com", "#.*"], ["cha", CHAINE], ["mot", String.raw`^\s*\[.*\]\s*$|` + mots("true false")], ["fon", String.raw`^\s*(?:- )?[\w.-]+(?=\s*[=:])`], ["nom", NOMBRE]],
  };
  const MOTEURS = {};
  function moteur(langue) {
    if (!REGLES[langue]) return null;
    return (MOTEURS[langue] ||= new RegExp(REGLES[langue].map(([, m]) => `(${m.replace(/(?<!\\)\((?!\?)/g, "(?:")})`).join("|"), langue === "sql" ? "gi" : "g"));
  }

  const echapper = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function langueDe(chemin) {
    const nom = String(chemin || "").split("/").pop().toLowerCase();
    if (nom === "dockerfile" || nom === "makefile") return "shell";
    return nom.includes(".") ? EXTENSIONS[nom.split(".").pop()] || null : null;
  }
  const langueNommee = (nom) => ALIAS[nom] || EXTENSIONS[nom] || (REGLES[nom] ? nom : null);

  // Rend du HTML sûr : chaque morceau est échappé, coloré ou non.
  function ligne(code, langue) {
    const m = moteur(langue);
    if (!m || code.length > 2000) return echapper(code);
    let html = "", fin = 0;
    for (const t of code.matchAll(m)) {
      if (!t[0]) continue;
      const i = t.slice(1).findIndex((g) => g !== undefined);
      html += echapper(code.slice(fin, t.index)) + `<i class="c-${REGLES[langue][i][0]}">${echapper(t[0])}</i>`;
      fin = t.index + t[0].length;
    }
    return html + echapper(code.slice(fin));
  }
  const bloc = (code, langue) => code.split("\n").map((l) => ligne(l, langue)).join("\n");

  return { langueDe, langueNommee, nomLangue: (l) => NOMS[l] || "", ligne, bloc };
})();

if (typeof module !== "undefined") module.exports = Couleur;
else window.Couleur = Couleur;
