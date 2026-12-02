// Évolutions du rapport : chaque chiffre clé comparé au mois d'avant et montré
// sur douze mois glissants (demande d'Alexis du 02/12/2026 : « on ne sait pas si
// on est mieux que le mois d'avant ou dans l'année »).
//
// Règles :
// - un mois sans mesure n'est JAMAIS un zéro : pas de barre, et la série commence
//   au premier mois mesuré (la mission a démarré en juillet 2026) ;
// - une mesure faite autrement (ancienne méthode, estimation) est hachurée, et
//   l'écart au mois d'avant n'est pas calculé à travers ce changement ;
// - le sens ne passe jamais par la couleur seule : le client imprime en noir et
//   blanc, les écarts portent ▲ ou ▼, la barre du mois est pleine et foncée.

const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
const NB = " "
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
export const fr = (n) => (n == null ? "–" : Math.round(n).toLocaleString("fr-FR").replace(/[   ]/g, NB))

const moisCourt = (ym) => MOIS[Number(ym.slice(5, 7)) - 1]
const decale = (ym, n) => {
  const [y, m] = ym.split("-").map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}

export function moisGlissants(month, n = 12) {
  return Array.from({ length: n }, (_, i) => decale(month, i - n + 1))
}

// Points {ym, label, valeur, ancien, provisoire} sur la fenêtre, sans les mois
// vides de tête. `trouver(ym)` rend l'objet source du mois, ou rien.
function construire(month, trouver, pick, { n = 12, ancien = () => false, provisoire = () => false } = {}) {
  const pts = moisGlissants(month, n).map((ym) => {
    const src = trouver(ym)
    const v = src ? pick(src) : null
    const ok = typeof v === "number" && Number.isFinite(v)
    return { ym, label: moisCourt(ym), valeur: ok ? v : null, ancien: ok ? !!ancien(src) : false, provisoire: ok ? !!provisoire(src) : false }
  })
  const debut = pts.findIndex((p) => p.valeur != null)
  return debut < 0 ? [] : pts.slice(debut)
}

export function serieHistorique(history, month, pick, opts) {
  const parMois = new Map((Array.isArray(history) ? history : []).map((h) => [h.month, h]))
  return construire(month, (ym) => parMois.get(ym), pick, opts)
}

export function serieDepuis(points, month, pick, opts) {
  const parMois = new Map((Array.isArray(points) ? points : []).map((p) => [p.ym, p]))
  return construire(month, (ym) => parMois.get(ym), pick, opts)
}

// Dernier point contre le précédent point mesuré. Pas d'écart si l'un des deux
// est mesuré autrement : le saut viendrait de l'outil, pas du château.
export function ecart(points) {
  const cur = points?.at(-1)
  if (!cur || cur.valeur == null) return { valeur: null, precedent: null, delta: null, mois: null }
  const prev = [...points.slice(0, -1)].reverse().find((p) => p.valeur != null)
  if (!prev || prev.ancien !== cur.ancien) return { valeur: cur.valeur, precedent: prev?.valeur ?? null, delta: null, mois: prev?.label ?? null }
  return { valeur: cur.valeur, precedent: prev.valeur, delta: cur.valeur - prev.valeur, mois: prev.label }
}

const HACHURE = (id) => `<defs><pattern id="${id}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="#fff"/><line x1="0" y1="0" x2="0" y2="4" stroke="#6b665e" stroke-width="1.4"/></pattern></defs>`
let _uid = 0

// Mini-courbe d'une carte : barres sans texte, la dernière foncée.
export function renderMiniBarres(points, { format = fr } = {}) {
  if (!points?.length) return ""
  const id = `mbh${++_uid}`
  const max = Math.max(...points.map((p) => p.valeur ?? 0), 1)
  const n = points.length, W = 120, H = 32, pas = W / Math.max(n, 6), lg = pas * 0.66
  const x0 = W - n * pas
  const barres = points.map((p, i) => {
    if (p.valeur == null) return ""
    const h = Math.max(2, (p.valeur / max) * (H - 2))
    const cur = i === n - 1
    const cls = cur ? "mb mb-cur" : p.ancien ? "mb mb-anc" : "mb"
    const fill = cur ? 'fill="#8B0000"' : p.ancien ? `fill="url(#${id})" stroke="#6b665e" stroke-width=".6"` : 'fill="#b9b2a5"'
    return `<rect class="${cls}" x="${(x0 + i * pas).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${lg.toFixed(1)}" height="${h.toFixed(1)}" ${fill}><title>${esc(p.label)} : ${esc(format(p.valeur))}</title></rect>`
  }).join("")
  return `<svg class="mini-barres" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="xMaxYMax meet" role="img" aria-label="Évolution sur ${n} mois">${points.some((p) => p.ancien) ? HACHURE(id) : ""}${barres}</svg>`
}

// Graphique de section : une colonne par mois, valeur au-dessus, mois dessous.
export function renderBarres(points, { titre = "", format = fr, legendeAncien = "" } = {}) {
  if (!points?.length) return ""
  const id = `bh${++_uid}`
  const max = Math.max(...points.map((p) => p.valeur ?? 0), 1)
  const H = 110
  const col = (p, i) => {
    const cur = i === points.length - 1
    const h = p.valeur == null ? 0 : Math.max(3, (p.valeur / max) * H)
    const motif = `${id}-${i}`
    const hach = p.ancien && !cur
    const fill = cur ? 'fill="#8B0000"' : hach ? `fill="url(#${motif})" stroke="#6b665e" stroke-width=".3"` : 'fill="#b9b2a5"'
    // Mois pas encore consolidé : contour pointillé, remplissage atténué.
    const prov = p.provisoire ? ' stroke-dasharray="2 1.5" stroke="#212121" stroke-width=".4" fill-opacity=".55"' : ""
    const barre = p.valeur == null ? "" : `<svg viewBox="0 0 10 ${H}" preserveAspectRatio="none" width="100%" height="${H}" aria-hidden="true">${hach ? HACHURE(motif) : ""}<rect x="1" y="${(H - h).toFixed(1)}" width="8" height="${h.toFixed(1)}" ${fill}${prov}/></svg>`
    return `<div class="bc${cur ? " bc-cur" : ""}"><div class="bc-v">${p.valeur == null ? "" : esc(format(p.valeur))}</div><div class="bc-b">${barre}</div><div class="bc-m">${esc(p.label)}</div></div>`
  }
  const legende = legendeAncien && points.some((p) => p.ancien) ? `<p class="bc-leg">Hachuré : ${esc(legendeAncien)}</p>` : ""
  return `<figure class="barres">${titre ? `<figcaption>${esc(titre)}</figcaption>` : ""}<div class="bc-grille" style="grid-template-columns:repeat(${points.length},minmax(0,1fr))">${points.map(col).join("")}</div>${legende}</figure>`
}

// Carte « en un coup d'œil » : titre, valeur du mois, écart au mois d'avant,
// mini-courbe. Sans valeur ce mois-ci, pas de carte : jamais un 0 de remplissage.
export function renderCarte({ titre, points, format = fr, suffixe = "", sous = "" }) {
  const e = ecart(points)
  if (e.valeur == null) return ""
  const d = e.delta
  const ecartTxt = d == null
    ? (e.mois ? `nouvelle mesure` : "premier mois mesuré")
    : d > 0 ? `<span class="up">▲ +${esc(format(d))}</span> sur ${esc(e.mois)}`
    : d < 0 ? `<span class="down">▼ −${esc(format(-d))}</span> sur ${esc(e.mois)}`
    : `<span class="flat">= comme en ${esc(e.mois)}</span>`
  const provisoire = points.at(-1)?.provisoire ? " (provisoire)" : ""
  return `<div class="kpi carte"><div class="l">${esc(titre)}</div><div class="v">${esc(format(e.valeur))}${suffixe ? `<span class="suf">${esc(suffixe)}</span>` : ""}</div><div class="n">${ecartTxt}${provisoire}${sous ? ` · ${esc(sous)}` : ""}</div>${renderMiniBarres(points, { format })}</div>`
}
