// node --test scripts/rapport-recherches.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { recherchesGsc, renderRecherches } from "../src/lib/rapport-recherches.mjs"

const MARQUE = "huberdi"
const r = (q, url, position, impressions, clicks = 0) => ({ keys: [q, url], position, impressions, clicks })
const U = "https://www.chateaudelahuberdiere.com"

const mois = [
  r("château de la huberdière", `${U}/`, 1.2, 500, 90), // le nom : jamais ici
  r("hôtel château amboise", `${U}/sejour`, 2.4, 120, 9),
  r("hôtel château amboise", `${U}/`, 6, 10), // page secondaire de la même recherche
  r("mariage château touraine", `${U}/mariage`, 1.8, 60, 4),
  r("amboise", `${U}/blog/que-faire-a-amboise`, 11.9, 1028, 3),
  r("castelli della loira", `${U}/it/blog/x`, 11.4, 443),
  r("retroplanning mariage", `${U}/blog/retro`, 7.5, 113),
  r("trop loin", `${U}/`, 34, 300), // au-delà de la 20e place
  r("trop rare", `${U}/`, 2, 4), // trop peu d'affichages pour compter
]
const avant = [
  r("hôtel château amboise", `${U}/sejour`, 3.6, 80),
  r("amboise", `${U}/blog/que-faire-a-amboise`, 10.2, 900),
  r("retroplanning mariage", `${U}/blog/retro`, 7.5, 90),
  // 1re sur 20 affichages, même page, contre 443 ce mois-ci : un public 20 fois plus
  // large, la place moyenne ne se compare pas.
  r("castelli della loira", `${U}/it/blog/x`, 1, 20),
  r("mariage château touraine", `${U}/`, 1, 40), // une AUTRE page que ce mois-ci : pas comparable
]

test("deux listes : le top 3, puis la 4e à la 20e place, hors nom du château", () => {
  const { tete, portee } = recherchesGsc(mois, avant, MARQUE)
  assert.deepEqual(tete.map((x) => x.requete), ["hôtel château amboise", "mariage château touraine"])
  assert.deepEqual(portee.map((x) => x.requete), ["amboise", "castelli della loira", "retroplanning mariage"])
})

test("une ligne par recherche : sa page principale, les affichages de toutes ses pages", () => {
  const h = recherchesGsc(mois, avant, MARQUE).tete[0]
  assert.equal(h.page, "/sejour")
  assert.equal(h.position, 2.4)
  assert.equal(h.impressions, 130)
})

test("place du mois d'avant, ou null si la recherche n'y était pas", () => {
  const { tete, portee } = recherchesGsc(mois, avant, MARQUE)
  assert.equal(tete[0].avant, 3.6)
  // Mois d'avant porté par une autre page : « nouvelle », pas une chute ou un bond.
  assert.equal(tete[1].avant, null)
  assert.equal(portee[0].avant, 10.2)
  // Trop peu d'affichages le mois d'avant : pas de comparaison, « nouvelle ».
  assert.equal(portee[1].avant, null)
})

test("rendu : gain de places en ▲, perte en ▼, stable en =, nouvelle sinon", () => {
  const { tete, portee } = recherchesGsc(mois, avant, MARQUE)
  const html = renderRecherches({ tete, portee }, (p) => ({ texte: p }))
  assert.match(html, /Où vous sortez dans Google/)
  assert.match(html, /▲ 1,2/) // 3,6 → 2,4
  assert.match(html, /▼ 1,7/) // 10,2 → 11,9
  assert.match(html, /=/) // 7,5 → 7,5
  assert.match(html, /nouvelle/)
  assert.doesNotMatch(html, /huberdi/i)
})

test("un tableau vide ne s'affiche pas, deux vides : rien du tout", () => {
  assert.doesNotMatch(renderRecherches({ tete: [], portee: recherchesGsc(mois, avant, MARQUE).portee }, (p) => ({ texte: p })), /trois premières places/)
  assert.equal(renderRecherches({ tete: [], portee: [] }, (p) => ({ texte: p })), "")
  assert.equal(renderRecherches(null, (p) => ({ texte: p })), "")
})
