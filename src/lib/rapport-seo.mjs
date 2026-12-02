/**
 * Château de la Huberdière, moteur du rapport SEO/GEO client (v3).
 *
 * Depuis octobre 2026, pages Google et réponses des IA viennent d'OpenSEO, poussées
 * par le NAS le dernier jour du mois (rapport-openseo.mjs) : plus rien n'est acheté
 * deux fois. DataForSEO n'est appelé en direct que pour la fiche Google, l'estimation
 * Keyword Planner du nom, et en secours si l'envoi OpenSEO du mois manque. Lit les
 * articles du repo via import.meta.glob, fusionne l'historique passé en argument et
 * rend le HTML (graphique SVG sans script, charte Huberdière, imprimable en noir et blanc). L'I/O historique + HTML est
 * gérée par l'appelant (Vercel Blob).
 *
 * Env requis : DATAFORSEO_LOGIN, DATAFORSEO_PASSWORD.
 */
import yaml from "js-yaml"
// Travaux réalisés par mois (saisie manuelle d'Alexis avant l'envoi). Clé = AAAA-MM,
// valeur = liste de phrases côté client. Absent = encart masqué, jamais de crash.
import TRAVAUX from "../data/rapport-travaux.json"
// Campagnes Brevo du mois (scripts/stats-newsletter.mjs), relues au rendu comme
// l'encart travaux : un rejeu depuis l'instantané en profite.
import NEWSLETTERS from "../data/rapport-newsletters.json"
// Section finale « Pour le mois prochain », même mécanique : lue au rendu.
import PROPOSITIONS from "../data/rapport-propositions.json"
import { renderPropositions, propositionsManquantes as propositionsVides } from "./rapport-propositions.mjs"
import ENCARTS from "../data/rapport-encarts.json"
import { renderEncartConcurrents, renderLienSatisfaction, renderEncartMission } from "./rapport-encarts.mjs"
import { renderNewsletters } from "./rapport-newsletter.mjs"
import { renderBrandChart } from "./rapport-graphique.mjs"
import { positionsVoisins, renderVoisins, aDesVoisins, pageLaPlusComplete } from "./rapport-voisins.mjs"
import { fenetresDeJours, pointDeComparaison, moisDecales } from "./rapport-periodes.mjs"
import { BRAND_KEYWORDS, GSC_BRAND_REGEX } from "./rapport-marque.mjs"
import { repartirAbsents, absenceProuvee, sansPanneau, domainesCites, kpiBaseFixe, garderRecherchesSuivies } from "./rapport-positions.mjs"
import { buildLeadsData, libellePage } from "./rapport-demandes.mjs"
import { visitesParMoteur } from "./rapport-moteurs.mjs"
import { bilanBing, renderBing } from "./rapport-bing.mjs"
import { bilanRobots, retirerRobots } from "./rapport-robots.mjs"
import { serpDepuisOpenseo, iaDepuisOpenseo, bilanIa, bilanApercus, aPorteeDepuisGsc, positionsGsc, renderSectionIa, renderAPortee } from "./rapport-openseo.mjs"
import { localizePath } from "./routes.ts"
export { buildLeadsData }

const DFS = "https://api.dataforseo.com/v3"
const LOCATION = 2250 // France
const LANGUAGE = "fr"
const DOMAIN = "chateaudelahuberdiere.com"
// Domaine public canonique : le site est déjà servi par Vercel sur ce domaine
// (seul le switch des NS Wix→OVH reste à faire). Les liens articles du rapport
// pointent donc vers le vrai domaine, pas l'alias Vercel.
const SITE_BASE = "https://www.chateaudelahuberdiere.com"

// Mots-clés suivis, groupés par intention. Le domaine ne classe encore que du
// « marque » + le mariage : on suit donc la notoriété (dominance de marque, à
// protéger) ET le local gagnable aligné sur chaque offre.
const KEYWORDS = [
  { intent: "Notoriété", keyword: "château de la huberdière" },
  { intent: "Mariage", keyword: "mariage château touraine" },
  { intent: "Mariage", keyword: "location château mariage touraine" },
  { intent: "Mariage", keyword: "château mariage val de loire" },
  { intent: "Mariage", keyword: "salle mariage indre et loire" },
  { intent: "Séminaire", keyword: "séminaire château touraine" },
  { intent: "Séminaire", keyword: "séminaire entreprise val de loire" },
  { intent: "Séjour / chambres d'hôtes", keyword: "chambres d'hôtes amboise" },
  { intent: "Séjour / chambres d'hôtes", keyword: "chambre d'hôtes château loire" },
  { intent: "Retraite / bien-être", keyword: "retraite yoga touraine" },
  { intent: "Famille / groupe", keyword: "location château touraine" },
  { intent: "Restauration", keyword: "restaurant gastronomique amboise" },
  // Requêtes informationnelles, celles que visent les articles du blog. Elles sont
  // suivies à part : un aperçu IA se déclenche sur 99 % des recherches de ce type,
  // contre 3 à 6 % des recherches locales et commerciales ci-dessus. Sans elles, la
  // mesure des aperçus IA ne verrait jamais rien et laisserait croire au calme plat.
  // `blog: true` les sort du graphe de positions, qui deviendrait illisible à 18 lignes.
  { intent: "Blog", keyword: "dormir dans un château de la loire", blog: true },
  { intent: "Blog", keyword: "visiter les châteaux de la loire", blog: true },
  { intent: "Blog", keyword: "prix mariage château loire", blog: true },
  { intent: "Blog", keyword: "louer un château entre amis", blog: true },
  { intent: "Blog", keyword: "week-end romantique val de loire", blog: true },
  // Aucun article ne la vise encore : elle pose la référence avant le virage
  // « contenu de destination » du calendrier éditorial.
  { intent: "Blog", keyword: "que faire autour d'amboise", blog: true },
]

// Requêtes de marque. Leur POSITION ne dit rien (le site est premier depuis toujours),
// c'est leur VOLUME qui compte : quelqu'un lit un aperçu IA ou une réponse ChatGPT,
// retient le nom, revient trois jours plus tard en le tapant. Cette courbe est le seul
// indicateur honnête du travail de visibilité maintenant que le clic depuis les
// résultats n'est plus attribuable.
// Formulations comptées : voir rapport-marque.mjs, commune à l'estimation et à la mesure.

const LLM_ENGINES = [
  { llmType: "chat_gpt", label: "ChatGPT", model: "gpt-4o-mini" },
  { llmType: "gemini", label: "Gemini", model: "gemini-2.5-flash" },
  { llmType: "perplexity", label: "Perplexity", model: "sonar" },
  { llmType: "claude", label: "Claude", model: "claude-haiku-4-5" },
]
const BRAND_ALIASES = ["huberdière", "huberdiere", "chateaudelahuberdiere"]
// Établissements à repérer dans les réponses des IA. La liste ne se limite pas aux
// voisins immédiats : un relevé de test a montré que La Bourdaisière et Jallanges
// sortent bien plus souvent qu'eux sur les questions séminaire et chambres d'hôtes.
// Une liste trop courte fait croire à un terrain vide.
const LLM_COMPETITORS = [
  "Château de Pray", "Château des Arpentis", "Manoir Les Minimes", "Château de Perreux",
  "Château de Noizay", "Château de la Bourdaisière", "Domaine de la Tortinière",
  "Château de Jallanges", "Château de Rochecotte", "Château de Nazelles",
  "Château des Ormeaux", "Château de Scalibert", "Le Clos d'Amboise",
  "Le Relais d'Amboise", "Le Pavillon des Lys",
]
// Une question par offre, pour couvrir toute l'activité (pas seulement le mariage).
const LLM_PROMPTS = [
  { theme: "Mariage", prompt: "Quel château pour se marier en Touraine ou en Val de Loire ? Cite des lieux précis." },
  { theme: "Séminaire", prompt: "Où organiser un séminaire d'entreprise résidentiel dans un château près de Tours ou d'Amboise ?" },
  { theme: "Chambres d'hôtes", prompt: "Quelles chambres d'hôtes de charme dans un château près des châteaux de la Loire recommandez-vous ?" },
  { theme: "Réunion de famille", prompt: "Où louer un château pour une grande réunion de famille en Indre-et-Loire ?" },
  { theme: "Retraite / bien-être", prompt: "Quel lieu pour organiser une retraite yoga ou bien-être dans un château en Touraine ?" },
  { theme: "Séjour & restauration", prompt: "Quel château propose un séjour avec piscine chauffée et restauration gastronomique en Touraine ?" },
]
// Voisins directs : châteaux-hôtels du même bassin, même clientèle, même panier.
// La progression du château ne veut rien dire dans l'absolu, elle se lit face à eux.
const COMPETITORS = [
  { domain: "chateaudepray.fr", label: "Château de Pray" },
  { domain: "chateaudeperreux.fr", label: "Château de Perreux" },
  { domain: "chateaudenoizay.com", label: "Château de Noizay" },
  // Les cinq établissements d'Amboise cités par le client le 04/09. Poids organique très
  // inégal (France, fr, mesuré le 04/09) : Le Clos 145 mots-clés, Le Relais 57, le
  // Pavillon des Lys 14, Nazelles 5, les Arpentis 4. Le château est à 11.
  { domain: "leclosdamboise.com", label: "Le Clos d'Amboise" },
  { domain: "relaisdamboise.com", label: "Le Relais d'Amboise" },
  { domain: "pavillondeslys.com", label: "Le Pavillon des Lys" },
  { domain: "chateau-nazelles.com", label: "Château de Nazelles" },
  { domain: "chateaudesarpentis.com", label: "Château des Arpentis" },
]

const GBP = { cid: "5728274181919890705", title: "Château de la Huberdière", coord: "47.447,0.935,15" }

const ARTICLE_FILES = import.meta.glob("../content/articles/*.mdoc", { query: "?raw", import: "default", eager: true })

// ── DataForSEO ────────────────────────────────────────────────────────────
const authHeader = () => "Basic " + Buffer.from(`${process.env.DATAFORSEO_LOGIN}:${process.env.DATAFORSEO_PASSWORD}`).toString("base64")

async function dfs(path, body, timeoutMs = 30000) {
  const res = await fetch(`${DFS}${path}`, {
    method: "POST",
    headers: { authorization: authHeader(), "content-type": "application/json" },
    body: JSON.stringify([body]),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`DataForSEO ${res.status} ${path}: ${(await res.text()).slice(0, 200)}`)
  const json = await res.json()
  const task = json.tasks?.[0]
  if (!task || task.status_code !== 20000) throw new Error(`DFS task KO ${path}: ${task?.status_message ?? json.status_message}`)
  return task.result ?? []
}

const domMatch = (d, t) => {
  if (!d) return false
  const a = d.replace(/^www\./i, "").toLowerCase()
  const b = t.replace(/^www\./i, "").toLowerCase()
  return a === b || a.endsWith("." + b)
}

/**
 * Sources citées par un aperçu IA. DataForSEO les expose à deux endroits selon le
 * format de l'encart : le tableau `references` de l'item, et celui de chaque
 * élément interne. On agrège les deux et on dédoublonne par URL.
 */
function aioReferences(aio) {
  const out = []
  const push = (arr) => {
    for (const r of arr ?? []) {
      if (!r?.domain && !r?.url) continue
      out.push({ domain: r.domain ?? "", url: r.url ?? "", title: r.title ?? r.source ?? "" })
    }
  }
  push(aio.references)
  for (const el of aio.items ?? []) push(el.references)
  const seen = new Set()
  return out.filter((r) => {
    // Google se cite lui-même (liens de rebond internes) : ce n'est pas une source.
    if (/(^|\.)google\.[a-z.]+$/i.test(r.domain ?? "")) return false
    // Dédoublonnage par DOMAINE : quatre URLs d'un même site = un seul site cité.
    const key = (r.domain || r.url).toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// DataForSEO répond « Ok » avec une page vide ou tronquée sur environ un appel sur
// deux (mesuré le 28/09 : même requête, 97 résultats, puis 42, puis 0, facturé à
// chaque fois). Lue telle quelle, une page vide faisait passer le château pour
// « non classé » et chaque voisin pour absent. Chaque tour relève DEUX fois en
// parallèle (aucune seconde de plus), on garde la page la plus longue, et on relance
// tant qu'elle est incomplète et qu'il reste de la marge sur les 300 s de la
// fonction (un relevé prend 10 à 30 s). Toujours vide au bout : non relevée.
const SERP_TOURS = 3
const SERP_PAR_TOUR = 2
const SERP_RELANCE_JUSQUA_MS = 150000

async function pullSerp() {
  const debut = Date.now()
  return Promise.all(
    KEYWORDS.map(async (k) => {
      try {
        // load_async_ai_overview : ramène l'aperçu IA même quand Google le charge
        // en différé. Surcoût DataForSEO de 0,0006 $ par mot-clé, négligeable.
        const releves = []
        let page = pageLaPlusComplete([])
        for (let tour = 0; tour < SERP_TOURS; tour++) {
          releves.push(...await Promise.all(Array.from({ length: SERP_PAR_TOUR }, () =>
            dfs("/serp/google/organic/live/advanced", {
              keyword: k.keyword, location_code: LOCATION, language_code: LANGUAGE, device: "desktop", depth: 100,
              load_async_ai_overview: true,
            }).catch((e) => { console.error("SERP essai KO", k.keyword, e.message); return [] }))))
          page = pageLaPlusComplete(releves)
          if (page.complete || Date.now() - debut > SERP_RELANCE_JUSQUA_MS) break
        }
        if (!page.items.length) throw new Error(`page de résultats vide après ${releves.length} relevés`)
        if (!page.complete) console.warn("SERP page incomplète", k.keyword, page.organiques)
        const all = sansPanneau(page.items)
        const items = all.filter((i) => i.type === "organic")
        const own = items.find((i) => domMatch(i.domain, DOMAIN))
        // Absent d'une page tronquée : rien n'est prouvé, la recherche n'est pas relevée.
        if (!own && !absenceProuvee(page)) throw new Error(`page tronquée à ${page.organiques} résultats, château absent`)
        const leader = items.find((i) => i.rank_absolute === 1) ?? items[0]
        const aio = all.find((i) => i.type === "ai_overview")
        const aioRefs = aio ? aioReferences(aio) : []
        return {
          ...k,
          position: own?.rank_absolute ?? null,
          url: own?.url ?? null,
          leader: leader?.domain ?? null,
          aio: !!aio,
          aioCited: aioRefs.some((r) => domMatch(r.domain, DOMAIN)),
          aioRefs: aioRefs.slice(0, 6),
          // Place des voisins dans la même page : c'est elle qui alimente « Face aux
          // voisins », pour que ce tableau et celui des positions se recoupent.
          voisins: positionsVoisins(all, COMPETITORS),
          // Profondeur de la page lue : un instantané qui la porte a vu ses absences
          // prouvées sur une page complète (cf. absenceProuvee).
          organiques: page.organiques,
        }
      } catch (e) {
        console.error("SERP KO", k.keyword, e.message)
        // `releve: false` : ni classé ni absent, pas vu. Le rendu l'écarte des comptes.
        return { ...k, position: null, url: null, leader: null, aio: false, aioCited: false, aioRefs: [], releve: false }
      }
    })
  )
}

/**
 * Volume de recherche sur le nom du château, 12 derniers mois.
 *
 * Un seul appel pour les 4 variantes de marque (facturation à la requête, pas au
 * mot-clé). On additionne : « chateau de la huberdiere » sans accent et la forme
 * accentuée sont deux entrées distinctes chez Google Ads, mais un seul et même
 * geste chez l'internaute.
 */
// ── Notoriété : Search Console d'abord, Keyword Planner en repli ──────────
// Keyword Planner est un modèle arrondi par paliers fixes ; la Search Console
// compte des impressions RÉELLES. Sur une requête de marque où le château sort
// premier, une impression vaut une recherche : c'est le même indicateur, mesuré
// au lieu d'être estimé. D'où la bascule dès que la clé est posée.
const GSC_SITE = process.env.GSC_SITE || "sc-domain:chateaudelahuberdiere.com"
// Les deux ou trois derniers jours ne sont pas encore consolidés côté Google.
const GSC_LAG_DAYS = 3

const b64url = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")

/**
 * Jeton d'accès depuis la clé du compte de service. JWT RS256 signé à la main
 * plutôt que le paquet `googleapis` : une dépendance de 50 Mo dans une fonction
 * serverless pour un seul appel, ça ne se justifie pas.
 * `GSC_SERVICE_ACCOUNT_KEY` accepte le JSON brut ou sa version base64.
 */
export async function gscToken() {
  const raw = process.env.GSC_SERVICE_ACCOUNT_KEY
  if (!raw) return null
  const txt = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf-8")
  const key = JSON.parse(txt)
  if (!key.client_email || !key.private_key) throw new Error("GSC_SERVICE_ACCOUNT_KEY sans client_email/private_key")
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))
  const body = b64url(JSON.stringify({
    iss: key.client_email, scope: "https://www.googleapis.com/auth/webmasters.readonly",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }))
  const { createSign } = await import("node:crypto")
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(key.private_key)
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${head}.${body}.${b64url(sig)}`,
    }),
  })
  if (!r.ok) throw new Error(`OAuth GSC ${r.status} : ${(await r.text()).slice(0, 200)}`)
  return (await r.json()).access_token
}

/**
 * Agrège en mois les lignes journalières de la Search Console. Exporté pour être
 * testable hors ligne : c'est ici que se joue la complétude d'un mois, donc la
 * différence entre une barre pleine et une barre en clair.
 *
 * Un mois est amputé des DEUX côtés. À la fin, parce que Google consolide avec
 * deux ou trois jours de retard. Au début, parce que la mesure n'existe pas avant
 * la vérification de la propriété (25/06/2026 ici) : juin ne porte que six jours
 * et vaudrait le quart de juillet, ce qui se lirait comme une explosion.
 */
export function aggregateGscMonths(rows, cutoff) {
  const parMois = new Map()
  let premierJour = null
  for (const row of rows ?? []) {
    const jour = row?.keys?.[0]
    if (!jour) continue
    if (!premierJour || jour < premierJour) premierJour = jour
    const ym = jour.slice(0, 7)
    const e = parMois.get(ym) ?? { impressions: 0, clics: 0 }
    e.impressions += row.impressions ?? 0
    e.clics += row.clicks ?? 0
    parMois.set(ym, e)
  }
  return [...parMois.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([ym, e]) => ({
    ym, label: monthShort(ym), volume: Math.round(e.impressions), clics: e.clics,
    complet: monthEndYMD(ym) <= cutoff && `${ym}-01` >= premierJour,
  }))
}

async function pullBrandGsc(ym) {
  const token = await gscToken()
  if (!token) return null
  const lag = new Date(Date.now() - GSC_LAG_DAYS * 86400000).toISOString().slice(0, 10)
  const finMois = monthEndYMD(ym)
  const cutoff = finMois < lag ? finMois : lag
  // 13 mois de recul : GSC ne remonte de toute façon pas avant la vérification de
  // la propriété (25/06/2026), la fenêtre se remplira d'elle-même.
  const [y, m] = ym.split("-").map(Number)
  const debut = new Date(Date.UTC(y, m - 13, 1)).toISOString().slice(0, 10)
  const url = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(GSC_SITE)}/searchAnalytics/query`
  const r = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      startDate: debut, endDate: cutoff, dimensions: ["date"], rowLimit: 1000, type: "web",
      dimensionFilterGroups: [{ filters: [{ dimension: "query", operator: "includingRegex", expression: GSC_BRAND_REGEX }] }],
    }),
  })
  if (!r.ok) throw new Error(`GSC ${r.status} : ${(await r.text()).slice(0, 200)}`)
  const serie = aggregateGscMonths((await r.json()).rows, cutoff).slice(-13)
  if (!serie.length) return null
  const complets = serie.filter((p) => p.complet)
  const moyenne = complets.length ? Math.round(complets.reduce((s, p) => s + p.volume, 0) / complets.length) : 0
  return { source: "gsc", moyenne, serie }
}

/**
 * Détail par recherche de ce que compte la courbe de notoriété sur un mois, en
 * lecture seule (diagnostic, jamais montré au client). Sert à vérifier ce que
 * la regex attrape : « huberdi » couvre aussi des homonymes (chèvrerie et gîte de
 * la Huberdière dans la Manche, salle de Corps-Nuds…).
 */
export async function detailMarqueGsc(ym) {
  const token = await gscToken()
  if (!token) throw new Error("GSC_SERVICE_ACCOUNT_KEY absente")
  const url = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(GSC_SITE)}/searchAnalytics/query`
  const r = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      startDate: `${ym}-01`, endDate: monthEndYMD(ym), dimensions: ["query"], rowLimit: 1000, type: "web",
      dimensionFilterGroups: [{ filters: [{ dimension: "query", operator: "includingRegex", expression: GSC_BRAND_REGEX }] }],
    }),
  })
  if (!r.ok) throw new Error(`GSC ${r.status} : ${(await r.text()).slice(0, 200)}`)
  const rows = ((await r.json()).rows ?? []).map((x) => ({
    requete: x.keys[0], impressions: x.impressions, clics: x.clicks, position: Math.round(x.position * 10) / 10,
  })).sort((a, b) => b.impressions - a.impressions)
  return { mois: ym, regex: GSC_BRAND_REGEX, total: rows.reduce((s, x) => s + x.impressions, 0), requetes: rows }
}

async function pullBrandVolume(ym) {
  try {
    // Treize mois avant le mois du rapport : le dernier mois annoncé (ym - 1) doit
    // trouver son homologue de l'année précédente dans la série.
    const depuis = moisDecales(ym, -13)
    const result = await dfs("/keywords_data/google_ads/search_volume/live", {
      keywords: BRAND_KEYWORDS, location_code: LOCATION, language_code: LANGUAGE, date_from: `${depuis}-01`,
    })
    const parMois = new Map()
    let moyenne = 0
    for (const r of result ?? []) {
      moyenne += r.search_volume ?? 0
      // L'API renvoie un tableau {year, month, search_volume} ; certains proxys le
      // remettent à plat en objet {"AAAA-MM": volume}. On accepte les deux formes.
      const ms = r.monthly_searches
      if (Array.isArray(ms)) {
        for (const m of ms) {
          const ym = `${m.year}-${String(m.month).padStart(2, "0")}`
          parMois.set(ym, (parMois.get(ym) ?? 0) + (m.search_volume ?? 0))
        }
      } else if (ms && typeof ms === "object") {
        for (const [ym, v] of Object.entries(ms)) parMois.set(ym, (parMois.get(ym) ?? 0) + (v ?? 0))
      }
    }
    const serie = [...parMois.entries()].filter(([m]) => m >= depuis && m <= ym).sort((a, b) => a[0].localeCompare(b[0]))
    return {
      source: "ads", moyenne,
      // Le point le plus récent de Keyword Planner est la sortie de modèle la plus
      // fraîche : il saute parfois plusieurs paliers sans qu'il se soit rien passé.
      // Il est donc tracé mais jamais annoncé, au même titre qu'un mois inachevé.
      serie: serie.map(([ym, v], i) => ({ ym, label: monthShort(ym), volume: v, complet: i < serie.length - 1 })),
    }
  } catch (e) {
    console.error("[rapport] pullBrandVolume KO:", e.message)
    return null
  }
}

/**
 * Notoriété : la Search Console si sa clé est posée, Keyword Planner sinon. Le
 * repli n'est pas décoratif — le cron tourne tous les mois et ne doit pas perdre
 * un bloc du rapport parce qu'une clé a expiré ou n'est pas encore en place.
 */
async function pullBrand(ym) {
  let gsc = null
  try {
    gsc = await pullBrandGsc(ym)
    if (!gsc) console.log("[rapport] GSC non configurée, notoriété via Keyword Planner.")
  } catch (e) {
    console.error("[rapport] GSC KO, repli Keyword Planner :", e.message)
  }
  const ads = await pullBrandVolume(ym)
  if (!gsc) return ads
  if (!ads?.serie?.length) return gsc

  // Une seule courbe, la plus longue possible. La Search Console ne remonte pas
  // avant la vérification de la propriété ; Keyword Planner couvre les douze mois
  // précédents. Les deux estiment la MÊME chose, le nombre de gens qui cherchent
  // le nom du château : l'un le modélise, l'autre le compte. On les met bout à
  // bout, avec la couture VISIBLE au rendu (couleur + note), jamais fondues.
  //
  // Charnière = premier mois COMPLET de la Search Console. Le mois partiel de
  // démarrage (six jours en juin 2026) est écarté au profit du mois entier de
  // Keyword Planner, qui couvre mieux la même période.
  const premierMesure = gsc.serie.find((p) => p.complet)?.ym
  if (!premierMesure) return ads
  const avant = ads.serie.filter((p) => p.ym < premierMesure).map((p) => ({ ...p, mesure: false, complet: true }))
  const apres = gsc.serie.filter((p) => p.ym >= premierMesure).map((p) => ({ ...p, mesure: true }))
  const complets = apres.filter((p) => p.complet)
  return {
    source: "mixte",
    charniere: premierMesure,
    moyenne: complets.length ? Math.round(complets.reduce((s, p) => s + p.volume, 0) / complets.length) : gsc.moyenne,
    serie: [...avant, ...apres],
  }
}

// Recherches à portée de la première page, dans la Search Console du site : gratuit,
// et des centaines de recherches au lieu des 18 suivies. Figées dans l'instantané.
async function pullAPortee(ym) {
  try {
    const token = await gscToken()
    if (!token) return null
    const url = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(GSC_SITE)}/searchAnalytics/query`
    const r = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ startDate: `${ym}-01`, endDate: monthEndYMD(ym), dimensions: ["query", "page"], rowLimit: 5000, type: "web" }),
    })
    if (!r.ok) throw new Error(`GSC ${r.status} : ${(await r.text()).slice(0, 200)}`)
    return aPorteeDepuisGsc((await r.json()).rows, GSC_BRAND_REGEX)
  } catch (e) {
    console.error("[rapport] recherches à portée KO :", e.message)
    return null
  }
}

// Place moyenne du mois des 18 recherches suivies, dans la même Search Console. Le
// relevé de positions est national et d'un seul jour : une recherche qu'il ne voit
// pas peut rester en première page pour les internautes réels, surtout locaux.
async function pullGscPositions(ym) {
  try {
    const token = await gscToken()
    if (!token) return null
    const url = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(GSC_SITE)}/searchAnalytics/query`
    const r = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ startDate: `${ym}-01`, endDate: monthEndYMD(ym), dimensions: ["query"], rowLimit: 5000, type: "web" }),
    })
    if (!r.ok) throw new Error(`GSC ${r.status} : ${(await r.text()).slice(0, 200)}`)
    return positionsGsc((await r.json()).rows, KEYWORDS)
  } catch (e) {
    console.error("[rapport] places moyennes GSC KO :", e.message)
    return null
  }
}

async function pullGbp() {
  try {
    const result = await dfs("/business_data/business_listings/search/live", { title: GBP.title, location_coordinate: GBP.coord, limit: 10 })
    const items = result[0]?.items ?? []
    const it = items.find((i) => String(i.cid) === GBP.cid) ?? items[0]
    if (!it) return null
    return { note: it.rating?.value ?? null, reviews: it.rating?.votes_count ?? null, distribution: it.rating_distribution ?? {}, photos: it.total_photos ?? null }
  } catch (e) { console.error("GBP", e.message); return null }
}

async function pullLlm() {
  return Promise.all(
    LLM_ENGINES.map(async (engine) => {
      const rows = await Promise.all(
        LLM_PROMPTS.map(async ({ theme, prompt }) => {
          try {
            const result = await dfs(`/ai_optimization/${engine.llmType}/llm_responses/live`, { user_prompt: prompt, model_name: engine.model, web_search: true })
            const text = (result[0]?.items ?? [])
              .flatMap((i) => i.sections ?? [])
              .filter((s) => s.type === "text" && s.text)
              .map((s) => s.text)
              .join("\n")
              .toLowerCase()
            return { theme, prompt, cited: BRAND_ALIASES.some((a) => text.includes(a)), competitors: LLM_COMPETITORS.filter((c) => text.includes(c.toLowerCase())) }
          } catch (e) {
            console.error("LLM KO", engine.label, e.message)
            return { theme, prompt, cited: false, competitors: [], error: true }
          }
        })
      )
      return { engine: engine.label, rows }
    })
  )
}

/**
 * Voisins du mois, figés dans l'instantané : un rejeu ne doit pas afficher
 * « absent » pour un voisin ajouté à COMPETITORS après coup. Leur place se lit
 * dans les pages déjà relevées par pullSerp. Les 19 appels DataForSEO d'avant
 * (estimations, liens, recherches captées) ne servaient plus qu'à la section
 * « Ce que les voisins captent et pas vous », supprimée le 01/10/2026 à la
 * demande d'Alexis : trop d'information, pas utile au client.
 */
function pullCompetitors() {
  return { rows: COMPETITORS.map((c) => ({ domain: c.domain, label: c.label, isBrand: false })) }
}

const monthShort = (ym) => new Intl.DateTimeFormat("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${ym}-15T00:00:00Z`))
const monthLong = (ym) => new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${ym}-15T00:00:00Z`))

// ── Articles (frontmatter, bundlé) ────────────────────────────────────────
// js-yaml parse `publishedAt: 2026-07-02` en objet Date : on renormalise en
// AAAA-MM-JJ, sinon String(date) donne « Thu Jul 02 » (colonne date cassée + tri
// et filtre de publication faussés).
function ymd(v) {
  if (!v) return ""
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  return String(v).slice(0, 10)
}

// Dernier jour d'un mois AAAA-MM (borne de publication du rapport).
function monthEndYMD(ym) {
  const [y, m] = String(ym).split("-").map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${ym}-${String(last).padStart(2, "0")}`
}

// `cutoff` = date AAAA-MM-JJ jusqu'à laquelle un article est considéré publié.
// On exclut tout article à date future : sa page n'existe pas encore sur le site
// (isLive() de content.ts la masque, le rebuild ne l'a pas générée), donc son lien
// renverrait un 404 dans le rapport et il ne doit pas être compté « en ligne ».
function readArticles(cutoff) {
  const out = []
  for (const [path, raw] of Object.entries(ARTICLE_FILES)) {
    const m = String(raw).match(/^---\n([\s\S]*?)\n---/)
    if (!m) continue
    let fm = {}
    try { fm = yaml.load(m[1]) ?? {} } catch { continue }
    const slug = path.split("/").pop().replace(/\.mdoc$/, "")
    const publishedAt = ymd(fm.publishedAt)
    if (cutoff && publishedAt && publishedAt > cutoff) continue
    out.push({
      slug,
      url: `${SITE_BASE}/blog/${slug}`,
      title: fm.title ?? path,
      publishedAt,
      category: fm.category ?? "",
      keywords: Array.isArray(fm.keywords) ? fm.keywords : [],
    })
  }
  return out.sort((a, b) => (b.publishedAt || "").localeCompare(a.publishedAt || ""))
}

// ── Rendu HTML ────────────────────────────────────────────────────────────
// Le rapport affichait l'identifiant technique de la catégorie (« sejour »,
// « seminaire ») et la date ISO (« 2026-09-16 »).
const THEMES_ARTICLE = {
  mariage: "Mariage", sejour: "Séjour", seminaire: "Séminaire", famille: "Famille",
  retraite: "Retraite", "art-de-vivre": "Art de vivre",
}
const themeArticle = (c) => THEMES_ARTICLE[c] ?? c
const dateCourte = (iso) => {
  const d = new Date(`${iso}T12:00:00Z`)
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" }).replace(/^1 /, "1er ")
}
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
// fr-FR sépare les milliers par une espace fine (U+202F) que Montserrat ne dessine
// pas : « 1318 » à l'écran. Espace insécable ordinaire à la place.
const fr = (n) => Number(n || 0).toLocaleString("fr-FR").replace(/\u202f/g, "\u00a0")
const fr1 = (n) => Number(n || 0).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })

// ── Demandes entrantes (Brevo) ────────────────────────────────────────────
// Le rapport referme la boucle business : pas seulement des positions Google, mais
// les demandes de contact réellement reçues via les formulaires du site, ventilées
// par activité et par canal d'origine (dont la visibilité IA).
// ── Contrôle mensuel : le CRM a-t-il bien tout enregistré ? ────────────────
// Le bloc « Demandes reçues » compte des CONTACTS Brevo. Or Brevo peut refuser
// un contact en silence et la demande disparaît du CRM alors que le prospect a
// bien écrit. Le témoin qui survit à ce rejet, c'est le mail de confirmation :
// il part à chaque soumission du formulaire, avant et indépendamment du sort du
// contact. Comparer les deux, c'est savoir si le chiffre montré au client est
// vrai. Réconciliation faite par le préflight du cron quotidien, pas par le
// rapport lui-même : elle doit alerter Alexis, jamais apparaître côté client.
const CONFIRM_SUBJECTS = [
  "Nous avons bien reçu votre demande",
  "We have received your enquiry",
  "Abbiamo ricevuto la tua richiesta",
]

// Première confirmation envoyée à chaque adresse, entre deux dates. C'est la
// trace de la soumission elle-même : elle part avant que le contact soit créé, et
// survit donc à un rejet du CRM.
const PREMIER_MOIS = "2026-06" // mise en ligne du formulaire

export async function pullConfirmations(depuisYm = PREMIER_MOIS, jusquaYm = null) {
  const key = process.env.BREVO_API_KEY
  if (!key) return null
  const headers = { "api-key": key, accept: "application/json" }
  const jour = (ms) => new Date(ms).toISOString().slice(0, 10)
  const debut = jour(monthRangeMs(`${depuisYm}`).start)
  // Brevo refuse une endDate future : sur le mois courant, on s'arrête à aujourd'hui.
  const fin = jour(Math.min(jusquaYm ? monthRangeMs(jusquaYm).end : Date.now(), Date.now()))

  const premiere = new Map()
  for (const [du, au] of fenetresDeJours(debut, fin)) {
    for (let offset = 0; offset < 20000; offset += 1000) {
      const u = `https://api.brevo.com/v3/smtp/statistics/events?limit=1000&offset=${offset}&startDate=${du}&endDate=${au}`
      const res = await fetch(u, { headers, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`Brevo events ${res.status} (${du} → ${au})`)
      const events = (await res.json()).events || []
      for (const e of events) {
        if (!CONFIRM_SUBJECTS.some((x) => (e.subject || "").startsWith(x))) continue
        const email = (e.email || "").toLowerCase()
        const d = (e.date || "").slice(0, 16)
        if (email && (!premiere.has(email) || d < premiere.get(email))) premiere.set(email, d)
      }
      if (events.length < 1000) break
    }
  }
  return premiere
}

// Date de soumission par adresse (AAAA-MM-JJTHH:MM), prête à être passée à
// buildLeadsData(), qui en tire le mois et la date affichée.
export async function pullMoisSoumission() {
  return pullConfirmations()
}

export async function reconcileLeads(ym) {
  const soumissions = await pullConfirmations(ym, ym)
  if (!soumissions) return null
  const headers = { "api-key": process.env.BREVO_API_KEY, accept: "application/json" }

  // Les soumissions du mois qui n'ont pas de contact. Un appel par adresse,
  // jamais plus de quelques dizaines par mois.
  const manquants = []
  for (const [email, date] of soumissions) {
    const res = await fetch(`https://api.brevo.com/v3/contacts/${encodeURIComponent(email)}`, {
      headers, signal: AbortSignal.timeout(15000),
    })
    if (res.status === 404) manquants.push({ email, date })
  }
  return { ym, soumissions: soumissions.size, manquants }
}

// Le mois est-il documenté dans l'encart « Ce qui a été réalisé » ? Sans lui, le
// client reçoit un rapport qui ne dit pas ce qu'on a fait pour lui.
export function travauxManquants(ym) {
  const items = TRAVAUX[ym]
  return !Array.isArray(items) || items.length === 0
}

// La section « Pour le mois prochain » est-elle remplie pour le mois ?
export const propositionsManquantes = (ym) => propositionsVides(PROPOSITIONS[ym])

async function pullLeads(ym) {
  const key = process.env.BREVO_API_KEY
  if (!key) { console.log("[rapport] BREVO_API_KEY absente, bloc demandes ignoré."); return null }
  try {
    const contacts = []
    for (let offset = 0; offset < 6000; offset += 1000) {
      const res = await fetch(`https://api.brevo.com/v3/contacts?limit=1000&offset=${offset}&sort=desc`, {
        headers: { "api-key": key, accept: "application/json" },
        signal: AbortSignal.timeout(20000),
      })
      if (!res.ok) throw new Error(`Brevo ${res.status}`)
      const page = (await res.json()).contacts || []
      contacts.push(...page)
      if (page.length < 1000) break
    }
    // Le mois d'une demande, c'est la date à laquelle le prospect a écrit, pas
    // celle où Brevo a stocké la ligne. Si la lecture échoue, on retombe sur
    // createdAt plutôt que de rendre un bloc vide.
    const moisSoumission = await pullMoisSoumission().catch((e) => {
      console.error("[rapport] mois de soumission indisponible, repli sur createdAt:", e.message)
      return null
    })
    return buildLeadsData(contacts, ym, moisSoumission)
  } catch (e) {
    console.error("[rapport] pullLeads KO:", e.message)
    return null
  }
}

// Chemins du site → libellés client, dans les trois langues, pour lire le parcours
// des demandes : une page argent nommée, un article par son titre.
const LIBELLES_PAGES = {
  "/": "Accueil", "/mariage": "Page mariage", "/sejour": "Page séjour", "/seminaire": "Page séminaire",
  "/famille": "Page famille", "/retraite": "Page retraite", "/restauration": "Page restauration",
  "/galerie": "Galerie", "/contact": "Page contact", "/blog": "Blog", "/notre-histoire": "Notre histoire",
  "/activites": "Activités",
}
function cartePages(articles) {
  const m = new Map()
  const net = (p) => p.replace(/(.)\/$/, "$1")
  for (const langue of ["fr", "en", "it"]) {
    for (const [fr, label] of Object.entries(LIBELLES_PAGES)) m.set(net(localizePath(fr, langue)), { label, langue })
    for (const a of articles ?? []) m.set(net(localizePath(`/blog/${a.slug}`, langue)), { label: a.title, blog: true, langue })
  }
  return m
}

// Parcours de chaque demande : les articles du blog qui mènent à une prise de
// contact sont la preuve la plus directe de leur utilité (demande d'Alexis, 01/10).
function renderParcours(ld, pages) {
  // Seules les demandes passées par un article sont montrées : le parcours complet
  // de chaque demande faisait trop d'information pour le client (consigne du 01/10).
  const lignes = (ld.parcours ?? [])
    .map((p) => ({ ...p, arr: libellePage(p.entree, pages), avant: libellePage(p.provenance, pages) }))
    .filter((l) => l.arr?.blog || l.avant?.blog)
  if (!lignes.length) return ""
  const cellule = (lib, vide) => !lib ? `<span style="color:var(--gris)">${vide}</span>`
    : lib.blog ? `<strong style="color:var(--bordeaux)">${esc(lib.texte)}</strong>` : esc(lib.texte)
  const rows = lignes.map((l) => `<tr><td>${esc(l.cible)}<br><span style="color:var(--gris);font-size:12px">${esc(dateCourte(l.date))}</span><span class="sur-mobile">arrivée : ${l.arr ? esc(l.arr.texte) : "non tracée"}</span></td><td class="hors-mobile">${cellule(l.arr, "non tracée")}</td><td>${cellule(l.avant, "–")}</td></tr>`).join("")
  const n = lignes.length
  return `<p class="sub-h">Les demandes venues par le blog</p>
  <div class="summary" style="border-left-color:var(--bordeaux)"><strong>${n} demande${n > 1 ? "s" : ""} sur ${ld.total}</strong> ${n > 1 ? "sont passées" : "est passée"} par un article du blog avant d'écrire : la preuve que les articles amènent des clients, pas seulement des lecteurs.</div>
  <table>
    <thead><tr><th>Demande</th><th class="hors-mobile">Arrivée sur le site</th><th>Page juste avant le formulaire</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="note">« Arrivée sur le site » est la première page vue en venant d'un moteur de recherche ou d'un lien. Seules la page d'arrivée et celle qui précède le formulaire sont connues : un article lu entre les deux ne se voit pas, ce chiffre est donc un minimum.</p>`
}

// Bloc "Demandes reçues" — placé haut dans le rapport, c'est le résultat business
// que le client regarde en premier.
export function renderLeads(ld, monthLabel, pages = new Map()) {
  if (!ld) return ""
  if (ld.total === 0 && ld.newsletter === 0) {
    return `<h2>Demandes reçues</h2>
    <p class="lead">Les demandes envoyées via les formulaires du site en ${esc(monthLabel)}.</p>
    <div class="card"><p style="margin:0;color:var(--gris)">Aucune demande enregistrée sur cette période.</p></div>`
  }
  const cibleRows = ld.parCible.map(([c, n]) => `<tr><td>${esc(c)}</td><td class="num">${n}</td></tr>`).join("")
  const canalRows = ld.parCanal.map(([c, n]) => {
    const strong = c === "ChatGPT"
    return `<tr><td>${strong ? `<strong style="color:var(--bordeaux)">${esc(c)}</strong>` : esc(c)}</td><td class="num">${n}</td></tr>`
  }).join("")
  // Déclaratif : « IA » mis en avant, c'est le canal que rien d'autre ne mesure.
  const declareRows = (ld.parDeclare ?? []).map(([c, n]) => {
    const strong = /IA$|ChatGPT/.test(c)
    return `<tr><td>${strong ? `<strong style="color:var(--bordeaux)">${esc(c)}</strong>` : esc(c)}</td><td class="num">${n}</td></tr>`
  }).join("")
  // `ia` n'existe pas dans les instantanés d'avant octobre 2026 : on y garde
  // l'ancien encart, qui ne comptait que les clics tracés depuis ChatGPT.
  const ia = ld.ia
  const pl = (n, un, plusieurs) => (n > 1 ? plusieurs : un)
  const chatgptNote = ia && ia.total > 0
    ? `<div class="summary" style="border-left-color:var(--bordeaux)"><strong>Signal IA :</strong> ${ia.total} demande${pl(ia.total, "", "s")} sur ${ld.total} ${pl(ia.total, "vient", "viennent")} d'une IA ce mois-ci${ia.tracees && ia.declareesSeules
      ? ` : ${ia.tracees} ${pl(ia.tracees, "tracée", "tracées")} jusqu'au clic, ${ia.declareesSeules} ${pl(ia.declareesSeules, "déclarée", "déclarées")} par le prospect seulement`
      : ia.declareesSeules ? `, toutes déclarées par le prospect` : ""}.${ia.declareesSeules ? " Un lien ouvert depuis l'application ChatGPT arrive le plus souvent sans laisser de trace : seule la colonne « Ce qu'ils déclarent » le voit, d'où un chiffre plus bas dans la colonne des canaux." : ""}</div>`
    : !ia && ld.chatgpt > 0
    ? `<div class="summary" style="border-left-color:var(--bordeaux)"><strong>Signal IA :</strong> ${ld.chatgpt} demande${ld.chatgpt > 1 ? "s" : ""} ${ld.chatgpt > 1 ? "sont arrivées" : "est arrivée"} via ChatGPT ce mois-ci. Les visiteurs qui interrogent une IA avant de choisir un lieu commencent à trouver le château : un premier retour du travail de visibilité sur les moteurs de réponse.</div>`
    : ""
  return `<h2>Demandes reçues</h2>
  <p class="lead">Les demandes de contact envoyées via les formulaires du site en ${esc(monthLabel)}, ventilées par activité et par canal d'origine.${ld.newsletter ? ` S'ajoutent ${ld.newsletter} inscription${ld.newsletter > 1 ? "s" : ""} à la newsletter.` : ""}</p>
  <div class="kpis" style="grid-template-columns:repeat(3,1fr)">
    <div class="kpi"><div class="l">Demandes de contact</div><div class="v">${ld.total}</div><div class="n">via les formulaires</div></div>
    <div class="kpi"><div class="l">Source identifiée</div><div class="v">${ld.identifies}<span style="font-size:15px;color:var(--gris)"> / ${ld.total}</span></div><div class="n">canal d'origine connu</div></div>
    <div class="kpi"><div class="l">Newsletter</div><div class="v">${ld.newsletter}</div><div class="n">nouvelles inscriptions</div></div>
  </div>
  ${chatgptNote}
  <div class="leadsgrid" style="display:grid;grid-template-columns:${declareRows ? "1fr 1fr 1fr" : "1fr 1fr"};gap:18px;margin-top:14px">
    <div><table><thead><tr><th>Par activité</th><th class="num">Demandes</th></tr></thead><tbody>${cibleRows || `<tr><td colspan="2" style="color:var(--gris)">—</td></tr>`}</tbody></table></div>
    <div><table><thead><tr><th>Par canal d'origine</th><th class="num">Demandes</th></tr></thead><tbody>${canalRows || `<tr><td colspan="2" style="color:var(--gris)">—</td></tr>`}</tbody></table></div>
    ${declareRows ? `<div><table><thead><tr><th>Ce qu'ils déclarent</th><th class="num">Demandes</th></tr></thead><tbody>${declareRows}</tbody></table></div>` : ""}
  </div>
  <p class="note">Le canal est déduit de la première visite (moteur de recherche nommé, IA, réseaux, lien direct). ${declareRows
    ? `La troisième colonne vient du champ « Comment nous avez-vous connus &#63; » du formulaire, renseigné par ${ld.declares} personne${ld.declares > 1 ? "s" : ""} ce mois-ci. C'est la seule mesure qui rattrape le bouche à oreille et les réponses d'IA, invisibles pour les outils de suivi.`
    : `Une part des demandes reste en « source non identifiée » : le champ « Comment nous avez-vous connus &#63; » vient d'être ajouté aux formulaires, ses premiers résultats apparaîtront le mois prochain.`}</p>
  ${(ld.recommandations ?? []).length ? `<p class="note"><strong>Recommandations nommées :</strong> ${ld.recommandations.map((r) => `${esc(r.cible)}, ${esc(r.detail.charAt(0).toLowerCase() + r.detail.slice(1))}`).join(" ; ")}.</p>` : ""}
  ${renderParcours(ld, pages)}`
}

// ── Fréquentation du site (Umami, analytics cookieless) ────────────────────
const UMAMI_BASE = (process.env.UMAMI_BASE || "https://umami.morain.fr").replace(/\/+$/, "")
let _umamiWebsiteId = process.env.UMAMI_WEBSITE_ID || process.env.PUBLIC_UMAMI_WEBSITE_ID || ""
// Tableau de bord Umami public partagé, proposé au client pour aller plus loin.
const UMAMI_SHARE_URL = process.env.UMAMI_SHARE_URL || "https://umami.morain.fr/share/JFnzMWJRC8wXe752"
// En deçà, le mois précédent n'est pas une base fiable (mise en place d'Umami en
// cours) : on masque alors les comparaisons M-1 plutôt que d'afficher un delta faux.
const UMAMI_MIN_BASELINE = 100

// Auth Umami, dans cet ordre : clé API, couple login/mot de passe, puis le jeton
// du tableau de bord public déjà partagé au client. Ce dernier ne demande aucun
// secret, donc il tient quand le mot de passe change ou manque sur Vercel : sans
// ce repli, le bloc « Fréquentation » disparaissait du rapport sans un mot.
let _umamiHeaders = null

async function umamiShareHeaders() {
  const shareId = (UMAMI_SHARE_URL.match(/\/share\/([^/?#]+)/) || [])[1]
  if (!shareId) return null
  const res = await fetch(`${UMAMI_BASE}/api/share/${shareId}`, { signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new Error(`Umami share ${res.status}`)
  const data = await res.json()
  // Le partage porte lui-même l'identifiant du site : dernier filet si la variable
  // d'environnement manque.
  if (!_umamiWebsiteId) _umamiWebsiteId = data.websiteId || ""
  return { "x-umami-share-token": data.token }
}

async function umamiAuthHeaders() {
  // Umami auto-hébergé : la clé passe en jeton Bearer. L'en-tête `x-umami-api-key`
  // n'existe que sur Umami Cloud, il rendait 401 ici (constaté le 02/11/2026).
  if (process.env.UMAMI_API_KEY) return { authorization: `Bearer ${process.env.UMAMI_API_KEY}` }
  if (_umamiHeaders) return _umamiHeaders
  const user = process.env.UMAMI_USERNAME, pass = process.env.UMAMI_PASSWORD
  if (user && pass) {
    try {
      const res = await fetch(`${UMAMI_BASE}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: user, password: pass }),
        signal: AbortSignal.timeout(15000),
      })
      if (res.ok) return (_umamiHeaders = { authorization: `Bearer ${(await res.json()).token}` })
      console.warn(`[rapport] Umami : login ${res.status}, repli sur le tableau de bord partagé.`)
    } catch (e) {
      console.warn(`[rapport] Umami : login injoignable (${e.message}), repli sur le tableau de bord partagé.`)
    }
  }
  return (_umamiHeaders = await umamiShareHeaders())
}

async function umamiGet(path, headers) {
  const res = await fetch(`${UMAMI_BASE}${path}`, { headers, signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new Error(`Umami ${path.split("?")[0]} ${res.status}`)
  return res.json()
}

// Bornes d'un mois AAAA-MM en millisecondes UTC.
function monthRangeMs(ym) {
  const [y, m] = ym.split("-").map(Number)
  return { start: Date.UTC(y, m - 1, 1), end: Date.UTC(y, m, 1) - 1 }
}

// Sessions du mois, page par page (1 000 par appel, en parallèle après la
// première), réduites au bilan des robots. null si la liste ne se lit pas.
async function umamiRobots(id, r, headers) {
  try {
    const url = (p) => `/api/websites/${id}/sessions?startAt=${r.start}&endAt=${r.end}&page=${p}&pageSize=1000`
    const first = await umamiGet(url(1), headers)
    const total = Math.ceil((first?.count ?? 0) / 1000)
    const suite = await Promise.all(Array.from({ length: Math.max(0, total - 1) }, (_, i) => umamiGet(url(i + 2), headers)))
    return bilanRobots([first, ...suite].flatMap((j) => (Array.isArray(j?.data) ? j.data : [])))
  } catch (e) {
    console.warn("[rapport] Umami : sessions illisibles, robots non retirés :", e.message)
    return null
  }
}

// Tire les stats du mois + du mois précédent (deltas maison), plus le top des
// pages et des sources. Renvoie null sans website id ou sans identifiants.
async function pullUmami(ym) {
  try {
    const headers = await umamiAuthHeaders()
    if (!headers) { console.log("[rapport] Umami : ni identifiants ni tableau partagé, bloc trafic ignoré."); return null }
    if (!_umamiWebsiteId) { console.log("[rapport] Umami : website id absent, bloc trafic ignoré."); return null }
    const [y, m] = ym.split("-").map(Number)
    const prevYm = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`
    const cur = monthRangeMs(ym), prev = monthRangeMs(prevYm)
    const id = _umamiWebsiteId
    const q = (r) => `startAt=${r.start}&endAt=${r.end}`
    // Cette build d'Umami expose les pages via type=path (pas url) et les canaux
    // d'acquisition déjà groupés via type=channel. type=entry donne la page par
    // laquelle la visite commence : ce n'est pas le classement des pages vues, et
    // c'est lui qui dit quelle porte du site travaille vraiment.
    const arr = (v) => (Array.isArray(v) ? v : [])
    const [stats, statsPrev, pages, channels, entries, devices, referrers] = await Promise.all([
      umamiGet(`/api/websites/${id}/stats?${q(cur)}`, headers),
      umamiGet(`/api/websites/${id}/stats?${q(prev)}`, headers),
      umamiGet(`/api/websites/${id}/metrics?type=path&${q(cur)}&limit=8`, headers).then(arr).catch(() => []),
      umamiGet(`/api/websites/${id}/metrics?type=channel&${q(cur)}&limit=8`, headers).then(arr).catch(() => []),
      umamiGet(`/api/websites/${id}/metrics?type=entry&${q(cur)}&limit=8`, headers).then(arr).catch(() => []),
      umamiGet(`/api/websites/${id}/metrics?type=device&${q(cur)}&limit=8`, headers).then(arr).catch(() => []),
      // Référents bruts, pour séparer les moteurs que le canal organicSearch confond.
      umamiGet(`/api/websites/${id}/metrics?type=referrer&${q(cur)}&limit=200`, headers).then(arr).catch(() => []),
    ])
    // Umami v2 renvoie {value, prev} par métrique ; on ne garde que value.
    const val = (o, k) => (o && o[k] && typeof o[k] === "object" ? o[k].value : o?.[k]) ?? 0
    // Robots retirés des deux mois (rapport-robots.mjs) : sans quoi le mois suivant
    // se comparerait à un mois gonflé. Liste des sessions illisible : chiffres bruts.
    const [robots, robotsPrev] = await Promise.all([umamiRobots(id, cur, headers), umamiRobots(id, prev, headers)])
    const brut = (o) => ({ visitors: val(o, "visitors"), pageviews: val(o, "pageviews"), visits: val(o, "visits"), bounces: val(o, "bounces"), totaltime: val(o, "totaltime") })
    const net = retirerRobots({ ...brut(stats), topPages: pages.filter((r) => r.x).map((r) => ({ path: r.x, views: r.y })), channels: channels.filter((r) => r.x).map((r) => ({ key: r.x, visits: r.y })), entryPages: entries.filter((r) => r.x).map((r) => ({ path: r.x, visits: r.y })), devices: devices.filter((r) => r.x) }, robots)
    const netPrev = retirerRobots(brut(statsPrev), robotsPrev)
    const pv = net.pageviews, vs = net.visitors, sess = net.visits
    const bounces = net.bounces, totaltime = net.totaltime
    const pvPrev = netPrev.pageviews, vsPrev = netPrev.visitors, sessPrev = netPrev.visits
    // Le mois précédent ne sert de base que s'il a assez de données (Umami déjà en
    // place). Sinon on n'affiche aucune comparaison M-1 (premier mois de mesure).
    const hasBaseline = pvPrev >= UMAMI_MIN_BASELINE
    return {
      ym, prevYm, hasBaseline,
      pageviews: pv, visitors: vs, visits: sess,
      dPageviews: hasBaseline ? pv - pvPrev : null,
      dVisitors: hasBaseline ? vs - vsPrev : null,
      dVisits: hasBaseline ? sess - sessPrev : null,
      bounceRate: sess && bounces != null ? Math.round((bounces / sess) * 100) : null,
      avgSec: sess ? Math.round(totaltime / sess) : null,
      robotsRetires: net.robotsRetires ?? 0,
      topPages: net.topPages.slice(0, 8),
      channels: net.channels.slice(0, 6),
      entryPages: net.entryPages.slice(0, 8),
      // Umami classe par largeur d'écran : la frontière laptop / desktop est un
      // artefact de mesure, pas un usage. On regroupe les deux sous « ordinateur »,
      // le détail reste dans le tableau de bord lié plus haut.
      devices: groupDevices(net.devices),
      moteurs: visitesParMoteur(referrers),
    }
  } catch (e) {
    console.error("[rapport] pullUmami KO:", e.message)
    return null
  }
}

// Bing Webmaster Tools : trafic jour par jour et recherches par semaine, sur les
// six derniers mois environ. La propriété suivie est le www : l'ancienne, sans
// www, s'est arrêtée au 13/07/2026 avec la redirection vers le www.
const BING_SITE = "https://www.chateaudelahuberdiere.com/"
async function pullBing(ym) {
  const key = process.env.BING_WEBMASTER_API_KEY
  if (!key) { console.log("[rapport] Bing : BING_WEBMASTER_API_KEY absente, bloc ignoré."); return null }
  const get = async (methode) => {
    const res = await fetch(`https://ssl.bing.com/webmaster/api.svc/json/${methode}?siteUrl=${encodeURIComponent(BING_SITE)}&apikey=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(20000) })
    const body = await res.json().catch(() => ({}))
    // Bing répond 200 avec { ErrorCode, Message } quand la propriété n'est pas vérifiée.
    if (!res.ok || body.ErrorCode) throw new Error(`Bing ${methode} ${res.status} ${body.Message || ""}`.trim())
    return Array.isArray(body.d) ? body.d : []
  }
  try {
    const [trafic, requetes] = await Promise.all([get("GetRankAndTrafficStats"), get("GetQueryStats")])
    return bilanBing(trafic, requetes, ym)
  } catch (e) {
    console.error("[rapport] pullBing KO:", e.message)
    return null
  }
}

function fmtDuration(sec) {
  if (sec == null) return "–"
  if (sec < 60) return `${sec} s`
  return `${Math.floor(sec / 60)} min ${String(sec % 60).padStart(2, "0")}`
}

// Umami sépare « laptop » et « desktop » sur un seuil de largeur d'écran. Les deux
// sont le même usage pour le client, et le seuil produit des écarts qui ne veulent
// rien dire d'un mois sur l'autre. Trois familles suffisent au rapport.
const DEVICE_FAMILIES = { mobile: "Mobile", tablet: "Tablette", laptop: "Ordinateur", desktop: "Ordinateur" }
function groupDevices(rows) {
  const total = new Map()
  for (const r of Array.isArray(rows) ? rows : []) {
    const label = DEVICE_FAMILIES[r?.x] || (r?.x ? "Autre" : null)
    if (!label) continue
    total.set(label, (total.get(label) || 0) + (Number(r.y) || 0))
  }
  return [...total.entries()].map(([label, visits]) => ({ label, visits })).sort((a, b) => b.visits - a.visits)
}

// Traduit les canaux d'acquisition Umami en libellés client.
const CHANNEL_LABELS = {
  direct: "Accès direct",
  organicSearch: "Moteurs de recherche",
  paidSearch: "Publicité sur les moteurs",
  llm: "Assistants IA",
  paidAds: "Publicité",
  organicSocial: "Réseaux sociaux",
  paidSocial: "Réseaux sociaux (payant)",
  organicVideo: "Vidéo",
  referral: "Sites référents",
  email: "Email",
  unknown: "Autre",
}
function channelLabel(key) {
  return CHANNEL_LABELS[key] || (key ? key.charAt(0).toUpperCase() + key.slice(1) : "Autre")
}

// Bloc "Fréquentation du site" : le trafic Umami du mois, en résumé lisible.
export function renderTraffic(td, monthLabel) {
  if (!td) return ""
  const badge = (d) => d == null ? '<span class="flat">réf.</span>' : d > 0 ? `<span class="up">▲ +${fr(d)}</span>` : d < 0 ? `<span class="down">▼ ${fr(d)}</span>` : '<span class="flat">=</span>'
  if (td.pageviews === 0 && td.visitors === 0) {
    return `<h2>Fréquentation du site</h2>
    <p class="lead">Le trafic mesuré sur le site en ${esc(monthLabel)} (mesure anonyme, sans cookie). <a href="${UMAMI_SHARE_URL}" target="_blank" rel="noopener">Voir le tableau de bord détaillé &rarr;</a></p>
    <div class="card"><p style="margin:0;color:var(--gris)">Aucune visite enregistrée sur cette période.</p></div>`
  }
  // Page d'entrée : celle par laquelle la visite commence. Une page peut être très
  // vue sans jamais faire entrer personne, et l'inverse est vrai aussi.
  const entryRows = (td.entryPages || []).map((p) => `<tr><td>${esc(p.path)}</td><td class="num">${fr(p.visits)}</td></tr>`).join("")
  const deviceRows = (td.devices || []).map((d) => `<tr><td>${esc(d.label)}</td><td class="num">${fr(d.visits)}</td></tr>`).join("")
  // Umami ne classe pas toutes les visites (le direct notamment) : on complète par
  // une ligne « reste » pour que la ventilation totalise bien les visites du mois.
  const rows = td.channels.map((c) => ({ label: channelLabel(c.key), visits: c.visits, key: c.key }))
  const classified = rows.reduce((s, r) => s + r.visits, 0)
  const other = Math.max(0, td.visits - classified)
  if (other > 0) rows.push({ label: "Accès direct / autres", visits: other, key: "_other" })
  rows.sort((a, b) => b.visits - a.visits)
  // Sous la ligne des moteurs, le détail par moteur (instantanés depuis novembre
  // 2026 ; les précédents n'ont que le total).
  const moteurRows = (td.moteurs || []).slice(0, 5)
    .map((m) => `<tr><td style="padding-left:18px;color:var(--gris)">dont ${esc(m.moteur)}</td><td class="num" style="color:var(--gris)">${fr(m.visites)}</td></tr>`).join("")
  const refRows = rows.map((r) => {
    const strong = r.key === "organicSearch"
    return `<tr><td>${strong ? `<strong style="color:var(--bordeaux)">${esc(r.label)}</strong>` : esc(r.label)}</td><td class="num">${fr(r.visits)}</td></tr>${strong ? moteurRows : ""}`
  }).join("")
  // Sous-libellé d'un KPI : comparaison M-1 seulement si le mois précédent est fiable.
  const sub = (d, plain) => td.hasBaseline ? `${badge(d)} vs mois dernier` : plain
  const dash = `<a href="${UMAMI_SHARE_URL}" target="_blank" rel="noopener">Voir le tableau de bord détaillé &rarr;</a>`
  return `<h2>Fréquentation du site</h2>
  <p class="lead">Le trafic mesuré sur le site en ${esc(monthLabel)}${td.hasBaseline ? ", avec l'évolution depuis le mois précédent" : ""}. Mesure anonyme et sans cookie (Umami). ${dash}</p>
  <div class="kpis">
    <div class="kpi"><div class="l">Visiteurs</div><div class="v">${fr(td.visitors)}</div><div class="n">${sub(td.dVisitors, "personnes uniques")}</div></div>
    <div class="kpi"><div class="l">Pages vues</div><div class="v">${fr(td.pageviews)}</div><div class="n">${sub(td.dPageviews, "pages ouvertes")}</div></div>
    <div class="kpi"><div class="l">Visites</div><div class="v">${fr(td.visits)}</div><div class="n">${sub(td.dVisits, "sessions")}</div></div>
    <div class="kpi"><div class="l">Durée moyenne</div><div class="v">${fmtDuration(td.avgSec)}</div><div class="n">${td.bounceRate != null ? td.bounceRate + " % en une page" : "par visite"}</div></div>
  </div>
  <div class="leadsgrid" style="display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:14px">
    <div><table><thead><tr><th>Par où les visiteurs entrent</th><th class="num">Visites</th></tr></thead><tbody>${entryRows || `<tr><td colspan="2" style="color:var(--gris)">—</td></tr>`}</tbody></table></div>
    <div><table><thead><tr><th>D'où viennent les visiteurs</th><th class="num">Visites</th></tr></thead><tbody>${refRows || `<tr><td colspan="2" style="color:var(--gris)">—</td></tr>`}</tbody></table></div>
    <div><table><thead><tr><th>Sur quel appareil</th><th class="num">Visiteurs</th></tr></thead><tbody>${deviceRows || `<tr><td colspan="2" style="color:var(--gris)">—</td></tr>`}</tbody></table></div>
  </div>
  <p class="note">« Visiteurs » compte les personnes uniques, « visites » leurs sessions, « pages vues » le total des pages ouvertes. Le taux « en une page » mesure les visiteurs partis après une seule page. Les canaux regroupent l'origine des visites : moteurs de recherche (Google, Bing, Ecosia, DuckDuckGo, Qwant, Brave…), réseaux sociaux, publicité, accès direct, sites référents. « Par où les visiteurs entrent » compte la première page de chaque visite : c'est la porte d'entrée réelle du site. L'appareil est déduit de la taille de l'écran.${td.robotsRetires ? ` Ces chiffres excluent ${fr(td.robotsRetires)} visiteurs automatiques (robots), reconnus à leur signature technique.` : ""}${td.hasBaseline ? "" : " C'est le premier mois de mesure Umami : la comparaison avec le mois précédent apparaîtra au prochain rapport."}</p>`
}

// Encart "Ce qui a été réalisé ce mois-ci" : le travail concret livré, en langage
// client. Alimenté à la main via src/data/rapport-travaux.json (clé AAAA-MM).
// Un élément est soit une phrase (mois d'avant novembre 2026), soit
// { titre, texte } : l'intitulé en gras se lit en diagonale, le texte tient en une ou deux phrases.
export function renderTravaux(items) {
  if (!Array.isArray(items) || !items.length) return ""
  const contenu = (t) => (t && typeof t === "object"
    ? `<strong style="color:var(--ink,#212121)">${esc(t.titre)}.</strong> ${esc(t.texte)}`
    : esc(t))
  const li = items.map((t) =>
    `<li style="position:relative;padding:9px 0 9px 28px;border-bottom:1px solid #efeada">
      <span style="position:absolute;left:2px;top:9px;color:var(--bordeaux);font-weight:700">✓</span>${contenu(t)}</li>`
  ).join("")
  return `<h2>Ce qui a été réalisé ce mois-ci</h2>
  <p class="lead">Le détail concret du travail mené sur votre site et votre référencement sur la période.</p>
  <div class="card"><ul style="margin:0;padding:0;list-style:none">${li}</ul></div>`
}

// Mouvement d'une position vs le rapport précédent.
function movement(cur, prev, hasPrev) {
  if (!hasPrev) return { txt: "", cls: "flat" } // mois de référence
  if (cur == null && prev == null) return { txt: "", cls: "flat" }
  if (cur == null) return { txt: "sorti", cls: "down" }
  if (prev == null) return { txt: "entrée", cls: "up" }
  const d = prev - cur // >0 = a gagné des places (rang plus petit = mieux)
  if (d > 0) return { txt: `▲ ${d}`, cls: "up" }
  if (d < 0) return { txt: `▼ ${-d}`, cls: "down" }
  return { txt: "=", cls: "flat" }
}

/**
 * Le gain le plus rapide : les recherches où le château est déjà en page 2 ou 3.
 */
export function renderGains(opportunities) {
  if (!opportunities.length) return ""
  return `<h2>Où aller chercher les prochains gains</h2>
  <h3 class="sub-h">Vous y êtes presque</h3>
  <p class="lead">Ces recherches vous placent en page 2 ou 3. Quelques positions à reprendre, c'est le gain le plus rapide.</p>
  <table>
    <thead><tr><th>Recherche</th><th>Intention</th><th class="num">Position</th></tr></thead>
    <tbody>${opportunities.map((s) => `<tr><td>${esc(s.keyword)}</td><td>${esc(s.intent)}</td><td class="num pos">${s.position}</td></tr>`).join("")}</tbody>
  </table>`
}

function renderHtml(data) {
  const { month, serp, gbp, llm, articles, history, exec, leads, traffic, bing = null, brand, competitors, ia, aPortee, gscPositions } = data
  const monthLabel = monthLong(month)
  // Recherches réellement relevées ce mois-ci : les autres ne sont ni gagnées ni perdues.
  const serpMesure = serp.filter((s) => s.releve !== false)
  const serpNonReleves = serp.length - serpMesure.length
  const kpiClasses = kpiBaseFixe(serp, (s) => s.position != null, "dans le top 100 Google")
  const bestPos = bestKeyword(serp)

  // Rapport précédent (pour les mouvements de position).
  const prevReport = [...history].reverse().find((h) => h.month < month && h.positions)
  const hasPrev = !!prevReport
  const prevPos = prevReport?.positions ?? {}

  // Opportunités : mots-clés en page 2-3 (11 à 30), les plus proches de la page 1.
  const opportunities = serp.filter((s) => s.position != null && s.position >= 11 && s.position <= 30).sort((a, b) => a.position - b.position)

  // Aperçus IA de Google (AI Overviews). Déployés en France le 22 juillet 2026 :
  // on mesure sur quels mots-clés l'encart s'affiche, et s'il cite le château.
  // Le tableau des articles ne montre que la production du mois : le cumul
  // rallongeait la liste à chaque rapport sans rien dire du travail livré.
  const articlesMois = articles.filter((a) => (a.publishedAt || "").slice(0, 7) === month)
  // Le tableau des positions ne détaille que les recherches où le château apparaît.
  // Les autres disaient toutes la même chose sur onze lignes : « non classé ».
  // Notoriété. `complet` n'existe pas dans les instantanés d'avant la Search
  // Console : on y retombe sur l'ancienne règle, le dernier point n'est pas annoncé.
  const brandPts = (brand?.serie ?? []).map((p, i, a) => ({
    ...p,
    complet: p.complet ?? i < a.length - 1,
    mesure: p.mesure ?? false, // instantanés d'avant la Search Console : tout était estimé
  }))
  const brandMixte = brand?.source === "mixte"
  const brandGsc = brand?.source === "gsc" || brandMixte
  // Le chiffre annoncé vient toujours d'un mois MESURÉ et complet. À défaut de
  // mesure, du dernier mois complet, quitte à ce qu'il soit estimé.
  const brandConfirme = [...brandPts].reverse().find((p) => p.complet && p.mesure)
    ?? [...brandPts].reverse().find((p) => p.complet) ?? null
  const comparaison = pointDeComparaison(brandPts, brandConfirme)
  const brandAnPasse = comparaison?.point ?? null
  const serpClasses = serp.filter((s) => s.position != null).sort((a, b) => a.position - b.position)
  const serpAbsents = serpMesure.filter((s) => s.position == null)
  const absents = repartirAbsents(serpAbsents, prevPos, hasPrev, gscPositions ?? {})
  const aioKw = serp.filter((s) => s.aio)
  const aioCitedKw = serp.filter((s) => s.aioCited)
  const kpiAio = kpiBaseFixe(serp, (s) => s.aio, aioKw.length && aioKw.length <= 3 ? aioKw.map((x) => `«\u00a0${x.keyword}\u00a0»`).join(", ") : "sur vos mots-clés suivis")

  // Visibilité IA : pivot par question (thème × moteurs).
  const perQuestion = LLM_PROMPTS.map((p, idx) => {
    const citedBy = llm.filter((e) => e.rows[idx]?.cited).map((e) => e.engine)
    const answered = llm.filter((e) => !e.rows[idx]?.error).length
    return { theme: p.theme, prompt: p.prompt, citedBy, answered }
  })
  // Relevé OpenSEO (depuis octobre 2026) ou relevé direct des instantanés d'avant.
  const { cites: citedTotal, reponses: answeredTotal } = ia ? bilanIa(ia) : {
    cites: perQuestion.reduce((s, q) => s + q.citedBy.length, 0),
    reponses: perQuestion.reduce((s, q) => s + q.answered, 0),
  }
  const muets = llm.filter((e) => !e.rows.some((r) => !r.error)).map((e) => e.engine)
  // La note de changement d'outil ne paraît que le premier mois mesuré par OpenSEO.
  const rapportPrecedent = [...history].reverse().find((h) => h.month < month && h.hasReport)
  const changementMethode = !!ia && !!rapportPrecedent && rapportPrecedent.iaSource !== "openseo"

  // Archives : rapports précédents déjà générés (hors mois courant).
  const archiveMonths = history.filter((h) => h.hasReport && h.month < month).map((h) => h.month).sort((a, b) => b.localeCompare(a))
  const archivesHtml = archiveMonths.length
    ? `<div class="arch"><span style="color:var(--gris)">Rapports précédents : </span>${archiveMonths.map((m) => `<a href="/rapport?m=${m}">${esc(monthLong(m))}</a>`).join("")}</div>`
    : ""

  return `<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Château de la Huberdière · Rapport SEO ${esc(monthLabel)}</title>
<meta name="robots" content="noindex,nofollow">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600&family=Playfair+Display:wght@600;700&display=swap" rel="stylesheet">
<style>
  :root{--bordeaux:#8B0000;--creme:#F4F2EC;--encre:#212121;--gris:#646464;--or:#B08D57;--vert:#2E7D32;--rouge:#B23A3A}
  *{box-sizing:border-box}
  body{margin:0;background:var(--creme);color:var(--encre);font-family:Montserrat,system-ui,sans-serif;line-height:1.55}
  .wrap{max-width:1000px;margin:0 auto;padding:0 24px}
  header{background:var(--bordeaux);color:#fff;padding:40px 0 34px}
  header .wrap{display:flex;flex-direction:column;gap:6px}
  h1{font-family:"Playfair Display",serif;font-weight:700;font-size:30px;margin:0}
  header .sub{opacity:.85;font-size:15px}
  h2{font-family:"Playfair Display",serif;color:var(--bordeaux);font-size:22px;margin:44px 0 4px;font-weight:600}
  h2 + .lead{color:var(--gris);margin:0 0 18px;font-size:14px}
  .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:26px}
  .kpi{background:#fff;border:1px solid #e6e1d6;border-radius:4px;padding:16px 18px}
  .kpi .l{font-size:11px;letter-spacing:.03em;color:var(--gris);text-transform:uppercase}
  .kpi .v{font-family:"Playfair Display",serif;font-size:28px;color:var(--encre);margin-top:4px}
  .kpi .n{font-size:12px;color:var(--gris);margin-top:2px}
  .summary{background:#fff;border:1px solid #e6e1d6;border-left:3px solid var(--or);border-radius:4px;padding:18px 22px;margin-top:26px;font-size:15px}
  .summary strong{color:var(--bordeaux)}
  table{width:100%;border-collapse:collapse;margin-top:10px;background:#fff;border:1px solid #e6e1d6}
  th,td{text-align:left;padding:10px 12px;font-size:14px;border-bottom:1px solid #efeada;vertical-align:top}
  th{background:#faf8f2;color:var(--gris);font-size:12px;text-transform:uppercase;letter-spacing:.03em;font-weight:600}
  td.num{text-align:right;font-variant-numeric:tabular-nums}
  th.num{text-align:right}
  .tag{display:inline-block;background:#efeada;color:#5c4b3c;border-radius:3px;padding:2px 8px;margin:2px 4px 2px 0;font-size:12px}
  .yes{color:var(--vert);font-weight:600}.no{color:var(--rouge)}
  .up{color:var(--vert);font-weight:600}.down{color:var(--rouge);font-weight:600}.flat{color:var(--gris)}
  .badge{display:inline-block;background:#eef4ee;color:var(--vert);border:1px solid #cfe3cf;border-radius:3px;padding:1px 7px;margin:1px 3px 1px 0;font-size:12px;font-weight:600}
  .card{background:#fff;border:1px solid #e6e1d6;border-radius:4px;padding:20px 22px;margin-top:14px}
  .note{font-size:13px;color:var(--gris);margin:10px 2px 0}
  a{color:var(--bordeaux)}
  footer{color:var(--gris);font-size:12px;padding:40px 0 60px}
  footer .arch{margin-bottom:14px}
  footer .arch a{margin-right:12px;white-space:nowrap}
  .pos{font-weight:600}
  /* « Pour le mois prochain » : deux colonnes sous un filet bordeaux, éléments numérotés. */
  .propositions-grille{display:grid;grid-template-columns:1fr 1fr;gap:32px;margin-top:6px}
  .propositions{border-top:2px solid var(--bordeaux)}
  .propositions .sub-h{margin:14px 0 4px}
  .propositions ol{list-style:none;counter-reset:prop;margin:0;padding:0}
  .propositions li{counter-increment:prop;position:relative;padding:10px 0 10px 28px;border-bottom:1px solid #efeada;font-size:14px}
  .propositions li:last-child{border-bottom:0}
  .propositions li::before{content:counter(prop);position:absolute;left:2px;top:9px;font-family:"Playfair Display",serif;font-weight:600;color:var(--bordeaux)}
  .propositions li strong{color:var(--encre)}
  .encart{border-top:2px solid var(--bordeaux);margin-top:30px;padding-top:2px}
  .encart .sub-h{margin:14px 0 6px}
  .encart p{font-size:14px;margin:0 0 10px}
  .encart p strong{color:var(--encre)}
  .encart-intro{color:var(--gris)}
  .encart-lien a{color:var(--bordeaux);font-weight:600;text-decoration:none}
  /* Voisins regardés de près : chiffres comparés avec barres, puis une fiche par voisin. */
  .titre-voisins,.fiche-voisin h4{font-family:"Playfair Display",serif;color:var(--encre);font-size:16px;font-weight:600;margin:20px 0 4px}
  .chiffres-voisins td{vertical-align:middle}
  .formules-mission td{vertical-align:top}
  .formules-mission td:first-child{font-weight:600}
  .chiffres-voisins th:last-child,.chiffres-voisins td:last-child{background:#fbf7f0}
  .chiffres-voisins th:last-child{color:var(--bordeaux)}
  .detail-voisin{display:block;color:var(--gris);font-size:12px;margin-top:2px}
  .barre-voisin{display:block;width:100%;height:8px;margin-top:5px}
  .barre-vous{fill:#8B0000}.barre-eux{fill:#9a948a}
  .fiche-voisin{border-top:1px solid #e6e1d6;margin-top:22px;padding-top:2px}
  .fiche-voisin + p,.garder + p{border-top:1px solid #e6e1d6;margin-top:22px!important;padding-top:14px}
  .statut-voisin{color:var(--gris);font-size:13px!important;margin:0 0 8px!important}
  .plus-moins{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:4px}
  .pm-titre{font-size:12px!important;font-weight:600;color:var(--gris);margin:6px 0 4px!important}
  .plus,.moins,.garder-liste{list-style:none;margin:0;padding:0}
  .plus li,.moins li,.garder-liste li{position:relative;padding:5px 0 5px 20px;font-size:14px;border-bottom:1px solid #f1ede3}
  .plus li:last-child,.moins li:last-child,.garder-liste li:last-child{border-bottom:0}
  .plus li::before,.moins li::before,.garder-liste li::before{position:absolute;left:2px;top:4px;font-weight:700}
  .plus li::before{content:"+";color:var(--encre)}
  .moins li::before{content:"−";color:var(--gris)}
  .garder{background:#fff;border-left:3px solid var(--bordeaux);padding:6px 16px 8px;margin-top:12px}
  .garder-liste li::before{content:"→";color:var(--bordeaux);font-weight:600}
  .evolution-ia td{padding-top:8px;padding-bottom:8px;vertical-align:middle}
  details.note summary{cursor:pointer;color:var(--bordeaux)}
  details.note ul{margin:8px 0 0;padding-left:18px}
  details.note li{margin-bottom:4px}
  .sub-h{font-family:"Playfair Display",serif;color:var(--encre);font-size:17px;margin:26px 0 2px;font-weight:600}
  /* Téléphone : une colonne secondaire (.hors-mobile) disparaît et revient en
     ligne grise sous la première cellule (.sur-mobile), comme dans « Face aux
     voisins ». Limité à l'écran : la zone utile d'une page A4 fait environ 700 px,
     sous ce seuil, et l'impression garde toutes ses colonnes. */
  .sur-mobile{display:none}
  @media screen and (max-width:720px){
    .propositions-grille{grid-template-columns:1fr;gap:18px}
    .plus-moins{grid-template-columns:1fr;gap:6px}
    .chiffres-voisins th,.chiffres-voisins td{padding:8px 4px;font-size:12.5px}
    .chiffres-voisins td:first-child{width:42%;padding-left:8px}
    .chiffres-voisins th{font-size:10px;letter-spacing:0}
    .wrap{padding:0 16px}
    th,td{padding:9px 8px}
    th{font-size:11px}
    .sur-mobile{display:block;color:var(--gris);font-size:12px;font-weight:400;margin-top:3px;overflow-wrap:anywhere}
    .hors-mobile{display:none}
    .kpis{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px}
    .kpis .kpi:last-child:nth-child(odd){grid-column:1/-1}
    .kpi{padding:14px;overflow-wrap:anywhere}
  }
  @media(max-width:720px){.voisins th,.voisins td{padding:9px 6px}.voisins th{font-size:11px}.kpis{grid-template-columns:repeat(2,1fr)}h1{font-size:24px}.leadsgrid{grid-template-columns:1fr!important}}
  /* Impression : le client imprime en noir et blanc, fonds désactivés comme par
     défaut dans les navigateurs. Tout ce qui passait par un fond ou une couleur
     (pastilles de mots-clés, badges, vert et rouge des évolutions) passe par un
     contour, un gras ou un symbole ; un titre ne reste jamais seul en bas de page. */
  @page{size:A4;margin:14mm 12mm 16mm}
  @media print{
    body{background:#fff;color:#000;font-size:10.5pt}
    .propositions-grille{grid-template-columns:1fr;gap:14px}
    .propositions{border-top-color:#000}
    .propositions li::before{color:#000}
    .encart{border-top-color:#000;break-inside:avoid}
    .encart-voisins{break-inside:auto}
    .chiffres-voisins,.fiche-voisin{break-inside:avoid}
    .barre-vous{fill:#222}.barre-eux{fill:#aaa}
    .chiffres-voisins th:last-child{color:#000}
    .garder{border-left-color:#000}
    .garder-liste li::before{color:#000}
    .encart-lien a{color:#000}
    .barre-ia{fill:#222}
    .wrap{max-width:none;padding:0}
    header{background:#fff;color:#000;border-bottom:2px solid #000;padding:0 0 14px}
    header .sub{opacity:1;color:#333}
    h1,h2,.sub-h{color:#000}
    h2{margin-top:28px}
    h2,.sub-h,h2 + .lead,.lead{break-after:avoid;page-break-after:avoid}
    /* Les blocs longs (encadré des travaux, tableaux) se coupent entre deux lignes,
       jamais au milieu d'une : les garder entiers poussait chaque section à la page
       suivante et laissait des demi-pages blanches (12 pages au lieu de 8). */
    .kpi,.kpis,.summary,tr,li,figure{break-inside:avoid;page-break-inside:avoid}
    thead{display:table-header-group}
    .card,.kpi,.summary,table{background:#fff;border:1px solid #888}
    .summary{border-left:3px solid #000}
    .summary strong{color:#000}
    th{background:#fff;color:#000;border-bottom:1px solid #000}
    td{border-bottom-color:#bbb}
    .kpi .l,.kpi .n,.note,h2 + .lead,.flat{color:#333}
    .kpi .v{color:#000}
    .tag{background:#fff;border:1px solid #888;color:#000}
    .badge{background:#fff;border:1px solid #000;color:#000}
    .yes,.up,.down{color:#000;font-weight:700}.no{color:#000}
    a{color:#000}
    footer{padding:20px 0 0}
    footer .arch{display:none}
  }
</style></head>
<body>
<header><div class="wrap">
  <div class="sub">Château de la Huberdière · Reporting SEO & visibilité</div>
  <h1>Où en est votre référencement, ${esc(monthLabel)}</h1>
  <div class="sub">Demandes reçues, fréquentation, notoriété, positions Google, comparaison avec les châteaux voisins, présence dans les réponses IA.</div>
</div></header>
<div class="wrap">

  <div class="summary">${exec}</div>

  <div class="kpis">
    <div class="kpi"><div class="l">Mots-clés classés</div><div class="v">${kpiClasses.valeur}<span style="font-size:15px;color:var(--gris)"> / ${kpiClasses.base}</span></div><div class="n">${esc(kpiClasses.note)}</div></div>
    <div class="kpi"><div class="l">Meilleure position</div><div class="v">${bestPos ? "#" + bestPos.position : "–"}</div><div class="n">${bestPos ? esc(bestPos.keyword) : "à conquérir"}</div></div>
    <div class="kpi"><div class="l">Demandes reçues</div><div class="v">${leads?.total ?? "–"}</div><div class="n">via les formulaires du site</div></div>
    <div class="kpi"><div class="l">Cité par les IA</div><div class="v">${citedTotal}<span style="font-size:15px;color:var(--gris)"> / ${answeredTotal}</span></div><div class="n">réponses testées</div></div>
  </div>

  ${renderTravaux(TRAVAUX[month])}

  ${renderLeads(leads, monthLabel, cartePages(articles))}

  ${renderTraffic(traffic, monthLabel)}
  ${renderBing(bing, monthLabel)}

  ${renderNewsletters(NEWSLETTERS[month])}

  ${brandPts.length ? `<h2>Notoriété : on cherche le château par son nom</h2>
  <p class="lead">${brandMixte
    ? "Combien de personnes cherchent le nom du château sur Google, mois par mois. Les premiers mois sont l'estimation de Google, les derniers le comptage réel de votre Search Console."
    : brandGsc
    ? "Nombre de fois où quelqu'un a cherché le nom du château sur Google et vu votre site dans les résultats, mois par mois. Relevé dans votre Search Console."
    : "Nombre de recherches Google portant sur « Château de la Huberdière » et ses variantes, mois par mois."} C'est la trace la plus directe de votre notoriété, et voici pourquoi elle compte plus qu'avant.</p>
  <div class="card">${renderBrandChart(brandPts)}</div>
  ${brandConfirme ? `<div class="kpis" style="grid-template-columns:repeat(2,1fr)">
    <div class="kpi"><div class="l">${brandConfirme.mesure ? "Dernier mois mesuré" : "Dernier mois complet"}</div><div class="v">${fr(brandConfirme.volume)}</div><div class="n">${esc(brandConfirme.label)}, sur le nom du château</div></div>
    <div class="kpi"><div class="l">${esc(comparaison?.titre ?? "Il y a un an")}</div><div class="v">${brandAnPasse ? fr(brandAnPasse.volume) : "–"}</div><div class="n">${brandAnPasse ? `${esc(brandAnPasse.label)}${brandAnPasse.mesure ? "" : ", estimation"}` : "historique encore court"}</div></div>
  </div>` : ""}
  <p class="note">Depuis que Google répond directement dans son aperçu IA, une partie des internautes ne clique plus le lien : ils lisent la réponse, retiennent le nom du château, et reviennent quelques jours plus tard en le tapant dans Google ou en allant droit sur le site. Ce trajet-là n'apparaît nulle part dans les statistiques de trafic. En revanche il se voit ici : plus le nom est cherché, plus le château a été vu et retenu, quel que soit l'endroit où il a été vu. Une courbe qui monte pendant que le trafic depuis les résultats de recherche stagne n'est pas une contradiction, c'est la signature de ce nouveau fonctionnement.</p>
  <p class="note">${brandMixte
    ? `Les barres hachurées sont l'estimation de l'outil publicitaire de Google, seule source qui remonte aussi loin, arrondie par paliers fixes. Les barres pleines sont le comptage réel de votre Search Console, disponible depuis ${esc(monthLong(brand.charniere))}. Les deux mesurent la même chose, la première l'estime et la seconde la compte : le changement d'outil se voit au motif des barres, il n'est jamais fondu dans la courbe. Une barre en pointillé est un mois encore inachevé, que nous n'annonçons pas.`
    : brandGsc
    ? "Ces chiffres sont comptés par Google dans votre Search Console, pas estimés. Google consolide ses données avec deux à trois jours de retard : la dernière barre du graphique est donc tracée en pointillé tant que son mois n'est pas terminé, et les chiffres ci-dessus s'arrêtent au dernier mois complet."
    : "Ces volumes sont des estimations de l'outil publicitaire de Google, arrondies par paliers fixes (320, 390, 480, 590, 720, 880, 1 000…) et publiées avec un mois de décalage. La dernière barre est tracée en pointillé parce qu'un mois tout juste publié saute parfois plusieurs paliers d'un coup, sans que rien ne l'ait justifié : nous ne l'annonçons qu'une fois le mois suivant arrivé."} C'est la pente sur plusieurs mois qui raconte l'essentiel, jamais le dernier point pris seul.</p>
  <p class="note">Les barres pleines comptent toutes les recherches contenant « Huberdière », avec ou sans accent, pour lesquelles votre site s'est affiché : « château de la Huberdière », « … photos », « la Huberdière Nazelles », « la Huberdière » tapée seule. Les barres hachurées ne portent que sur les formulations qui nomment le château : « la Huberdière » seule y désignerait surtout d'autres lieux du même nom, une ferme-auberge et un gîte dans la Manche.</p>` : ""}

  <h2>Où vous sortez dans Google</h2>
  <p class="lead">Les recherches suivies sur lesquelles le château apparaît, et son mouvement depuis le rapport précédent. Position 1 = tout en haut : plus le chiffre est petit, mieux c'est.</p>
  ${serpClasses.length || absents.perdues.length ? `<table>
    <thead><tr><th>Recherche</th><th class="num">Position</th><th class="num">Évolution</th><th class="hors-mobile">En tête de Google</th></tr></thead>
    <tbody>${serpClasses.map((s) => {
      const mv = movement(s.position, prevPos[s.keyword], hasPrev)
      const posCell = s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${s.position}</a>` : String(s.position)
      const tete = s.position === 1 ? '<span class="badge">vous</span>' : esc(s.leader || "")
      const teteMobile = s.position === 1 ? "vous êtes en tête" : s.leader ? `en tête : ${esc(s.leader)}` : ""
      return `<tr><td>${esc(s.keyword)}${teteMobile ? `<span class="sur-mobile">${teteMobile}</span>` : ""}</td><td class="num pos">${posCell}</td><td class="num ${mv.cls}">${mv.txt}</td><td class="hors-mobile" style="color:var(--gris)">${tete}</td></tr>`
    }).join("")}${absents.perdues.map((p) => {
      // Classée le mois dernier, absente des 100 premiers résultats ce mois-ci : dans
      // le tableau, pas noyée parmi les « pas encore classées ».
      const avant = `${p.avant}<sup>${p.avant === 1 ? "er" : "e"}</sup> le mois dernier`
      // Encore vue en première ou deuxième page par la Search Console : pas une sortie.
      // Sa place moyenne du mois va dans la colonne Position, marquée « ≈ » : un
      // chiffre d'une autre mesure, donc pas d'évolution calculée contre le relevé.
      if (p.gsc) {
        const tete = p.leader ? `en tête : ${esc(p.leader)}` : ""
        return `<tr><td>${esc(p.keyword)}${tete ? `<span class="sur-mobile">${tete}</span>` : ""}</td><td class="num pos">≈&nbsp;${fr1(p.gsc.position)}</td><td class="num" style="color:var(--gris)">–</td><td class="hors-mobile" style="color:var(--gris)">${esc(p.leader || "")}</td></tr>`
      }
      return `<tr><td>${esc(p.keyword)}<span class="sur-mobile">${avant}</span></td><td class="num pos" style="color:var(--gris)">–</td><td class="num down">sortie</td><td class="hors-mobile" style="color:var(--gris)">${avant}</td></tr>`
    }).join("")}</tbody>
  </table>` : `<div class="card">Aucune des recherches suivies ne place encore le château dans les 100 premiers résultats.</div>`}
  ${absents.perdues.length && !serp.some((s) => s.organiques != null) ? `<p class="note">« Sortie » : absente du relevé de ce mois alors que classée le mois dernier. L'outil de mesure a rendu ce mois-là des pages de résultats souvent incomplètes : une sortie n'y prouve pas une perte.</p>` : ""}
  ${absents.jamais.length ? `<p class="note"><strong>Pas encore classées (${absents.jamais.length})</strong> : ${absents.jamais.map((s) => esc(s.keyword)).join(", ")}.</p>` : ""}
  ${serpNonReleves ? `<p class="note"><strong>Non relevées ce mois-ci (${serpNonReleves})</strong>, faute de réponse de l'outil de mesure : ${serp.filter((s) => s.releve === false).map((s) => esc(s.keyword)).join(", ")}. Elles ne comptent ni comme gagnées ni comme perdues.</p>` : ""}
  ${absents.perdues.some((p) => p.gsc) ? `<p class="note">« ≈ » : le château n'est pas dans la page relevée ce mois-ci, et le chiffre est sa place moyenne du mois d'après votre Search Console. Le relevé photographie une seule page de Google, un seul jour, vue depuis la France entière. La Search Console compte toutes les vraies recherches du mois, souvent faites près du château, et inclut les encarts Google Maps et hôtels où le site s'affiche, que le relevé ne détaille pas. Les deux mesures ne se comparent pas : pas d'évolution sur ces lignes.</p>` : ""}
  <p class="note">« Évolution » compare au rapport du mois dernier : « entrée » quand le château n'y était pas classé.</p>

  ${aDesVoisins(serp)
    // Voisins lus dans l'instantané quand il les porte : un rejeu ne doit pas
    // afficher « absent » pour un voisin ajouté à COMPETITORS après coup.
    ? renderVoisins(serp, competitors?.rows?.some((r) => !r.isBrand) ? competitors.rows.filter((r) => !r.isBrand).map((r) => ({ domain: r.domain, label: r.label })) : COMPETITORS, "Château de la Huberdière")
    // Instantané d'avant le 28/09 (août) : l'ancien tableau d'estimations DataForSEO
    // contredisait les positions relevées juste au-dessus. Retiré au rejeu (01/10),
    // plutôt que de montrer encore des chiffres faux.
    : ""}
  ${renderEncartConcurrents(ENCARTS[month]?.concurrents)}

  ${aPortee ? renderAPortee(aPortee, (p) => libellePage(p, cartePages(articles))) : renderGains(opportunities)}

  <h2>Articles publiés ce mois-ci</h2>
  <p class="lead">Le contenu mis en ligne pour le château en ${esc(monthLabel)}, avec les mots-clés visés. Cliquez le titre pour lire l'article.</p>
  ${articlesMois.length ? `<table>
    <thead><tr><th>Article</th><th class="hors-mobile">Publié le</th><th class="hors-mobile">Thème</th><th>Mots-clés visés</th></tr></thead>
    <tbody>${articlesMois.map((a) => `<tr><td><a href="${esc(a.url)}" target="_blank" rel="noopener"><strong>${esc(a.title)}</strong></a><span class="sur-mobile">publié le ${esc(dateCourte(a.publishedAt))}, ${esc(themeArticle(a.category))}</span></td><td class="hors-mobile" style="white-space:nowrap">${esc(dateCourte(a.publishedAt))}</td><td class="hors-mobile">${esc(themeArticle(a.category))}</td><td>${a.keywords.map((k) => `<span class="tag">${esc(k)}</span>`).join("")}</td></tr>`).join("")}</tbody>
  </table>` : `<div class="card"><p style="margin:0;color:var(--gris)">Aucun article publié sur cette période.</p></div>`}
  <p class="note">Votre blog compte désormais ${articles.length} article${articles.length > 1 ? "s" : ""} en ligne. Les prochains sont planifiés dans votre <a href="/rapport?doc=calendrier">calendrier éditorial SEO &rarr;</a> : quatre articles par mois, chacun visant une recherche précise de vos futurs clients.</p>

  ${ia ? "" : `<h2>Aperçus IA de Google</h2>
  <p class="lead">Depuis le 22 juillet 2026, Google affiche en France un résumé rédigé par son IA au-dessus des résultats classiques. Il répond directement à la question de l'internaute et cite quelques sites en source. Être cité dans cet encart, c'est occuper la place la plus visible de la page.</p>
  <div class="kpis" style="grid-template-columns:repeat(2,1fr)">
    <div class="kpi"><div class="l">Mots-clés avec aperçu IA</div><div class="v">${kpiAio.valeur}<span style="font-size:15px;color:var(--gris)"> / ${kpiAio.base}</span></div><div class="n">${esc(kpiAio.note)}</div></div>
    <div class="kpi"><div class="l">Château cité en source</div><div class="v">${aioCitedKw.length}</div><div class="n">${aioKw.length ? `sur ${aioKw.length} aperçu${aioKw.length > 1 ? "s" : ""} affiché${aioKw.length > 1 ? "s" : ""}` : "aucun aperçu ce mois-ci"}</div></div>
  </div>
  ${aioKw.length ? `<table style="margin-top:16px">
    <thead><tr><th>Mot-clé déclenchant un aperçu</th><th class="num">Votre position</th><th class="num">Château cité</th><th class="hors-mobile">Sites cités dans l'aperçu</th></tr></thead>
    <tbody>${aioKw.map((s) => {
      const cites = domainesCites(s.aioRefs)
      const sources = cites.length ? cites.slice(0, 4).map(esc).join(", ") : "sources non communiquées"
      return `<tr><td>${esc(s.keyword)}<span class="sur-mobile">${cites.length ? `cités : ${sources}` : sources}</span></td><td class="num pos">${s.position != null ? s.position : '<span style="color:var(--gris)">non classé</span>'}</td><td class="num">${s.aioCited ? '<span class="yes">oui</span>' : '<span class="no">non</span>'}</td><td class="hors-mobile" style="color:var(--gris)">${sources}</td></tr>`
    }).join("")}</tbody>
  </table>` : `<div class="card">Aucun aperçu IA relevé ce mois-ci sur les ${serpMesure.length} recherches mesurées. Google en affiche peu sur les recherches locales et commerciales, qui sont justement les vôtres ; il les réserve surtout aux questions générales, celles que visent les articles du blog.${serpNonReleves ? ` ${serpNonReleves} recherche${serpNonReleves > 1 ? "s n'ont" : " n'a"} pas pu être relevée${serpNonReleves > 1 ? "s" : ""} ce mois-ci, voir plus haut.` : ""}</div>`}
  <p class="note">Sur les recherches où un aperçu s'affiche, le nombre de clics vers les sites baisse nettement, y compris pour la première position. La parade n'est pas de monter d'un rang, c'est d'être la source que l'IA cite. C'est ce qui guide la façon dont vos articles sont désormais écrits : une question par titre, une réponse nette dessous, des chiffres et des détails que personne d'autre ne peut donner sur le château.</p>`}

  ${ia ? renderSectionIa(ia, { history, month, changementMethode }) : `<h2>Visibilité dans les réponses IA</h2>
  <p class="lead">De plus en plus de clients posent leur question à ChatGPT, Gemini, Perplexity ou Claude. On teste 6 questions réelles, une par activité, sur les 4 moteurs, et on regarde si le château est cité.</p>
  <table>
    <thead><tr><th>Activité</th><th class="hors-mobile">Question posée</th><th class="num">Cité par</th></tr></thead>
    <tbody>${perQuestion.map((q) => `<tr><td>${esc(q.theme)}<span class="sur-mobile">${esc(q.prompt)}</span></td><td class="hors-mobile" style="color:var(--gris)">${esc(q.prompt)}</td><td class="num">${q.citedBy.length ? q.citedBy.map((e) => `<span class="badge">${esc(e)}</span>`).join("") : '<span class="no">non cité</span>'}</td></tr>`).join("")}</tbody>
  </table>
  <table style="margin-top:18px">
    <thead><tr><th>Moteur</th><th class="num">Château cité</th><th>Concurrents cités à sa place</th></tr></thead>
    <tbody>${llm.map((e) => {
      const c = e.rows.filter((r) => r.cited).length
      const n = e.rows.filter((r) => !r.error).length
      const comps = [...new Set(e.rows.flatMap((r) => r.competitors))]
      // Un moteur muet tout le mois (Gemini en septembre 2026) n'a cité personne :
      // « 0 / 0, aucun » le faisait passer pour un moteur qui ignore le château.
      if (!n) return `<tr><td>${esc(e.engine)}</td><td class="num" style="color:var(--gris)">–</td><td style="color:var(--gris)">pas de réponse de ce moteur ce mois-ci</td></tr>`
      return `<tr><td>${esc(e.engine)}</td><td class="num"><span class="${c > 0 ? "yes" : "no"}">${c} / ${n}</span></td><td style="color:var(--gris)">${comps.length ? comps.map(esc).join(", ") : "aucun"}</td></tr>`
    }).join("")}</tbody>
  </table>
  <p class="note">${muets.length ? `${esc(muets.join(" et "))} n'${muets.length > 1 ? "ont" : "a"} rendu aucune réponse ce mois-ci : le décompte porte sur ${answeredTotal} réponses obtenues. ` : ""}Les réponses des IA varient d'un jour à l'autre : lisez ce bloc comme une tendance, pas comme une note figée.</p>`}

  ${renderLienSatisfaction(ENCARTS[month]?.satisfaction)}

  ${renderEncartMission(ENCARTS[month]?.mission)}

  ${renderPropositions(PROPOSITIONS[month])}

  <footer>
    ${archivesHtml}
    Rapport généré automatiquement pour le Château de la Huberdière, ${esc(monthLabel)}.<br>
    Sources : ${ia
      ? "pages de résultats Google et réponses des IA (ChatGPT, Gemini, Perplexity, aperçus IA de Google) relevées par OpenSEO, votre Search Console, profil Google Business, Umami pour la fréquentation, Brevo pour les demandes, et le blog du château."
      : "Google (positions, aperçus IA et trafic estimé), profil Google Business, moteurs IA (ChatGPT, Gemini, Perplexity, Claude), DataForSEO pour la comparaison avec les châteaux voisins, et le blog du château."}
  </footer>
</div>

</body></html>`
}

// Meilleur mot-clé à mettre en avant : on privilégie le non-marque (vraie perf SEO),
// classer sur son propre nom n'ayant pas de valeur de démonstration.
function bestKeyword(serp) {
  const ranked = serp.filter((s) => s.position != null)
  const nonBrand = ranked.filter((s) => s.intent !== "Notoriété").sort((a, b) => a.position - b.position)
  return nonBrand[0] || ranked.sort((a, b) => a.position - b.position)[0]
}

// Phrase de synthèse « faits marquants », construite à partir des données.
function buildExec({ month, serp, articlesNew, citedTotal, answeredTotal, gbp, leads, ia }) {
  const bits = []
  const best = bestKeyword(serp)
  if (best) bits.push(`meilleure position <strong>#${best.position}</strong> sur « ${esc(best.keyword)} »`)
  bits.push(`<strong>${articlesNew}</strong> article${articlesNew > 1 ? "s" : ""} publié${articlesNew > 1 ? "s" : ""}`)
  if (leads?.total) bits.push(`<strong>${leads.total}</strong> demande${leads.total > 1 ? "s" : ""} reçue${leads.total > 1 ? "s" : ""}`)
  bits.push(`cité <strong>${citedTotal}/${answeredTotal}</strong> fois par les IA`)
  const aioN = ia ? 0 : serp.filter((s) => s.aio).length
  if (ia) {
    const b = bilanApercus(ia)
    if (b.affiches) bits.push(`aperçu IA de Google sur <strong>${b.affiches}</strong> question${b.affiches > 1 ? "s" : ""} sur ${b.questions}, ${b.cites > 0 ? `château cité dans <strong>${b.cites}</strong> d'entre eux` : "château pas encore cité comme source"}`)
  }
  if (aioN) {
    const cites = serp.filter((s) => s.aioCited).length
    // Nommés tant qu'ils tiennent dans la phrase : « sur 1 mot-clé » ne disait pas lequel.
    const noms = aioN <= 3 ? ` (${serp.filter((s) => s.aio).map((s) => `«\u00a0${esc(s.keyword)}\u00a0»`).join(", ")})` : ""
    bits.push(`aperçu IA de Google sur <strong>${aioN}</strong> mot${aioN > 1 ? "s" : ""}-clé${aioN > 1 ? "s" : ""} suivi${aioN > 1 ? "s" : ""}${noms}, ${cites > 0 ? `château cité dans <strong>${cites}</strong> d'entre eux` : "château pas encore cité comme source"}`)
  }
  if (gbp?.note != null) bits.push(`note Google <strong>${String(gbp.note).replace(".", ",")}</strong>`)
  return `Ce mois-ci : ${bits.join(", ")}.`
}

/**
 * Génère le rapport. `prevHistory` = historique existant (Blob). Retourne
 * { html, history, summary, monthLabel, month } sans écrire sur disque.
 */
export async function generateReport(prevHistory = [], month = null, openseo = null) {
  if (!process.env.DATAFORSEO_LOGIN || !process.env.DATAFORSEO_PASSWORD) {
    throw new Error("DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD manquants.")
  }
  const now = new Date()
  const ym = month || `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`
  const monthLabelShort = monthShort(ym)

  // Pages Google et réponses des IA : l'envoi OpenSEO du mois s'il est là, sinon un
  // relevé direct de secours (un seul achat, pas un doublon : OpenSEO n'a rien relevé).
  // Liens entrants et historique de trafic estimé ne sont plus achetés : rien ne les
  // affichait depuis septembre (décision du 26/10/2026, ne pas brûler de crédits).
  const serpOpenseo = Array.isArray(openseo?.serp?.keywords) && openseo.serp.keywords.length > 0
  const ia = iaDepuisOpenseo(openseo?.ia)
  const [serp, gbp, llm, leads, traffic, brand, competitors, aPortee, gscPositions, bing] = await Promise.all([
    serpOpenseo ? serpDepuisOpenseo(openseo, KEYWORDS, COMPETITORS, DOMAIN) : pullSerp(),
    pullGbp(), ia ? [] : pullLlm(), pullLeads(ym), pullUmami(ym), pullBrand(ym), Promise.resolve(pullCompetitors()), pullAPortee(ym), pullGscPositions(ym), pullBing(ym),
  ])
  const mesures = { serp: serpOpenseo ? "openseo" : "dataforseo", ia: ia ? "openseo" : "dataforseo" }
  // Borne de publication : aujourd'hui pour le mois courant, fin de mois pour un
  // rapport rétroactif. Évite de lister un article encore à venir (lien 404).
  const nowYMD = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-${String(now.getUTCDate()).padStart(2, "0")}`
  const monthEnd = monthEndYMD(ym)
  const cutoff = nowYMD < monthEnd ? nowYMD : monthEnd
  const articles = readArticles(cutoff)
  // Articles réellement nouveaux sur le mois du rapport (le tableau reste cumulatif).
  const articlesNew = articles.filter((a) => (a.publishedAt || "").slice(0, 7) === ym).length

  const byMonth = new Map((Array.isArray(prevHistory) ? prevHistory : []).map((h) => [h.month, h]))
  const positions = {}
  // Une recherche non relevée n'écrit rien : un null ferait lire « sorti » puis
  // « entrée » d'un mois sur l'autre, pour une simple panne de mesure.
  serp.forEach((s) => { if (s.releve !== false) positions[s.keyword] = s.position })
  const cur = byMonth.get(ym) ?? { month: ym, monthLabel: monthLabelShort }
  cur.monthLabel = monthLabelShort
  cur.positions = positions
  cur.gbpNote = gbp?.note ?? null
  cur.gbpReviews = gbp?.reviews ?? null
  const { cites: citedTotal, reponses: answeredTotal } = ia ? bilanIa(ia) : {
    cites: llm.reduce((s, e) => s + e.rows.filter((r) => r.cited).length, 0),
    reponses: llm.reduce((s, e) => s + e.rows.filter((r) => !r.error).length, 0),
  }
  cur.llmCited = citedTotal
  cur.llmAnswered = answeredTotal
  // Depuis OpenSEO, l'aperçu Google se mesure sur les questions du suivi IA, pas sur
  // les 18 recherches : `source` le dit, pour ne pas comparer les deux séries.
  if (ia) {
    const b = bilanApercus(ia)
    cur.aio = { present: b.affiches, cited: b.cites, keywords: b.questions, source: "openseo" }
    cur.iaSource = "openseo"
  } else {
    cur.aio = { present: serp.filter((s) => s.aio).length, cited: serp.filter((s) => s.aioCited).length, keywords: serp.filter((s) => s.releve !== false).length }
  }
  cur.mesures = mesures
  if (brand) cur.brandVolume = brand.serie[brand.serie.length - 1]?.volume ?? null
  if (leads) cur.leads = { total: leads.total, newsletter: leads.newsletter, chatgpt: leads.chatgpt, ia: leads.ia?.total ?? null }
  if (traffic) cur.traffic = { pageviews: traffic.pageviews, visitors: traffic.visitors, visits: traffic.visits }
  cur.hasReport = true
  byMonth.set(ym, cur)
  const history = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month))

  // Tout ce dont le rendu a besoin, figé tel quel. `exec` en est exclu : c'est du
  // texte dérivé, on le recalcule au rendu pour qu'un changement de formulation
  // profite aussi aux mois passés.
  const snapshot = { month: ym, serp, gbp, llm, ia, aPortee, gscPositions, mesures, articles, history, leads, traffic, bing, brand, competitors }
  const exec = buildExec({ month: ym, serp, articlesNew, citedTotal, answeredTotal, gbp, leads, ia })
  const html = renderHtml({ ...snapshot, exec })
  const apercus = ia ? bilanApercus(ia) : null

  // Même règle que le rendu : le dernier mois mesuré et complet, sinon le dernier complet.
  const serieMarque = brand?.serie ?? []
  const marqueConfirmee = [...serieMarque].reverse().find((p) => p.complet && p.mesure)
    ?? [...serieMarque].reverse().find((p) => p.complet) ?? null
  const marqueComparee = pointDeComparaison(serieMarque, marqueConfirmee)
  const summary = {
    month: ym,
    articles: articles.length,
    articlesNew,
    ranked: serp.filter((s) => s.position != null).length,
    keywords: serp.filter((s) => s.releve !== false).length,
    llmCited: citedTotal,
    llmAnswered: answeredTotal,
    aioPresent: apercus ? apercus.affiches : serp.filter((s) => s.aio).length,
    aioCited: apercus ? apercus.cites : serp.filter((s) => s.aioCited).length,
    mesures,
    // Dernier mois CONFIRMÉ, pas le plus récent : le point tout juste publié par
    // Keyword Planner est trop instable pour être annoncé au client (cf. renderHtml).
    marque: marqueConfirmee?.volume ?? null,
    marqueMois: marqueConfirmee?.label ?? null,
    // Même mois un an plus tôt, ou rien : la phrase du mail dit « un an plus tôt ».
    marqueAnPasse: marqueComparee?.titre === "Il y a un an" ? marqueComparee.point.volume : null,
    gbpNote: gbp?.note ?? null,
    demandes: leads?.total ?? null,
    demandesChatgpt: leads?.chatgpt ?? 0,
    // Tracées ou déclarées : le clic depuis l'appli ChatGPT ne laisse le plus souvent aucune trace.
    demandesIa: leads?.ia?.total ?? leads?.chatgpt ?? 0,
    visiteurs: traffic?.visitors ?? null,
    pagesVues: traffic?.pageviews ?? null,
  }
  return { html, history, summary, snapshot, monthLabel: monthLong(ym), month: ym }
}

/**
 * Complète un mois terminé. Le rapport part le dernier jour à 8 h : demandes et
 * trafic s'arrêtent là, et le trafic se comparait à un mois précédent, lui, complet
 * (septembre 2026 : 1 581 visiteurs annoncés, 1 614 sur le mois entier). Seules les
 * sources bornées au mois sont relues, Brevo et Umami : elles disent la même chose
 * le 1er que le 30 au soir. Positions, IA et voisins restent ceux du jour d'envoi,
 * un nouveau relevé les daterait d'un autre mois.
 */
export async function completerInstantane(snap, { serp: relever = false } = {}) {
  const ym = snap?.month
  if (!/^\d{4}-\d{2}$/.test(ym || "")) throw new Error("instantané sans mois")
  const now = new Date()
  const courant = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`
  if (ym >= courant) throw new Error(`${ym} n'est pas terminé`)
  // La notoriété aussi : l'estimation a été élargie le 01/10 à toutes les formulations
  // du château, et ses mois passés sont fixes, la relire ne date rien d'un autre mois.
  // Les positions, seulement sur demande (`serp`) et le 1er ou presque : le rapport
  // part désormais le 1er avec des relevés du 1er, un relevé plus tardif daterait
  // le mois d'un autre. Utilisé le 01/10/2026 pour septembre, dont les pages de
  // résultats du 30/09 étaient tronquées. Coût : 0,3 à 0,6 $ de DataForSEO.
  const [leads, traffic, brand, serpBrut, gscPositions, bing] = await Promise.all([pullLeads(ym), pullUmami(ym), pullBrand(ym), relever ? pullSerp() : null, pullGscPositions(ym), pullBing(ym)])
  const out = { ...snap, leads: leads ?? snap.leads, traffic: traffic ?? snap.traffic, bing: bing ?? snap.bing ?? null, brand: brand ?? snap.brand, gscPositions: gscPositions ?? snap.gscPositions, complete: now.toISOString() }
  const serp = serpBrut
  // Deux relevés du même jour se complètent : une recherche ratée par le second
  // garde le résultat du premier, s'il avait été lu sur une page complète
  // (`organiques`, posé par le pullSerp actuel ; les relevés d'avant n'en ont pas).
  if (serp) {
    const avant = new Map((snap.serp ?? []).map((x) => [x.keyword, x]))
    out.serp = serp.map((x) => {
      const p = avant.get(x.keyword)
      return x.releve === false && p && p.releve !== false && p.organiques != null ? p : x
    })
  }
  const serpFinal = out.serp
  out.history = (snap.history ?? []).map((h) => h.month !== ym ? h : {
    ...h,
    ...(leads ? { leads: { total: leads.total, newsletter: leads.newsletter, chatgpt: leads.chatgpt, ia: leads.ia?.total ?? null } } : {}),
    ...(traffic ? { traffic: { pageviews: traffic.pageviews, visitors: traffic.visitors, visits: traffic.visits } } : {}),
    ...(serp ? {
      positions: Object.fromEntries(serpFinal.filter((x) => x.releve !== false).map((x) => [x.keyword, x.position])),
      aio: { present: serpFinal.filter((x) => x.aio).length, cited: serpFinal.filter((x) => x.aioCited).length, keywords: serpFinal.filter((x) => x.releve !== false).length },
    } : {}),
  })
  return { snap: out, maj: { leads: !!leads, traffic: !!traffic, brand: brand?.source ?? null, serp: serp ? serpFinal.filter((x) => x.releve !== false).length : null } }
}

/**
 * Rejoue le HTML d'un mois depuis son instantané, sans le moindre appel d'API.
 *
 * C'est ce qui permet de changer la mise en page et de la répercuter sur les mois
 * déjà envoyés. Un nouvel appel rendrait les positions et les réponses d'IA DU
 * JOUR : le rapport d'août afficherait des chiffres de septembre sous un titre
 * d'août, et le client lirait autre chose que ce qu'il a reçu. L'instantané est
 * donc une question de fidélité avant d'être une question de coût.
 *
 * L'encart « Ce qui a été réalisé » (`rapport-travaux.json`) et le texte de
 * synthèse sont volontairement relus au rendu : eux peuvent encore être corrigés.
 */
export function renderFromSnapshot(instantane) {
  const snap = garderRecherchesSuivies(instantane, KEYWORDS.map((k) => k.keyword))
  const { month, serp, gbp, llm = [], ia = null, aPortee = null, gscPositions = null, articles, history, leads, traffic, bing = null, brand, competitors } = snap
  if (!month || !Array.isArray(serp) || !(Array.isArray(snap.llm) || ia)) {
    throw new Error("Instantané incomplet : month, serp et llm (ou ia) sont requis.")
  }
  const { cites: citedTotal, reponses: answeredTotal } = ia ? bilanIa(ia) : {
    cites: llm.reduce((s, e) => s + e.rows.filter((r) => r.cited).length, 0),
    reponses: llm.reduce((s, e) => s + e.rows.filter((r) => !r.error).length, 0),
  }
  const articlesNew = (articles ?? []).filter((a) => (a.publishedAt || "").slice(0, 7) === month).length
  const exec = buildExec({ month, serp, articlesNew, citedTotal, answeredTotal, gbp, leads, ia })
  return renderHtml({ month, serp, gbp, llm, ia, aPortee, gscPositions, articles: articles ?? [], history: history ?? [], exec, leads, traffic, bing, brand, competitors })
}
