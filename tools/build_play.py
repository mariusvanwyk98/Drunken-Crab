#!/usr/bin/env python3
"""Build the public Play Store version of Drunken Crab into play/ from the personal app (index.html).

Run from the repo root:  python3 tools/build_play.py
The personal app is never changed. The public copy:
  - keeps its own saved data (separate storage), so it never mixes with the personal app
  - starts with no spots (only a sample that disappears when the user adds one)
  - has no personal spots, no watch features
  - can use a paid Open-Meteo key (set OM_KEY below) for commercial use
  - works offline (service worker), has its own manifest, privacy policy and safety notice
"""
import re, shutil, pathlib, json, datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "play"

# Paste the Open-Meteo customer API key here once you buy a commercial plan (needed for a paid app).
OM_KEY = ""
PRIVACY_EMAIL = "your-email@example.com"   # shown in the privacy policy; change before publishing

src = (ROOT / "index.html").read_text(encoding="utf-8")
s = src

def rep(a, b, count=1, regex=False):
    global s
    if regex:
        new, n = re.subn(a, b, s, count=count, flags=re.S)
    else:
        n = s.count(a)
        new = s.replace(a, b) if count == 0 else s.replace(a, b, count)
    if n == 0:
        raise SystemExit(f"build_play: pattern not found: {a[:80]!r}")
    s = new

# 1. separate saved data from the personal app (same website, so storage must not overlap)
rep("localStorage.getItem('spearo.'+k)", "localStorage.getItem('dcapp.'+k)")
rep("localStorage.setItem('spearo.'+k,", "localStorage.setItem('dcapp.'+k,")
rep("indexedDB.open('drunkencrab',1)", "indexedDB.open('drunkencrab-app',1)")
rep("localStorage.getItem('spearo.'+c.key)==null){try{localStorage.setItem('spearo.'+c.key,", "localStorage.getItem('dcapp.'+c.key)==null){try{localStorage.setItem('dcapp.'+c.key,")
rep("localStorage.getItem('spearo.", "localStorage.getItem('dcapp.", count=0) if "localStorage.getItem('spearo." in s else None

# 2. no personal spots, no automatic recommended spots, no watch
rep(r"const MINE=\[.*?\n\];", "const MINE=[];", regex=True)
rep("setTab(curTab,true);addRecommended();addMine();", "setTab(curTab,true);")
rep(r'\s*<button class="res-btn" id="watchSpotsBtn".*?</button>', "", regex=True)
rep('placeholder="Name this spot, e.g. Grotto"', 'placeholder="Name this spot"')
s=re.sub(r'e\.g\. Grotto','e.g. Rocky Point',s)
rep('''spots=[{id:'s1',name:"Miller's Point (sample)"''', '''spots=[{id:'s1',name:"Example spot: Miller's Point (sample)"''')

# 3. commercial forecast key: route Open-Meteo calls to the customer servers with the key
key_js = f"""<script>
/* Open-Meteo: free servers are for non-commercial use only. With a paid key, calls go to the customer servers. */
(function(){{const KEY={json.dumps(OM_KEY)};if(!KEY)return;const f=window.fetch.bind(window);
  window.fetch=(u,o)=>{{if(typeof u==='string'&&/https:\\/\\/([a-z-]+\\.)?open-meteo\\.com\\//.test(u)){{
    u=u.replace('https://api.open-meteo.com/','https://customer-api.open-meteo.com/').replace('https://marine-api.open-meteo.com/','https://customer-marine-api.open-meteo.com/').replace('https://geocoding-api.open-meteo.com/','https://customer-geocoding-api.open-meteo.com/');
    u+=(u.includes('?')?'&':'?')+'apikey='+encodeURIComponent(KEY)}}return f(u,o)}}}})();
</script>
"""
rep("<body>", "<body>\n" + key_js)

# 4. welcome + safety notice on first open, privacy link, offline service worker
welcome = """
<div id="welcome" style="display:none;position:fixed;inset:0;z-index:3000;background:rgba(4,9,14,.78);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);align-items:center;justify-content:center;padding:20px">
  <div class="card" style="max-width:460px;margin:0">
    <h2 class="ch2" style="font-size:22px">Welcome to Drunken Crab</h2>
    <p style="margin:8px 0">Marine forecasts for spearfishing, crayfish diving, rod fishing and boating: waves, wind, tides, visibility and the best time to go.</p>
    <p class="small mute" style="margin:8px 0"><b style="color:var(--ink)">Safety first.</b> Forecasts are computer models and can be wrong. Always look at the sea yourself, never dive alone, follow the law (permits, bag limits, closed seasons and marine protected areas) and stay out when in doubt. You use this app at your own risk.</p>
    <p class="small mute" style="margin:8px 0">Your spots and logs stay on this phone. <a href="privacy.html" style="color:var(--ink)">Privacy policy</a></p>
    <button class="btn" id="welcomeOk" style="width:100%;margin-top:8px">I understand, add my first spot</button>
  </div>
</div>
<script>
(function(){try{if(localStorage.getItem('dcapp.welcomed'))return}catch(e){}
  const w=document.getElementById('welcome');w.style.display='flex';
  document.getElementById('welcomeOk').onclick=()=>{try{localStorage.setItem('dcapp.welcomed','1')}catch(e){}w.style.display='none';
    try{const b=document.getElementById('addBtn');b&&b.click()}catch(e){}}})();
if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
</script>
"""
rep("</body>", welcome + "</body>")
rep('<h2 class="ch2">Double-check before you go</h2>',
    '<h2 class="ch2">Double-check before you go</h2>\n  <p class="small mute" style="margin:4px 0 8px">Forecasts can be wrong: always check the sea yourself and follow local rules. <a href="privacy.html" style="color:var(--ink)">Privacy policy</a></p>')
rep('<link rel="manifest" href="manifest.json">', '<link rel="manifest" href="manifest.json">\n<link rel="canonical" href="https://mariusvanwyk98.github.io/Drunken-Crab/play/">')

# 5. write the app
if OUT.exists():
    for p in OUT.iterdir():
        if p.is_dir(): shutil.rmtree(p)
        else: p.unlink()
OUT.mkdir(exist_ok=True)
(OUT / "index.html").write_text(s, encoding="utf-8")
for f in ["icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png", "logo-mark.png", "logo-full.png"]:
    if (ROOT / f).exists(): shutil.copy2(ROOT / f, OUT / f)
shutil.copytree(ROOT / "sea", OUT / "sea")

ver = (re.search(r'name="app-version" content="([^"]+)"', s) or [None, "1"])[1]
manifest = {
    "id": "/Drunken-Crab/play/",
    "name": "Drunken Crab: Dive & Fishing Forecast",
    "short_name": "Drunken Crab",
    "description": "Marine forecast for spearfishing, crayfish diving, rod fishing and boating: waves, wind, tides, visibility, moon and the best time to go.",
    "start_url": "./",
    "scope": "./",
    "display": "standalone",
    "orientation": "portrait",
    "background_color": "#0c1a25",
    "theme_color": "#0c1a25",
    "lang": "en-ZA",
    "categories": ["weather", "sports", "travel"],
    "icons": [
        {"src": "icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
        {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
        {"src": "icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
    ],
}
(OUT / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")

sw = f"""/* Drunken Crab public app: offline support. Version {ver} */
const C='dc-app-{ver}';
const SHELL=['./','index.html','manifest.json','icon-192.png','icon-512.png','logo-mark.png','privacy.html'];
self.addEventListener('install',e=>{{e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))}});
self.addEventListener('activate',e=>{{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))}});
self.addEventListener('fetch',e=>{{const u=new URL(e.request.url);if(e.request.method!=='GET')return;
  if(u.origin!==location.origin)return; // forecasts, fonts and maps always come live from the network
  if(u.pathname.endsWith('.mp4'))return; // videos stream straight from the network
  if(e.request.mode==='navigate'||u.pathname.endsWith('/')||u.pathname.endsWith('.html')){{
    e.respondWith(fetch(e.request).then(r=>{{const c=r.clone();caches.open(C).then(x=>x.put(e.request,c));return r}}).catch(()=>caches.match(e.request).then(r=>r||caches.match('index.html'))));return}}
  e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(n=>{{const c=n.clone();caches.open(C).then(x=>x.put(e.request,c));return n}})))}});
"""
(OUT / "sw.js").write_text(sw, encoding="utf-8")

today = datetime.date.today().strftime("%-d %B %Y")
privacy = f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Drunken Crab privacy policy</title>
<style>body{{margin:0;background:#0c1a25;color:#e8eef2;font:16px/1.6 system-ui,sans-serif}}main{{max-width:680px;margin:0 auto;padding:28px 18px 60px}}h1{{font-size:26px}}h2{{font-size:18px;margin-top:26px}}a{{color:#e3b93f}}p,li{{color:#c9d6de}}</style></head>
<body><main>
<h1>Drunken Crab privacy policy</h1>
<p>Last updated: {today}</p>
<p>Drunken Crab is a marine forecast app for diving, fishing and boating. This policy explains what the app does with information.</p>
<h2>What stays on your phone</h2>
<p>The spots you save, your dive and fishing logs, your settings and the forecasts the app has downloaded are stored only on your device. We do not have an account system and we do not receive or store this information on any server.</p>
<h2>Location</h2>
<p>If you tap the button to use your location when adding a spot, your phone asks for permission and your position is used once, on the device, to place the spot. It is not sent to us. You can add spots without sharing your location.</p>
<h2>Services the app connects to</h2>
<ul>
<li><b>Open-Meteo</b> (open-meteo.com): to get wave, wind, tide, temperature and weather forecasts, the app sends the coordinates of your spots. Open-Meteo does not receive your name or account details.</li>
<li><b>Open-Meteo geocoding</b>: when you search for a place by name, the search text is sent to find its coordinates.</li>
<li><b>OpenStreetMap</b>: map tiles for the spot map are loaded from OpenStreetMap servers.</li>
<li><b>Google Fonts</b> and <b>cdnjs (Cloudflare)</b>: fonts and the map library are loaded from these services.</li>
</ul>
<p>Like any website or app that loads content from the internet, these services can see your device's IP address when it connects to them. Their own privacy policies apply.</p>
<h2>What we do not do</h2>
<p>We do not collect personal information, we do not sell data, we do not use advertising trackers and we do not track you across other apps or websites.</p>
<h2>Children</h2>
<p>The app is not directed at children under 13.</p>
<h2>Changes</h2>
<p>If this policy changes, the new version will be published on this page with a new date.</p>
<h2>Contact</h2>
<p>Questions: <a href="mailto:{PRIVACY_EMAIL}">{PRIVACY_EMAIL}</a></p>
<p><a href="./">Back to the app</a></p>
</main></body></html>
"""
(OUT / "privacy.html").write_text(privacy, encoding="utf-8")
print("built", OUT, "version", ver, "key set" if OM_KEY else "no Open-Meteo key (free servers)")
