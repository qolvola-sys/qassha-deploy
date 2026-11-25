#!/usr/bin/env bash
# نشر «قصّها» على جهاز Oracle Cloud Always Free (مجاني دائم، بلا توقّف).
# الاستخدام:  bash deploy/oracle/provision.sh <PUBLIC_IP>
set -euo pipefail

IP="${1:-}"
if [ -z "$IP" ]; then
  echo "الاستخدام: bash deploy/oracle/provision.sh <PUBLIC_IP>" >&2
  exit 1
fi

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
KEY="$HERE/qassha_ed25519"
HOST="qassha.${IP}.sslip.io"
REMOTE="ubuntu@${IP}"
OPTS=(-i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=20 -o ServerAliveInterval=20)

run() { ssh "${OPTS[@]}" "$REMOTE" "$@"; }

echo "==> [1/6] فحص الاتصال بـ $REMOTE"
run 'echo "متصل: $(whoami) على $(hostname)"'

echo "==> [2/6] تجهيز Docker والمنافذ (مرة واحدة فقط)"
run 'sudo bash -s' <<'REMOTE_SETUP'
set -e
export DEBIAN_FRONTEND=noninteractive
if ! command -v docker >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y docker.io iptables-persistent
fi
systemctl enable --now docker
usermod -aG docker ubuntu || true
# صور Ubuntu على Oracle تحجب كل المنافذ عدا 22 افتراضيًا
for rule in "-p tcp --dport 80" "-p tcp --dport 443" "-p udp --dport 443"; do
  iptables -C INPUT $rule -j ACCEPT 2>/dev/null || iptables -I INPUT 5 $rule -j ACCEPT
done
netfilter-persistent save >/dev/null 2>&1 || true
echo "Docker: $(docker --version)"
REMOTE_SETUP

echo "==> [3/6] رفع المشروع"
tar -C "$ROOT" --exclude=./node_modules --exclude=./data --exclude=./dist --exclude=./deploy -czf - . \
  | run 'rm -rf ~/qassha && mkdir -p ~/qassha && tar -xzf - -C ~/qassha'

echo "==> [4/6] بناء صورة التطبيق (من 3 إلى 7 دقائق)"
run 'cd ~/qassha && sudo docker build -t qassha:latest .'

echo "==> [5/6] تشغيل التطبيق و Caddy (شهادة HTTPS تلقائية)"
run 'sudo docker rm -f qassha >/dev/null 2>&1 || true
sudo docker run -d --name qassha --restart always \
  -p 127.0.0.1:8080:8080 \
  -e MAX_CONCURRENT=3 \
  -e DOWNLOAD_FRAGMENTS=8 \
  -e MAX_CLIP_SECONDS=1800 \
  -e MEDIA_TTL_MINUTES=15 \
  -v qassha-data:/data \
  qassha:latest'

sed "s|__HOST__|$HOST|g" "$HERE/Caddyfile.template" > "$HERE/.Caddyfile"
scp "${OPTS[@]}" "$HERE/.Caddyfile" "$REMOTE:/home/ubuntu/Caddyfile"
run 'sudo docker rm -f caddy >/dev/null 2>&1 || true
sudo docker run -d --name caddy --restart always \
  -p 80:80 -p 443:443 -p 443:443/udp \
  -v /home/ubuntu/Caddyfile:/etc/caddy/Caddyfile:ro \
  -v caddy-data:/data -v caddy-config:/config \
  caddy:2'

echo "==> [6/6] التحقق من الموقع"
ok=0
for _ in $(seq 1 30); do
  if curl -fsS "https://$HOST/api/config" -o "$HERE/.health.json" 2>/dev/null; then ok=1; break; fi
  sleep 4
done

if [ "$ok" = 1 ]; then
  echo
  echo "✅ الموقع يعمل الآن: https://$HOST"
  cat "$HERE/.health.json"; echo
else
  echo
  echo "⚠️ التطبيق يعمل على الجهاز لكن HTTPS لم يُصدر بعد." >&2
  echo "   الأغلب أن المنفذين 80 و443 غير مفتوحين في Oracle (Security List)." >&2
  echo "   الخطوات في deploy/oracle/README.md — ثم أعد تشغيل هذا السكربت." >&2
  exit 1
fi
