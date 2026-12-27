#!/usr/bin/env node
// Drunken Crab for the K22 (Gadgetbridge). Runs in Termux.
// Uses the scoring code of the live Drunken Crab app, so the watch shows the same scores as the app.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), cp = require('child_process');

const APP_URL = 'https://mariusvanwyk98.github.io/Drunken-Crab/';
const GB_PKG = 'nodomain.freeyourgadget.gadgetbridge';
const DIR = process.env.DC_DIR || path.join(process.env.HOME || '.', '.drunkencrab');
const F = n => path.join(DIR, n);
fs.mkdirSync(DIR, { recursive: true });
const readJ = (n, d) => { try { return JSON.parse(fs.readFileSync(F(n), 'utf8')); } catch (e) { return d; } };
const writeJ = (n, v) => fs.writeFileSync(F(n), JSON.stringify(v, null, 1));
const log = (...a) => { const line = new Date().toISOString() + ' ' + a.join(' '); console.log(line); try { fs.appendFileSync(F('log.txt'), line + '\n'); } catch (e) {} };

/* ---------- load the app's own scoring code ---------- */
async function getAppHtml() {
  try {
    const r = await fetch(APP_URL + '?watch=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const html = await r.text();
    if (!html.includes('function compute(')) throw new Error('unexpected page');
    fs.writeFileSync(F('app.html'), html);
    return html;
  } catch (e) {
    if (fs.existsSync(F('app.html'))) { log('Using saved copy of the app (' + e.message + ')'); return fs.readFileSync(F('app.html'), 'utf8'); }
    throw new Error('Could not load the Drunken Crab app: ' + e.message);
  }
}
function stub() {
  const t = function () {};
  const p = new Proxy(t, {
    get(_, k) {
      if (k === Symbol.toPrimitive) return () => '';
      if (k === 'toString' || k === 'valueOf') return () => '';
      if (k === Symbol.iterator) return function* () {};
      if (k === 'then') return undefined;
      if (k === 'length') return 0;
      return p;
    },
    set() { return true; }, apply() { return p; }, construct() { return p; }
  });
  return p;
}
function memStorage(seed) {
  const m = new Map(Object.entries(seed || {}));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear(), key: i => [...m.keys()][i] ?? null, get length() { return m.size; } };
}
function loadApp(html) {
  const i = html.lastIndexOf('<script>'), j = html.indexOf('</script>', i);
  let js = html.slice(i + 8, j);
  const anchor = 'let dayKey=null;';
  if (!js.includes(anchor)) throw new Error('App layout changed: anchor not found');
  js = js.replace(anchor, 'globalThis.__DC={setData:v=>{data=v},get compute(){return compute},get best(){return best},get compass(){return compass},get seaRate(){return seaRate},get SEA_R(){return SEA_R},get MINE(){return MINE},get CRAY_DAYS(){return CRAY_DAYS},get moonName(){return moonName},get moonLit(){return moonLit}};' + anchor);
  const S = stub();
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    document: S, navigator: { storage: undefined, userAgent: 'node' }, location: { pathname: '/', search: '', hash: '', href: APP_URL, replace() {} },
    history: S, L: S, matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    localStorage: memStorage(), sessionStorage: memStorage(), indexedDB: undefined,
    fetch: () => new Promise(() => {}), setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, addEventListener() {}, removeEventListener() {}, alert() {}, confirm: () => false, prompt: () => null,
    getComputedStyle: () => S, innerWidth: 400, innerHeight: 800, devicePixelRatio: 2, screen: S, performance: { now: () => Date.now() },
    Intl, Date, Math, JSON, Promise, URL, URLSearchParams, TextEncoder, TextDecoder, Blob: S, FileReader: S, Image: S, Notification: undefined,
    ResizeObserver: S, IntersectionObserver: S, MutationObserver: S, Event: S, CustomEvent: S, HTMLElement: S, Element: S, Node: S, caches: undefined, crypto: { randomUUID: () => String(Math.random()) }, btoa: s => Buffer.from(s, 'binary').toString('base64'), atob: s => Buffer.from(s, 'base64').toString('binary'), queueMicrotask, structuredClone, scrollTo() {}, open() {}, print() {}
  };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(js, ctx, { filename: 'drunken-crab-app.js', timeout: 10000 });
  if (!ctx.__DC) throw new Error('App code did not load');
  return ctx.__DC;
}

/* ---------- data (same sources and models as the app) ---------- */
const WAVE_MODELS = ['best_match', 'ecmwf_wam025', 'meteofrance_wave', 'ncep_gfswave025'];
const WIND_MODELS = ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless', 'meteofrance_seamless', 'ukmo_seamless'];
async function getJ(u) { const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + u.slice(0, 60)); return r.json(); }
const multi = (u, m) => getJ(u + '&models=' + m).catch(() => getJ(u + '&models=best_match'));
async function fetchPack(s) {
  const q = `latitude=${s.lat}&longitude=${s.lon}&timezone=auto&past_days=2&forecast_days=7`;
  const MW = 'https://marine-api.open-meteo.com/v1/marine?' + q + '&cell_selection=sea&hourly=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_period,swell_wave_direction,wind_wave_height';
  const MO = 'https://marine-api.open-meteo.com/v1/marine?' + q + '&cell_selection=sea&current=wave_height,wave_period,wave_direction,sea_surface_temperature,ocean_current_velocity,ocean_current_direction,sea_level_height_msl&hourly=sea_surface_temperature,sea_level_height_msl,ocean_current_velocity,ocean_current_direction';
  const WW = 'https://api.open-meteo.com/v1/forecast?' + q + '&wind_speed_unit=kmh&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m';
  const WB = 'https://api.open-meteo.com/v1/forecast?' + q + '&hourly=surface_pressure,precipitation&daily=sunrise,sunset&current=wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation,cloud_cover&wind_speed_unit=kmh';
  const [mw, mo, ww, wb] = await Promise.all([
    multi(MW, WAVE_MODELS.join(',')),
    getJ(MO).catch(() => getJ(MO.replace(/ocean_current_velocity,ocean_current_direction,?/g, '').replace(/,(&|$)/g, '$1'))),
    multi(WW, WIND_MODELS.join(',')),
    getJ(WB)
  ]);
  return { v: 2, at: Date.now(), lat: s.lat, lon: s.lon, mw, mo, ww, wb };
}

/* ---------- spots ---------- */
function getSpots(DC) {
  let sp = readJ('spots.json', null);
  if (!sp) {
    sp = (DC.MINE || []).map(p => ({ name: p.name, lat: p.lat, lon: p.lon, face: p.face, bottom: p.bottom, extra: p.extra }));
    writeJ('spots.json', sp);
  }
  return sp.filter(s => isFinite(+s.lat) && isFinite(+s.lon)).map((s, i) => ({ id: 'w' + i, base: 8, face: 'W', bottom: 'rock', ...s, lat: +s.lat, lon: +s.lon }));
}
const short = n => n.replace(/\s*\(.*?\)\s*/g, '').replace(/^Wesley's spot – /, '').trim();

/* ---------- scoring per spot and day ---------- */
const hm = t => { const d = new Date(t); return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); };
const s10 = v => Math.round((v || 0) / 10);
async function analyse(DC, spots) {
  const out = [];
  for (const s of spots) {
    try {
      const pack = await fetchPack(s);
      const r = DC.compute(pack, s);
      if (r.error) { log(s.name + ': ' + r.error); continue; }
      DC.setData(r);
      const days = r.days.map(day => {
        const bd = DC.best(day, 'dive'), bf = DC.best(day, 'fish');
        const hs = r.H.filter(h => h.day === day);
        const mid = hs.find(h => h.hr === 12) || hs[0];
        const lows = r.lows.map(i => r.H[i]).filter(h => h.day === day).map(h => hm(h.t));
        const highs = r.highs.map(i => r.H[i]).filter(h => h.day === day).map(h => hm(h.t));
        return { day, spear: bd ? bd.avg : 0, rod: bf ? bf.avg : 0, bd, bf, mid, lows, highs, sea: mid ? DC.seaRate(mid) : 2, conf: r.conf[day] && r.conf[day].lvl };
      });
      out.push({ s, r, days });
    } catch (e) { log(s.name + ': ' + e.message); }
  }
  return out;
}

/* ---------- real weather where you are ---------- */
function termux(cmd, args, timeout) { try { return cp.execFileSync(cmd, args, { timeout: timeout || 20000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return null; } }
function myLocation() {
  for (const a of [['-p', 'network', '-r', 'last'], ['-p', 'network', '-r', 'once'], ['-p', 'gps', '-r', 'last']]) {
    const o = termux('termux-location', a, 25000);
    try { const j = JSON.parse(o); if (j && isFinite(j.latitude)) { writeJ('lastloc.json', { lat: j.latitude, lon: j.longitude }); return { lat: j.latitude, lon: j.longitude }; } } catch (e) {}
  }
  return readJ('lastloc.json', null) || { lat: -33.9249, lon: 18.4241 };
}
function owm(w) { // WMO weather code -> OpenWeatherMap code (what Gadgetbridge expects)
  if (w == null) return 800; if (w === 0) return 800; if (w === 1) return 801; if (w === 2) return 802; if (w === 3) return 804;
  if (w === 45 || w === 48) return 741; if (w >= 51 && w <= 57) return 300; if (w === 61 || w === 80) return 500; if (w === 63 || w === 81) return 501;
  if (w === 65 || w === 82) return 502; if (w === 66 || w === 67) return 511; if (w >= 71 && w <= 77) return 600; if (w === 85 || w === 86) return 601; if (w >= 95) return 211; return 802;
}
const COND = { 800: 'Clear', 801: 'Few clouds', 802: 'Partly cloudy', 804: 'Overcast', 741: 'Fog', 300: 'Drizzle', 500: 'Light rain', 501: 'Rain', 502: 'Heavy rain', 511: 'Freezing rain', 600: 'Snow', 601: 'Snow', 211: 'Thunderstorm' };
async function realWeather() {
  const loc = myLocation();
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&timezone=auto&forecast_days=1&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m&daily=temperature_2m_max,temperature_2m_min`;
  const j = await getJ(u);
  return { t: j.current.temperature_2m, hum: j.current.relative_humidity_2m, code: owm(j.current.weather_code), ws: j.current.wind_speed_10m, wd: j.current.wind_direction_10m, max: j.daily.temperature_2m_max[0], min: j.daily.temperature_2m_min[0] };
}

/* ---------- build what the watch shows ---------- */
const K = c => Math.round(c) + 273;
function dayIcon(spear, rod, allDangerous) { if (allDangerous) return 211; const b = Math.max(spear, rod); return b >= 65 ? 800 : b >= 40 ? 802 : 500; }
function homeFilter(res) {
  const home = readJ('home.json', []);
  if (!home.length) return res;
  const pick = res.filter(x => home.some(h => x.s.name.toLowerCase().includes(String(h).toLowerCase())));
  return pick.length ? pick : res;
}
function weekRows(res) {
  const days = res[0] ? res[0].days.map(d => d.day) : [];
  return days.map(day => {
    let spear = 0, rod = 0, danger = true;
    res.forEach(x => { const d = x.days.find(z => z.day === day); if (!d) return; spear = Math.max(spear, d.spear); rod = Math.max(rod, d.rod); if (d.sea < 4) danger = false; });
    return { day, spear, rod, icon: dayIcon(spear, rod, danger) };
  });
}
function weatherSpec(w, rows) {
  const fut = rows.slice(1); // the watch labels the forecast list from tomorrow
  return {
    timestamp: Math.floor(Date.now() / 1000), location: 'Drunken Crab',
    currentTemp: K(w.t), currentCondition: COND[w.code] || '', currentConditionCode: w.code, currentHumidity: Math.round(w.hum),
    todayMaxTemp: K(w.max), todayMinTemp: K(w.min), windSpeed: w.ws, windDirection: Math.round(w.wd),
    forecasts: fut.map(r => ({ conditionCode: r.icon, humidity: 0, maxTemp: 273 + s10(r.spear), minTemp: 273 + s10(r.rod) }))
  };
}
function sendWeather(spec) {
  const json = JSON.stringify(spec);
  const o = termux('am', ['broadcast', '--user', '0', '-a', GB_PKG + '.ACTION_GENERIC_WEATHER', '-p', GB_PKG, '--es', 'WeatherJson', json], 20000);
  if (o == null) { log('Could not send to Gadgetbridge (am broadcast failed)'); return false; }
  return true;
}

/* ---------- morning alert texts ---------- */
const windTxt = (DC, h) => `${DC.compass(h.windDir || 0)} ${Math.round(h.wind || 0)} km/h${h.on < -0.3 ? ' (offshore)' : h.on > 0.3 ? ' (onshore)' : ''}`;
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayName = d => { const x = new Date(d + 'T12:00:00Z'); return DOW[x.getUTCDay()] + ' ' + x.getUTCDate() + ' ' + MON[x.getUTCMonth()]; };
function alerts(DC, res, day) {
  const kt = h => Math.round((h.wind || 0) / 1.852);
  const wTxt = h => `Wind ${DC.compass(h.windDir || 0)} ${kt(h)} kt${h.on < -0.3 ? ' (offshore)' : h.on > 0.3 ? ' (onshore)' : ''}`;
  const win = b => (b ? `${hm(b.s.t)}–${hm(b.e.t + 3600e3)}` : '');
  const list = res.map(x => ({ x, d: x.days.find(z => z.day === day) })).filter(o => o.d);
  if (!list.length) return [];
  const bySpear = [...list].sort((p, q) => q.d.spear - p.d.spear), byRod = [...list].sort((p, q) => q.d.rod - p.d.rod);
  const bs = bySpear[0], br = byRod[0];
  const windUp = (o, after) => { const hs = o.x.r.H.filter(z => z.day === day && z.light); const up = hs.find(z => z.t > after && kt(z) >= 15 && z.on > -0.3); return up ? `Wind up after ${hm(up.t)}` : null; };
  // 1. summary
  const m = (bs.d.bd && bs.d.bd.mid) || bs.d.mid;
  const sum = [`TODAY'S BEST`, `Spear: ${short(bs.x.s.name)} ${s10(bs.d.spear)}/10`, `Rod: ${short(br.x.s.name)} ${s10(br.d.rod)}/10`];
  if (bs.d.bd) sum.push(`Best window ${win(bs.d.bd)}`);
  if (bs.d.lows.length) sum.push(`Low tide ${bs.d.lows[0]}`);
  if (m) sum.push(`${DC.compass(m.windDir || 0)} ${kt(m)} kt · sea ${m.sst != null ? Math.round(m.sst) + ' °C' : '–'}`);
  const out = [{ id: 'dc-sum', title: 'Drunken Crab ' + dayName(day).split(' ').slice(1).join(' '), text: sum.join('\n') }];
  // 2. spear detail: top 2 spear spots
  bySpear.slice(0, 2).forEach((o, i) => {
    const d = o.d, h = (d.bd && d.bd.mid) || d.mid; if (!h) return;
    const v = Math.max(1, Math.round(h.vis));
    const L = [`Swell ${(h.swH ?? h.wave ?? 0).toFixed(1)} m @ ${Math.round(h.swP ?? h.per ?? 0)} s ${DC.compass(h.swD ?? h.wdir ?? 0)}`, wTxt(h), `Vis est. ${Math.max(1, v - 1)}-${v + 1} m`, `Sea ${h.sst != null ? Math.round(h.sst) + ' °C' : '–'}`];
    if (d.lows.length || d.highs.length) L.push(`Tide low ${d.lows[0] || '–'} · hi ${d.highs[0] || '–'}`);
    if (d.bd) L.push(`Best ${win(d.bd)}`);
    const wu = windUp(o, d.bd ? d.bd.e.t : 0); if (wu) L.push(wu);
    out.push({ id: 'dc-s' + i, title: `${short(o.x.s.name)} · Spear ${s10(d.spear)}/10`, text: L.join('\n') });
  });
  // 3. rod detail: top rod spot
  [br].forEach((o, i) => {
    const d = o.d, h = (d.bf && d.bf.mid) || d.mid; if (!h) return;
    const L = [];
    if (h.fishWho) L.push(`${h.fishWho}: ${s10(d.rod) >= 6 ? 'good' : s10(d.rod) >= 4 ? 'fair' : 'slow'}${h.rising ? ' on push' : h.rising === false ? ' on drop' : ''}`);
    if (d.bf) L.push(`${h.rising ? 'Incoming' : 'Outgoing'} tide ${win(d.bf)}`);
    L.push(`Water ${h.sst != null ? Math.round(h.sst) + ' °C' : '–'}`);
    L.push(wTxt(h).replace(/ \((off|on)shore\)/, ''));
    try { L.push(`Moon: ${DC.moonName(h.t).toLowerCase()} ${DC.moonLit(h.t)}%`); } catch (e) {}
    if (d.bf) L.push(`Best ${win(d.bf)}`);
    const other = bySpear.find(x => x !== o && x !== bs) || bySpear[1]; if (other) L.push(`${short(other.x.s.name)}: Spear ${s10(other.d.spear)}/10`);
    out.push({ id: 'dc-r' + i, title: `${short(o.x.s.name)} · Rod ${s10(d.rod)}/10`, text: L.join('\n') });
  });
  return out;
}
function notify(a) { return termux('termux-notification', ['--id', a.id, '--title', a.title, '--content', a.text, '--group', 'drunkencrab'], 15000) != null; }

/* ---------- commands ---------- */
async function run(mode) {
  const DC = loadApp(await getAppHtml());
  const spots = getSpots(DC);
  if (!spots.length) { log('No spots. Add one: crab addspot "Grotto" <lat> <lon> <sea-facing W/SW/...> <rock|mix|sand>'); return; }
  const res = await analyse(DC, spots);
  if (!res.length) { log('No forecast data could be loaded.'); return; }
  const rows = weekRows(homeFilter(res));
  const today = res[0].r.todayKey;
  if (mode === 'test') {
    console.log('\nWEEK ON THE WATCH (spear / rod, out of 10)');
    rows.forEach((r, i) => console.log(`${i === 0 ? 'today ' : '      '}${r.day}  ${String(s10(r.spear)).padStart(2)} / ${String(s10(r.rod)).padStart(2)}  icon ${r.icon}${i === 0 ? '  (today is in the morning alert, not the list)' : ''}`));
    console.log('\nMORNING ALERT');
    alerts(DC, res, today).forEach(a => console.log('\n# ' + a.title + '\n' + a.text));
    return;
  }
  let w; try { w = await realWeather(); } catch (e) { log('Real weather failed: ' + e.message); w = { t: 20, hum: 60, code: 802, ws: 0, wd: 0, max: 20, min: 20 }; }
  const ok = sendWeather(weatherSpec(w, rows));
  log(`Sent week to watch: ${ok ? 'ok' : 'failed'} · ${rows.slice(1).map(r => s10(r.spear) + '/' + s10(r.rod)).join(' ')}`);
  const st = readJ('state.json', {});
  const hr = new Date().getHours();
  if (mode === 'alert' || (hr >= 5 && hr < 9 && st.morning !== today)) {
    const al = alerts(DC, res, today); const okN = al.filter(notify).length;
    if (okN) { st.morning = today; writeJ('state.json', st); log(`Morning alert sent (${okN} of ${al.length} notifications)`); }
    else log('Morning alert FAILED: Android did not accept the notification. Check Termux:API is installed and its notifications are allowed.');
  }
}
async function main() {
  const [cmd = 'run', ...a] = process.argv.slice(2);
  if (cmd === 'run' || cmd === 'test' || cmd === 'alert') return run(cmd);
  if (cmd === 'spots') { const sp = readJ('spots.json', []); sp.forEach((s, i) => console.log(`${i + 1}. ${s.name}  ${s.lat}, ${s.lon}  sea ${s.face || 'W'}  ${s.bottom || 'rock'}`)); if (!sp.length) console.log('No spots yet. Run: crab run'); return; }
  if (cmd === 'addspot') {
    const [name, lat, lon, face = 'W', bottom = 'rock'] = a;
    if (!name || !isFinite(+lat) || !isFinite(+lon)) { console.log('Use: crab addspot "Grotto" -34.1234 18.4567 W rock'); return; }
    const sp = readJ('spots.json', null) || loadApp(await getAppHtml()).MINE.map(p => ({ name: p.name, lat: p.lat, lon: p.lon, face: p.face, bottom: p.bottom, extra: p.extra }));
    sp.push({ name, lat: +lat, lon: +lon, face: face.toUpperCase(), bottom }); writeJ('spots.json', sp); console.log('Added ' + name + '. Run: crab test'); return;
  }
  if (cmd === 'import') {
    let t = a.join(' ').trim() || (termux('termux-clipboard-get', [], 10000) || '').trim();
    t = t.replace(/^DCSPOTS:/, '');
    let sp; try { sp = JSON.parse(t); } catch (e) { sp = null; }
    if (!Array.isArray(sp) || !sp.length || !sp.every(x => x && x.name && isFinite(+x.lat) && isFinite(+x.lon))) {
      console.log('No spots found on the clipboard. In the Drunken Crab app go to Spots, tap "Send my spots to my watch", then come back and type: crab import'); return;
    }
    writeJ('spots.json', sp.map(x => ({ ...x, lat: +x.lat, lon: +x.lon })));
    console.log(`Imported ${sp.length} spots:`); sp.forEach(x => console.log(' - ' + x.name));
    console.log('Updating your watch...'); return run('run');
  }
  if (cmd === 'home') {
    const sp = readJ('spots.json', []);
    if (!a.length) { const h = readJ('home.json', []); console.log(h.length ? 'Week view uses: ' + h.join(', ') : 'Week view uses the best of ALL spots. Set it with: crab home Grotto   (or several: crab home Grotto "Die Vlei")'); return; }
    if (a[0] === 'all') { writeJ('home.json', []); console.log('Week view now uses the best of all spots.'); return run('run'); }
    const names = a.map(x => (/^\d+$/.test(x) && sp[+x - 1]) ? sp[+x - 1].name : x);
    const found = names.filter(n => sp.some(s => s.name.toLowerCase().includes(n.toLowerCase())));
    const missing = names.filter(n => !found.includes(n));
    if (missing.length) console.log('Not found: ' + missing.join(', ') + '  (type crab spots to see the names)');
    if (!found.length) return;
    writeJ('home.json', found); console.log('Week view now uses: ' + found.join(', ')); return run('run');
  }
  if (cmd === 'delspot') { const sp = readJ('spots.json', []); const n = +a[0]; if (!(n >= 1 && n <= sp.length)) { console.log('Use: crab delspot <number from crab spots>'); return; } const [x] = sp.splice(n - 1, 1); writeJ('spots.json', sp); console.log('Removed ' + x.name); return; }
  if (cmd === 'log') { try { console.log(fs.readFileSync(F('log.txt'), 'utf8').split('\n').slice(-20).join('\n')); } catch (e) { console.log('No log yet.'); } return; }
  console.log('crab run | test | alert | import | home | spots | addspot | delspot | log');
}
main().catch(e => { log('Error: ' + e.message); process.exitCode = 1; });
