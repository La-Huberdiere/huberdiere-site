// Réception des formulaires du site → Brevo (CRM + emails).
// Tourne en fonction serverless sur Vercel. La clé API reste côté serveur.
// 3 emails : confirmation au prospect + notification à l'équipe (contact@ et Alexis).
import { attributionLabel } from "../../lib/attribution";
import { fetchBrevo } from "../../lib/brevo-fetch.mjs";
import { motifSpam } from "../../lib/lead-antispam.mjs";

export const prerender = false;

const TAGS = {
  mariage: "LP_Mariage",
  seminaire: "LP_Seminaire",
  stage: "LP_Stage",
  retraite: "LP_Stage",
  famille: "LP_Reunion_Famille",
  sejour: "LP_Sejour",
  restauration: "LP_Restauration",
  contact: "Contact_Form",
};

// Liste « contact_form » du compte château. Elle existait depuis mars et n'a
// jamais rien reçu : les demandes arrivaient dans le CRM sans appartenir à
// aucune liste, donc invisibles de tout envoi, qui se fait par liste. 44 des
// 114 leads du site étaient dans ce cas au 07/09, dont 24 des 29 d'août.
const LEAD_LIST_ID = 18;

// `LANGUE` est l'attribut CATÉGORIE qui sert à segmenter un envoi. Il n'a rien
// à voir avec `LANGUE_SITE`, texte libre posé plus bas à titre documentaire :
// une catégorie se filtre dans Brevo, pas une chaîne. Brevo accepte le libellé
// et stocke l'identifiant (FR → « 2 »).
const LANGUE_BREVO = { fr: "FR", en: "EN", it: "IT" };

// `TAG` est volontairement absent d'ici. Ce n'est pas une étiquette libre mais
// la cohorte client (« Client 2022 » à « Client 2026 »), et Brevo IGNORE EN
// SILENCE toute valeur hors de cette liste : le contact est bien créé, la
// valeur disparaît, sans erreur ni journal. Vérifié le 07/09 sur un contact
// jetable. La provenance vit dans `FORM`, la qualification dans `STATUS`.

// Libellés lisibles de la cible (titre du mail + ligne « Activité »).
const CIBLE_LABEL = {
  mariage: "Mariage",
  seminaire: "Séminaire",
  stage: "Stage",
  retraite: "Retraite",
  famille: "Réunion de famille",
  sejour: "Séjour",
  restauration: "Restauration",
  contact: "Contact",
};

// Adresse expéditrice : DOIT être un expéditeur validé dans le compte Brevo du château.
// Validés : hello@ et lodovica.dalpozzo@. contact@ n'est PAS validé comme expéditeur
// (c'est l'email du compte), donc on envoie depuis hello@ et on répond vers contact@.
const SENDER = { name: "Château de la Huberdière", email: "hello@chateaudelahuberdiere.com" };
const REPLY_PUBLIC = { email: "contact@chateaudelahuberdiere.com", name: "Château de la Huberdière" };
// Destinataires des notifications internes.
// MISE EN LIGNE 2026-06-30 : le client reçoit ses leads, Alexis garde une copie de suivi.
const TEAM = [{ email: "contact@chateaudelahuberdiere.com" }, { email: "alexis@morain.fr" }];

// Confirmation envoyée au prospect, localisée.
const CONFIRM = {
  fr: {
    subject: "Nous avons bien reçu votre demande — Château de la Huberdière",
    title: "Merci pour votre message",
    body: (p) =>
      `Bonjour ${p || ""},<br><br>Nous avons bien reçu votre demande et nous reviendrons vers vous sous 24 heures avec une première réponse. À très bientôt au Château de la Huberdière.`,
    signoff: "L'équipe du Château de la Huberdière",
  },
  en: {
    subject: "We have received your enquiry — Château de la Huberdière",
    title: "Thank you for your message",
    body: (p) =>
      `Hello ${p || ""},<br><br>We have received your enquiry and will get back to you within 24 hours with a first reply. See you soon at Château de la Huberdière.`,
    signoff: "The Château de la Huberdière team",
  },
  it: {
    subject: "Abbiamo ricevuto la tua richiesta — Château de la Huberdière",
    title: "Grazie per il tuo messaggio",
    body: (p) =>
      `Buongiorno ${p || ""},<br><br>Abbiamo ricevuto la tua richiesta e ti risponderemo entro 24 ore con una prima risposta. A presto al Château de la Huberdière.`,
    signoff: "Il team del Château de la Huberdière",
  },
};

export async function POST({ request }) {
  let data;
  try {
    data = await request.json();
  } catch {
    return json({ ok: false, error: "bad_request" }, 400);
  }

  // Anti-robots (lead-antispam.mjs) : champ piège, horodatage de la page, lien
  // dans le message, numéro fictif. Le robot reçoit la réponse d'un humain, mais
  // rien ne part : ni contact CRM, ni notification, ni mail de confirmation. La
  // ligne de journal Vercel permet de repêcher un faux positif.
  const motif = motifSpam(data);
  if (motif) {
    console.warn(`[lead] rejeté (${motif}) :`, String(data.email || "").slice(0, 120), String(data.page || "").slice(0, 80));
    return json({ ok: true });
  }
  if (!data.email) return json({ ok: false, error: "email_required" }, 422);

  const tag = TAGS[data.cible] || "Contact_Form";
  const cibleLabel = CIBLE_LABEL[data.cible] || "Contact";
  const lang = ["fr", "en", "it"].includes(data.lang) ? data.lang : "fr";
  const key = process.env.BREVO_API_KEY || import.meta.env.BREVO_API_KEY;
  const fullName = `${data.prenom || ""} ${data.nom || ""}`.trim();

  // Contexte du lead pour la notification (navigateur via User-Agent, géo Vercel, date).
  const dec = (v) => { try { return decodeURIComponent(v || ""); } catch { return v || ""; } };
  const client = parseUA(request.headers.get("user-agent") || "");
  const meta = {
    lang,
    browserLang: (data.browser_lang || "").slice(0, 35),
    browser: client.browser,
    os: client.os,
    device: client.device,
    country: request.headers.get("x-vercel-ip-country") || "",
    location: [
      dec(request.headers.get("x-vercel-ip-city")),
      dec(request.headers.get("x-vercel-ip-country-region")),
      request.headers.get("x-vercel-ip-country") || "",
    ].filter(Boolean).join(", "),
    when: new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date()),
  };

  // Sans clé (démo), on n'échoue pas : on laisse le parcours se terminer.
  if (!key) {
    console.log("[lead] BREVO_API_KEY absente — lead non envoyé :", data.email, tag);
    return json({ ok: true, brevo: false });
  }

  const headers = { "api-key": key, "content-type": "application/json", accept: "application/json" };

  // Canal d'origine lisible (SEO, direct, réseaux sociaux…), déduit une fois pour
  // le contact CRM et le mail. Comble les leads sans UTM (le SEO n'en pose pas).
  const origin = classifyChannel(data);

  // Ce que Brevo sait déjà de cette adresse. `updateEnabled: true` ÉCRASE les
  // valeurs existantes : sans ce contrôle, un client direct de la liste 25 qui
  // écrit par le formulaire repasse de CLIENT à PROSPECT, et un contact importé
  // en IT bascule en FR parce qu'il a lu une page française. On ne renseigne
  // donc `LANGUE` et `STATUS` que là où ils sont vides.
  const connu = await getContact(headers, data.email);
  const qualif = {};
  if (!connu.attributes?.LANGUE && LANGUE_BREVO[lang]) qualif.LANGUE = LANGUE_BREVO[lang];
  if (!connu.attributes?.STATUS) qualif.STATUS = "PROSPECT";

  // 1) Contact dans le CRM. On y range un maximum de contexte : attribution
  // (canal + UTM), parcours (pages, referrer), technique (navigateur, appareil,
  // localisation, langues).
  //
  // Chaque clé ci-dessous DOIT exister comme attribut du compte Brevo. Une clé
  // inconnue ne remonte aucune erreur ici : `Promise.all` plus bas n'inspecte pas
  // le corps de la réponse, et la valeur est perdue sans que rien ne le signale.
  // ATTRIBUTION en a fait les frais du 17/08 au 20/08 : le déclaratif « Comment
  // nous avez-vous connus ? » était envoyé à chaque demande et n'a jamais été
  // enregistré. Avant d'ajouter une clé, la créer côté compte et le vérifier :
  //   GET https://api.brevo.com/v3/contacts/attributes
  const contact = postContact(headers, {
    email: data.email,
    updateEnabled: true,
    // Brevo AJOUTE aux listes, il n'en retire pas : un client déjà en liste 25
    // y reste et gagne la 18.
    listIds: [LEAD_LIST_ID],
    attributes: {
      PRENOM: data.prenom || "",
      NOM: data.nom || "",
      SMS: normalizePhone(data.telephone, meta.country),
      MESSAGE: data.message || "",
      FORM: [tag],
      CANAL: origin,
      // Qualification, posée seulement si Brevo ne sait rien (voir plus haut).
      ...qualif,
      // Déclaratif du prospect, seul rattrapage des leads en accès direct.
      ATTRIBUTION: attributionLabel(data.attribution),
      // Champ « De la part de qui ? », ouvert par le seul bouche à oreille. La
      // dernière déclaration écrase la précédente, voulu. Attribut créé côté
      // compte le 22/10/2026 ; absent, il serait retiré au repli « noyau ».
      DE_LA_PART_DE: dePartDe(data),
      UTM_SOURCE: data.utm_source || "",
      UTM_MEDIUM: data.utm_medium || "",
      UTM_TERM: data.utm_term || "",
      UTM_CAMPAIGN: data.utm_campaign || "",
      UTM_CONTENT: data.utm_content || "",
      GCLID: data.gclid || "",
      LEAD_ID: data.lead_id || "",
      PAGE_FORMULAIRE: data.page || "",
      PAGE_ENTREE: data.landing || "",
      // Page interne d'où vient le prospect, distincte de PAGE_ENTREE (première
      // page de la visite) et de PAGE_FORMULAIRE (celle d'où il écrit).
      // L'attribut PAGE_PROVENANCE existe côté compte depuis le 20/08 : sans lui
      // Brevo rejetterait la création du contact, et Promise.all n'en avertirait
      // personne, la demande serait perdue dans le CRM en silence.
      PAGE_PROVENANCE: data.origine || "",
      REFERRER: data.referrer || "",
      LOCALISATION: meta.location || "",
      NAVIGATEUR: meta.browser || "",
      APPAREIL: meta.device || "",
      SYSTEME: meta.os || "",
      LANGUE_SITE: meta.lang || "",
      LANGUE_NAVIGATEUR: meta.browserLang || "",
    },
  });

  // 2) Notification à l'équipe (contact@ + Alexis), réponse possible au prospect.
  const notify = fetchBrevo("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers,
    body: JSON.stringify({
      sender: SENDER,
      to: TEAM,
      replyTo: { email: data.email, name: fullName || data.email },
      subject: `[${cibleLabel}] Nouvelle demande — ${fullName || data.email}`,
      htmlContent: notifyHtml(data, cibleLabel, meta, origin),
    }),
  });

  // 3) Confirmation au prospect (localisée, à la DA du château).
  const confirm = fetchBrevo("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers,
    body: JSON.stringify({
      sender: SENDER,
      to: [{ email: data.email, name: fullName || data.email }],
      replyTo: REPLY_PUBLIC,
      subject: CONFIRM[lang].subject,
      htmlContent: confirmHtml(lang, data.prenom),
    }),
  });

  try {
    const [c, n, p] = await Promise.all([contact, notify, confirm]);
    if (!c.ok) console.error("[lead] Brevo contact:", c.status, await safeText(c));
    if (!n.ok) console.error("[lead] Brevo notif:", n.status, await safeText(n));
    if (!p.ok) console.error("[lead] Brevo confirm:", p.status, await safeText(p));
    return json({ ok: true, brevo: c.ok && n.ok && p.ok });
  } catch (e) {
    console.error("[lead] erreur Brevo:", e);
    // On ne bloque pas le prospect : le parcours se termine quand même.
    return json({ ok: true, brevo: false });
  }
}

// Brevo VALIDE l'attribut SMS comme un numéro de téléphone, malgré son type
// « text » déclaré côté compte. Un numéro local (« 06 59 90 82 64 ») fait rendre
// 400 invalid_parameter, et c'est la création du CONTACT ENTIER qui est refusée :
// la demande disparaît du CRM pendant que les deux mails partent normalement.
// Même famille de piège que l'attribut ATTRIBUTION inexistant, en plus ancien.
// Deux parades, dans cet ordre : normaliser quand le pays est connu, puis
// recréer le contact sans le numéro plutôt que de perdre la demande.
const DIAL = {
  FR: "33", GB: "44", US: "1", CA: "1", DE: "49", IT: "39", ES: "34", BE: "32", CH: "41",
  NL: "31", PT: "351", IE: "353", LU: "352", AT: "43", DK: "45", SE: "46", NO: "47",
  FI: "358", PL: "48", CZ: "420", SK: "421", HU: "36", RO: "40", BG: "359", GR: "30",
  HR: "385", SI: "386", LT: "370", LV: "371", EE: "372", UA: "380", RS: "381", TR: "90",
  AU: "61", NZ: "64", JP: "81", CN: "86", IN: "91", SG: "65", HK: "852", IL: "972",
  AE: "971", BR: "55", MX: "52", ZA: "27", MA: "212", TN: "216", DZ: "213", RU: "7",
};

// Rend un numéro au format international, ou "" si le pays est inconnu : on
// préfère un contact sans numéro à un indicatif inventé.
export function normalizePhone(raw, country) {
  const s = String(raw || "").replace(/[^\d+]/g, "");
  if (!s) return "";
  if (s.startsWith("+")) return s;
  if (s.startsWith("00")) return "+" + s.slice(2);
  const dial = DIAL[String(country || "").toUpperCase()];
  if (!dial) return "";
  if (s.startsWith("0")) return "+" + dial + s.replace(/^0+/, "");
  // Numéro déjà écrit avec son indicatif, mais sans le +.
  if (s.startsWith(dial) && s.length > dial.length + 6) return "+" + s;
  return "+" + dial + s;
}

// Brevo refuse le CONTACT ENTIER dès qu'un seul attribut lui déplaît, et se tait :
// un attribut inconnu du compte (le cas ATTRIBUTION) comme un numéro mal formé
// (le cas SMS) suffisait à faire disparaître la demande du CRM pendant que les
// deux mails partaient normalement. 17 demandes sur 35 ont été perdues ainsi entre
// juillet et août 2026. La parade n'est pas de corriger un champ de plus à chaque
// incident, c'est de DÉGRADER au lieu de perdre : on retente en retirant d'abord le
// seul champ que l'API valide, puis en ne gardant que le noyau. Un contact
// incomplet se répare, un contact absent ne se remarque même pas.
const NOYAU_CONTACT = ["PRENOM", "NOM", "MESSAGE", "FORM"];

// Lecture non bloquante du contact existant. Une adresse inconnue rend 404,
// ce n'est pas une erreur. En cas de panne réseau on rend un objet vide, ce qui
// fait renseigner LANGUE et STATUS : au pire on écrase une valeur par une autre
// valeur plausible, jamais par du vide.
async function getContact(headers, email) {
  try {
    const r = await fetchBrevo(`https://api.brevo.com/v3/contacts/${encodeURIComponent(email)}`, { headers });
    return r.ok ? await r.json() : {};
  } catch {
    return {};
  }
}

async function postContact(headers, payload) {
  const post = (body) =>
    fetchBrevo("https://api.brevo.com/v3/contacts", { method: "POST", headers, body: JSON.stringify(body) });
  const attrs = payload.attributes;

  const variantes = [{ nom: "complet", body: payload }];
  if (attrs.SMS) variantes.push({ nom: "sans le numéro", body: { ...payload, attributes: { ...attrs, SMS: "" } } });
  variantes.push({
    nom: "réduit au noyau",
    body: { ...payload, attributes: Object.fromEntries(NOYAU_CONTACT.filter((k) => k in attrs).map((k) => [k, attrs[k]])) },
  });

  let res;
  for (let i = 0; i < variantes.length; i++) {
    res = await post(variantes[i].body);
    if (res.ok) {
      if (i > 0) console.error(`[lead] contact créé en mode « ${variantes[i].nom} » : des champs manquent dans le CRM pour ${payload.email}`);
      return res;
    }
    // On ne lit le corps que des tentatives suivies d'une autre : la dernière
    // réponse repart intacte vers l'appelant, qui la journalise à son tour.
    if (i < variantes.length - 1) {
      console.error(`[lead] Brevo refuse le contact (${variantes[i].nom}):`, res.status, await safeText(res));
    }
  }
  return res;
}

function confirmHtml(lang, prenom) {
  const t = CONFIRM[lang];
  return `
  <div style="background:#f4f2ec;padding:32px 0;font-family:Helvetica,Arial,sans-serif">
    <div style="max-width:560px;margin:0 auto;background:#fffdf9;border:1px solid #e6dfce;border-radius:10px;overflow:hidden">
      <div style="background:#2e3a48;padding:22px 28px">
        <span style="color:#fff;font-family:Georgia,serif;font-size:20px;letter-spacing:.5px">Château de la Huberdière</span>
      </div>
      <div style="padding:30px 28px">
        <h1 style="font-family:Georgia,serif;color:#8B0000;font-size:22px;font-weight:normal;margin:0 0 16px">${t.title}</h1>
        <p style="color:#2e3a48;font-size:15px;line-height:1.65;margin:0 0 22px">${t.body(esc(prenom))}</p>
        <p style="color:#2e3a48;font-size:15px;margin:0">${t.signoff}</p>
        <hr style="border:none;border-top:1px solid #ece6d8;margin:26px 0">
        <p style="color:#646464;font-size:13px;line-height:1.6;margin:0">
          10 La Huberdière, 37530 Nazelles-Négron · +33 2 47 57 52 92<br>
          <a href="mailto:contact@chateaudelahuberdiere.com" style="color:#8B0000">contact@chateaudelahuberdiere.com</a> ·
          <a href="https://www.chateaudelahuberdiere.com" style="color:#8B0000">chateaudelahuberdiere.com</a>
        </p>
      </div>
    </div>
  </div>`;
}

// Déduit navigateur / OS / type d'appareil depuis le User-Agent.
function parseUA(s = "") {
  let browser = "Inconnu";
  if (/Edg\//.test(s)) browser = "Edge";
  else if (/OPR\/|Opera/.test(s)) browser = "Opera";
  else if (/SamsungBrowser/.test(s)) browser = "Samsung Internet";
  else if (/Chrome\//.test(s) && !/Chromium/.test(s)) browser = "Chrome";
  else if (/Firefox\//.test(s)) browser = "Firefox";
  else if (/Version\/.*Safari/.test(s)) browser = "Safari";
  let os = "Inconnu";
  if (/Windows NT/.test(s)) os = "Windows";
  else if (/iPhone|iPad|iPod/.test(s)) os = "iOS";
  else if (/Mac OS X/.test(s)) os = "macOS";
  else if (/Android/.test(s)) os = "Android";
  else if (/Linux/.test(s)) os = "Linux";
  const device = /iPad|Tablet/.test(s) ? "Tablette" : /Mobi|iPhone|Android.*Mobile/.test(s) ? "Mobile" : "Ordinateur";
  return { browser, os, device };
}

// Normalise une source UTM (souvent abrégée) en libellé propre pour la notif.
// Ex. utm_source=ig, utm_medium=social -> « Réseaux sociaux (Instagram) ».
const SOURCE_NAMES = {
  ig: "Instagram", instagram: "Instagram", insta: "Instagram",
  fb: "Facebook", facebook: "Facebook", meta: "Facebook",
  li: "LinkedIn", linkedin: "LinkedIn",
  yt: "YouTube", youtube: "YouTube",
  tt: "TikTok", tiktok: "TikTok",
  x: "X", twitter: "X", pinterest: "Pinterest", snapchat: "Snapchat",
  google: "Google", gbp: "Fiche Google", "google-business": "Fiche Google",
  newsletter: "Newsletter", brevo: "Newsletter", email: "Email",
  "mariages-net": "Mariages.net", grandsgites: "Grands Gîtes",
  "gites-de-france": "Gîtes de France", abcsalles: "ABC Salles",
  // Les moteurs de réponse posent leur propre utm_source. Sans ces entrées, le
  // canal s'écrit « chatgpt.com » dans un rapport client, alors que la
  // visibilité dans les IA est justement ce que la mission cherche à démontrer.
  "chatgpt.com": "ChatGPT", chatgpt: "ChatGPT", openai: "ChatGPT",
  "perplexity.ai": "Perplexity", perplexity: "Perplexity",
  "gemini.google.com": "Gemini", gemini: "Gemini",
  "copilot.microsoft.com": "Copilot", copilot: "Copilot",
  "claude.ai": "Claude",
  // Kit « faire circuler la satisfaction » : carnet partagé, carte postale.
  carnet: "Carnet de Lodovica", "carte-postale": "Carte postale",
};
const SOCIAL_SOURCES = new Set([
  "ig", "instagram", "insta", "fb", "facebook", "meta", "li", "linkedin",
  "yt", "youtube", "tt", "tiktok", "x", "twitter", "pinterest", "snapchat",
]);
const DIRECTORY_SOURCES = new Set([
  "mariages-net", "grandsgites", "gites-de-france", "abcsalles", "zankyou",
  "booking", "airbnb", "tripadvisor",
]);

function labelFromUtm(data) {
  const s = (data.utm_source || "").toLowerCase().trim();
  const m = (data.utm_medium || "").toLowerCase().trim();
  const name = SOURCE_NAMES[s] || data.utm_source;
  if (SOCIAL_SOURCES.has(s) || m === "social") return `Réseaux sociaux (${name})`;
  if (DIRECTORY_SOURCES.has(s) || m === "referral") return `Annuaire / plateforme (${name})`;
  if (["newsletter", "brevo", "email"].includes(s) || m === "email") return "Newsletter";
  if (s === "gbp" || s === "google-business" || m === "gbp") return "Fiche Google";
  return m ? `${name} / ${m}` : name;
}

// Déduit un canal lisible à partir de l'UTM (prioritaire) puis du referrer d'entrée.
// Remplace l'ancien « Lien externe » opaque qui ne nommait aucune source.
function classifyChannel(data) {
  if (data.utm_source) return labelFromUtm(data);
  const r = (data.referrer || "").toLowerCase();
  if (!r) return "Accès direct";
  // Sans trace de la première visite, le formulaire renvoie la page interne
  // précédente : le site n'est pas un canal. Cas typique, un lien ouvert depuis
  // l'application ChatGPT, qui n'envoie ni référent ni UTM.
  if (/^https?:\/\/([a-z0-9-]+\.)*chateaudelahuberdiere\.com(\/|$)/.test(r)) return "Accès direct";
  if (/(google|bing|yahoo|duckduckgo|qwant|ecosia|search\.brave)\./.test(r)) return "Recherche organique (SEO)";
  if (/(instagram|facebook|fb\.com|fb\.me|l\.facebook|lm\.facebook|t\.co|twitter|x\.com|linkedin|lnkd\.in|pinterest|youtube|youtu\.be|tiktok|snapchat)\./.test(r))
    return "Réseaux sociaux";
  if (/(mariages\.net|zankyou|abcsalles|1001salles|mariage\.net|grandsgites|gites-de-france|booking\.|airbnb|tripadvisor|le-guide-des-chateaux|chateauxhotels)/.test(r))
    return "Annuaire / plateforme";
  try {
    return `Référent : ${new URL(data.referrer).hostname.replace(/^www\./, "")}`;
  } catch (e) {
    return "Lien externe";
  }
}

// Mail de notification interne, brandé, avec un maximum de contexte sur le lead.
function notifyHtml(data, cibleLabel, meta, origin) {
  const full = `${data.prenom || ""} ${data.nom || ""}`.trim() || data.email;
  const rows = [
    ["Activité", cibleLabel],
    ["Canal (détecté)", origin],
    ["Connu par (déclaré)", attributionLabel(data.attribution)],
    ["De la part de", dePartDe(data)],
    ["Source (utm_source)", data.utm_source],
    ["Support (utm_medium)", data.utm_medium],
    ["Campagne (utm_campaign)", data.utm_campaign],
    ["Mot-clé (utm_term)", data.utm_term],
    ["Contenu (utm_content)", data.utm_content],
    ["Page du formulaire", data.page],
    ["Page d'entrée (1re visite)", data.landing],
    // Page interne d'où vient le prospect. Distincte du referrer, qui porte la
    // provenance externe figée à l'arrivée : quelqu'un venu de Google puis passé
    // par /mariage avant d'écrire depuis /contact a un referrer Google et une
    // provenance /mariage. C'est la seconde qui dit le persona.
    ["Page de provenance", data.origine],
    ["Provenance (referrer)", data.referrer],
    ["Langue du site", meta.lang],
    ["Langue du navigateur", meta.browserLang],
    ["Localisation", meta.location],
    ["Appareil", meta.device],
    ["Navigateur", meta.browser],
    ["Système", meta.os],
    ["Google Ads (gclid)", data.gclid],
    ["ID lead", data.lead_id],
    ["Reçu le", meta.when],
  ]
    .filter(([, v]) => v)
    .map(
      ([l, v]) =>
        `<tr><td style="padding:7px 14px;color:#646464;font-size:13px;border-bottom:1px solid #f0ebdf;white-space:nowrap;vertical-align:top">${esc(l)}</td><td style="padding:7px 14px;color:#2e3a48;font-size:13px;border-bottom:1px solid #f0ebdf;word-break:break-word">${esc(v)}</td></tr>`
    )
    .join("");
  return `
  <div style="background:#f4f2ec;padding:32px 0;font-family:Helvetica,Arial,sans-serif">
    <div style="max-width:600px;margin:0 auto;background:#fffdf9;border:1px solid #e6dfce;border-radius:10px;overflow:hidden">
      <div style="background:#8B0000;padding:18px 28px">
        <span style="color:#fff;font-family:Georgia,serif;font-size:18px">Nouvelle demande · Château de la Huberdière</span>
      </div>
      <div style="padding:26px 28px">
        <h1 style="font-family:Georgia,serif;color:#2e3a48;font-size:20px;font-weight:normal;margin:0 0 4px">${esc(full)}</h1>
        <p style="margin:0 0 18px;font-size:14px;color:#2e3a48">
          <a href="mailto:${esc(data.email)}" style="color:#8B0000">${esc(data.email)}</a>${
            data.telephone ? ` · <a href="tel:${esc(data.telephone)}" style="color:#8B0000">${esc(data.telephone)}</a>` : ""
          }
        </p>
        <div style="background:#fbfaf6;border-left:3px solid #8B0000;padding:14px 16px;border-radius:4px;margin:0 0 22px">
          <div style="color:#646464;font-size:12px;text-transform:uppercase;letter-spacing:.04em;margin-bottom:6px">Message</div>
          <div style="color:#2e3a48;font-size:14px;line-height:1.6;white-space:pre-wrap">${esc(data.message) || "(pas de message)"}</div>
        </div>
        <table style="width:100%;border-collapse:collapse;border-top:1px solid #f0ebdf">${rows}</table>
      </div>
    </div>
  </div>`;
}

// Nom donné au champ conditionnel, gardé seulement si le bouche à oreille est coché
// (un champ masqué puis rempli ne doit pas fuiter dans le CRM).
function dePartDe(data) {
  if (data.attribution !== "bouche-a-oreille") return "";
  return String(data.de_la_part_de || "").trim().slice(0, 120);
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
}
function esc(s = "") {
  return String(s).replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]));
}
async function safeText(r) {
  try { return await r.text(); } catch { return ""; }
}
