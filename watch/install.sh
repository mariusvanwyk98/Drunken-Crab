#!/data/data/com.termux/files/usr/bin/bash
# Drunken Crab for the K22 — Termux installer
set -e
BASE="https://raw.githubusercontent.com/mariusvanwyk98/Drunken-Crab/main/watch"
D="$HOME/.drunkencrab"
echo "🦀 Installing Drunken Crab for your watch..."
echo "Updating Termux packages (first time can take a few minutes)..."
yes | pkg upgrade -y -o Dpkg::Options::="--force-confnew" >/dev/null 2>&1 || true
pkg install -y nodejs termux-api >/dev/null
node -v >/dev/null 2>&1 || { echo "! Node did not start. Run: pkg upgrade -y   then run this installer again."; exit 1; }
mkdir -p "$D"
curl -fsSL "$BASE/dc.js?$(date +%s)" -o "$D/dc.js"
cat > "$PREFIX/bin/crab" <<EOS
#!/data/data/com.termux/files/usr/bin/bash
if [ "\$1" = "update" ]; then curl -fsSL "$BASE/dc.js?\$(date +%s)" -o "$D/dc.js" && echo "Updated."; exit; fi
exec node "$D/dc.js" "\$@"
EOS
chmod +x "$PREFIX/bin/crab"
printf '#!/data/data/com.termux/files/usr/bin/bash\nnode "%s/dc.js" run >/dev/null 2>&1\n' "$D" > "$D/job.sh"
chmod +x "$D/job.sh"
termux-job-scheduler --job-id 2207 --period-ms 3600000 --persisted true --network any --script "$D/job.sh" >/dev/null 2>&1 \
  && echo "✓ Runs by itself every hour" || echo "! Could not schedule. Is the Termux:API app installed?"
echo "Getting today's forecast (allow Location and Notifications if asked)..."
if crab run; then echo ""; echo "✓ Done. Check your watch's weather screen (swipe up for the week)."
echo "  crab test   - show today's scores here"
echo "  crab alert  - send the morning alert to your watch now"
echo "  crab import - load all your spots (first tap \"Send my spots to my watch\" in the app)"
else echo "! The first run failed. Type: crab log   and send a screenshot."; fi
