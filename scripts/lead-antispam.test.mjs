// node --test scripts/lead-antispam.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { motifSpam, contenuSpam } from "../src/lib/lead-antispam.mjs"

const T0 = Date.UTC(2026, 10, 29, 10, 0, 0)
const humain = (champs = {}) => ({
  email: "julie.morignat@gmail.com",
  telephone: "06 59 90 82 64",
  message: "Mariage prévu pour juin 2028, environ 85 invités.",
  t: T0 - 45_000,
  ...champs,
})

test("une vraie demande passe", () => {
  assert.equal(motifSpam(humain(), T0), "")
  // Un site nommé sans lien cliquable reste une vraie demande (cas réel du 27/08).
  assert.equal(motifSpam(humain({ message: "J'ai réservé par booking.com en semaine 43." }), T0), "")
  // Un vrai numéro américain, hors du bloc fictif 555.
  assert.equal(motifSpam(humain({ telephone: "+1 208 863 4048" }), T0), "")
})

test("le champ piège rempli est un robot", () => {
  assert.equal(motifSpam(humain({ website: "http://x.y" }), T0), "piège")
})

test("sans horodatage, ou envoyé en moins de 3 secondes, c'est un robot", () => {
  assert.equal(motifSpam(humain({ t: undefined }), T0), "horodatage")
  assert.equal(motifSpam(humain({ t: "abc" }), T0), "horodatage")
  assert.equal(motifSpam(humain({ t: T0 - 1_500 }), T0), "horodatage")
  // Un horodatage dans le futur est fabriqué.
  assert.equal(motifSpam(humain({ t: T0 + 60_000 }), T0), "horodatage")
  // Un onglet resté ouvert plusieurs jours reste humain.
  assert.equal(motifSpam(humain({ t: T0 - 5 * 86_400_000 }), T0), "")
})

test("la vague du 29/11 : lien dans le message et numéro fictif en 555", () => {
  const robot = {
    email: "a41weerayut@gmail.com",
    telephone: "+1 202 555 1015",
    message: "Wander over and spot what's here-> https://vicecitybet.net",
    t: T0 - 10_000,
  }
  assert.equal(motifSpam(robot, T0), "lien")
  assert.equal(motifSpam({ ...robot, message: "Bonjour" }, T0), "numéro fictif")
  // Tel que Brevo le stocke, sans le +.
  assert.equal(contenuSpam("Bonjour", "12025551015"), "numéro fictif")
})

test("tout lien cliquable dans le message suffit", () => {
  for (const m of ["voir http://x.io", "www.casino.top ici", "HTTPS://BIT.LY/abc", "[url=x]y[/url]"]) {
    assert.equal(contenuSpam(m, ""), "lien", m)
  }
})
