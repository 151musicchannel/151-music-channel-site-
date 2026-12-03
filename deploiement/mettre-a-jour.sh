#!/usr/bin/env bash
# =========================================================
# 151 MUSIC CHANNEL — Mise à jour du site sur le serveur
# Lancé automatiquement par GitHub à chaque envoi (push) sur la branche main.
# Peut aussi être lancé à la main sur le serveur :
#   bash /var/www/151-music-channel/deploiement/mettre-a-jour.sh
#   bash /var/www/151-music-channel/deploiement/assurer-redemarrage.sh
# =========================================================
set -euo pipefail
cd /var/www/151-music-channel

AVANT=$(git rev-parse HEAD)
git fetch --quiet origin main
git reset --hard --quiet origin/main   # le .env et storage/ ne sont pas suivis par git : ils restent intacts
APRES=$(git rev-parse HEAD)

if [ "$AVANT" = "$APRES" ]; then
  echo "Déjà à jour ($APRES)."
  exit 0
fi

CHANGES=$(git diff --name-only "$AVANT" "$APRES")
echo "Mise à jour $AVANT → $APRES"
echo "$CHANGES" | sed 's/^/  · /'

# Nouveaux modules ? On les installe.
if echo "$CHANGES" | grep -qE '^package(-lock)?\.json$'; then
  echo "==> Installation des modules"
  npm ci --omit=dev
fi

# Le site redémarre sans coupure visible (quelques millisecondes)
echo "==> Redémarrage du site"
pm2 reload 151-site --update-env

# Le récepteur du direct est géré par deploiement/assurer-redemarrage.sh,
# lancé juste après ce script : il ne le redémarre que si son code ou
# ses réglages ont changé (sinon on couperait le direct de vMix pour rien).

pm2 save --force > /dev/null
echo "Site à jour."
