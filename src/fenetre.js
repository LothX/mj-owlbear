import OBR from "@owlbear-rodeo/sdk";
import { demarrer, CANAL } from "./sync.js";
demarrer();
const etat = document.getElementById("etat");
const bouton = document.getElementById("forcer");
OBR.onReady(async () => {
  const role = await OBR.player.getRole();
  if (role !== "GM") { etat.textContent = "Seul le MJ pilote cette extension."; bouton.disabled = true; return; }
  etat.textContent = "En attente de plan.json…";
  OBR.broadcast.onMessage(CANAL, (ev) => { etat.textContent = ev.data.texte; });
  bouton.onclick = () => OBR.broadcast.sendMessage(CANAL + "/forcer", {}, { destination: "LOCAL" });
  document.getElementById("plan").textContent = "Le plan est lu dans le dépôt GitHub LothX/mj-owlbear (plan.json), toutes les 3 secondes.";
});
