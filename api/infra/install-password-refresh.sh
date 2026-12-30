#!/bin/bash
# Installs the password refresh on the instance. RDS generates the database password and also changes
# it by itself (every 7 days by default), but deploy.sh only reads it when a new version is deployed,
# so the API would lose its database about a week after every deploy. A systemd timer compares the two
# every five minutes and restarts the API with the new password. Connections that are already open
# survive a change and are only replaced after half an hour, so the restart comes before any request
# fails.
#
# The deploy workflow sends this script on every deploy; running it again changes nothing.
set -euo pipefail

cat > /opt/ctc-api/refresh-password.sh <<'SCRIPT'
#!/bin/bash
set -euo pipefail
# Shared with the deploy workflow, so the two never restart the container at the same time.
exec 9> /run/ctc-api.lock
flock -n 9 || exit 0

# deploy.sh already names the secret; RDS calls the ones it manages "rds!...".
secret=$(grep -om1 "arn:aws:secretsmanager:[^']*:secret:rds![^']*" /opt/ctc-api/deploy.sh)
current=$(aws secretsmanager get-secret-value --region "$(cut -d: -f4 <<< "$secret")" \
  --secret-id "$secret" --query SecretString --output text \
  | python3 -c 'import json, sys; print(json.load(sys.stdin)["password"])')
in_use=$(sed -n 's/^SPRING_DATASOURCE_PASSWORD=//p' /opt/ctc-api/app.env)

if [ "$current" = "$in_use" ]; then
  echo "The database password has not changed."
  exit 0
fi
echo "The database password has changed; restarting the API with the new one."
/opt/ctc-api/deploy.sh "$(docker inspect --format '{{.Config.Image}}' ctc-api)"
SCRIPT
chmod 700 /opt/ctc-api/refresh-password.sh

cat > /etc/systemd/system/ctc-api-password.service <<'UNIT'
[Unit]
Description=Restart the CTC API when RDS changes the database password
After=docker.service network-online.target

[Service]
Type=oneshot
Environment=HOME=/root
ExecStart=/opt/ctc-api/refresh-password.sh
UNIT

cat > /etc/systemd/system/ctc-api-password.timer <<'UNIT'
[Unit]
Description=Check the CTC API's database password every five minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now ctc-api-password.timer
