// Filtre anti-robots du formulaire de demande. Module pur, testé sous `node --test`
// (scripts/lead-antispam.test.mjs). Sert à /api/lead, qui jette la demande, et au
// rapport (rapport-demandes.mjs), qui ne la compte pas.
//
// Le 29/11/2026, 15 demandes de robots en une matinée sur /contact et /it/contatti :
// toutes un message « phrase-> https://vicecitybet.net » et un numéro fictif
// +1 202 555 10xx. Le champ piège ne les arrêtait pas : ce sont des navigateurs
// automatisés, qui n'en remplissent aucun caché. Sur les 168 demandes reçues
// depuis l'ouverture du site, AUCUNE vraie demande ne contenait de lien cliquable
// (une seule citait « booking.com », sans http ni www). Le château, lui, envoyait
// à chaque robot un mail de confirmation, au détriment de la réputation de
// l'expéditeur.
//
// Pas de captcha à ce stade : un service tiers de plus, une case de plus pour un
// prospect de mariage, et un bandeau RGPD à revoir, pour un motif que trois
// règles suffisent à attraper. Si une vague passe malgré tout, Cloudflare
// Turnstile est la suite logique.

// Délai minimal entre l'affichage de la page et l'envoi : remplir prénom, nom et
// adresse prend plus de 3 secondes à un humain, même avec le remplissage auto.
const DELAI_MIN_MS = 3_000

// http(s)://, www., ou balises BBCode des robots de forum.
const LIEN = /https?:\/\/|\bwww\.|\[url[=\]]/i

/** Message ou numéro typiques d'un robot : "lien", "numéro fictif" ou "". */
export function contenuSpam(message, telephone) {
  if (LIEN.test(String(message || ""))) return "lien"
  // Bloc 555 nord-américain, réservé à la fiction (+1 AAA 555 xxxx).
  const tel = String(telephone || "").replace(/\D/g, "").replace(/^00/, "")
  if (/^1\d{3}555\d{4}$/.test(tel)) return "numéro fictif"
  return ""
}

/**
 * Motif de rejet d'une demande, ou "" si elle paraît humaine.
 * `t` : horodatage (ms) posé par le script de la page à son chargement.
 */
export function motifSpam(data, maintenant = Date.now()) {
  if (data?.website) return "piège"
  const t = Number(data?.t)
  if (!Number.isFinite(t) || t <= 0 || maintenant - t < DELAI_MIN_MS) return "horodatage"
  return contenuSpam(data?.message, data?.telephone)
}
