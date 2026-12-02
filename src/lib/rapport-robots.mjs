// Robots qu'Umami compte comme des visiteurs, retirés de la « Fréquentation ».
//
// Du 11 au 30 novembre 2026, environ 4 100 visiteurs : Chrome sur Windows 10,
// langue anglaise, Singapour surtout, accueil seul, une page, et tous le même
// écran de 1280 x 1200, absent de tous les mois d'avant. Les statistiques
// d'Umami ne savent pas filtrer sur l'écran (le paramètre est ignoré), mais la
// liste des sessions le donne : on compte les robots session par session et on
// les soustrait des totaux.
//
// Une nouvelle vague se repère à son écran (`metrics?type=screen`) : ajouter sa
// taille ici, rien d'autre.
export const ECRANS_ROBOTS = new Set(["1280x1200"])

export const estRobot = (session) => ECRANS_ROBOTS.has(session?.screen)

// Sessions d'Umami (`/api/websites/:id/sessions`) → robots à retirer. Les sessions sans page vue (événements seuls)
// ne figurent pas dans les visiteurs d'Umami : elles sont ignorées.
export function bilanRobots(sessions) {
  const robots = { visiteurs: 0, visites: 0, pages: 0, appareils: {} }
  for (const x of sessions ?? []) {
    const pages = Number(x?.views) || 0
    if (pages <= 0) continue
    if (estRobot(x)) {
      robots.visiteurs += 1
      robots.pages += pages
      // Une visite compte chez Umami si elle a vu une page : au plus une par page.
      robots.visites += Math.min(Number(x.visits) || 1, pages)
      robots.appareils[x.device] = (robots.appareils[x.device] ?? 0) + 1
    }
  }
  return { robots }
}

const moins = (a, b) => Math.max(0, (a ?? 0) - (b ?? 0))
const parVisites = (a, b) => b.visits - a.visits

// Retire les robots du trafic brut d'Umami. Les robots entrent par l'accueil, sans
// référent : leurs visites sortent de la page « / » et du canal direct. Le temps
// passé ne bouge pas (une visite d'une page dure 0 s chez Umami). Le taux « en une
// page » ne se recalcule pas : Umami ne dit pas combien de visites de robots il a
// comptées comme rebonds, et le recompter par session donne 58 % là où Umami dit
// 41 % (octobre 2026, sans robots). Il disparaît plutôt que de mélanger deux mesures.
export function retirerRobots(t, { robots } = {}) {
  if (!t || !robots?.visiteurs) return t
  const visits = moins(t.visits, robots.visites)
  const out = {
    ...t,
    visitors: moins(t.visitors, robots.visiteurs),
    pageviews: moins(t.pageviews, robots.pages),
    visits,
    bounces: null,
    robotsRetires: robots.visiteurs,
  }
  if (t.topPages) out.topPages = t.topPages.map((p) => (p.path === "/" ? { ...p, views: moins(p.views, robots.pages) } : p)).sort((a, b) => b.views - a.views)
  if (t.entryPages) out.entryPages = t.entryPages.map((p) => (p.path === "/" ? { ...p, visits: moins(p.visits, robots.visites) } : p)).sort(parVisites)
  if (t.channels) out.channels = t.channels.map((c) => (c.key === "direct" ? { ...c, visits: moins(c.visits, robots.visites) } : c)).sort(parVisites)
  if (t.devices) out.devices = t.devices.map((d) => ({ ...d, y: moins(d.y, robots.appareils[d.x]) })).sort((a, b) => b.y - a.y)
  return out
}
