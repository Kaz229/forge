// Coloration du code (src/forge/web/forge-couleur.js). Lancer : node --test tests/web/
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const Couleur = createRequire(import.meta.url)("../../src/forge/web/forge-couleur.js");
const { ligne, bloc, langueDe, langueNommee } = Couleur;
const texte = (html) => html.replace(/<\/?i[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

test("langage selon le fichier", () => {
  assert.equal(langueDe("src/forge/atelier.py"), "python");
  assert.equal(langueDe("web/App.TSX"), "js");
  assert.equal(langueDe("LICENSE"), null);
  assert.equal(langueNommee("javascript"), "js");
  assert.equal(langueNommee("brainfuck"), null);
});

test("python : mots, chaînes, commentaires", () => {
  assert.equal(ligne('def f(x): return "a" # fin', "python"),
    '<i class="c-mot">def</i> <i class="c-fon">f</i>(x): <i class="c-mot">return</i> <i class="c-cha">&quot;a&quot;</i> <i class="c-com"># fin</i>');
});

test("un dièse dans une chaîne n'est pas un commentaire", () => {
  assert.match(ligne('x = "#pas un commentaire"', "python"), /c-cha">&quot;#pas/);
});

test("le HTML du code est toujours échappé", () => {
  for (const langue of ["python", "js", "css", "html", "json", "markdown", "shell", "sql", "kotlin", "toml", null]) {
    const html = ligne("<img src=x onerror=\"alert('1')\"> // # <script>", langue);
    assert.doesNotMatch(html.replace(/<\/?i(?: class="c-\w+")?>/g, ""), /[<>]/, String(langue));
  }
});

test("aucun caractère perdu ni ajouté", () => {
  const lignes = ["const a = `x ${b}` + 'c'; // d", "  --braise: #d4470c;  /* x */", "SELECT a FROM t WHERE b = 'c' -- d",
    '{"cle": [1, true, null]}', "## Titre `code` **gras**", "for f in $LISTE; do echo --x; done", "[outil.x]", "nom = 'v' # c", "", "\\", '"non fermée'];
  for (const langue of ["python", "js", "css", "html", "json", "markdown", "shell", "sql", "kotlin", "toml", null])
    for (const l of lignes) assert.equal(texte(ligne(l, langue)), l, `${langue} : ${l}`);
  assert.equal(texte(bloc(lignes.join("\n"), "js")), lignes.join("\n"));
});
