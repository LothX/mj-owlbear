import OBR from "@owlbear-rodeo/sdk";
import { demarrer, CANAL, jeton, catalogue, cataloguer, importerDepot, dire, texteErreur, surMessage, relire, restaurerCatalogue } from "./sync.js";

demarrer();
const $ = (id) => document.getElementById(id);

function majCatalogue() {
  const noms = Object.keys(catalogue()).sort();
  $("cat").textContent = noms.length ? noms.length + " carte(s) au catalogue" : "Catalogue vide";
  $("liste").value = noms.join("\n");
}

OBR.onReady(async () => {
  if ((await OBR.player.getRole()) !== "GM") {
    document.body.innerHTML = "<p>Extension du MJ : rien à faire pour les joueurs.</p>";
    return;
  }
  $("etat").textContent = jeton() ? "Clé enregistrée. En attente de situation.json…" : "Colle la clé GitHub (lecture seule) puis Enregistrer.";
  $("cle").placeholder = jeton() ? "clé enregistrée (masquée)" : "github_pat_…";
  majCatalogue();
  restaurerCatalogue().then(majCatalogue).catch(() => {});
  OBR.broadcast.onMessage(CANAL, (ev) => { $("etat").textContent = ev.data.texte; });
  surMessage((t) => { $("etat").textContent = t; });

  $("garder").onclick = () => {
    const v = $("cle").value.trim(); if (!v) return;
    localStorage.setItem("mj-table/jeton", v); $("cle").value = ""; $("cle").placeholder = "clé enregistrée (masquée)";
    $("etat").textContent = "Clé enregistrée dans ce navigateur. Lecture de situation.json…";
    relire();
  };
  $("redessiner").onclick = () => relire();
  $("cataloguer").onclick = async () => {
    try { const n = await cataloguer(); majCatalogue(); $("etat").textContent = n + " carte(s) ajoutée(s) au catalogue."; }
    catch (e) { $("etat").textContent = "Catalogue : " + texteErreur(e); }
  };
  $("importer").onclick = async () => {
    $("etat").textContent = "Import des cartes du dépôt…";
    try { const r = await importerDepot(); $("etat").textContent = r.n ? r.n + " image(s) du dossier " + r.dossier + " envoyée(s). Reclique « Importer » jusqu'à « Rien de nouveau », puis « Cataloguer la bibliothèque »." : "Rien de nouveau à importer. Clique « Cataloguer la bibliothèque » si ce n'est pas fait."; }
    catch (e) { $("etat").textContent = "Import : " + texteErreur(e); }
  };
  $("copier").onclick = async () => { try { await navigator.clipboard.writeText($("liste").value); $("etat").textContent = "Liste copiée."; } catch (e) { $("liste").select(); } };
});
