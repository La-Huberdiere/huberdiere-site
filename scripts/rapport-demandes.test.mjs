// node --test scripts/rapport-demandes.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { buildLeadsData, libellePage } from "../src/lib/rapport-demandes.mjs"

const contact = (email, form, createdAt, attrs = {}) => ({ email, createdAt, attributes: { FORM: [form], ...attrs } })

test("seules les étiquettes posées par le formulaire du site comptent comme demandes", () => {
  // Cas réel de septembre 2026 : huit « Grands_Gites » importés le 05/09 entre
  // 9 h 55 et 10 h 04, sans message ni mail de confirmation, et une fiche « Autre »
  // saisie à la main. Le rapport en annonçait 22, le site en avait reçu 13.
  const contacts = [
    contact("a@ex.fr", "LP_Mariage", "2026-09-14T12:10:00Z"),
    contact("b@ex.fr", "Contact_Form", "2026-09-08T13:40:00Z"),
    contact("c@ex.fr", "Grands_Gites", "2026-09-05T09:55:00Z"),
    contact("d@ex.fr", "Bienvenue_Au_Chateau", "2026-09-05T09:56:00Z"),
    contact("e@ex.fr", "Autre", "2026-09-28T14:08:00Z"),
    contact("f@ex.fr", "Newsletter_Form", "2026-09-02T08:00:00Z"),
  ]
  const ld = buildLeadsData(contacts, "2026-09")
  assert.equal(ld.total, 2)
  assert.equal(ld.newsletter, 1)
  assert.deepEqual(ld.parCible.map(([c]) => c).sort(), ["Contact (autre)", "Mariage"])
})

test("le mois de la confirmation l'emporte sur la date de création du contact", () => {
  const contacts = [contact("a@ex.fr", "LP_Mariage", "2026-08-27T10:00:00Z")]
  const mois = new Map([["a@ex.fr", "2026-07"]])
  assert.equal(buildLeadsData(contacts, "2026-08", mois).total, 0)
  assert.equal(buildLeadsData(contacts, "2026-07", mois).total, 1)
})

test("la date affichée est celle de la confirmation, pas de la fiche recréée", () => {
  // Août 2026 : neuf fiches recréées le 27/08 après le correctif Brevo affichaient
  // toutes « 27 août ».
  const contacts = [contact("a@ex.fr", "LP_Mariage", "2026-08-27T10:00:00Z")]
  const quand = new Map([["a@ex.fr", "2026-08-12T18:40"]])
  assert.equal(buildLeadsData(contacts, "2026-08", quand).parcours[0].date, "2026-08-12")
})

test("adresses internes et de test écartées", () => {
  const contacts = [
    contact("alexis@morain.fr", "LP_Mariage", "2026-09-01T10:00:00Z"),
    contact("x+test@gmail.com", "LP_Mariage", "2026-09-01T10:00:00Z"),
  ]
  assert.equal(buildLeadsData(contacts, "2026-09").total, 0)
})

test("canal ChatGPT et déclaratif comptés", () => {
  const contacts = [
    contact("a@ex.fr", "LP_Stage", "2026-09-13T10:00:00Z", { UTM_SOURCE: "chatgpt.com", ATTRIBUTION: "Recherche Google" }),
    contact("b@ex.fr", "LP_Stage", "2026-09-16T10:00:00Z"),
  ]
  const ld = buildLeadsData(contacts, "2026-09")
  assert.equal(ld.chatgpt, 1)
  assert.equal(ld.identifies, 1)
  assert.equal(ld.declares, 1)
})

test("sans UTM, le canal vient du référent d'entrée, et le site lui-même n'est jamais un canal", () => {
  // Septembre 2026 : neuf demandes arrivées de Google comptées « accès direct »,
  // parce que le rapport ne lisait que UTM_SOURCE.
  const contacts = [
    contact("a@ex.fr", "LP_Mariage", "2026-09-11T10:00:00Z", { REFERRER: "https://www.google.fr/" }),
    contact("b@ex.fr", "LP_Mariage", "2026-09-14T10:00:00Z", { REFERRER: "https://www.bing.com/" }),
    contact("c@ex.fr", "LP_Stage", "2026-09-13T10:00:00Z", { REFERRER: "https://chatgpt.com/" }),
    contact("d@ex.fr", "LP_Mariage", "2026-09-29T10:00:00Z", { REFERRER: "https://www.chateaudelahuberdiere.com/en" }),
    contact("e@ex.fr", "LP_Mariage", "2026-09-29T10:00:00Z", { UTM_SOURCE: "chatgpt.com", REFERRER: "https://www.chateaudelahuberdiere.com/" }),
  ]
  const ld = buildLeadsData(contacts, "2026-09")
  const canal = Object.fromEntries(ld.parCanal)
  // Chaque moteur garde son nom : Bing n'est pas Google.
  assert.equal(canal["Recherche Google"], 1)
  assert.equal(canal["Recherche Bing"], 1)
  assert.equal(canal["ChatGPT"], 2)
  assert.equal(canal["Accès direct / source non identifiée"], 1)
  assert.equal(ld.identifies, 4)
})

test("demandes liées à une IA : tracées ou déclarées, chaque personne comptée une fois", () => {
  const ia = "ChatGPT, Gemini ou une autre IA"
  const contacts = [
    contact("a@ex.fr", "LP_Stage", "2026-09-13T10:00:00Z", { UTM_SOURCE: "chatgpt.com", ATTRIBUTION: ia }),
    contact("b@ex.fr", "LP_Mariage", "2026-09-29T10:00:00Z", { REFERRER: "https://www.chateaudelahuberdiere.com/", ATTRIBUTION: ia }),
    contact("c@ex.fr", "LP_Stage", "2026-09-16T10:00:00Z", { REFERRER: "https://www.google.fr/", ATTRIBUTION: ia }),
    contact("d@ex.fr", "LP_Mariage", "2026-09-20T10:00:00Z", { REFERRER: "https://perplexity.ai/" }),
    contact("e@ex.fr", "LP_Mariage", "2026-09-21T10:00:00Z", { ATTRIBUTION: "Recherche Google" }),
  ]
  const ld = buildLeadsData(contacts, "2026-09")
  assert.equal(ld.chatgpt, 1)
  assert.deepEqual(ld.ia, { total: 4, tracees: 2, declareesSeules: 2 })
})

test("un clic depuis l'appli Gmail Android n'est pas une recherche Google", () => {
  const ld = buildLeadsData([contact("a@ex.fr", "LP_Mariage", "2026-09-11T10:00:00Z", { REFERRER: "android-app://com.google.android.gm/" })], "2026-09")
  assert.equal(ld.identifies, 0)
})

test("chaque demande garde son parcours : page d'arrivée et page juste avant le formulaire", () => {
  // Septembre 2026 : la demande séminaire du 29/09 sortait de l'article « séminaire
  // de direction », celle du 27/09 était arrivée de Google sur un article anglais.
  const contacts = [
    contact("a@ex.fr", "LP_Seminaire", "2026-09-29T08:55:00Z", { PAGE_PROVENANCE: "/blog/seminaire-direction-chateau-privatise", PAGE_FORMULAIRE: "/seminaire" }),
    contact("b@ex.fr", "Contact_Form", "2026-09-27T13:31:00Z", { PAGE_ENTREE: "/en/blog/chateau-wedding-cost", PAGE_PROVENANCE: "/en/gallery", PAGE_FORMULAIRE: "/en/contact" }),
  ]
  const ld = buildLeadsData(contacts, "2026-09")
  assert.deepEqual(ld.parcours, [
    { date: "2026-09-27", cible: "Contact (autre)", entree: "/en/blog/chateau-wedding-cost", provenance: "/en/gallery", formulaire: "/en/contact" },
    { date: "2026-09-29", cible: "Séminaire", entree: "", provenance: "/blog/seminaire-direction-chateau-privatise", formulaire: "/seminaire" },
  ])
})

test("une page se lit en clair : article nommé, page du site nommée, langue précisée", () => {
  const pages = new Map([
    ["/blog/prix-mariage-chateau-loire", { label: "Prix d'un mariage au château", blog: true }],
    ["/en/blog/chateau-wedding-cost", { label: "Prix d'un mariage au château", blog: true, langue: "en" }],
    ["/", { label: "Accueil" }],
    ["/en", { label: "Accueil", langue: "en" }],
  ])
  assert.deepEqual(libellePage("/en/blog/chateau-wedding-cost", pages), { texte: "Article « Prix d'un mariage au château » (anglais)", blog: true })
  assert.deepEqual(libellePage("/", pages), { texte: "Accueil", blog: false })
  assert.deepEqual(libellePage("/en", pages), { texte: "Accueil (anglais)", blog: false })
  assert.deepEqual(libellePage("/inconnue?x=1#a", pages), { texte: "/inconnue", blog: false })
  assert.equal(libellePage("", pages), null)
})

test("les canaux du kit satisfaction sont nommés : carnet et carte postale", () => {
  const contacts = [
    contact("a@ex.fr", "LP_Mariage", "2026-11-05T10:00:00Z", { UTM_SOURCE: "carnet" }),
    contact("b@ex.fr", "LP_Sejour", "2026-11-06T10:00:00Z", { UTM_SOURCE: "carte-postale" }),
  ]
  const canal = Object.fromEntries(buildLeadsData(contacts, "2026-11").parCanal)
  assert.equal(canal["Carnet de Lodovica"], 1)
  assert.equal(canal["Carte postale"], 1)
})

test("« de la part de qui » remonte dans le détail de la demande, sans scinder le déclaratif", () => {
  const bao = "Bouche à oreille, recommandation"
  const contacts = [
    contact("a@ex.fr", "LP_Mariage", "2026-11-05T10:00:00Z", { ATTRIBUTION: bao, DE_LA_PART_DE: "  Marie Dupont " }),
    contact("b@ex.fr", "LP_Sejour", "2026-11-06T10:00:00Z", { ATTRIBUTION: bao }),
    contact("c@ex.fr", "LP_Sejour", "2026-11-07T10:00:00Z", { ATTRIBUTION: "Recherche Google", DE_LA_PART_DE: "Paul" }),
  ]
  const ld = buildLeadsData(contacts, "2026-11")
  assert.deepEqual(ld.parDeclare.find(([c]) => c === bao), [bao, 2])
  assert.deepEqual(ld.recommandations, [
    { date: "2026-11-05", cible: "Mariage", detail: "Bouche à oreille, de la part de Marie Dupont" },
  ])
})

test("une inscription newsletter sur liste noire ne compte pas", () => {
  // Octobre 2026 : 362 adresses saisies par des robots du 19 au 23/10, mises sur
  // liste noire le 02/11. Le rapport annonçait 364 inscriptions.
  const contacts = [
    contact("a@ex.fr", "Newsletter_Form", "2026-10-20T08:00:00Z"),
    { ...contact("robot@ex.fr", "Newsletter_Form", "2026-10-20T08:01:00Z"), emailBlacklisted: true },
    { ...contact("b@ex.fr", "LP_Mariage", "2026-10-21T08:00:00Z"), emailBlacklisted: true },
  ]
  const ld = buildLeadsData(contacts, "2026-10")
  assert.equal(ld.newsletter, 1)
  // Une vraie demande reste une demande, même si la personne s'est désabonnée depuis.
  assert.equal(ld.total, 1)
})

test("les robots entrés avant le filtre ne comptent pas comme demandes", () => {
  // Vague du 29/11/2026 : lien dans le message, numéro fictif +1 202 555.
  const contacts = [
    contact("a41weerayut@gmail.com", "Contact_Form", "2026-11-29T08:00:00Z", {
      MESSAGE: "Wander over and spot what's here-> https://vicecitybet.net", SMS: "12025551015",
    }),
    contact("julie@ex.fr", "LP_Mariage", "2026-11-18T08:00:00Z", { MESSAGE: "Mariage en juin 2028" }),
  ]
  assert.equal(buildLeadsData(contacts, "2026-11").total, 1)
})
