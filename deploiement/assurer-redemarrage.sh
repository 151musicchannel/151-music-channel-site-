#!/usr/bin/env bash
# =========================================================
# 151 MUSIC CHANNEL — Redémarrage automatique du site et du direct
# Vérifie (et répare si besoin) que, lorsque le VPS redémarre :
#   · Caddy (HTTPS + fichiers du direct) se relance,
#   · PM2 se relance et rallume 151-site et 151-direct.
# Lancé automatiquement par GitHub après chaque mise à jour.
# Peut aussi être lancé à la main sur le serveur :
#   bash /var/www/151-music-channel/deploiement/assurer-redemarrage.sh
# Sans danger : on peut le lancer autant de fois qu'on veut.
# =========================================================
set -uo pipefail
cd /var/www/151-music-channel

UTIL="$(whoami)"
PM2="$(command -v pm2)"
NODE_DIR="$(dirname "$(command -v node)")"
PROBLEME=0

echo "==> Caddy au démarrage du serveur"
if systemctl is-enabled --quiet caddy 2>/dev/null; then
  echo "  · déjà activé"
elif sudo -n systemctl enable caddy >/dev/null 2>&1; then
  echo "  · activé"
else
  echo "  ⚠ impossible d'activer Caddy (lancez : sudo systemctl enable caddy)"; PROBLEME=1
fi

echo "==> PM2 au démarrage du serveur (service pm2-$UTIL)"
if systemctl is-enabled --quiet "pm2-$UTIL" 2>/dev/null; then
  echo "  · déjà activé"
elif sudo -n env PATH="$PATH:$NODE_DIR" "$PM2" startup systemd -u "$UTIL" --hp "$HOME" >/dev/null 2>&1 \
     && systemctl is-enabled --quiet "pm2-$UTIL"; then
  echo "  · activé"
else
  echo "  ⚠ impossible d'activer PM2 au démarrage. Lancez à la main :"
  echo "    sudo env PATH=\$PATH:$NODE_DIR $PM2 startup systemd -u $UTIL --hp $HOME"
  PROBLEME=1
fi

echo "==> Le site et le direct tournent avec les bons réglages"
# Le site : relancé sans coupure visible
"$PM2" startOrReload ecosystem.config.js --only 151-site --update-env >/dev/null

# Le direct : on ne le relance QUE s'il est arrêté ou si ses réglages ont changé
# (sinon on couperait le direct de vMix pour rien)
EMPREINTE="$(sha256sum ecosystem.config.js scripts/direct-local.js | sha256sum | cut -c1-16)"
FICHIER=storage/.direct-empreinte
ETAT="$("$PM2" jlist 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const a=JSON.parse(d).find(x=>x.name==="151-direct");console.log(a?a.pm2_env.status:"absent")}catch{console.log("absent")}})')"
if [ "$ETAT" != "online" ] || [ "$(cat "$FICHIER" 2>/dev/null)" != "$EMPREINTE" ]; then
  echo "  · récepteur du direct ($ETAT) : redémarrage avec les nouveaux réglages (le direct coupe quelques secondes)"
  "$PM2" delete 151-direct >/dev/null 2>&1 || true
  "$PM2" start ecosystem.config.js --only 151-direct >/dev/null
  echo "$EMPREINTE" > "$FICHIER"
else
  echo "  · récepteur du direct déjà à jour et en ligne"
fi

# Ce que PM2 rallumera au prochain démarrage du serveur
"$PM2" save --force >/dev/null
"$PM2" status

if [ "$PROBLEME" -ne 0 ]; then
  echo "⚠ Redémarrage automatique pas entièrement en place : voir les messages ci-dessus."
  exit 1
fi
echo "Redémarrage automatique en place : après un redémarrage du VPS, le site et le direct repartent seuls."
