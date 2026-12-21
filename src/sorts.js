// Module « sorts » de l'extension MJ — Table de jeu (21 décembre 2026).
// Tourne à côté de fond.js, chez le compte MJ seulement. Relit situation.json et :
//  - « sorts » : joue une fois chaque sort animé d'Embers (extension eu.armindo.embers) en lui envoyant
//    ses instructions par message Owlbear. Les vidéos viennent du site d'Embers : rien n'est importé.
//  - « effets » : pose des zones animées de Spell Effects (com.runemaster888-hue.spell-effects) :
//    de simples formes dessinées portant la métadonnée du sort ; Spell Effects les anime chez chaque joueur.
// Aucun de ces deux usages n'ajoute de fichier à la bibliothèque (stockage) d'Owlbear.
import OBR, { buildShape, buildCurve } from "@owlbear-rodeo/sdk";

const DEPOT = "LothX/mj-owlbear-donnees", BRANCHE = "main", CLE_JETON = "mj-table/jeton";
const TAG = "fr.mj-table/objet", CANAL = "fr.mj-table/canal";
const EMBERS_CANAL = "eu.armindo.embers/effects";
const EMBERS_SORTS = "https://raw.githubusercontent.com/ArmindoFlores/embers/842d674946a4e031013ce12d0a5502b0e78bd407/src/assets/spells_record.json";
const SPELL_KEY = "com.runemaster888-hue.spell-effects/spell";
const CLE_JOUES = "mj-table/sorts-joues";
const EMBERS_SORT_KEY = "eu.armindo.embers/spell-id", EMBERS_EFFET_KEY = "eu.armindo.embers/effect-id";
const FRAICHEUR = 3 * 60 * 1000; // un sort écrit il y a plus de 3 minutes n'est plus joué (rechargement de la page)

let etag = null, occupe = false, signatureEffets = null, catalogueSorts = null;

const jeton = () => { try { return localStorage.getItem(CLE_JETON) || ""; } catch (e) { return ""; } };
function joues() { try { return JSON.parse(localStorage.getItem(CLE_JOUES) || "[]"); } catch (e) { return []; } }
function noterJoue(id) { const l = joues().filter((x) => x !== id); l.push(id); try { localStorage.setItem(CLE_JOUES, JSON.stringify(l.slice(-300))); } catch (e) { /* rien */ } }
async function dire(texte) { try { await OBR.broadcast.sendMessage(CANAL, { texte: "Sorts : " + texte, t: Date.now() }, { destination: "LOCAL" }); } catch (e) { /* rien */ } }
const erreur = (e) => (e && (e.message || (e.error && e.error.message) || (typeof e === "string" ? e : JSON.stringify(e)))) || "inconnue";

function decode64(b64) {
  const bin = atob(b64.replace(/\n/g, "")); const o = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8").decode(o);
}
function caseEnXY(c) {
  const m = /^([A-Za-z]+)(\d+)$/.exec(String(c || "").trim());
  if (!m) return null;
  let x = 0; for (const ch of m[1].toUpperCase()) x = x * 26 + (ch.charCodeAt(0) - 64);
  return { x: x - 1, y: parseInt(m[2], 10) - 1 };
}

// ---------- repères : un pion (id du héros ou du pion) ou une case ----------
async function trouver(ref, D) {
  if (ref == null) return null;
  if (typeof ref === "object" && ref.x != null) return { position: { x: ref.x * D, y: ref.y * D }, size: 1 };
  const nom = String(ref);
  const items = await OBR.scene.items.getItems((x) => x.metadata && (x.metadata[TAG] === "heros" || x.metadata[TAG] === "pion") && x.metadata[TAG + "/id"] === nom);
  if (items.length) {
    const it = items[0];
    const k = Math.max((it.scale && it.scale.x) || 1, (it.scale && it.scale.y) || 1);
    const taille = it.image && it.grid ? Math.max(it.image.width, it.image.height) / it.grid.dpi * k : (it.width ? it.width / D * 1.25 : k);
    return { id: it.id, position: it.position, size: taille };
  }
  const c = caseEnXY(nom);
  if (c) return { position: { x: (c.x + 0.5) * D, y: (c.y + 0.5) * D }, size: 1 };
  return null;
}

// ---------- Embers : lecture des plans de sort (« blueprints ») ----------
const estVar = (v) => typeof v === "string" && v.startsWith("$");
const estFn = (v) => v != null && typeof v === "object" && !Array.isArray(v) && v.name != null && Array.isArray(v.arguments);
function lireVar(expr, vars) {
  let cur = vars;
  for (const part of expr.slice(1).split(".")) {
    const m = /^([a-zA-Z_]+)(?:\[(-?\d+)\])?$/.exec(part);
    if (!m || cur == null || !Object.prototype.hasOwnProperty.call(cur, m[1])) throw new Error("variable inconnue " + expr);
    cur = cur[m[1]];
    if (m[2] != null) { const i = parseInt(m[2], 10); if (!Array.isArray(cur)) throw new Error("pas une liste : " + expr); cur = cur[i >= 0 ? i : cur.length + i]; if (cur === undefined) throw new Error("hors limites : " + expr); }
  }
  return cur;
}
const vec = (v) => v != null && typeof v === "object" && typeof v.x === "number";
function op2(a, b, f) { return vec(a) ? { x: f(a.x, vec(b) ? b.x : b), y: f(a.y, vec(b) ? b.y : b) } : (vec(b) ? { x: f(a, b.x), y: f(a, b.y) } : f(a, b)); }
const FONCTIONS = {
  concat: (r, ...a) => a.map(r).join(""),
  product: (r, ...a) => a.map(r).reduce((x, y) => op2(x, y, (p, q) => p * q)),
  multiply: (r, a, b) => op2(r(a), r(b), (p, q) => p * q),
  sum: (r, ...a) => a.map(r).reduce((x, y) => op2(x, y, (p, q) => p + q)),
  add: (r, a, b) => op2(r(a), r(b), (p, q) => p + q),
  subtract: (r, a, b) => op2(r(a), r(b), (p, q) => p - q),
  divide: (r, a, b) => op2(r(a), r(b), (p, q) => p / q),
  if: (r, c, s, f) => (r(c) ? r(s) : (f !== undefined ? r(f) : undefined)),
  and: (r, ...a) => a.every((x) => r(x)),
  or: (r, ...a) => a.some((x) => r(x)),
  not: (r, a) => !r(a),
  equals: (r, a, b) => JSON.stringify(r(a)) === JSON.stringify(r(b)),
  not_equals: (r, a, b) => JSON.stringify(r(a)) !== JSON.stringify(r(b)),
  greater_than: (r, a, b) => r(a) > r(b),
  lesser_than: (r, a, b) => r(a) < r(b),
  rotation: (r, a, b) => { const s = r(a), d = r(b); return Math.atan2(d.y - s.y, d.x - s.x) * 180 / Math.PI; },
  random_choice: (r, ...a) => r(a[Math.floor(Math.random() * a.length)]),
  random_int: (r, a, b) => Math.floor(Math.random() * (r(b) - r(a))) + r(a),
  index_of: (r, a, b) => { const o = JSON.stringify(r(a)), i = (r(b) || []).findIndex((x) => JSON.stringify(x) === o); return i >= 0 ? i : undefined; },
  token_size: (r, a) => { const t = r(a); return (t && t.size) || 1; },
  target_in_range: (r, a, b) => {
    const g = r("$globalTargets") || [], o = JSON.stringify(r("$targets[0]")), i = g.findIndex((x) => JSON.stringify(x) === o);
    const min = r(a); let max = b != null ? r(b) : null; if (!max) max = min + 1; if (max < 0) max = g.length + max + 1;
    return i >= 0 && i >= min && i < max;
  },
  target_not_in_range: (r, a, b) => !FONCTIONS.target_in_range(r, a, b),
};
function resoudre(v, vars) {
  if (estVar(v)) return lireVar(v, vars);
  if (estFn(v)) {
    const f = FONCTIONS[v.name]; if (!f) throw new Error("fonction inconnue " + v.name);
    return f((x) => resoudre(x, vars), ...v.arguments);
  }
  if (Array.isArray(v)) return v.map((x) => resoudre(x, vars));
  if (v != null && typeof v === "object") { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = resoudre(x, vars); return o; }
  return v;
}
function instructions(plans, vars) {
  const out = [];
  for (const b of plans || []) {
    if (resoudre(b.disabled, vars) === true) continue;
    const i = { id: resoudre(b.id, vars), type: b.type };
    for (const k of ["delay", "duration", "loops", "for", "forceVariant", "metadata", "layer", "zIndex"]) { const x = resoudre(b[k], vars); if (x !== undefined) i[k] = x; }
    if (b.effectProperties) {
      const p = resoudre(b.effectProperties, vars);
      const ep = p.destination !== undefined ? { copies: p.copies, source: p.source, destination: p.destination, sourceId: p.sourceId, destinationId: p.destinationId }
        : { source: p.source, size: p.size, rotation: p.rotation };
      const att = resoudre(b.attachedTo, vars), dh = resoudre(b.disableHit, vars);
      i.effectProperties = { ...ep, attachedTo: att, disableHit: dh };
    }
    if (b.arguments !== undefined) i.arguments = resoudre(b.arguments, vars);
    i.instructions = b.blueprints ? instructions(b.blueprints, vars) : [];
    out.push(i);
  }
  return out;
}
function retarder(liste, pas) {
  liste.forEach((ins, n) => { ins.delay = (ins.delay || 0) + pas * n; if (ins.instructions) retarder(ins.instructions, pas); });
}
async function sortsEmbers() {
  if (catalogueSorts) return catalogueSorts;
  const r = await fetch(EMBERS_SORTS, { cache: "force-cache" });
  if (!r.ok) throw new Error("liste des sorts d'Embers : HTTP " + r.status);
  catalogueSorts = await r.json();
  return catalogueSorts;
}

// s = {id, sort: "fire_bolt", de: "guthlaf", vers: ["rat1", "H7", {cible: "rat2", nombre: 3}], options: {radius: 4}}
async function preparer(s, D) {
  const cat = await sortsEmbers(), sp = cat[s.sort];
  if (!sp) throw new Error("sort inconnu d'Embers : " + s.sort);
  const params = {};
  for (const p of sp.parameters || []) params[p.id] = p.defaultValue;
  Object.assign(params, s.options || {});
  const cibles = [];
  for (const v of [].concat(s.vers || [])) {
    const ref = v && typeof v === "object" && !Array.isArray(v) && v.cible != null ? v.cible : v;
    const t = await trouver(ref, D); if (!t) throw new Error("cible introuvable : " + JSON.stringify(ref));
    cibles.push({ ...t, count: (v && v.nombre) || 1 });
  }
  const rep = sp.replicate || "no";
  let lanceurDabord = sp.firstTargetIsCaster;
  if (estVar(lanceurDabord) || estFn(lanceurDabord)) lanceurDabord = !!resoudre(lanceurDabord, { targets: cibles, ...params });
  if (lanceurDabord == null) lanceurDabord = rep === "first_to_all";
  if (s.de != null && (lanceurDabord || !cibles.length)) {
    const t = await trouver(s.de, D); if (!t) throw new Error("lanceur introuvable : " + s.de);
    cibles.unshift({ ...t, count: 1 });
  }
  if (sp.minTargets && cibles.length < sp.minTargets) throw new Error(s.sort + " : il faut au moins " + sp.minTargets + " cible(s) (lanceur compris)");
  const jeux = [];
  if (rep === "all") cibles.forEach((c) => jeux.push({ targets: [c] }));
  else if (rep === "first_to_all") { if (cibles.length === 1) jeux.push({ targets: [cibles[0]] }); cibles.slice(1).forEach((c) => jeux.push({ targets: [cibles[0], c] })); }
  else jeux.push({ targets: cibles });
  const pas = sp.copy == null ? 150 : sp.copy;
  if (pas < 0) jeux.forEach((j) => j.targets.forEach((t) => { t.count = 1; }));
  if (pas > 0) { const plus = []; jeux.forEach((j) => { const n = Math.max(...j.targets.map((t) => t.count || 1)); j.targets.forEach((t) => { t.count = 1; }); for (let k = 1; k < n; k++) plus.push(j); }); jeux.push(...plus); }
  const liste = [];
  for (const j of jeux) liste.push(...instructions(sp.blueprints, { ...params, ...j, globalTargets: cibles }));
  if (pas > 0) retarder(liste, pas);
  return liste;
}
async function envoyer(nom, liste) {
  const moi = await OBR.player.getId();
  await OBR.broadcast.sendMessage(EMBERS_CANAL, { instructions: liste, interactions: { ids: [], count: 0 }, spellData: { name: nom, caster: moi } }, { destination: "ALL" });
}
// Animations qui durent et suivent un pion (Marque du chasseur, Bouclier de la foi…) : durée -1 et attachées.
function durables(liste, out = []) {
  for (const i of liste || []) {
    if (i.duration === -1 && i.effectProperties && i.effectProperties.attachedTo) out.push({ ...i, delay: 0, instructions: [] });
    durables(i.instructions, out);
  }
  return out;
}
async function lancer(s, D, lieu) {
  const liste = await preparer(s, D);
  await envoyer(s.sort, liste);
  if (durables(liste).length) noterEnCours(s, lieu);
  return liste.length;
}

// ---------- Sorts en cours (Robin, 21 décembre 2026) ----------
// Quand fond.js recrée les pions sur la même carte (nouvelle liste « pions »), les animations attachées
// aux anciens pions disparaissent avec eux. On garde la liste des sorts qui durent et on remet seulement
// leurs animations durables (sans rejouer l'effet de lancement) sur les nouveaux pions.
const CLE_EN_COURS = "mj-table/sorts-en-cours";
function enCours() { try { return JSON.parse(localStorage.getItem(CLE_EN_COURS) || "{}"); } catch (e) { return {}; } }
function sauverEnCours(o) { try { localStorage.setItem(CLE_EN_COURS, JSON.stringify(o)); } catch (e) { /* rien */ } }
function noterEnCours(s, lieu) {
  const o = enCours(); if (o.lieu !== lieu) { o.lieu = lieu; o.liste = []; }
  o.liste = (o.liste || []).filter((x) => x.s.id !== s.id); o.liste.push({ s, t0: Date.now() }); sauverEnCours(o);
}
function oublierEnCours(nom) {
  const o = enCours(); o.liste = nom === "*" ? [] : (o.liste || []).filter((x) => x.s.sort !== nom); sauverEnCours(o);
}
let derniereGarde = 0;
async function garderEnCours(D, lieu) {
  if (Date.now() - derniereGarde < 5000) return; derniereGarde = Date.now();
  const o = enCours(); if (!o.liste || !o.liste.length) return;
  if (o.lieu !== lieu) { sauverEnCours({ lieu, liste: [] }); return; }
  const presents = await OBR.scene.items.getItems((x) => x.metadata && x.metadata[EMBERS_EFFET_KEY] !== undefined);
  const garde = [];
  for (const e of o.liste) {
    if (Date.now() - e.t0 < 10000) { garde.push(e); continue; } // laisser Embers poser l'animation d'abord
    let d;
    try { d = durables(await preparer(e.s, D)); } catch (x) { await dire(e.s.sort + " n'est plus suivi (" + erreur(x) + ")."); continue; }
    garde.push(e);
    const manque = d.filter((i) => !presents.some((p) => p.metadata[EMBERS_EFFET_KEY] === i.id && p.attachedTo === i.effectProperties.attachedTo));
    if (manque.length) { await envoyer(e.s.sort, manque); await dire(e.s.sort + " toujours actif : remis sur la carte."); }
  }
  o.liste = garde; sauverEnCours(o);
}

// Fin d'un sort qui dure (Marque du chasseur, Enchevêtrement…) : retire ses animations permanentes de la scène.
// nom = "hunters_mark", ou "*" pour toutes.
async function finir(nom) {
  const items = await OBR.scene.items.getItems((x) => x.metadata && x.metadata[EMBERS_EFFET_KEY] !== undefined
    && (nom === "*" || (x.metadata[EMBERS_SORT_KEY] && x.metadata[EMBERS_SORT_KEY].name === nom)));
  oublierEnCours(nom);
  if (items.length) await OBR.scene.items.deleteItems(items.map((x) => x.id));
  return items.length;
}

// ---------- Spell Effects : zones animées ----------
const FORMES = { cercle: "circle", carre: "square", cone: "cone", ligne: "line", aura: "aura", circle: "circle", square: "square", line: "line" };
const COULEURS = { fire: "#ff5a00", frost: "#b3d9f7", arcane: "#a640ff", poison: "#59cc26", lightning: "#6699ff", radiant: "#ffd966", necrotic: "#5a2a5a" };
// e = {id, forme: "cercle"|"carre"|"cone"|"ligne"|"aura", effet: "fire"…, art, couleur, vitesse, opacite,
//      centre/de: pion ou case, vers: pion ou case (cône, ligne), rayon (cases), longueur, largeur, cache}
async function zone(e, D) {
  const shape = FORMES[e.forme] || "circle";
  const data = { shape, preset: e.effet || "fire", customColor: e.couleur || null, speed: e.vitesse || 1, opacity: e.opacite == null ? 0.85 : e.opacite, art: e.art || null };
  const coul = e.couleur || COULEURS[data.preset] || "#ffffff";
  const meta = { [SPELL_KEY]: data, [TAG]: "effet-sort", [TAG + "/id"]: e.id || "" };
  const style = (b) => b.fillColor(coul).strokeColor(coul).fillOpacity(0.04).strokeOpacity(0.7).strokeWidth(3).strokeDash([])
    .layer("DRAWING").locked(true).visible(!e.cache).name((e.nom || e.effet || "Sort") + " (" + (e.forme || "cercle") + ")").metadata(meta);
  const origine = await trouver(e.centre != null ? e.centre : e.de, D);
  if (!origine) throw new Error("zone " + e.id + " : centre introuvable");
  if (shape === "circle" || shape === "square" || shape === "aura") {
    let r = (e.rayon || 2) * D, b = buildShape();
    if (shape === "aura") { r += (origine.size || 1) * D / 2; if (origine.id) b = b.attachedTo(origine.id); }
    if (shape === "square") {
      const cote = (e.cote || e.rayon * 2 || 2) * D;
      return style(b.shapeType("RECTANGLE").position({ x: origine.position.x - cote / 2, y: origine.position.y - cote / 2 }).width(cote).height(cote)).build();
    }
    return style(b.shapeType("CIRCLE").position(origine.position).width(2 * r).height(2 * r)).build();
  }
  const cible = await trouver(e.vers, D);
  const angle = cible ? Math.atan2(cible.position.y - origine.position.y, cible.position.x - origine.position.x) * 180 / Math.PI : (e.angle || 0);
  const L = (e.longueur || e.rayon || (cible ? Math.hypot(cible.position.x - origine.position.x, cible.position.y - origine.position.y) / D : 3)) * D;
  const demi = shape === "cone" ? L / 2 : (e.largeur || 1) * D / 2;
  const points = shape === "cone" ? [{ x: 0, y: 0 }, { x: L, y: -demi }, { x: L, y: demi }] : [{ x: 0, y: -demi }, { x: L, y: -demi }, { x: L, y: demi }, { x: 0, y: demi }];
  return style(buildCurve().points(points).position(origine.position).rotation(angle).closed(true).tension(0)).build();
}
async function poserEffets(liste, D) {
  const anciens = await OBR.scene.items.getItems((x) => x.metadata && x.metadata[TAG] === "effet-sort");
  if (anciens.length) await OBR.scene.items.deleteItems(anciens.map((x) => x.id));
  const items = [], soucis = [];
  for (const e of liste) { try { items.push(await zone(e, D)); } catch (x) { soucis.push(erreur(x)); } }
  if (items.length) await OBR.scene.items.addItems(items);
  return { n: items.length, soucis };
}

// ---------- boucle ----------
async function lire() {
  const r = await fetch("https://api.github.com/repos/" + DEPOT + "/contents/situation.json?ref=" + BRANCHE, {
    headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + jeton(), ...(etag ? { "If-None-Match": etag } : {}) }, cache: "no-store" });
  if (r.status === 304) return null;
  if (!r.ok) throw new Error("situation.json : HTTP " + r.status);
  etag = r.headers.get("ETag");
  const j = await r.json();
  return JSON.parse(decode64(j.content));
}
let effetsCourants = [], nbPoses = 0, lieuCourant = null;
async function tour() {
  if (occupe || !jeton()) return;
  occupe = true;
  try {
    const sit = await lire();
    const D = await OBR.scene.grid.getDpi();
    if (!sit) {
      // Une zone attachée à un pion disparaît avec lui quand fond.js recrée les pions : on la repose.
      if (effetsCourants.length) {
        const n = (await OBR.scene.items.getItems((x) => x.metadata && x.metadata[TAG] === "effet-sort")).length;
        if (n < nbPoses) { const r = await poserEffets(effetsCourants, D); nbPoses = r.n; }
      }
      if (lieuCourant != null) await garderEnCours(D, lieuCourant);
      return;
    }
    lieuCourant = sit.lieu || sit.titre || "";
    const effets = Array.isArray(sit.effets) ? sit.effets : [];
    const sig = JSON.stringify([sit.lieu, effets]);
    if (signatureEffets && JSON.parse(signatureEffets)[0] !== sit.lieu) await finir("*"); // nouveau lieu : plus d'anciens sorts
    if (sig !== signatureEffets) {
      await new Promise((ok) => setTimeout(ok, 1500)); // laisser fond.js poser carte et pions d'abord
      const r = await poserEffets(effets, D); signatureEffets = sig; effetsCourants = effets; nbPoses = r.n;
      if (effets.length || r.soucis.length) await dire(r.n + " zone(s) animée(s)" + (r.soucis.length ? " ; problèmes : " + r.soucis.join(" ; ") : "") + ".");
    }
    const deja = new Set(joues()), frais = !sit.t || Date.now() - sit.t < FRAICHEUR;
    for (const s of Array.isArray(sit.sorts) ? sit.sorts : []) {
      if (!s || !s.id || deja.has(s.id)) continue;
      noterJoue(s.id);
      if (!frais) continue;
      if (s.apres) await new Promise((ok) => setTimeout(ok, s.apres)); // délai en ms, pour enchaîner plusieurs sorts
      try {
        if (s.fin) { const n = await finir(s.fin); await dire("fin de " + s.fin + " (" + n + " animation(s) retirée(s))."); continue; }
        const n = await lancer(s, D, lieuCourant); await dire(s.sort + " lancé (" + n + " animation(s)).");
      }
      catch (x) { await dire("échec de " + (s.sort || s.id) + " : " + erreur(x)); }
    }
    derniereGarde = Date.now(); // la vérification des sorts en cours attend que fond.js ait reposé les pions
  } catch (x) { await dire(erreur(x)); }
  finally { occupe = false; }
}

OBR.onReady(async () => {
  if ((await OBR.player.getRole()) !== "GM") return;
  const attendre = async () => { if (await OBR.scene.isReady()) tour(); };
  OBR.scene.onReadyChange((pret) => { if (pret) { signatureEffets = null; etag = null; tour(); } });
  attendre();
  setInterval(tour, 3000);
});
