// Tests du moteur markdown du fil (src/forge/web/forge-markdown.js).
// Lancer : node --test tests/web/  (aussi lancé par `uv run pytest` via tests/test_markdown_node.py)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Markdown = require("../../src/forge/web/forge-markdown.js");
const { rendre, enLigne } = Markdown;

// Aucune balise ni attribut dangereux ne doit sortir, quelle que soit l'entrée.
function sansDanger(html) {
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /<img/i);
  assert.doesNotMatch(html, /<iframe/i);
  // Attributs on…= seulement cherchés dans les vraies balises (le texte échappé peut les contenir).
  for (const [balise] of html.matchAll(/<[a-z][^>]*>/gi)) assert.doesNotMatch(balise, /\son\w+\s*=/i, balise);
  assert.doesNotMatch(html, /href="(?!https?:\/\/|mailto:)/i, "href non sûr");
  // Toute balise produite fait partie de la liste connue.
  for (const [, nom] of html.matchAll(/<\/?([a-z0-9]+)/gi)) {
    assert.ok(
      ["p", "br", "strong", "em", "del", "code", "pre", "a", "ul", "ol", "li", "input", "blockquote", "hr",
        "h3", "h4", "h5", "h6", "div", "table", "thead", "tbody", "tr", "th", "td"].includes(nom.toLowerCase()),
      `balise inattendue <${nom}>`);
  }
  return html;
}

function chrono(texte, maxMs = 1000) {
  const debut = performance.now();
  const html = rendre(texte);
  const duree = performance.now() - debut;
  assert.ok(duree < maxMs, `rendu en ${duree.toFixed(0)} ms (> ${maxMs} ms)`);
  return html;
}

// ——— Blocs ———

test("titres : # → h3, ## → h4, sans espace ce n'est pas un titre", () => {
  assert.equal(rendre("# Titre"), '<h3 class="md-titre niveau-1">Titre</h3>');
  assert.equal(rendre("## Sous **titre** ##"), '<h4 class="md-titre niveau-2">Sous <strong>titre</strong></h4>');
  assert.match(rendre("###### six"), /^<h6 class="md-titre niveau-6">six<\/h6>$/);
  assert.equal(rendre("#hashtag"), "<p>#hashtag</p>");
});

test("gras, italique, barré, gras+italique", () => {
  assert.equal(rendre("**g** *i* _i2_ __g2__ ~~b~~ ***gi***"),
    "<p><strong>g</strong> <em>i</em> <em>i2</em> <strong>g2</strong> <del>b</del> <strong><em>gi</em></strong></p>");
});

test("noms dunder (__init__.py, module.__name__) : pas de gras", () => {
  assert.equal(rendre("voir __init__.py et __main__.py"), "<p>voir __init__.py et __main__.py</p>");
  assert.equal(rendre("lire module.__name__ ici"), "<p>lire module.__name__ ici</p>");
  assert.equal(rendre("a__b__c"), "<p>a__b__c</p>");
  assert.equal(rendre("du __gras__ ici"), "<p>du <strong>gras</strong> ici</p>");
});

test("listes imbriquées", () => {
  assert.equal(rendre("- a\n  - b\n    - c\n- d"),
    "<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>");
});

test("listes numérotées, départ conservé, liste aérée", () => {
  assert.equal(rendre("1. x\n2. y"), "<ol><li>x</li><li>y</li></ol>");
  assert.equal(rendre("3. x\n4. y"), '<ol start="3"><li>x</li><li>y</li></ol>');
  assert.equal(rendre("1. a\n\n2. b"), "<ol><li><p>a</p></li><li><p>b</p></li></ol>");
  assert.equal(rendre("1. a\n   - b"), "<ol><li>a<ul><li>b</li></ul></li></ol>");
});

test("cases à cocher", () => {
  const html = rendre("- [ ] à faire\n- [x] fait\n- [X] aussi");
  assert.equal((html.match(/<input type="checkbox" disabled/g) || []).length, 3);
  assert.equal((html.match(/ checked/g) || []).length, 2);
  assert.match(html, /<li class="tache"><input type="checkbox" disabled aria-label="à faire"> à faire<\/li>/);
});

test("tableau GFM : alignements, | échappé, | dans du code", () => {
  const html = rendre("| a | b | c | d |\n|:--|:-:|--:|---|\n| 1 \\| 2 | `x|y` | z | |");
  assert.match(html, /^<div class="md-tableau"[^>]*><table><thead>/);
  assert.match(html, /<th style="text-align:left">a<\/th><th style="text-align:center">b<\/th><th style="text-align:right">c<\/th><th>d<\/th>/);
  assert.match(html, /<td style="text-align:left">1 \| 2<\/td>/);
  assert.match(html, /<td style="text-align:center"><code>x\|y<\/code><\/td>/);
  assert.equal((html.match(/<td/g) || []).length, 4, "4 cellules, ni plus ni moins");
});

test("tableau : HTML dans une cellule échappé", () => {
  const html = sansDanger(rendre("| a |\n|---|\n| <img src=x onerror=alert(1)> |"));
  assert.match(html, /<td>&lt;img src=x onerror=alert\(1\)&gt;<\/td>/);
});

test("code en ligne avec * et _ reste littéral", () => {
  assert.equal(enLigne("`a*b*c_d_e` et `**x**`"), "<code>a*b*c_d_e</code> et <code>**x**</code>");
  assert.equal(enLigne("``a ` b``"), "<code>a ` b</code>");
});

test("bloc de code avec langue : markdown et HTML restent littéraux", () => {
  const html = rendre("```js\n# pas titre\n<script>alert(1)</script>\n**x** _y_\n- z\n```\naprès");
  sansDanger(html);
  assert.equal(html,
    '<pre class="md-code" data-langue="js"><code class="langue-js"># pas titre\n&lt;script&gt;alert(1)&lt;/script&gt;\n**x** _y_\n- z</code></pre><p>après</p>');
});

test("langue de bloc nettoyée (pas d'injection d'attribut)", () => {
  const html = sansDanger(rendre('```js"onclick="x\ncode\n```'));
  assert.match(html, /^<pre class="md-code" data-langue="[\w+#.-]*"><code class="langue-[\w+#.-]*">code<\/code><\/pre>$/);
});

test("bloc de code non fermé : code jusqu'au bout, marqué ouvert", () => {
  assert.equal(rendre("avant\n```py\nprint(1)\n# x"),
    '<p>avant</p><pre class="md-code ouvert" data-langue="py"><code class="langue-py">print(1)\n# x</code></pre>');
});

test("citation", () => {
  assert.equal(rendre("> cite\n> **g**"), "<blockquote><p>cite<br><strong>g</strong></p></blockquote>");
  assert.equal(rendre("> > double"), "<blockquote><blockquote><p>double</p></blockquote></blockquote>");
});

test("ligne de séparation", () => {
  assert.equal(rendre("---"), "<hr>");
  assert.equal(rendre("* * *"), "<hr>");
  assert.equal(rendre("a\n\n___\n\nb"), "<p>a</p><hr><p>b</p>");
});

test("paragraphe : saut de ligne simple → <br>", () => {
  assert.equal(rendre("a\nb\n\nc"), "<p>a<br>b</p><p>c</p>");
});

// ——— Liens ———

test("liens http(s) et mailto acceptés, nouvel onglet", () => {
  assert.equal(enLigne("[a](https://x.fr)"), '<a href="https://x.fr" target="_blank" rel="noopener noreferrer">a</a>');
  assert.equal(enLigne("[m](mailto:a@b.fr)"), '<a href="mailto:a@b.fr" target="_blank" rel="noopener noreferrer">m</a>');
  assert.equal(enLigne("<https://x.fr/a>"), '<a href="https://x.fr/a" target="_blank" rel="noopener noreferrer">https://x.fr/a</a>');
  assert.match(enLigne("voir http://x.fr/a_b_c."), /<a href="http:\/\/x.fr\/a_b_c"[^>]*>http:\/\/x.fr\/a_b_c<\/a>\.$/);
  assert.equal(enLigne("[x `c` y](https://a.fr)"), '<a href="https://a.fr" target="_blank" rel="noopener noreferrer">x <code>c</code> y</a>');
});

test("schémas dangereux refusés (casse mixte, espaces, entités, encodage)", () => {
  const entrees = [
    "[a](javascript:alert(1))", "[a](JaVaScRiPt:alert(1))", "[a]( javascript:alert(1))", "[a](  JAVASCRIPT:x)",
    "[a](data:text/html,<script>alert(1)</script>)", "[a](DATA:text/html;base64,PHNjcmlwdD4=)",
    "[a](vbscript:msgbox(1))", "[a](VbScRiPt:x)", "[a](&#106;avascript:alert(1))", "[a](&#x6A;avascript:x)",
    "[a](java%0ascript:x)", "[a](java\tscript:x)", "<javascript:alert(1)>", "![i](javascript:alert(1))",
    "[a](//evil.fr)", "[a](/chemin/relatif)",
  ];
  for (const e of entrees) {
    const html = sansDanger(rendre(e));
    assert.doesNotMatch(html, /<a /, `aucun lien pour ${e}`);
  }
});

test("image jamais chargée : lien vers l'adresse", () => {
  const html = sansDanger(rendre("![chat](https://x.fr/chat.png)"));
  assert.equal(html, '<p><a href="https://x.fr/chat.png" class="image" target="_blank" rel="noopener noreferrer">chat</a></p>');
});

// ——— Injection ———

test("HTML brut échappé : <script>, <img onerror>", () => {
  const html = sansDanger(rendre("<script>alert(1)</script> <img src=x onerror=alert(1)> <a href=javascript:x>y</a>"));
  assert.equal(html, "<p>&lt;script&gt;alert(1)&lt;/script&gt; &lt;img src=x onerror=alert(1)&gt; &lt;a href=javascript:x&gt;y&lt;/a&gt;</p>");
});

test("URL de lien qui tente de casser les guillemets (\" ' >)", () => {
  const entrees = [
    '[a](https://x.fr/"onmouseover="alert(1))',
    "[a](https://x.fr/'onmouseover='alert(1))",
    "[a](https://x.fr/\"><script>alert(1)</script>)",
    '[a](<https://x.fr/"> "titre")',
    '<https://x.fr/"onmouseover="alert(1)>',
    'https://x.fr/"onmouseover="alert(1)',
    '![a"onerror="alert(1)](https://x.fr/i.png)',
  ];
  for (const e of entrees) {
    const html = sansDanger(rendre(e));
    // Dans chaque <a …>, aucun guillemet brut à l'intérieur d'une valeur d'attribut.
    for (const [balise] of html.matchAll(/<a [^>]*>/g)) {
      assert.match(balise, /^<a href="[^"<>]*"(?: class="image")? target="_blank" rel="noopener noreferrer">$/, `${e} → ${balise}`);
    }
  }
});

test("texte déjà échappé : pas de double décodage", () => {
  assert.equal(rendre("&lt;script&gt;alert(1)&lt;/script&gt; &amp;lt;"),
    "<p>&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt; &amp;amp;lt;</p>");
  assert.equal(rendre("`&lt;b&gt;`"), "<p><code>&amp;lt;b&amp;gt;</code></p>");
});

test("caractère sentinelle \\0 dans l'entrée : sans effet", () => {
  sansDanger(rendre("\u00000\u0000 `<script>` \u00001\u0000"));
  assert.equal(rendre("\u00000\u0000 x"), "<p>0 x</p>");
});

test("tâches du plan : enLigne échappe et met en forme", () => {
  assert.equal(enLigne("Corriger `garde.py` <b>vite</b> **maintenant**"),
    "Corriger <code>garde.py</code> &lt;b&gt;vite&lt;/b&gt; <strong>maintenant</strong>");
  assert.equal(enLigne(null), "");
  assert.equal(enLigne(undefined), "");
});

// ——— Faux positifs ———

test("chemins et snake_case : pas d'italique", () => {
  assert.equal(rendre("src/forge/serveur.py:12"), "<p>src/forge/serveur.py:12</p>");
  assert.equal(rendre("snake_case_nom et a_b_c et FORGE_RACINE"), "<p>snake_case_nom et a_b_c et FORGE_RACINE</p>");
  assert.equal(rendre("voir tests/test_serveur.py et src/forge/web/forge_markdown.js"),
    "<p>voir tests/test_serveur.py et src/forge/web/forge_markdown.js</p>");
  assert.equal(rendre("2 * 3 * 4"), "<p>2 * 3 * 4</p>");
});

// ——— Limites ———

test("textes vides", () => {
  assert.equal(rendre(""), "");
  assert.equal(rendre("   \n\n  "), "");
  assert.equal(rendre(null), "");
  assert.equal(rendre(undefined), "");
});

test("texte long ordinaire (≈ 200 000 caractères) : rapide", () => {
  const bloc = "## Titre\n\nDu **gras**, du `code`, un [lien](https://x.fr).\n\n- a\n- b\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nx = 1\n```\n\n";
  chrono(bloc.repeat(1500), 1000);
});

const N = 50_000;
const pathologiques = {
  "**a répété": "**a ".repeat(N / 4),
  "*a répété": "*a ".repeat(N / 3),
  "__a répété": "__a ".repeat(N / 4),
  "_a répété": "_a ".repeat(N / 3),
  "~~a répété": "~~a ".repeat(N / 4),
  "`a répété": "`a".repeat(N / 2),
  "``a` répété": "``a`".repeat(N / 4),
  "backticks seuls": "`".repeat(N),
  "[ répété": "[".repeat(N),
  "[a]( répété": "[a](".repeat(N / 4),
  "( après [a](": "[a](" + "(".repeat(N),
  "http:// répété": "http://".repeat(N / 7),
  "url + points": "http://a" + ".".repeat(N),
  "<http sans fin": "<http://" + "a".repeat(N),
  "antislashs": "\\".repeat(N),
  "\\* répété": "\\*".repeat(N / 2),
  "# + ' #' répété": "###### " + " #".repeat(N / 2) + "x",
  "barrière longue": "```" + "`".repeat(N),
  "code ouvert": "```\n" + "a\n".repeat(N / 2),
  "| répété": ("|".repeat(100) + "\n").repeat(N / 101),
  "séparateur long": "a|b\n" + "|-".repeat(N / 2),
  "lignes": "a\n".repeat(N / 2),
  "puces": "- a\n".repeat(N / 4),
  "> répété": ">".repeat(N),
  "> espace répété": "> ".repeat(N / 2),
  "1. répété": "1. ".repeat(N / 3),
  "* + répété": "* + ".repeat(N / 4),
};
for (const [nom, texte] of Object.entries(pathologiques)) {
  test(`50 000 caractères pathologiques (${nom}) : < 1 s, sans erreur`, () => {
    sansDanger(chrono(texte, 1000));
  });
}
