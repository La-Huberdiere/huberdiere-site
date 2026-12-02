// node --test scripts/rapport-evolution.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { moisGlissants, serieHistorique, serieDepuis, ecart, renderMiniBarres, renderBarres, renderCarte } from "../src/lib/rapport-evolution.mjs"

const H = [
  { month: "2026-06" },
  { month: "2026-07", leads: { total: 8 } },
  { month: "2026-08", leads: { total: 20 } },
  { month: "2026-09" },
  { month: "2026-10", leads: { total: 20 } },
  { month: "2026-11", leads: { total: 20 } },
  { month: "2026-12", leads: { total: 3 } }, // après le mois du rapport : ignoré
]

test("12 mois glissants qui finissent au mois du rapport", () => {
  const m = moisGlissants("2026-11")
  assert.equal(m.length, 12)
  assert.equal(m[0], "2025-12")
  assert.equal(m[11], "2026-11")
  assert.deepEqual(moisGlissants("2026-02", 3), ["2025-12", "2026-01", "2026-02"])
})

test("série : rien avant la première mesure, un trou reste un trou (jamais 0)", () => {
  const s = serieHistorique(H, "2026-11", (h) => h.leads?.total)
  assert.deepEqual(s.map((p) => [p.ym, p.valeur]), [["2026-07", 8], ["2026-08", 20], ["2026-09", null], ["2026-10", 20], ["2026-11", 20]])
  assert.equal(s[0].label, "juil.")
})

test("série depuis des points datés (Search Console, notoriété)", () => {
  const pts = [{ ym: "2025-10", volume: 210 }, { ym: "2026-07", volume: 800, mesure: true }, { ym: "2026-11", volume: 300, mesure: true, complet: false }]
  const s = serieDepuis(pts, "2026-11", (p) => p.volume, { ancien: (p) => !p.mesure, provisoire: (p) => p.complet === false })
  assert.deepEqual(s.map((p) => p.ym), ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"].slice(7))
  assert.equal(s.at(-1).provisoire, true)
  assert.equal(s[0].ancien, false)
})

test("écart au mois d'avant : dernier point contre le précédent mesuré, même méthode", () => {
  const s = serieHistorique(H, "2026-11", (h) => h.leads?.total)
  assert.deepEqual(ecart(s), { valeur: 20, precedent: 20, delta: 0, mois: "oct." })
  const t = serieHistorique([{ month: "2026-10", x: 21, a: true }, { month: "2026-11", x: 17 }], "2026-11", (h) => h.x, { ancien: (h) => !!h.a })
  // Octobre mesuré autrement : pas de comparaison trompeuse.
  assert.equal(ecart(t).delta, null)
  assert.equal(ecart([]).valeur, null)
})

test("mini-barres : une barre par mois mesuré, aucune pour un trou, la dernière marquée", () => {
  const svg = renderMiniBarres(serieHistorique(H, "2026-11", (h) => h.leads?.total))
  assert.equal((svg.match(/<rect class="mb[ "]/g) || []).length, 4)
  assert.equal((svg.match(/class="mb mb-cur"/g) || []).length, 1)
  assert.match(svg, /<title>/)
})

test("graphique : valeur et mois sous chaque barre, hachures pour l'ancienne mesure", () => {
  // Octobre estimé (hachuré) ; le mois du rapport reste plein.
  const s = serieDepuis([{ ym: "2026-10", v: 1248, e: true }, { ym: "2026-11", v: 1106 }], "2026-11", (p) => p.v, { ancien: (p) => !!p.e })
  const html = renderBarres(s, { titre: "Visiteurs" })
  assert.match(html, /1 248/)
  assert.match(html, /oct\./)
  assert.match(html, /pattern/)
  assert.equal(renderBarres([], {}), "")
})

test("carte : valeur, écart signé avec symbole (lisible en noir et blanc)", () => {
  const s = serieHistorique([{ month: "2026-10", x: 1248 }, { month: "2026-11", x: 1106 }], "2026-11", (h) => h.x)
  const html = renderCarte({ titre: "Visiteurs", points: s })
  assert.match(html, /1 106/)
  assert.match(html, /▼/)
  assert.match(html, /142/)
  assert.match(html, /oct\./)
  const plus = renderCarte({ titre: "X", points: serieHistorique([{ month: "2026-10", x: 4 }, { month: "2026-11", x: 7 }], "2026-11", (h) => h.x) })
  assert.match(plus, /▲ \+3/)
  // Pas de mesure ce mois-ci : la carte ne s'affiche pas plutôt que d'afficher 0.
  assert.equal(renderCarte({ titre: "X", points: [] }), "")
})
