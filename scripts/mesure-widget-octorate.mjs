// Mesure le temps d'affichage de la barre de recherche Octorate dans le hero.
// Usage : node scripts/mesure-widget-octorate.mjs [url] [essais]
// Prérequis : npm i --no-save playwright && npx playwright install chromium
// Chaque essai part d'un contexte neuf (cache vide) avec un profil mobile 4G
// simulé, comme un premier visiteur. Peu d'essais : Octorate bloque l'IP en rafale.
import { chromium } from "playwright";

const url = process.argv[2] || "https://www.chateaudelahuberdiere.com/";
const runs = Number(process.argv[3] || 3);

const browser = await chromium.launch();
const results = [];
for (let i = 0; i < runs; i++) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false, latency: 150, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8,
  });
  await page.addInitScript(() => {
    window.__mes = {};
    addEventListener("DOMContentLoaded", () => (window.__mes.dcl = performance.now()));
    addEventListener("load", () => (window.__mes.load = performance.now()));
    new MutationObserver((_, o) => {
      if (document.querySelector(".octorate-widget .octobook form")) { window.__mes.widget = performance.now(); o.disconnect(); }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(url, { waitUntil: "load" });
  await page.waitForSelector(".octorate-widget .octobook form", { timeout: 30000 });
  const m = await page.evaluate(() => {
    const res = performance.getEntriesByType("resource")
      .filter((r) => /octorate/.test(r.name))
      .map((r) => ({ url: r.name.replace(/\?.*/, ""), debut: Math.round(r.startTime), fin: Math.round(r.responseEnd) }));
    return { dcl: Math.round(window.__mes.dcl), load: Math.round(window.__mes.load), widget: Math.round(window.__mes.widget), res };
  });
  results.push(m);
  console.log(`essai ${i + 1} : DOMContentLoaded ${m.dcl} ms, load ${m.load} ms, barre affichée ${m.widget} ms`);
  for (const r of m.res) console.log(`   ${r.debut}-${r.fin} ms  ${r.url}`);
  await ctx.close();
}
await browser.close();
const med = (k) => results.map((r) => r[k]).sort((a, b) => a - b)[Math.floor(results.length / 2)];
console.log(`\nmédiane : barre affichée à ${med("widget")} ms (load ${med("load")} ms)`);
