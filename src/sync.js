// Extension « MJ — Table de jeu » pour Owlbear Rodeo, version MJ (18 décembre 2026).
// Tourne chez le compte MJ (rôle GM). Lit situation.json dans le dépôt PRIVÉ (clé GitHub en lecture seule,
// gardée dans ce navigateur seulement) et met la scène en accord : carte du catalogue ou plan dessiné,
// murs, brouillard par zones, pions des ennemis et PNJ. Les pions des héros ne sont posés qu'au changement de lieu.
import OBR, { buildLine, buildShape, buildCurve, buildWall, buildText, buildLabel, buildImage, buildImageUpload } from "@owlbear-rodeo/sdk";

export const CANAL = "fr.mj-table/canal";
const TAG = "fr.mj-table/objet";
const DEPOT = "LothX/mj-owlbear-donnees", BRANCHE = "main";
const CLE_JETON = "mj-table/jeton", CLE_CATALOGUE = "mj-table/catalogue", CLE_LIEU = "mj-table/lieu";

let dernierT = null, occupe = false, etag = null, pause = 0;

// ---------- utilitaires ----------
export function jeton() { try { return localStorage.getItem(CLE_JETON) || ""; } catch (e) { return ""; } }
export function catalogue() { try { return JSON.parse(localStorage.getItem(CLE_CATALOGUE) || "{}"); } catch (e) { return {}; } }
// Copie du catalogue dans la salle Owlbear (la mémoire de Safari peut être vidée) : {nom: [url, mime, largeur, hauteur, dpi]}
const CLE_SALLE = "fr.mj-table/catalogue";
export async function sauverCatalogue(cat) {
  try { localStorage.setItem(CLE_CATALOGUE, JSON.stringify(cat)); } catch (e) { /* rien */ }
  const c = {}; for (const [n, v] of Object.entries(cat)) c[n] = [v.image.url, v.image.mime, v.image.width, v.image.height, (v.grid && v.grid.dpi) || v.image.width];
  try { await OBR.room.setMetadata({ [CLE_SALLE]: c }); } catch (e) { /* rien */ }
}
export async function restaurerCatalogue() {
  const local = catalogue(), m = ((await OBR.room.getMetadata()) || {})[CLE_SALLE] || {};
  let ajout = 0;
  for (const [n, v] of Object.entries(m)) if (!local[n]) { local[n] = { image: { url: v[0], mime: v[1], width: v[2], height: v[3] }, grid: { dpi: v[4], offset: { x: 0, y: 0 } } }; ajout++; }
  if (ajout) try { localStorage.setItem(CLE_CATALOGUE, JSON.stringify(local)); } catch (e) { /* rien */ }
  if (Object.keys(local).length > Object.keys(m).length) await sauverCatalogue(local);
  return ajout;
}
function lieuActuel() { try { return localStorage.getItem(CLE_LIEU) || ""; } catch (e) { return ""; } }
function noterLieu(l) { try { localStorage.setItem(CLE_LIEU, l || ""); } catch (e) { /* rien */ } }
export function texteErreur(e) {
  if (!e) return "inconnue";
  if (typeof e === "string") return e;
  if (e.message) return e.message;
  if (e.error) return texteErreur(e.error);
  try { return JSON.stringify(e); } catch (x) { return String(e); }
}
const ecouteurs = new Set();
export function surMessage(fn) { ecouteurs.add(fn); }
export async function dire(texte) {
  for (const fn of ecouteurs) { try { fn(texte); } catch (e) { /* rien */ } }
  try { await OBR.broadcast.sendMessage(CANAL, { texte, t: Date.now() }, { destination: "LOCAL" }); } catch (e) { /* rien */ }
}
function decode64(b64) {
  const bin = atob(b64.replace(/\n/g, "")); const o = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8").decode(o);
}
function api(chemin, extra) {
  const tetes = { Accept: "application/vnd.github+json", Authorization: "Bearer " + jeton(), ...(extra || {}) };
  return fetch("https://api.github.com/repos/" + DEPOT + "/contents/" + chemin + "?ref=" + BRANCHE, { headers: tetes, cache: "no-store" });
}
function caseEnXY(c) {
  const m = /^([A-Za-z]+)(\d+)$/.exec(String(c || "").trim());
  if (!m) return null;
  let x = 0; for (const ch of m[1].toUpperCase()) x = x * 26 + (ch.charCodeAt(0) - 64);
  return { x: x - 1, y: parseInt(m[2], 10) - 1 };
}
function posPion(p) { return p.case ? caseEnXY(p.case) : (p.x != null ? { x: p.x, y: p.y } : null); }

const SOLS = { pave: "#70705f", pierre: "#64665c", parquet: "#76543a", roche: "#5c5a54", terre: "#6e583c", herbe: "#54683a", neige: "#dee2e4" };
const ZONES = { eau: "#28888c", boue: "#604c34", foret: "#2e4624", route: "#968464", herbe: "#54683a", pierre: "#6e6860", neige: "#dee2e4",
  sable: "#c4b082", eboulis: "#787268", roche: "#1a1a1c", vide: "#1a1a1c", lave: "#e2601c", lueur: "#96cd46", tapis: "#962826" };
const OBJETS = { lit: "#a63a2a", table: "#6e4c2e", comptoir: "#644428", coffre: "#604228", tonneau: "#785432", caisse: "#826440", cheminee: "#46423e",
  forge: "#46423e", escalier: "#807a70", autel: "#969086", statue: "#969086", colonne: "#827e76", chaise: "#785432", banc: "#6e4c2e", etagere: "#5a3e26",
  feu: "#e6822a", arbre: "#2c4624", rocher: "#787268", puits: "#64605a", chariot: "#6e4c2e", sarcophage: "#8c867c", tente: "#968259", sac: "#968059",
  couchage: "#786446", lanterne: "#f0be5a", torche: "#f0a03c", barque: "#6e4c2e", tombe: "#827e76", cage: "#504c46", bois: "#7a5a36", trappe: "#5a3e26",
  echelle: "#7a5a36", levier: "#504c46", ratelier: "#5a3e26", enclume: "#3c3c40" };
const RONDS = new Set(["tonneau", "puits", "arbre", "rocher", "feu", "colonne", "lanterne", "torche", "buisson"]);
const CAMPS = { heros: "#c9a227", allie: "#3f7f4f", ennemi: "#a8322a", inconnu: "#6a6a6a", neutre: "#5a6a8a" };

// ---------- construction ----------
function meta(sorte, id) { return { [TAG]: sorte, [TAG + "/id"]: id || "" }; }

function plaqueCarte(sit) {
  const c = catalogue()[sit.carte];
  if (!c) return null;
  const grille = { offset: { x: 0, y: 0 }, dpi: sit.dpi || (c.grid && c.grid.dpi) || 72 };
  return buildImage(c.image, grille).position({ x: 0, y: 0 }).layer("MAP").locked(true).disableHit(true)
    .name(sit.carte).metadata(meta("carte")).build();
}

function planDessine(plan, D) {
  const out = [], P = (x, y) => ({ x: x * D, y: y * D }), m = meta("carte");
  const cols = plan.cols || 20, rows = plan.rows || 14;
  out.push(buildShape().shapeType("RECTANGLE").width(cols * D).height(rows * D).position(P(0, 0)).fillColor(SOLS[plan.sol] || "#6a6050")
    .strokeWidth(0).layer("MAP").locked(true).disableHit(true).name(plan.titre || "Plan").metadata(m).zIndex(0).build());
  (plan.zones || []).forEach((z, i) => out.push(buildShape().shapeType("RECTANGLE").width((z.w || 1) * D).height((z.h || 1) * D).position(P(z.x, z.y))
    .fillColor(ZONES[z.type] || "#8c7850").strokeWidth(0).layer("MAP").locked(true).disableHit(true).name("Zone " + (z.type || "")).metadata(m).zIndex(1 + i).build()));
  (plan.murs || []).forEach((mu) => out.push(buildCurve().points(mu.map(([x, y]) => P(x, y))).tension(0).closed(false).strokeColor("#141210")
    .strokeWidth(Math.max(6, D * 0.28)).fillOpacity(0).layer("DRAWING").locked(true).disableHit(true).name("Mur").metadata(m).build()));
  (plan.portes || []).forEach((p) => { const v = p.sens !== "h";
    out.push(buildShape().shapeType("RECTANGLE").width(v ? D * 0.24 : D).height(v ? D : D * 0.24).position(v ? P(p.x - 0.12, p.y) : P(p.x, p.y - 0.12))
      .fillColor("#9a6c28").strokeColor("#141210").strokeWidth(3).layer("PROP").locked(true).name(p.nom || "Porte").metadata(m).build()); });
  (plan.decor || []).forEach((o) => {
    const w = (o.w || 1) * D, h = (o.h || 1) * D, pad = D * 0.1, rond = RONDS.has(o.type);
    out.push(buildShape().shapeType(rond ? "CIRCLE" : "RECTANGLE").width(w - 2 * pad).height(h - 2 * pad)
      .position(rond ? P(o.x + (o.w || 1) / 2, o.y + (o.h || 1) / 2) : { x: o.x * D + pad, y: o.y * D + pad })
      .fillColor(OBJETS[o.type] || "#785a3c").strokeColor("#141210").strokeWidth(3).layer("PROP").locked(true).name(o.nom || o.type || "objet").metadata(m).build());
    if (o.nom) out.push(buildText().plainText(o.nom).position({ x: o.x * D, y: (o.y + (o.h || 1)) * D - D * 0.05 }).width(w).height(D * 0.4)
      .fontSize(Math.max(12, D * 0.16)).fillColor("#f2e6c8").strokeColor("#000000").strokeWidth(2).textAlign("CENTER").layer("TEXT").locked(true)
      .disableHit(true).name("Légende " + o.nom).metadata(m).build());
  });
  return out;
}

// Murs : traits sur le calque du brouillard, que l'extension Dynamic Fog transforme en murs de vision
async function murs(liste, D) {
  let couleur = "#222222", epaisseur = 8;
  try { couleur = await OBR.scene.fog.getColor(); epaisseur = await OBR.scene.fog.getStrokeWidth(); } catch (e) { /* défauts */ }
  const out = [];
  (liste || []).forEach((mu) => { for (let i = 0; i + 1 < mu.length; i++) {
    const a = { x: mu[i][0] * D, y: mu[i][1] * D }, b = { x: mu[i + 1][0] * D, y: mu[i + 1][1] * D };
    out.push(buildLine().position(a).startPosition({ x: 0, y: 0 }).endPosition({ x: b.x - a.x, y: b.y - a.y })
      .strokeColor(couleur).strokeWidth(epaisseur).layer("FOG").locked(true).name("Mur").metadata(meta("mur")).build());
  } });
  return out;
}
const LUMIERE = "rodeo.owlbear.dynamic-fog/light";
function lumiere(h, D) { return { attenuationRadius: (h.vision || 6) * D, sourceRadius: 25, falloff: 0.2 }; }

function brouillard(liste, D) {
  return (liste || []).map((z) => buildShape().shapeType("RECTANGLE").width((z.w || 1) * D).height((z.h || 1) * D).position({ x: z.x * D, y: z.y * D })
    .fillColor("#000000").fillOpacity(1).strokeWidth(0).layer("FOG").locked(true).name("Brouillard " + (z.id || "")).metadata(meta("brouillard", z.id)).build());
}

const TMT = "https://raw.githubusercontent.com/IsThisMyRealName/too-many-tokens-dnd/8c791a0e75f1a254aea2ee8f7eaaf0515d693138/";
let sit_police = 22; // taille des noms des pions (défaut d'Owlbear : 16)
const INITIATIVE = "rodeo.owlbear.initiative-tracker/metadata";
const ANNEAU = "rodeo.owlbear.colored-rings/metadata";
const METEO = "rodeo.owlbear.weather/weather";
const ETATS = { bleu: "#1a6aff", orange: "#ff7433", rouge: "#ff4d4d", jaune: "#ffd433", brun: "#B07126", violet: "#884dff",
  vert: "#85ff66", foret: "#519E00", rose: "#eb8aff", cyan: "#44e0f1", noir: "#222222", blanc: "#ffffff" };

function pion(p, D, sorte) {
  const c = posPion(p); if (!c) return [];
  const centre = { x: (c.x + 0.5) * D, y: (c.y + 0.5) * D }, id = p.id || p.nom, k = p.taille || 1;
  let img = p.image && catalogue()[p.image];
  // Pion de la banque TooManyTokens (licence MIT), affiché directement depuis GitHub, sans import
  if (!img && p.jeton) img = { image: { url: TMT + encodeURI(p.jeton + ".webp").replace(/\(/g, "%28").replace(/\)/g, "%29"), mime: "image/webp", width: 256, height: 256 }, grid: { dpi: 256 } };
  if (img) {
    const w = img.image.width, h = img.image.height;
    return [buildImage(img.image, { offset: { x: w / 2, y: h / 2 }, dpi: (img.grid && img.grid.dpi) || w }).position(centre).scale({ x: k, y: k })
      .layer("CHARACTER").textItemType("LABEL").plainText(p.nom || id).fontSize(sit_police).fontWeight(600).visible(!p.cache).name(p.nom || id).metadata(meta(sorte, id)).build()];
  }
  const rond = buildShape().shapeType("CIRCLE").width(D * 0.8 * k).height(D * 0.8 * k).position(centre)
    .fillColor(p.couleur || CAMPS[p.camp] || CAMPS.inconnu).strokeColor("#f2e6c8").strokeWidth(4).layer("CHARACTER")
    .visible(!p.cache).name(p.nom || id).metadata(meta(sorte, id)).build();
  const nom = buildLabel().plainText(p.nom || id).position({ x: centre.x, y: centre.y + D * 0.45 * k }).fontSize(Math.max(12, D * 0.15))
    .backgroundColor("#000000").backgroundOpacity(0.6).fillColor("#f2e6c8").pointerHeight(0).layer("TEXT").locked(true).disableHit(true)
    .attachedTo(rond.id).visible(!p.cache).name("Nom " + (p.nom || id)).metadata(meta(sorte + "-nom", id)).build();
  return [rond, nom];
}

// Après la pose : initiative, lumière, anneaux d'état (héros et pions du MJ), météo sur la carte
async function habiller(sit, D) {
  const fiches = new Map();
  (sit.heros || []).forEach((h) => fiches.set("heros/" + (h.id || h.nom), { ...h, estHeros: true }));
  (sit.pions || []).forEach((p) => fiches.set("pion/" + (p.id || p.nom), p));
  const init = sit.initiative || {};
  const items = await OBR.scene.items.getItems((x) => x.metadata && (x.metadata[TAG] === "heros" || x.metadata[TAG] === "pion"));
  if (items.length) await OBR.scene.items.updateItems(items, (bs) => { for (const b of bs) {
    const id = b.metadata[TAG + "/id"], f = fiches.get(b.metadata[TAG] + "/" + id) || {};
    if (init[id] != null) b.metadata[INITIATIVE] = { count: String(init[id]), active: sit.tour === id }; else delete b.metadata[INITIATIVE];
    if (sit.vision_dynamique && f.estHeros && f.vision !== 0) b.metadata[LUMIERE] = lumiere(f, D);
    else if (f.estHeros) delete b.metadata[LUMIERE];
  } });
  await supprimer(["anneau"]);
  const anneaux = [];
  for (const it of items) {
    const f = fiches.get(it.metadata[TAG] + "/" + it.metadata[TAG + "/id"]) || {};
    (f.etats || []).forEach((e, i) => {
      const k = (f.taille || 1) * (1 - i * 0.1);
      anneaux.push(buildShape().shapeType("CIRCLE").width(D).height(D).scale({ x: k, y: k }).position(it.position).fillOpacity(0)
        .strokeColor(ETATS[e] || e).strokeOpacity(1).strokeWidth(5).attachedTo(it.id).locked(true).visible(it.visible)
        .name("Status Ring").metadata({ ...meta("anneau", it.metadata[TAG + "/id"]), [ANNEAU]: { enabled: true } }).build());
    });
  }
  if (anneaux.length) await OBR.scene.items.addItems(anneaux);
  const cartes = await OBR.scene.items.getItems((x) => x.metadata && x.metadata[TAG] === "carte" && x.layer === "MAP");
  if (cartes.length) await OBR.scene.items.updateItems([cartes[0]], (bs) => { for (const b of bs) {
    if (sit.meteo) b.metadata[METEO] = sit.meteo; else delete b.metadata[METEO];
  } });
}

// ---------- application d'une situation ----------
async function supprimer(sortes) {
  const it = await OBR.scene.items.getItems((x) => x.metadata && sortes.includes(x.metadata[TAG]));
  if (it.length) await OBR.scene.items.deleteItems(it.map((x) => x.id));
}

async function appliquer(sit) {
  occupe = true;
  try {
    try { await restaurerCatalogue(); } catch (e) { /* rien */ }
    const D = await OBR.scene.grid.getDpi();
    sit_police = sit.police || 22;
    const lieu = sit.lieu || sit.titre || "";
    const nouveauLieu = lieu !== lieuActuel();
    if (nouveauLieu) {
      // Tout effacer (y compris les objets de l'essai précédent), poser la carte ou le plan, puis les héros à leur case de départ
      await supprimer(["carte", "mur", "brouillard", "pion", "pion-nom", "heros", "heros-nom", "objet", "anneau", "lumiere", true]);
      const objets = [];
      const im = sit.carte ? plaqueCarte(sit) : null;
      if (im) objets.push(im);
      else {
        if (sit.carte) await dire("Carte « " + sit.carte + " » absente du catalogue : clique « Cataloguer la bibliothèque ». Plan dessiné à la place.");
        if (sit.plan) objets.push(...planDessine(sit.plan, D));
      }
      if (sit.titre) objets.push(buildText().plainText(sit.titre).position({ x: 0, y: -D * 0.9 }).width(D * 20).height(D * 0.8).fontSize(Math.max(18, D * 0.3))
        .fillColor("#e8d9a8").strokeColor("#000000").strokeWidth(3).layer("TEXT").locked(true).disableHit(true).name("Titre du lieu").metadata(meta("carte")).build());
      (sit.heros || []).forEach((h) => objets.push(...pion({ camp: "heros", ...h }, D, "heros")));
      if (objets.length) await OBR.scene.items.addItems(objets);
      try { await OBR.scene.grid.setScale("1.5m"); } catch (e) { /* rien */ }
      noterLieu(lieu);
    } else if (sit.heros_forcer) {
      await supprimer(["heros", "heros-nom"]);
      const h = []; (sit.heros || []).forEach((x) => h.push(...pion({ camp: "heros", ...x }, D, "heros")));
      if (h.length) await OBR.scene.items.addItems(h);
    }
    const soucis = [];
    // Grille bien visible : noire par défaut (sit.grille pour changer : couleur DARK/LIGHT/HIGHLIGHT, opacite, epaisseur, trait SOLID/DASHED)
    try { const gr = sit.grille || {};
      await OBR.scene.grid.setColor(gr.couleur || "DARK"); await OBR.scene.grid.setOpacity(gr.opacite != null ? gr.opacite : 1);
      await OBR.scene.grid.setLineWidth(gr.epaisseur || 3); await OBR.scene.grid.setLineType(gr.trait || "SOLID"); } catch (e) { /* rien */ }
    const etape = async (nom, fn) => {
      for (let essai = 0; ; essai++) {
        try { await fn(); return; } catch (e) {
          const t = texteErreur(e);
          if (/too many requests/i.test(t) && essai < 4) { await new Promise((r) => setTimeout(r, 1500 * (essai + 1))); continue; }
          soucis.push(nom + " : " + t); return;
        }
      }
    };
    // Murs et brouillard : refaits à chaque fois, chacun de son côté
    // Murs de vision : refusés par Owlbear quand une extension les ajoute ; tracés gardés pour Dynamic Fog plus tard
    if (sit.murs_poser) await etape("murs", async () => { await supprimer(["mur"]); const m = await murs(sit.murs, D); if (m.length) await OBR.scene.items.addItems(m); });
    await etape("brouillard", async () => { await supprimer(["brouillard"]); const f = brouillard(sit.brouillard, D); if (f.length) await OBR.scene.items.addItems(f); });
    // Pions du MJ (ennemis, PNJ) : recréés à chaque lecture
    await etape("pions", async () => {
      await supprimer(["pion", "pion-nom"]);
      const n = []; (sit.pions || []).forEach((p) => n.push(...pion(p, D, "pion")));
      if (n.length) await OBR.scene.items.addItems(n);
    });
    if (sit.vision_dynamique !== undefined) await etape("vision", async () => { await OBR.scene.fog.setFilled(!!sit.vision_dynamique); });
    await etape("habillage", async () => { await habiller(sit, D); });
    // Lumières de décor (lanternes, ciel extérieur) : dévoilent l'extérieur, arrêtées par les murs
    await etape("lumières", async () => {
      await supprimer(["lumiere"]);
      const l = (sit.lumieres || []).map((q, i) => buildShape().shapeType("CIRCLE").width(D * 0.3).height(D * 0.3)
        .position({ x: q.x * D, y: q.y * D }).fillColor("#f0be5a").fillOpacity(q.visible ? 0.8 : 0).strokeWidth(0)
        .layer("PROP").locked(true).disableHit(true).name("Lumière " + (q.nom || i))
        .metadata({ ...meta("lumiere", q.nom || String(i)), [LUMIERE]: { attenuationRadius: (q.rayon || 6) * D, sourceRadius: 25, falloff: 0.2 } }).build());
      if (l.length) await OBR.scene.items.addItems(l);
    });
    if (soucis.length) { await dire("Situation posée en partie. Problèmes : " + soucis.join(" | ")); return; }
    await dire("Situation posée : « " + (sit.titre || lieu || "sans titre") + " »" + (nouveauLieu ? " (nouveau lieu)" : "") + ".");
  } catch (e) {
    await dire("Erreur en posant la situation : " + texteErreur(e));
  } finally { occupe = false; }
}

async function lire(forcer) {
  if (occupe) { if (forcer) await dire("Déjà en train de poser une situation…"); return; }
  if (!jeton()) { if (forcer) await dire("Pas de clé enregistrée : colle-la puis Enregistrer."); return; }
  if (!forcer && Date.now() < pause) return;
  if (!(await OBR.scene.isReady())) { if (forcer) await dire("Aucune scène ouverte : ouvre ou crée une scène dans la salle."); return; }
  let sit;
  try {
    if (forcer) await dire("Lecture de situation.json…");
    const r = await api("situation.json", etag && !forcer ? { "If-None-Match": etag } : {});
    if (r.status === 304) return;
    if (r.status === 401) { pause = Date.now() + 30000; await dire("Clé GitHub refusée (401) : vérifie-la ou recolle-la."); return; }
    if (r.status === 404) { pause = Date.now() + 30000; await dire("situation.json introuvable (404) : la clé n'a peut-être pas accès au dépôt mj-owlbear-donnees."); return; }
    if (r.status === 403 || r.status === 429) { pause = Date.now() + 60000; await dire("GitHub refuse pour l'instant (" + r.status + ") : nouvelle tentative dans une minute."); return; }
    if (!r.ok) { await dire("Lecture GitHub : erreur " + r.status + "."); return; }
    etag = r.headers.get("ETag");
    sit = JSON.parse(decode64((await r.json()).content));
  } catch (e) { await dire("Lecture GitHub impossible : " + texteErreur(e)); return; }
  if (!sit) return;
  const t = sit.t || JSON.stringify(sit).length;
  if (!forcer && t === dernierT) return;
  dernierT = t;
  await appliquer(sit);
}

export async function relire() { noterLieu(""); dernierT = null; await lire(true); }

// ---------- bibliothèque ----------
export async function cataloguer() {
  const choix = await OBR.assets.downloadImages(true, undefined);
  if (!choix || !choix.length) return 0;
  const cat = catalogue();
  for (const c of choix) cat[c.name] = { image: c.image, grid: c.grid };
  await sauverCatalogue(cat);
  return choix.length;
}

export async function importerDepot() {
  // Importe dans la bibliothèque les images des dossiers cartes/ (MAP) et pions/ (CHARACTER) du dépôt privé absentes du catalogue.
  // Cartes animées (0.11) : .webm et .mp4 sont envoyés comme vidéos ; Owlbear les joue en boucle comme une carte.
  const cat = catalogue(); let total = 0;
  for (const [dossier, sorte, dpiDefaut] of [["cartes", "MAP", 72], ["pions", "CHARACTER", 256]]) {
    const r = await api(dossier); if (r.status === 404) continue;
    if (!r.ok) throw new Error("dossier " + dossier + "/ illisible (" + r.status + ")");
    const liste = (await r.json()).filter((f) => /\.(jpe?g|png|webp|webm|mp4)$/i.test(f.name));
    let reglages = {};
    try { const rr = await api(dossier + "/reglages.json"); if (rr.ok) reglages = JSON.parse(decode64((await rr.json()).content)); } catch (e) { /* facultatif */ }
    const envois = [];
    for (const f of liste) {
      const nom = f.name.replace(/\.[^.]+$/, "");
      if (cat[nom]) continue;
      const rb = await api(dossier + "/" + encodeURIComponent(f.name), { Accept: "application/vnd.github.raw" });
      if (!rb.ok) continue;
      const ext = f.name.split(".").pop().toLowerCase();
      const type = { png: "image/png", webp: "image/webp", webm: "video/webm", mp4: "video/mp4" }[ext] || "image/jpeg";
      const fichier = new File([await rb.arrayBuffer()], f.name, { type });
      envois.push(buildImageUpload(fichier).name(nom).dpi((reglages[nom] && reglages[nom].dpi) || dpiDefaut).build());
    }
    // Un seul lot par clic : une deuxième fenêtre de confirmation remplacerait la première
    if (envois.length) { await OBR.assets.uploadImages(envois, sorte); return { n: envois.length, dossier }; }
  }
  return { n: 0 };
}

// ---------- démarrage ----------
export function demarrer() {
  OBR.onReady(async () => {
    if ((await OBR.player.getRole()) !== "GM") return;
    const boucle = async () => {
      OBR.broadcast.onMessage(CANAL + "/forcer", () => { noterLieu(""); lire(true); });
      OBR.scene.onReadyChange((pret) => { if (pret) { dernierT = null; lire(true); } });
      setInterval(() => lire(false), 3000);
      await lire(false);
      await new Promise(() => {});
    };
    if (navigator.locks) navigator.locks.request("mj-table-sync", boucle); else boucle();
  });
}
