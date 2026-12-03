/* =========================================================
   151 MUSIC CHANNEL — Récepteur du direct (test en local)

   Reçoit le stream envoyé par vMix (RTMP) et le transforme en flux HLS
   que le lecteur du site sait lire : /direct/index.m3u8
   Utilise ffmpeg (doit être installé sur le PC).

   Lancer :  npm run direct
   Dans vMix : Stream → Settings → Destination « Custom RTMP Server »
     URL :  rtmp://<adresse de ce PC>:1935/live
     Clé :  la valeur DIRECT_CLE du fichier .env (créée automatiquement)
   ========================================================= */
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { spawn } = require("child_process");

const RACINE = path.join(__dirname, "..");
const FICHIER_ENV = path.join(RACINE, ".env");
require("dotenv").config({ path: FICHIER_ENV, quiet: true });

const PORT_RTMP = Number(process.env.DIRECT_PORT_RTMP) || 1935;
const FFMPEG = process.env.FFMPEG_CHEMIN || "ffmpeg";
const SORTIE = path.join(RACINE, "storage", "direct");

/* ---------- Clé de streaming : créée une fois, gardée dans .env ---------- */
let cle = process.env.DIRECT_CLE;
if (!cle) {
  cle = "151-" + crypto.randomBytes(8).toString("hex");
  fs.appendFileSync(FICHIER_ENV, `${fs.existsSync(FICHIER_ENV) ? "\n" : ""}# Clé de streaming du direct (vMix)\nDIRECT_CLE=${cle}\n`);
}

/* ---------- Adresses de ce PC sur le réseau local ---------- */
const adresses = Object.values(os.networkInterfaces()).flat()
  .filter((i) => i && i.family === "IPv4" && !i.internal)
  .map((i) => i.address);

function viderSortie() {
  fs.mkdirSync(SORTIE, { recursive: true });
  for (const f of fs.readdirSync(SORTIE)) fs.rmSync(path.join(SORTIE, f), { force: true });
}

function afficherInfos() {
  console.log("\n==============================================");
  console.log(" 151 Music Channel — récepteur du direct prêt");
  console.log("==============================================");
  console.log(" Dans vMix : Stream → Settings → Custom RTMP Server");
  console.log("   URL (vMix sur ce PC)       : rtmp://localhost:" + PORT_RTMP + "/live");
  adresses.forEach((a) => console.log("   URL (vMix sur un autre PC) : rtmp://" + a + ":" + PORT_RTMP + "/live"));
  console.log("   Clé de stream              : " + cle);
  console.log(" Le direct apparaîtra sur http://localhost:8151");
  console.log("==============================================\n");
}

/* ---------- ffmpeg écoute le RTMP et écrit le HLS ----------
   À chaque fin de stream (vMix arrêté), on relance l'écoute.
   Surveillance : si le stream a démarré mais que plus aucune image
   n'arrive depuis DELAI_BLOCAGE (connexion coupée net, coupure réseau,
   redémarrage du serveur…), ffmpeg peut rester bloqué sans jamais rendre
   la main. On l'arrête alors pour rouvrir l'écoute et laisser vMix
   se reconnecter. */
const DELAI_BLOCAGE = 20000;
const LISTE = path.join(SORTIE, "index.m3u8");
let ffmpeg = null;
let surveillance = null;
let arret = false;

function heure() { return new Date().toLocaleTimeString("fr-FR"); }

function ecouter() {
  if (arret) return;
  viderSortie();
  const args = [
    "-hide_banner", "-loglevel", "warning",
    "-listen", "1", "-timeout", "-1",
    "-i", `rtmp://0.0.0.0:${PORT_RTMP}/live/${cle}`,
    // vMix envoie déjà du H.264 + AAC : on recopie sans réencoder (peu de CPU)
    "-c", "copy",
    "-f", "hls",
    "-hls_time", "2",
    "-hls_list_size", "6",
    "-hls_flags", "delete_segments+independent_segments+omit_endlist",
    "-hls_segment_filename", path.join(SORTIE, "segment_%05d.ts"),
    LISTE,
  ];
  const p = spawn(FFMPEG, args, { stdio: ["ignore", "inherit", "inherit"] });
  ffmpeg = p;
  console.log(heure() + " — en attente du stream de vMix…");

  let recu = false;
  surveillance = setInterval(() => {
    let maj;
    try { maj = fs.statSync(LISTE).mtimeMs; } catch { return; } // pas encore de stream : on attend
    if (!recu) { recu = true; console.log(heure() + " — stream de vMix reçu, direct en ligne"); }
    if (Date.now() - maj > DELAI_BLOCAGE) {
      console.log(heure() + " — plus d'images depuis " + DELAI_BLOCAGE / 1000 + " s : connexion perdue, réouverture de l'écoute");
      p.kill("SIGKILL");
    }
  }, 5000);

  p.on("error", (e) => {
    console.error("Impossible de lancer ffmpeg :", e.message, "\n→ Installez ffmpeg ou indiquez FFMPEG_CHEMIN dans .env");
    process.exit(1);
  });
  p.on("exit", () => {
    clearInterval(surveillance);
    ffmpeg = null;
    if (arret) return;
    console.log(heure() + " — stream terminé, nouvelle écoute dans 2 s");
    setTimeout(ecouter, 2000);
  });
}

/* Arrêt propre (PM2 envoie SIGINT, systemd SIGTERM) : on n'oublie
   jamais un ffmpeg derrière soi, sinon il garderait le port 1935. */
function arreter() {
  arret = true;
  if (ffmpeg) ffmpeg.kill("SIGKILL");
  process.exit(0);
}
process.on("SIGINT", arreter);
process.on("SIGTERM", arreter);

/* ---------- Un seul récepteur à la fois ----------
   Deux récepteurs lancés en même temps se volent le stream et effacent
   les fichiers l'un de l'autre : on vérifie que le port est libre.
   Si le port est pris par un ffmpeg « orphelin » d'un ancien récepteur
   (arrêt brutal), on le ferme puis on réessaie, au lieu d'abandonner. */
const net = require("net");
let essais = 0;

function liberer() {
  try {
    require("child_process").execFileSync("pkill", ["-KILL", "-f", `rtmp://0.0.0.0:${PORT_RTMP}/live/`], { stdio: "ignore" });
    return true;
  } catch { return false; }
}

function demarrer() {
  const test = net.createServer();
  test.once("error", () => {
    essais++;
    if (liberer()) console.log(heure() + " — ancien ffmpeg encore actif sur le port " + PORT_RTMP + " : fermé");
    else if (essais === 1) {
      console.error(`\nLe port ${PORT_RTMP} est déjà utilisé : un autre récepteur du direct tourne peut-être.`);
      console.error("Nouvel essai toutes les 3 s jusqu'à ce que le port soit libre.\n");
    }
    setTimeout(demarrer, 3000);
  });
  test.once("listening", () => test.close(() => { afficherInfos(); ecouter(); }));
  test.listen({ port: PORT_RTMP, host: "0.0.0.0", exclusive: true });
}
demarrer();
