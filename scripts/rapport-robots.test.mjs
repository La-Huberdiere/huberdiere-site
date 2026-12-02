// node --test scripts/rapport-robots.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { estRobot, bilanRobots, retirerRobots } from "../src/lib/rapport-robots.mjs"

const s = (screen, views, visits = 1, device = "laptop") => ({ screen, views, visits, device })

test("la signature de la vague de novembre 2026 est un écran de 1280 x 1200", () => {
  assert.equal(estRobot(s("1280x1200", 1)), true)
  assert.equal(estRobot(s("1920x1080", 1)), false)
  assert.equal(estRobot(s("375x667", 3, 1, "mobile")), false)
})

test("bilan : seules les sessions de robots qui ont vu une page comptent, une visite par page au plus", () => {
  const b = bilanRobots([
    s("1280x1200", 1, 2), // 2 visites mais 1 page : 1 visite avec page vue
    s("1280x1200", 2, 1),
    s("1280x1200", 0, 5), // événements seuls : absent des visiteurs d'Umami
    s("1920x1080", 4, 2), // humain, 4 pages : pas parti après une page
    s("375x667", 1, 1, "mobile"), // humain, une page
  ])
  assert.deepEqual(b.robots, { visiteurs: 2, visites: 2, pages: 3, appareils: { laptop: 2 } })
})

test("aucun robot : le trafic est rendu tel quel", () => {
  const t = { visitors: 10, pageviews: 20, visits: 12, bounces: 5, totaltime: 600, entryPages: [{ path: "/", visits: 8 }] }
  assert.deepEqual(retirerRobots(t, bilanRobots([s("1920x1080", 2)])), t)
})

test("retrait : totaux, porte d'entrée, canal direct et appareils, jamais sous zéro", () => {
  const t = {
    visitors: 5226, pageviews: 6535, visits: 5542, bounces: 3791, totaltime: 104021,
    topPages: [{ path: "/", views: 4741 }, { path: "/galerie", views: 104 }],
    entryPages: [{ path: "/", visits: 4728 }, { path: "/en", visits: 56 }],
    channels: [{ key: "direct", visits: 4735 }, { key: "organicSearch", visits: 437 }],
    devices: [{ x: "laptop", y: 4500 }, { x: "mobile", y: 543 }],
  }
  const robots = { robots: { visiteurs: 4120, visites: 4160, pages: 4160, appareils: { laptop: 4110, desktop: 10 } } }
  const r = retirerRobots(t, robots)
  assert.equal(r.visitors, 1106)
  assert.equal(r.pageviews, 2375)
  assert.equal(r.visits, 1382)
  assert.equal(r.totaltime, 104021)
  // Rebonds des robots inconnus d'Umami : pas de taux plutôt qu'un taux faux.
  assert.equal(r.bounces, null)
  assert.deepEqual(r.topPages, [{ path: "/", views: 581 }, { path: "/galerie", views: 104 }])
  assert.deepEqual(r.entryPages, [{ path: "/", visits: 568 }, { path: "/en", visits: 56 }])
  // Le canal direct passe sous la recherche : le classement est refait.
  assert.deepEqual(r.channels, [{ key: "direct", visits: 575 }, { key: "organicSearch", visits: 437 }].sort((a, b) => b.visits - a.visits))
  assert.deepEqual(r.devices, [{ x: "mobile", y: 543 }, { x: "laptop", y: 390 }])
  assert.equal(r.robotsRetires, 4120)
})
