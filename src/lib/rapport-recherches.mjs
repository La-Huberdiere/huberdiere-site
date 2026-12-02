// « Où vous sortez dans Google » : les recherches réelles où le site s'affiche, lues
// dans la Search Console, et leur évolution sur le mois d'avant.
//
// Remplace le relevé des 18 recherches suivies (retiré le 02/12/2026) : il
// photographiait une page Google un jour par mois, et Google rend désormais ces
// pages illisibles aux robots (« non relevées », château 43e sur son propre nom).
// La Search Console compte toutes les vraies recherches du mois : jamais de case
// vide. Deux tableaux (choix d'Alexis du 02/12) : le top 3, puis « à portée ».

const NB = " "
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const fr = (n) => Math.round(n).toLocaleString("fr-FR").replace(/[   ]/g, NB)
const fr1 = (n) => (Math.round(n * 10) / 10).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })

export const MIN_AFFICHAGES = 10
const MAX_LIGNES = 8
// En deçà, l'écart d'une place moyenne n'est que du bruit.
const SEUIL_STABLE = 0.3

// Une entrée par recherche : la page qui s'y affiche le plus (et sa place), les
// affichages et clics de toutes les pages du site sur cette recherche.
function parRecherche(rows, marque) {
  const m = new Map()
  for (const r of Array.isArray(rows) ? rows : []) {
    const [requete, url] = r?.keys ?? []
    if (!requete || marque.test(requete)) continue
    const e = m.get(requete) ?? { requete, impressions: 0, clics: 0, top: null }
    e.impressions += r.impressions ?? 0
    e.clics += r.clicks ?? 0
    if (!e.top || (r.impressions ?? 0) > e.top.impressions) e.top = { url, impressions: r.impressions ?? 0, position: r.position }
    m.set(requete, e)
  }
  return m
}

const chemin = (url) => { try { return new URL(url).pathname } catch { return url } }
const arrondi = (x) => Math.round(x * 10) / 10

/**
 * Lignes `query × page` de la Search Console, du mois et du mois d'avant →
 * { tete: places 1 à 3, portee: places 4 à 20 }, triées par affichages.
 */
export function recherchesGsc(rows, rowsAvant, regexMarque, { max = MAX_LIGNES } = {}) {
  const marque = new RegExp(regexMarque, "i")
  const avant = parRecherche(rowsAvant, marque)
  const lignes = [...parRecherche(rows, marque).values()]
    .filter((e) => e.impressions >= MIN_AFFICHAGES && e.top.position <= 20)
    .sort((a, b) => b.impressions - a.impressions)
    .map((e) => {
      // Comparable seulement si la MÊME page portait la recherche le mois d'avant,
      // devant un public du même ordre (au moins le quart des affichages du mois) :
      // sinon un nouvel article, ou une page soudain montrée à vingt fois plus de
      // monde, passerait pour une chute de dix places.
      const p = avant.get(e.requete)
      const a = p && p.top.url === e.top.url && p.impressions >= Math.max(MIN_AFFICHAGES, e.impressions / 4) ? p : null
      return { requete: e.requete, page: chemin(e.top.url), position: arrondi(e.top.position), impressions: e.impressions, clics: e.clics, avant: a ? arrondi(a.top.position) : null }
    })
  return {
    tete: lignes.filter((x) => x.position < 3.5).slice(0, max),
    portee: lignes.filter((x) => x.position >= 3.5).slice(0, max),
  }
}

// Gagner des places, c'est voir sa place moyenne BAISSER : ▲ quand elle baisse.
function evolution(x) {
  if (x.avant == null) return '<span class="flat">nouvelle</span>'
  const d = x.avant - x.position
  if (Math.abs(d) < SEUIL_STABLE) return '<span class="flat">=</span>'
  return d > 0 ? `<span class="up">▲ ${fr1(d)}</span>` : `<span class="down">▼ ${fr1(-d)}</span>`
}

function tableau(liste, libelle) {
  return `<table>
    <thead><tr><th>Recherche</th><th class="hors-mobile">Page du site</th><th class="num">Place moyenne</th><th class="num">Sur le mois d'avant</th><th class="num hors-mobile">Affichages</th></tr></thead>
    <tbody>${liste.map((x) => {
      const page = libelle(x.page)?.texte ?? x.page
      return `<tr><td>${esc(x.requete)}<span class="sur-mobile">${esc(page)} · ${fr(x.impressions)} affichages</span></td><td class="hors-mobile" style="color:var(--gris)">${esc(page)}</td><td class="num pos">${fr1(x.position)}</td><td class="num">${evolution(x)}</td><td class="num hors-mobile">${fr(x.impressions)}</td></tr>`
    }).join("")}</tbody>
  </table>`
}

export function renderRecherches(r, libelle) {
  if (!r || (!r.tete?.length && !r.portee?.length)) return ""
  return `<h3 class="sub-h">Où vous sortez dans Google</h3>
  <p class="lead">Les recherches réelles où le site s'affiche, hors nom du château, avec sa place moyenne du mois. ▲ : le site a gagné des places.</p>
  ${r.tete?.length ? `<p class="sous-tableau">Dans les trois premières places</p>${tableau(r.tete, libelle)}` : ""}
  ${r.portee?.length ? `<p class="sous-tableau">À portée de la première page (4<sup>e</sup> à 20<sup>e</sup> place) : c'est là qu'une page retravaillée rapporte le plus vite</p>${tableau(r.portee, libelle)}` : ""}`
}
