// Génère les couvertures d'articles (1200×630) : photo du château + très léger
// dégradé de profondeur, AUCUN texte incrusté (ni titre, ni signature : tout texte
// se fait rogner quand la photo est recadrée sur les vignettes object-fit:cover).
// Le titre et la catégorie sont rendus en HTML sur les cartes et l'article. Sert de
// cover blog ET d'image OG (BlogPosting). Lancer : node scripts/gen-article-covers.mjs
// Pour un nouvel article : ajouter une entrée { slug, photo } dans COVERS, OU
// laisser le client uploader une photo dans Keystatic (champ « Image de couverture »).

import sharp from "sharp";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.join(__dirname, "../src/assets");
const PUBLIC = path.join(__dirname, "../public");
const OUT = path.join(__dirname, "../public/images/articles");

const W = 1200, H = 630;

// slug → photo source. Couvertures « propres », sans texte. Par défaut la photo est
// lue dans src/assets ; un champ `dir` optionnel pointe une photo de la bibliothèque
// (public/images/bibliotheque) pour un thème précis (séminaire, château…).
const COVERS = [
  { slug: "chambres-hotes-amboise-chateau", photo: "SD_23.jpg" },
  { slug: "organiser-mariage-au-chateau", photo: "SD_6.jpg" },
  { slug: "visiter-chateaux-de-la-loire", photo: "SD_3.jpg" },
  { slug: "organiser-retraite-yoga-chateau", photo: "BD_5.jpg" },
  { slug: "organiser-seminaire-au-chateau", dir: PUBLIC, photo: "images/bibliotheque/seminaire/seminaire-02.jpg" },
  { slug: "louer-chateau-entre-amis-famille", dir: PUBLIC, photo: "images/bibliotheque/chateau-exterieur/chateau-exterieur-05.jpg" },
  { slug: "prix-mariage-chateau-loire", dir: PUBLIC, photo: "images/bibliotheque/mariage/mariage-01.jpg" },
  { slug: "seminaire-au-vert-pres-de-paris", dir: PUBLIC, photo: "images/bibliotheque/chateau-exterieur/chateau-exterieur-01.jpg" },
  { slug: "dormir-dans-un-chateau-loire", dir: PUBLIC, photo: "images/bibliotheque/chambres/chambre-paradis-sauvage-01.jpg" },
  { slug: "se-marier-en-hiver-chateau", dir: PUBLIC, photo: "images/bibliotheque/salons-interieurs/salons-interieurs-03.jpg" },
  { slug: "team-building-touraine-activites", dir: PUBLIC, photo: "images/bibliotheque/seminaire/seminaire-04.jpg" },
  { slug: "seminaire-direction-chateau-privatise", dir: PUBLIC, photo: "images/bibliotheque/seminaire/seminaire-01.jpg" },
  { slug: "week-end-romantique-pres-amboise", dir: PUBLIC, photo: "images/bibliotheque/chambres/chambre-bouquet-01.jpg" },
  { slug: "week-end-entre-amis-chateau", dir: PUBLIC, photo: "images/bibliotheque/restauration/restauration-03.jpg" },
  { slug: "chateau-pour-mariage-val-de-loire", dir: PUBLIC, photo: "images/bibliotheque/mariage/mariage-03.jpg" },
  { slug: "mariage-intimiste-30-60-invites", dir: PUBLIC, photo: "images/bibliotheque/mariage/mariage-05.jpg" },
  { slug: "table-hotes-touraine-chateau", dir: PUBLIC, photo: "images/bibliotheque/restauration/restauration-06.jpg" },
  { slug: "brunch-dominical-chateau", dir: PUBLIC, photo: "images/bibliotheque/restauration/restauration-03.jpg" },
  { slug: "cuisine-terroir-touraine", dir: PUBLIC, photo: "images/bibliotheque/restauration/restauration-05.jpg" },
  { slug: "mariage-touraine-10-lieux", dir: PUBLIC, photo: "images/bibliotheque/mariage/mariage-06.jpg" },
  { slug: "loire-a-velo-depuis-amboise", dir: PUBLIC, photo: "images/bibliotheque/chateau-exterieur/chateau-exterieur-24.jpg" },
  { slug: "ceremonie-laique-parc-chateau", dir: PUBLIC, photo: "images/bibliotheque/mariage/mariage-07.jpg" },
  { slug: "checklist-mariage-retroplanning", dir: PUBLIC, photo: "images/bibliotheque/mariage/mariage-04.jpg" },
  { slug: "que-faire-a-amboise", dir: PUBLIC, photo: "images/bibliotheque/chateau-exterieur/chateau-exterieur-21.jpg" },
  { slug: "ou-dormir-a-amboise", dir: PUBLIC, photo: "images/bibliotheque/chambres/chambre-01.jpg" },
  { slug: "mariage-printemps-chateau", dir: PUBLIC, photo: "images/bibliotheque/chateau-exterieur/chateau-exterieur-16.jpg" },
  { slug: "vignobles-vouvray-montlouis", dir: PUBLIC, photo: "images/bibliotheque/chateau-exterieur/chateau-exterieur-14.jpg" },
  { slug: "visiter-clos-luce-chenonceau", dir: PUBLIC, photo: "images/bibliotheque/chateau-exterieur/chateau-exterieur-02.jpg" },
  { slug: "hotel-charme-vs-chambres-hotes", dir: PUBLIC, photo: "images/bibliotheque/chambres/chambre-giboulee-01.jpg" },
];

// Dégradé très doux, sans aucun texte (rien à rogner quel que soit le recadrage).
function overlaySvg() {
  return Buffer.from(`
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="rgba(20,10,10,0.04)"/>
      <stop offset="60%" stop-color="rgba(20,8,8,0.06)"/>
      <stop offset="100%" stop-color="rgba(35,8,8,0.30)"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#g)"/>
</svg>`);
}

async function main() {
  const { mkdir } = await import("node:fs/promises");
  await mkdir(OUT, { recursive: true });
  for (const c of COVERS) {
    const base = await sharp(path.join(c.dir ?? ASSETS, c.photo))
      .resize(W, H, { fit: "cover", position: "centre" })
      .toBuffer();
    await sharp(base)
      .composite([{ input: overlaySvg() }])
      .jpeg({ quality: 86, mozjpeg: true })
      .toFile(path.join(OUT, `${c.slug}.jpg`));
    console.log("✓", c.slug + ".jpg");
  }
  // Dérivés webp pour les cartes (voir gen-derives-webp.mjs).
  const { genCoverWebp } = await import("./gen-derives-webp.mjs");
  await genCoverWebp();
}

main();
