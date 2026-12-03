/* =========================================================
   PM2 — fait tourner le site et le récepteur du direct en continu
   sur le serveur, et les relance après un plantage ou un redémarrage.

   Sur le serveur :
     pm2 start ecosystem.config.js
     pm2 save
   Le démarrage automatique au redémarrage du VPS est mis en place
   par deploiement/assurer-redemarrage.sh (lancé à chaque mise en ligne).
   ========================================================= */
module.exports = {
  apps: [
    {
      name: "151-site",
      script: "server.js",
      cwd: __dirname,
      env: { NODE_ENV: "production" },
      max_memory_restart: "400M",
      // Ne jamais abandonner : relance avec une attente qui grandit (max 15 s)
      max_restarts: 1000000,
      exp_backoff_restart_delay: 500,
    },
    {
      name: "151-direct",
      script: "scripts/direct-local.js",
      cwd: __dirname,
      env: { NODE_ENV: "production" },
      restart_delay: 3000,
      // Ne jamais abandonner, même si le récepteur s'arrête plusieurs fois de suite
      max_restarts: 1000000,
      min_uptime: 5000,
      // Laisse le temps au récepteur de fermer ffmpeg (libère le port 1935)
      kill_timeout: 5000,
    },
  ],
};
