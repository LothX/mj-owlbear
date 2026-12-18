// Extension « MJ — Table de jeu » pour Owlbear Rodeo (18 décembre 2026).
// Tourne en arrière-plan chez le MJ (rôle GM) : relit plan.json toutes les 2 s,
// et quand son champ "t" change, efface les objets qu'elle avait posés et redessine le plan.
import OBR, { buildShape, buildCurve, buildWall, buildText, buildLabel } from "@owlbear-rodeo/sdk";

const TAG = "fr.mj-table/objet";
const CANAL = "fr.mj-table/canal";
let dernierT = null;
let occupe = false;

const SOLS = { pave: "#70705f", pierre: "#64665c", parquet: "#76543a", roche: "#5c5a54", terre: "#6e583c", herbe: "#54683a", neige: "#dee2e4" };
const ZONES = { eau: "#28888c", boue: "#604c34", foret: "#2e4624", route: "#968464", herbe: "#54683a", pierre: "#6e6860", neige: "#dee2e4",
  sable: "#c4b082", eboulis: "#787268", roche: "#1a1a1c", vide: "#1a1a1c", lave: "#e2601c", lueur: "#96cd46", tapis: "#962826" };
const OBJETS = { lit: "#a63a2a", table: "#6e4c2e", comptoir: "#644428", coffre: "#604228", tonneau: "#785432", caisse: "#826440", cheminee: "#46423e",
  forge: "#46423e", escalier: "#807a70", autel: "#969086", statue: "#969086", colonne: "#827e76", chaise: "#785432", banc: "#6e4c2e", etagere: "#5a3e26",
  tapis: "#962826", feu: "#e6822a", arbre: "#2c4624", rocher: "#787268", puits: "#64605a", chariot: "#6e4c2e", sarcophage: "#8c867c", tente: "#968259",
  sac: "#968059", couchage: "#786446", lanterne: "#f0be5a", torche: "#f0a03c", lumiere: "#f0be5a", barque: "#6e4c2e", tombe: "#827e76", cage: "#504c46",
  bois: "#7a5a36", cheval: "#7a5a3a", buisson: "#3c5a2c", trappe: "#5a3e26", echelle: "#7a5a36", levier: "#504c46", ratelier: "#5a3e26", enclume: "#3c3c40" };
const RONDS = new Set(["tonneau", "puits", "arbre", "rocher", "feu", "colonne", "lanterne", "torche", "lumiere", "buisson"]);
const CAMPS = { heros: "#c9a227", allie: "#3f7f4f", ennemi: "#a8322a", inconnu: "#6a6a6a", neutre: "#5a6a8a" };

function caseEnXY(c) {
  // "C4" -> {x: 2, y: 3}
  const m = /^([A-Za-z]+)(\d+)$/.exec(String(c || "").trim());
  if (!m) return null;
  let x = 0;
  for (const ch of m[1].toUpperCase()) x = x * 26 + (ch.charCodeAt(0) - 64);
  return { x: x - 1, y: parseInt(m[2], 10) - 1 };
}

function construire(plan, D) {
  const meta = { [TAG]: true };
  const P = (x, y) => ({ x: x * D, y: y * D });
  const out = [];
  const cols = plan.cols || 20, rows = plan.rows || 14;
  // Sol
  out.push(buildShape().shapeType("RECTANGLE").width(cols * D).height(rows * D).position(P(0, 0))
    .fillColor(SOLS[plan.sol] || "#6a6050").strokeWidth(0).layer("MAP").locked(true).disableHit(true)
    .name(plan.titre || "Plan").metadata(meta).zIndex(0).build());
  // Zones (eau, boue, tapis...)
  (plan.zones || []).forEach((z, i) => out.push(buildShape().shapeType("RECTANGLE").width((z.w || 1) * D).height((z.h || 1) * D)
    .position(P(z.x, z.y)).fillColor(ZONES[z.type] || "#8c7850").fillOpacity(z.type === "lueur" ? 0.7 : 1).strokeWidth(0)
    .layer("MAP").locked(true).disableHit(true).name("Zone " + (z.type || "")).metadata(meta).zIndex(1 + i).build()));
  // Murs : trait épais visible + mur bloquant pour le brouillard dynamique
  (plan.murs || []).forEach((m) => {
    const pts = m.map(([x, y]) => P(x, y));
    out.push(buildCurve().points(pts).tension(0).closed(false).strokeColor("#141210").strokeWidth(Math.max(6, D * 0.28))
      .fillOpacity(0).layer("DRAWING").locked(true).disableHit(true).name("Mur").metadata(meta).build());
    out.push(buildWall().points(pts).blocking(true).doubleSided(true).layer("FOG").locked(true).name("Mur (vision)").metadata(meta).build());
  });
  // Portes
  (plan.portes || []).forEach((p) => {
    const v = p.sens !== "h";
    out.push(buildShape().shapeType("RECTANGLE").width(v ? D * 0.24 : D).height(v ? D : D * 0.24)
      .position(v ? P(p.x - 0.12, p.y) : P(p.x, p.y - 0.12)).fillColor("#9a6c28").strokeColor("#141210").strokeWidth(3)
      .layer("PROP").locked(true).name(p.nom || "Porte").metadata(meta).build());
  });
  // Objets
  (plan.decor || []).forEach((o) => {
    const w = (o.w || 1) * D, h = (o.h || 1) * D, pad = D * 0.1, rond = RONDS.has(o.type);
    out.push(buildShape().shapeType(rond ? "CIRCLE" : "RECTANGLE").width(w - 2 * pad).height(h - 2 * pad)
      .position(rond ? P(o.x + (o.w || 1) / 2, o.y + (o.h || 1) / 2) : { x: o.x * D + pad, y: o.y * D + pad })
      .fillColor(OBJETS[o.type] || "#785a3c").strokeColor("#141210").strokeWidth(3)
      .layer("PROP").locked(true).name(o.nom || o.type || "objet").metadata(meta).build());
    if (o.nom) out.push(buildText().plainText(o.nom).position({ x: o.x * D, y: (o.y + (o.h || 1)) * D - D * 0.05 }).width(w).height(D * 0.4)
      .fontSize(Math.max(12, D * 0.16)).fillColor("#f2e6c8").strokeColor("#000000").strokeWidth(2).textAlign("CENTER")
      .layer("TEXT").locked(true).disableHit(true).name("Légende " + o.nom).metadata(meta).build());
  });
  // Pions
  (plan.pions || []).forEach((p) => {
    const c = p.case ? caseEnXY(p.case) : { x: p.x, y: p.y };
    if (!c) return;
    const centre = P(c.x + 0.5, c.y + 0.5);
    out.push(buildShape().shapeType("CIRCLE").width(D * 0.8).height(D * 0.8).position(centre)
      .fillColor(p.couleur || CAMPS[p.camp] || CAMPS.inconnu).strokeColor("#f2e6c8").strokeWidth(4)
      .layer("CHARACTER").name(p.nom || p.id || "pion").metadata({ ...meta, [TAG + "/pion"]: p.id || p.nom }).build());
    out.push(buildLabel().plainText(p.nom || p.id || "?").position({ x: centre.x, y: centre.y + D * 0.45 })
      .fontSize(Math.max(12, D * 0.15)).backgroundColor("#000000").backgroundOpacity(0.6).fillColor("#f2e6c8")
      .pointerHeight(0).layer("TEXT").locked(true).disableHit(true).name("Nom " + (p.nom || p.id)).metadata(meta).build());
  });
  // Titre
  if (plan.titre) out.push(buildText().plainText(plan.titre).position({ x: 0, y: -D * 0.9 }).width(cols * D).height(D * 0.8)
    .fontSize(Math.max(18, D * 0.35)).fillColor("#e8d9a8").strokeColor("#000000").strokeWidth(3)
    .layer("TEXT").locked(true).disableHit(true).name("Titre du plan").metadata(meta).build());
  return out;
}

async function dire(texte) {
  try { await OBR.broadcast.sendMessage(CANAL, { texte, t: Date.now() }, { destination: "LOCAL" }); } catch (e) { /* rien */ }
}

async function appliquer(plan) {
  occupe = true;
  try {
    const D = await OBR.scene.grid.getDpi();
    const anciens = await OBR.scene.items.getItems((it) => it.metadata && it.metadata[TAG]);
    if (anciens.length) await OBR.scene.items.deleteItems(anciens.map((it) => it.id));
    const objets = construire(plan, D);
    await OBR.scene.items.addItems(objets);
    try { await OBR.scene.grid.setScale("1.5m"); } catch (e) { /* échelle laissée telle quelle */ }
    await dire("Plan posé : « " + (plan.titre || "sans titre") + " » (" + objets.length + " objets).");
  } catch (e) {
    await dire("Erreur en posant le plan : " + (e && e.message ? e.message : e));
  } finally { occupe = false; }
}

// Le plan est lu dans le dépôt GitHub (API, toujours à jour) ; requêtes conditionnelles (ETag) pour ne pas user la limite.
const DEPOT = "LothX/mj-owlbear", BRANCHE = "main", FICHIER = "plan.json";
let etag = null, pause = 0;
function decode64(b64) {
  const bin = atob(b64.replace(/\n/g, "")); const octets = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) octets[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8").decode(octets);
}
async function chercherPlan(forcer) {
  if (Date.now() < pause) return null;
  const tetes = { Accept: "application/vnd.github+json" };
  if (etag && !forcer) tetes["If-None-Match"] = etag;
  const r = await fetch("https://api.github.com/repos/" + DEPOT + "/contents/" + FICHIER + "?ref=" + BRANCHE, { headers: tetes, cache: "no-store" });
  if (r.status === 304) return null;
  if (r.status === 403 || r.status === 429) { pause = Date.now() + 60000; await dire("GitHub demande une pause d'une minute (limite de lecture)."); return null; }
  if (!r.ok) return null;
  etag = r.headers.get("ETag");
  const j = await r.json();
  return JSON.parse(decode64(j.content));
}

async function lire(forcer) {
  if (occupe) return;
  if (!(await OBR.scene.isReady())) return;
  let plan;
  try { plan = await chercherPlan(forcer); } catch (e) { return; }
  if (!plan || !plan.cols) return;
  const t = plan.t || JSON.stringify(plan).length;
  if (!forcer && t === dernierT) return;
  dernierT = t;
  await appliquer(plan);
}

export function demarrer() {
  OBR.onReady(async () => {
    const role = await OBR.player.getRole();
    if (role !== "GM") return; // seul le MJ lit le fichier de son Mac
    const boucle = async () => {
      OBR.broadcast.onMessage(CANAL + "/forcer", () => lire(true));
      OBR.scene.onReadyChange((pret) => { if (pret) { dernierT = null; lire(true); } });
      setInterval(() => lire(false), 3000);
      await lire(false);
      await new Promise(() => {}); // garde le verrou tant que la page vit
    };
    // Une seule copie de la boucle (page d'arrière-plan ou fenêtre de l'extension)
    if (navigator.locks) navigator.locks.request("mj-table-sync", boucle);
    else boucle();
  });
}
export { CANAL };
