import { createEngine } from './engine/rules.js';
import { buildWeek, matchTimelines, zipSections, zipTitle } from './engine/build.js';
import { importContactWorkbook, classifier } from './engine/contacts.js';
import { GitHubStore, DemoStore, savedConnection, saveConnection } from './store.js';

/* ---------------- state ---------------- */
const S = { store: null, D: null, E: null, view: { week: {}, cmp: {}, tab: {} }, inbox: { timelines: [], rm: null, zips: {} }, busy: false, dirty: new Map(), saving: 0 };
const $ = (s, el = document) => el.querySelector(s);
const app = () => $('#view');
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => n == null || isNaN(n) ? '—' : Math.round(n).toLocaleString('en-US');
const human = n => n == null || isNaN(n) ? '—' : S.E.human(n);
const wk = w => { const m = String(w || '').match(/Week\s+(\d+)/i); return m ? 'W' + m[1] : String(w || ''); };
const weekId = w => { const m = String(w).match(/Week\s+(\d+)\s+(\d{4})/); return m ? `${m[2]}-W${m[1].padStart(2, '0')}` : w; };
const MONS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const dFmt = (iso, y = true) => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getDate()} ${MONS[d.getMonth()]}${y ? ' ' + d.getFullYear() : ''}`; };
// last update of one track, or of everything: {week, at} (at = when the week was built here; old imported weeks have none)
function lastUpdate(s){ let best = null; for (const r of (s ? snaps(s) : Object.values(S.D.history).flat())){ const at = r.f && r.f.built_at;
  if (!best || widx(r.week) > widx(best.week) || (r.week === best.week && at && (!best.at || at > best.at))) best = { week: r.week, at: at || null }; } return best; }
const updText = (u, short) => !u ? 'No update yet' : (u.at ? `${short ? '' : 'Last update '}${dFmt(u.at, !short)} · ${short ? wk(u.week) : u.week}` : `${short ? '' : 'Last update '}${short ? wk(u.week) : u.week}`);
const vsLabel = c => c === 'release' ? 'since release' : c ? 'vs ' + wk(c) : '';
const widx = w => S.E.repWeekIdx(w);
const SHEET_ID = '19Ea-TEkzIIQoLJa-7qAAZrj6SvNoEcMQHsdqtFYzUJE';
const DATA = { songs: 'db/songs.json', history: 'db/history.json', contacts: 'db/contacts.json', registry: 'db/registry.json', airplay: 'db/airplay.json', tasks: 'db/tasks.json', lists: 'db/lists.json' };

function delta(cur, prev, { pct = false, money = false } = {}){
  if (cur == null || prev == null) return '<span class="delta fl">—</span>';
  const d = pct ? (prev ? (cur - prev) / prev * 100 : null) : cur - prev;
  if (d == null) return '<span class="delta fl">—</span>';
  const cls = d > 0.0001 ? 'up' : d < -0.0001 ? 'dn' : 'fl', sign = d > 0 ? '+' : d < 0 ? '−' : '';
  return `<span class="delta ${cls}">${sign}${pct ? Math.abs(d).toFixed(1) + '%' : human(Math.abs(d))}</span>`;
}
function toast(msg, ms = 2600){ const t = document.createElement('div'); t.className = 'toast glass'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), ms); }
const cover = (s, cls = '') => `<span class="cover ${cls}">${s.cover ? `<img src="${esc(s.cover)}" alt="" onerror="this.remove()">` : ''}</span>`;
const LOGO = () => 'data:image/png;base64,' + S.E.LOGO_B64;

/* ---------------- data ---------------- */
async function load(){
  const entries = await Promise.all(Object.entries(DATA).map(async ([k, p]) => [k, await S.store.readJSON(p)]));
  const D = Object.fromEntries(entries);
  D.songs = D.songs || []; D.history = D.history || {}; D.registry = D.registry || []; D.airplay = D.airplay || { manual: [], tracker: [] };
  D.tasks = D.tasks || { tasks: [], cands: {} }; D.lists = D.lists || {};
  S.D = D; engine();
}
function engine(){
  const D = S.D;
  S.E = createEngine({ songs: D.songs, history: D.history, registry: D.registry, contacts: D.contacts, airplayManual: D.airplay.manual, airplayTracker: D.airplay.tracker, tasks: D.tasks.tasks, cands: D.tasks.cands });
}
const snaps = s => S.E.trackSnaps(s.name);
function latestWeek(){ let best = null; for (const l of Object.values(S.D.history)) for (const r of l) if (!best || widx(r.week) > widx(best)) best = r.week; return best; }

/* ---------------- shell ---------------- */
function shell(){
  const root = document.getElementById('root') || document.body;
  root.innerHTML = `<div class="ambient" id="amb"></div>
  <header class="bar"><nav class="bar-in glass" aria-label="Main">
    <a class="brand" href="#tracks"><img src="${LOGO()}" alt=""> Roton <span>Stats</span></a>
    <div class="tabs" role="tablist">
      <button class="tab" data-go="tracks">Tracks</button><button class="tab" data-go="week">This week</button><button class="tab" data-go="contacts">Contacts</button>
    </div><div class="sp"></div>
    <span class="chip" id="conn"><i class="dot ${S.store.mode === 'github' ? 'ok' : 'warn'}"></i>${S.store.mode === 'github' ? esc(S.store.repo) : 'preview'}</span>
    <button class="iconbtn" data-go="connect" aria-label="Settings"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0a8.2 8.2 0 0 1 .701.031C9.444.095 9.99.645 10.16 1.29l.288 1.107c.018.066.079.158.212.224.231.114.454.243.668.386.123.082.233.09.299.071l1.103-.303c.644-.176 1.392.021 1.82.63.27.385.506.792.704 1.218.315.675.111 1.422-.364 1.891l-.814.806c-.049.048-.098.147-.088.294.016.257.016.515 0 .772-.01.147.038.246.088.294l.814.806c.475.469.679 1.216.364 1.891a7.977 7.977 0 0 1-.704 1.217c-.428.61-1.176.807-1.82.63l-1.102-.302c-.067-.019-.177-.011-.3.071a5.909 5.909 0 0 1-.668.386c-.133.066-.194.158-.211.224l-.29 1.106c-.168.646-.715 1.196-1.458 1.26a8.006 8.006 0 0 1-1.402 0c-.743-.064-1.289-.614-1.458-1.26l-.289-1.106c-.018-.066-.079-.158-.212-.224a5.738 5.738 0 0 1-.668-.386c-.123-.082-.233-.09-.299-.071l-1.103.303c-.644.176-1.392-.021-1.82-.63a8.12 8.12 0 0 1-.704-1.218c-.315-.675-.111-1.422.363-1.891l.815-.806c.05-.048.098-.147.088-.294a6.214 6.214 0 0 1 0-.772c.01-.147-.038-.246-.088-.294l-.815-.806C.635 6.045.431 5.298.746 4.623a7.92 7.92 0 0 1 .704-1.217c.428-.61 1.176-.807 1.82-.63l1.102.302c.067.019.177.011.3-.071.214-.143.437-.272.668-.386.133-.066.194-.158.211-.224l.29-1.106C6.009.645 6.556.095 7.299.03 7.53.01 7.764 0 8 0Zm-.571 1.525c-.036.003-.108.036-.137.146l-.289 1.105c-.147.561-.549.967-.998 1.189-.173.086-.34.183-.5.29-.417.278-.97.423-1.529.27l-1.103-.303c-.109-.03-.175.016-.195.045-.22.312-.412.644-.573.99-.014.031-.021.11.059.19l.815.806c.411.406.562.957.53 1.456a4.709 4.709 0 0 0 0 .582c.032.499-.119 1.05-.53 1.456l-.815.806c-.081.08-.073.159-.059.19.162.346.353.677.573.989.02.03.085.076.195.046l1.102-.303c.56-.153 1.113-.008 1.53.27.161.107.328.204.501.29.447.222.85.629.997 1.189l.289 1.105c.029.109.101.143.137.146a6.6 6.6 0 0 0 1.142 0c.036-.003.108-.036.137-.146l.289-1.105c.147-.561.549-.967.998-1.189.173-.086.34-.183.5-.29.417-.278.97-.423 1.529-.27l1.103.303c.109.029.175-.016.195-.045.22-.313.411-.644.573-.99.014-.031.021-.11-.059-.19l-.815-.806c-.411-.406-.562-.957-.53-1.456a4.709 4.709 0 0 0 0-.582c-.032-.499.119-1.05.53-1.456l.815-.806c.081-.08.073-.159.059-.19a6.464 6.464 0 0 0-.573-.989c-.02-.03-.085-.076-.195-.046l-1.102.303c-.56.153-1.113.008-1.53-.27a4.44 4.44 0 0 0-.501-.29c-.447-.222-.85-.629-.997-1.189l-.289-1.105c-.029-.11-.101-.143-.137-.146a6.6 6.6 0 0 0-1.142 0ZM11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM9.5 8a1.5 1.5 0 1 0-3.001.001A1.5 1.5 0 0 0 9.5 8Z"/></svg></button>
  </nav></header><main id="view"></main>`;
  document.body.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g){ e.preventDefault(); go(g.dataset.go); } });
}
function go(h){ if (location.hash.slice(1) === h) route(); else location.hash = h; }
function ambient(src){ $('#amb').innerHTML = src ? `<img src="${esc(src)}" alt="">` : ''; }
function route(){
  const h = location.hash.slice(1) || 'tracks';
  document.querySelectorAll('.tab').forEach(t => t.setAttribute('aria-current', h.startsWith(t.dataset.go) || (t.dataset.go === 'tracks' && h.startsWith('t-')) ? 'page' : 'false'));
  ambient(null); window.scrollTo(0, 0);
  if (h.startsWith('t-')) return viewTrack(h.slice(2));
  ({ tracks: viewTracks, week: viewWeek, contacts: viewContacts, connect: viewSettings }[h] || viewTracks)();
}

/* ---------------- small charts ---------------- */
function spark(vals){
  const v = vals.filter(x => x != null); if (v.length < 2) return '<svg class="spark" viewBox="0 0 100 34"></svg>';
  const mx = Math.max(...v), mn = Math.min(...v), W = 100, H = 30, pts = v.map((x, i) => [i / (v.length - 1) * W, 2 + H - (mx === mn ? H / 2 : (x - mn) / (mx - mn) * H)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const last = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 100 34" preserveAspectRatio="none"><defs><linearGradient id="sg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".35"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
  <path d="${d} L${W} 34 L0 34 Z" fill="url(#sg)"/><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="1.6" vector-effect="non-scaling-stroke"/><circle cx="${last[0]}" cy="${last[1]}" r="2.2" fill="var(--accent)"/></svg>`;
}
function areaChart(series, { cur, cmp, fmtY = human, h = 210 } = {}){
  // series: [{w, v}] in week order
  const s = series.filter(x => x.v != null); if (s.length < 2) return '<div class="empty">Needs at least two report weeks.</div>';
  const W = 760, H = h, L = 48, R = 14, T = 16, B = 26, mx = Math.max(...s.map(x => x.v)) * 1.08 || 1;
  const x = i => L + i / (s.length - 1) * (W - L - R), y = v => T + (1 - v / mx) * (H - T - B);
  const ticks = [0, .5, 1].map(f => mx / 1.08 * f);
  const d = s.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1)).join(' ');
  const grid = ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${L - 8}" y="${y(t) + 3.5}" text-anchor="end">${fmtY(t)}</text>`).join('');
  const every = Math.ceil(s.length / 9);
  const xl = s.map((p, i) => (i % every === 0 || i === s.length - 1) ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${wk(p.w)}</text>` : '').join('');
  const marks = s.map((p, i) => p.w === cur ? `<circle cx="${x(i)}" cy="${y(p.v)}" r="5" fill="var(--accent)" stroke="var(--bg)" stroke-width="2"/><text x="${x(i)}" y="${y(p.v) - 10}" text-anchor="middle" style="fill:var(--fg);font-weight:700">${fmtY(p.v)}</text>`
    : p.w === cmp ? `<circle cx="${x(i)}" cy="${y(p.v)}" r="4" fill="var(--bg)" stroke="var(--muted)" stroke-width="2"/>` : `<circle cx="${x(i)}" cy="${y(p.v)}" r="2.2" fill="var(--accent)" opacity=".7"/>`).join('');
  return `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="chart"><defs><linearGradient id="ag" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    ${grid}<path d="${d} L${x(s.length - 1)} ${y(0)} L${x(0)} ${y(0)} Z" fill="url(#ag)"/><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2"/>${marks}${xl}</svg></div>`;
}
function heatmap(list, curWeek){
  // GitHub-style: rows = markets, columns = report weeks, cell = radio plays gained in that market that week
  const weeks = list.map(r => r.week), mk = {};
  list.forEach((r, i) => (r.f.markets || []).forEach(([m, p]) => { (mk[m] = mk[m] || Array(list.length).fill(null))[i] = p; }));
  const last = list.findIndex(r => r.week === curWeek), ref = last >= 0 ? last : list.length - 1;
  const rows = Object.entries(mk).filter(([m]) => m && m !== 'Unknown').sort((a, b) => (b[1][ref] || 0) - (a[1][ref] || 0)).slice(0, 9);
  if (!rows.length || list.length < 2) return '<div class="empty">Market history starts with the second report week.</div>';
  const gains = rows.map(([m, arr]) => [m, arr.map((v, i) => (i === 0 || v == null || arr[i - 1] == null) ? null : Math.max(0, v - arr[i - 1]))]);
  const all = gains.flatMap(g => g[1]).filter(v => v != null && v > 0).sort((a, b) => a - b);
  const q = f => all.length ? all[Math.min(all.length - 1, Math.floor(all.length * f))] : 1;
  const lv = v => v == null ? 'na' : v <= 0 ? '' : v <= q(.25) ? 'l1' : v <= q(.5) ? 'l2' : v <= q(.8) ? 'l3' : 'l4';
  const n = weeks.length;
  return `<div class="heat" style="--n:${n}">
    ${gains.map(([m, g]) => `<div class="hr"><span class="m">${esc(m)}</span>${g.map((v, i) => `<span class="cell ${lv(v)} ${weeks[i] === curWeek ? 'cur' : ''}" title="${esc(m)} · ${wk(weeks[i])}: ${v == null ? 'no data' : '+' + fmt(v) + ' plays'}"></span>`).join('')}<span></span></div>`).join('')}
    <div class="hr"><span></span>${weeks.map(w => `<span class="wk">${wk(w)}</span>`).join('')}<span></span></div></div>
    <div class="legend">Less <span class="cell" style="background:var(--h0)"></span><span class="cell" style="background:var(--h1)"></span><span class="cell" style="background:var(--h2)"></span><span class="cell" style="background:var(--h3)"></span><span class="cell" style="background:var(--h4)"></span> More · plays gained per week</div>`;
}
const bars = rows => { if (!rows.length) return '<div class="empty">No data this week.</div>'; const mx = Math.max(...rows.map(r => r[1]), 1);
  return `<div class="bars">${rows.map(([k, v]) => `<div class="barrow"><span class="k">${esc(k)}</span><span class="t"><span class="f" style="display:block;width:${(v / mx * 100).toFixed(1)}%"></span></span><span class="x">${human(v)}</span></div>`).join('')}</div>`; };

/* ---------------- Tracks ---------------- */
function viewTracks(){
  const lw = latestWeek(), songs = S.D.songs;
  const card = s => {
    const sn = snaps(s), last = sn[sn.length - 1], prev = sn[sn.length - 2], F = last && last.f, P = prev && prev.f;
    const fresh = last && last.week === lw;
    const tags = [];
    if (!last) tags.push(`<span class="tag">${s.releaseDate && s.releaseDate > new Date().toISOString().slice(0, 10) ? 'Out ' + esc(s.releaseDate.slice(5).split('-').reverse().join('.')) : 'No report yet'}</span>`);
    else { if (F.new_adds > 0) tags.push(`<span class="tag hot">+${F.new_adds} new station${F.new_adds > 1 ? 's' : ''}</span>`);
      const pct = F.avg_day != null && P && P.avg_day ? (F.avg_day - P.avg_day) / P.avg_day * 100 : null; if (pct != null && pct <= -15) tags.push('<span class="tag warn">Spotify cooling</span>'); if (pct != null && pct >= 5) tags.push('<span class="tag ok">Spotify up</span>'); }
    return `<article class="card glass" data-open="${s.id}" tabindex="0" aria-label="${esc(s.name)}">
      <div class="card-top">${cover(s)}<div class="ttl"><h3>${esc(s.name)}</h3><p>${esc(s.artist)}</p></div>
        <button class="cardact" data-arch="${s.id}" title="${s.archived ? 'Bring back' : 'Archive'}" aria-label="${s.archived ? 'Bring back' : 'Archive'} ${esc(s.name)}">${s.archived ? ICON_RESTORE : ICON_ARCHIVE}</button></div>
      ${`<div class="card-nums"><div class="mini"><div class="l">Radio plays</div><div class="v">${F ? human(F.radio_plays) : '—'}</div>${delta(F && F.radio_plays, P && P.radio_plays)}</div>
        <div class="mini"><div class="l">Spotify / day</div><div class="v">${F ? human(F.avg_day) : '—'}</div>${delta(F && F.avg_day, P && P.avg_day, { pct: true })}</div></div>
        ${spark(sn.slice(-10).map(r => r.f.radio_plays))}`}
      <div class="card-foot"><div class="tags">${tags.join('') || '<span class="tag">—</span>'}</div><span class="mono faint" style="font-size:11px" title="Last update">${last ? esc(updText(lastUpdate(s), true)) : ''}</span></div></article>`;
  };
  const score = s => { const sn = snaps(s), l = sn[sn.length - 1]; return l ? (l.week === lw ? 1e9 : 0) + (l.f.radio_plays || 0) : -1; };
  const active = songs.filter(s => !s.archived).sort((a, b) => score(b) - score(a)), archived = songs.filter(s => s.archived);
  const totalPlays = active.reduce((a, s) => { const sn = snaps(s), l = sn[sn.length - 1]; return a + (l && l.week === lw ? l.f.radio_plays || 0 : 0); }, 0);
  app().innerHTML = `<section class="head"><div><div class="eyebrow">${esc(updText(lastUpdate(null)))} · ${active.length} active · ${fmt(totalPlays)} radio plays</div><h1 class="h1">Tracks</h1></div>
      <div class="row"><button class="btn" id="addTrack">Add track</button><button class="btn primary" data-go="week">Update this week</button></div></section>
    <section class="grid">${active.map(card).join('')}</section>
    ${archived.length ? `<details class="fold" ${S.view.openArch ? 'open' : ''}><summary>Archived · ${archived.length} · not in weekly updates</summary><div class="grid">${archived.map(card).join('')}</div></details>` : ''}`;
  $('#addTrack').onclick = addTrackSheet;
  const fold = $('details.fold'); if (fold) fold.ontoggle = () => { S.view.openArch = fold.open; };
  document.querySelectorAll('[data-open]').forEach(c => { c.onclick = e => { if (!e.target.closest('[data-arch]')) go('t-' + c.dataset.open); }; c.onkeydown = e => { if (e.key === 'Enter') go('t-' + c.dataset.open); }; });
  document.querySelectorAll('[data-arch]').forEach(b => b.onclick = async e => { e.stopPropagation();
    const t = S.D.songs.find(x => x.id === b.dataset.arch); if (!t) return; t.archived = !t.archived; viewTracks();
    try { await saveSongs(`${t.archived ? 'Archive' : 'Restore'} ${t.name}`, t.id); toast(t.archived ? `${t.name} archived · out of weekly updates` : `${t.name} is back in weekly updates`); }
    catch { t.archived = !t.archived; viewTracks(); } });
}
function addTrackSheet(){
  const sc = document.createElement('div'); sc.className = 'scrim';
  sc.innerHTML = `<form class="sheet glass" style="width:min(440px,100%);grid-template-rows:auto auto" aria-label="Add track"><div class="sheet-h"><span class="grow">Add track</span><button class="btn sm" type="button" id="cl">Close</button></div>
    <div class="form"><label>Title, as on Spotify<input id="nt" required autocomplete="off" placeholder="On And On 2026 (Akem Remix Extended)"></label>
      <label>Artist<input id="na" required autocomplete="off" placeholder="Akcent"></label>
      <label>Release date<input id="nr" type="date"></label>
      <div class="row"><button class="btn primary" type="submit">Add</button><span class="note">Songstats links it on the next sync</span></div></div></form>`;
  document.body.appendChild(sc);
  const close = () => sc.remove(); $('#cl', sc).onclick = close; sc.onclick = e => { if (e.target === sc) close(); };
  $('form', sc).onsubmit = async e => { e.preventDefault();
    const name = $('#nt', sc).value.trim(), artist = $('#na', sc).value.trim(); if (!name) return;
    if (S.E.songFor(name) && S.E.norm(S.E.songFor(name).name) === S.E.norm(name)){ toast('That track is already in the list'); return; }
    const id = 't' + Date.now().toString(36);
    S.D.songs.push({ id, name, artist, aliases: [], songstatsId: '', cover: '', releaseDate: $('#nr', sc).value || '', createdWeek: S.E.weekLabelFor(new Date()), archived: false, territories: [], pluggers: [], licensing: [], djpromo: [], notes: '' });
    try { await saveSongs('Add ' + name, id); close(); toast(name + ' added'); go('t-' + id); } catch { S.D.songs.pop(); } };
  setTimeout(() => $('#nt', sc).focus(), 50);
}
const ICON_ARCHIVE = '<svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M0 2.75C0 1.784.784 1 1.75 1h12.5c.966 0 1.75.784 1.75 1.75v1.5A1.75 1.75 0 0 1 15 5.995v7.255A1.75 1.75 0 0 1 13.25 15H2.75A1.75 1.75 0 0 1 1 13.25V5.995A1.75 1.75 0 0 1 0 4.25ZM2.5 6v7.25c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25V6Zm-.75-3.5a.25.25 0 0 0-.25.25v1.5c0 .138.112.25.25.25h12.5a.25.25 0 0 0 .25-.25v-1.5a.25.25 0 0 0-.25-.25ZM6 8.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5A.75.75 0 0 1 6 8.25Z"/></svg>';
const ICON_RESTORE = '<svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M1.705 8.005a.75.75 0 0 1 .834.656 5.5 5.5 0 0 0 9.592 2.97l-1.204-1.204a.25.25 0 0 1 .177-.427h3.646a.25.25 0 0 1 .25.25v3.646a.25.25 0 0 1-.427.177l-1.38-1.38A7.002 7.002 0 0 1 1.05 8.84a.75.75 0 0 1 .656-.834ZM8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.002 7.002 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.5 5.5 0 0 0 8 2.5Z"/></svg>';

/* ---------------- Track ---------------- */
function viewTrack(id){
  const s = S.D.songs.find(x => x.id === id); if (!s) return viewTracks();
  ambient(s.cover);
  const sn = snaps(s), weeks = sn.map(r => r.week).reverse();
  const tab = S.view.tab[id] || 'overview';
  const week = S.view.week[id] && weeks.includes(S.view.week[id]) ? S.view.week[id] : weeks[0];
  const prevOf = w => { const i = weeks.indexOf(w); return weeks[i + 1] || null; };
  let cmp = S.view.cmp[id]; if (cmp === undefined || cmp === week || (cmp && cmp !== 'release' && !weeks.includes(cmp))) cmp = prevOf(week);
  const rel = s.releaseDate ? `Released ${new Date(s.releaseDate + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}` : '';
  const head = `<section class="hero">${cover(s, 'lg')}
    <div class="meta"><div class="eyebrow"><a href="#tracks" style="text-decoration:none">Tracks</a> / ${s.archived ? 'Archived' : 'Active'}${rel ? ' · ' + rel : ''} · ${esc(updText(lastUpdate(s)))}</div>
      <h1 class="t">${esc(s.name)}</h1><div class="a">${esc(s.artist)}</div>
      ${weeks.length ? `<div class="controls"><select class="pill" id="selWeek" aria-label="Report week">${weeks.map(w => `<option ${w === week ? 'selected' : ''} value="${esc(w)}">${esc(w)}</option>`).join('')}</select>
        <span class="vs">vs</span><select class="pill" id="selCmp" aria-label="Compare with">${weeks.filter(w => w !== week).map(w => `<option ${w === cmp ? 'selected' : ''} value="${esc(w)}">${esc(w)}</option>`).join('')}<option value="release" ${cmp === 'release' ? 'selected' : ''}>since release</option><option value="" ${!cmp ? 'selected' : ''}>no comparison</option></select>
        <span class="sp" style="flex:1"></span><button class="btn primary" id="btnPartner"><svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M2.75 14A1.75 1.75 0 0 1 1 12.25v-2.5a.75.75 0 0 1 1.5 0v2.5c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25v-2.5a.75.75 0 0 1 1.5 0v2.5A1.75 1.75 0 0 1 13.25 14Z"/><path d="M7.25 7.689V2a.75.75 0 0 1 1.5 0v5.689l1.97-1.969a.749.749 0 1 1 1.06 1.06l-3.25 3.25a.749.749 0 0 1-1.06 0L4.22 6.78a.749.749 0 1 1 1.06-1.06l1.97 1.969Z"/></svg>Partner report</button></div>` : ''}
    </div></section>`;
  if (!weeks.length){ app().innerHTML = head + `<section class="panel glass"><div class="ph"><h2>No report yet</h2></div><p class="muted">This track gets its first numbers the next time you build a week that includes it.</p></section>` + setupPanel(s); bindSetup(s); return; }
  const A = S.E.analyze(s.name, week, cmp === 'release' ? null : (cmp || null));
  if (cmp === 'release'){ A.prev = { radio_plays: 0, radio_stations: 0, reach: 0, playlists_cur: 0, combined: 0, shazam_rows: 0, tk_views: 0, ig_views: 0, yt_views: 0, avg_day: null }; A.cmpWeek = 'release'; }
  const Ap = cmp && cmp !== 'release' ? S.E.analyze(s.name, cmp, null) : null;
  const tabs = [['overview', 'Overview'], ['radio', 'Radio', A.stations.length], ['servicing', 'Servicing'], ['streaming', 'Streaming & social'], ['setup', 'Setup']];
  app().innerHTML = head + `<nav class="subtabs" role="tablist">${tabs.map(([k, l, n]) => `<button class="subtab" role="tab" data-tab="${k}" aria-selected="${k === tab}">${l}${n ? `<span class="n">${n}</span>` : ''}</button>`).join('')}</nav><div id="tabbody"></div>`;
  const body = { overview: tOverview, radio: tRadio, servicing: tServicing, streaming: tStreaming, setup: () => setupPanel(s) }[tab](s, A, Ap, sn, week, cmp);
  $('#tabbody').innerHTML = body; $('#tabbody').style.display = 'grid'; $('#tabbody').style.gap = '14px';
  if (tab === 'setup') bindSetup(s);
  $('#selWeek').onchange = e => { S.view.week[id] = e.target.value; S.view.cmp[id] = undefined; viewTrack(id); };
  $('#selCmp').onchange = e => { S.view.cmp[id] = e.target.value || null; viewTrack(id); };
  $('#btnPartner').onclick = () => partnerSheet(s, week);
  document.querySelectorAll('.subtab').forEach(b => b.onclick = () => { S.view.tab[id] = b.dataset.tab; viewTrack(id); });
  if (tab === 'radio') bindStations(A, Ap, id);
}

function kpi(l, v, d, sub){ return `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="d">${d || ''}${sub ? `<span>${sub}</span>` : ''}</div></div>`; }
function rr(sv){ return sv && sv.contactsOk && sv.mode !== 'none' && sv.contacted ? sv.playing / sv.contacted * 100 : null; }

function pillar(label, state, ok, value, sub){
  return `<div class="pill-t"><div class="k">${label}<span class="st ${ok ? 'ok' : 'warn'}">${esc(state)}</span></div><div class="v">${value}</div><div class="s">${sub || '&nbsp;'}</div></div>`;
}
function tOverview(s, A, Ap, sn, week, cmp){
  const F = A.F, P = A.prev, V = A.read.verdicts, vs = vsLabel(cmp);
  const r = rr(A.servicing), rp = Ap ? rr(Ap.servicing) : null;
  const kp = `<section class="kpis glass">
    ${kpi('Radio plays', human(F.radio_plays), delta(F.radio_plays, P && P.radio_plays), vs)}
    ${kpi('Stations', F.radio_stations != null ? fmt(F.radio_stations) : '—', delta(F.radio_stations, P && P.radio_stations), vs)}
    ${kpi('New stations', fmt(F.new_adds || 0), F.new_major_n ? `<span class="delta up">${F.new_major_n} priority</span>` : '', 'first play ≤ 7 days')}
    ${kpi('Spotify / day', human(F.avg_day), delta(F.avg_day, P && P.avg_day, { pct: true }), vs)}
    ${kpi('Response rate', r == null ? '—' : r.toFixed(0) + '%', r != null && rp != null ? `<span class="delta ${r > rp ? 'up' : r < rp ? 'dn' : 'fl'}">${r >= rp ? '+' : '−'}${Math.abs(r - rp).toFixed(0)} pts</span>` : '', A.servicing && A.servicing.contacted ? `${A.servicing.playing}/${A.servicing.contacted} mailed` : 'nothing sent')}
    ${kpi('Playlist reach', human(F.reach), delta(F.reach, P && P.reach), F.playlists_total ? `${F.playlists_total} playlists` : '')}
  </section>`;
  const topShz = (F.shazam || []).slice().sort((a, b) => (parseInt(String(a.peak).replace('#', '')) || 999) - (parseInt(String(b.peak).replace('#', '')) || 999))[0];
  const topMk = (F.markets || []).find(m => S.E.norm(m[0]) !== S.E.norm(S.E.HOME_MARKET));
  const status = `<section class="pillars glass">
    ${pillar('Radio', V.radio.verdict, V.radio.badge === 'ok', `${human(F.radio_plays)}<small> plays</small>`, topMk ? `Top abroad: ${esc(topMk[0])} · ${human(topMk[1])}` : 'Home market only')}
    ${pillar('Streaming', V.streaming.verdict, V.streaming.badge === 'ok', `${human(F.avg_day)}<small> / day</small>`, `${fmt(F.playlists_cur)} playlists · ${(F.dropped || []).length} dropped`)}
    ${pillar('Shazam', V.shazam.verdict, V.shazam.badge === 'ok', `${fmt(F.shazam_rows || 0)}<small> charts</small>`, topShz ? `Peak: ${esc(String(topShz.name).split(' - ')[0])} ${esc(topShz.peak)}` : 'Not charting')}
    ${pillar('Social', V.social.verdict, V.social.badge === 'ok', `${human((F.tk_views || 0) + (F.ig_views || 0) + (F.yt_sh_views || 0))}<small> short-form</small>`, `TikTok ${human(F.tk_views)} · IG ${human(F.ig_views)}`)}
  </section>`;
  const flags = [];
  A.read.checks.forEach(c => flags.push(`<span class="flag bad" title="${esc(c)}">Data check: ${esc(c.replace(/^[^:]*:\s*/, '').slice(0, 70))}</span>`));
  if (F.radio_old) flags.push(`<span class="flag">Radio carried from ${esc(wk(F.radio_old))}</span>`);
  if (F.songstats_old) flags.push(`<span class="flag">Songstats carried from ${esc(wk(F.songstats_old))}</span>`);
  if (F.legacy) flags.push(`<span class="flag">Imported week · top 60 stations</span>`);
  const flagRow = flags.length ? `<div class="flags">${flags.join('')}</div>` : '';
  const series = sn.map(r => ({ w: r.week, v: r.f.radio_plays }));
  const charts = `<section class="cols"><div class="panel glass c7"><div class="ph"><h2>Radio plays</h2><span class="s">cumulative · by report week</span></div>${areaChart(series, { cur: week, cmp })}</div>
    <div class="panel glass c5"><div class="ph"><h2>Activity by market</h2><span class="s">plays gained per week</span></div>${heatmap(sn, week)}</div></section>`;
  const I = A.insights;
  const expand = [].concat(
    I.send.map(m => ['send', m.name, '', m.plays, `${m.withContact} contacts`]),
    I.push.map(x => ['push', (x.tier === 1 || x.tier === 2 ? '★ ' : '') + x.station, x.country, x.plays, 'new this week']),
    I.find.map(x => ['find', x.station, x.country, x.plays, 'not on list']),
    I.outside.map(o => ['build', o.name, '', null, 'Shazam #' + o.peak]));
  const ACT = { send: 'Send', push: 'Push', find: 'Find contact', build: 'Build list' };
  const tbl = (head, rows) => rows.length ? `<div class="tw"><table class="fixed"><thead><tr>${head.map(h => `<th class="${h[1] || ''}">${h[0]}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '<div class="empty">—</div>';
  const moves = `<section class="moves">
    <div class="panel glass move"><div class="ph"><h2><span class="i">01</span>Expand</h2><span class="s">${expand.length}</span></div>
      ${tbl([['Action'], ['Where'], ['Plays', 'r']], expand.slice(0, 12).map(([a, n, c, p, note]) => `<tr><td><span class="act ${a}">${ACT[a]}</span></td><td><b>${esc(n)}</b><span class="sub">${esc([c, note].filter(Boolean).join(' · '))}</span></td><td class="r num">${p == null ? '—' : fmt(p)}</td></tr>`))}</div>
    <div class="panel glass move"><div class="ph"><h2><span class="i">02</span>Follow up</h2><span class="s">${I.follow.length}</span></div>
      ${tbl([['Station'], ['Type', 'r']], I.follow.slice(0, 12).map(f => `<tr><td><b>${esc(f.station)}</b><span class="sub">${esc(f.country)}</span></td><td class="r muted">${esc(f.type || '—')}</td></tr>`))}</div>
    <div class="panel glass move"><div class="ph"><h2><span class="i">03</span>Streaming</h2><span class="s">${esc(V.streaming.verdict)}</span></div>
      ${tbl([['Metric'], ['Now', 'r'], ['Change', 'r']], [
        `<tr><td>Spotify / day</td><td class="r num">${human(F.avg_day)}</td><td class="r">${delta(F.avg_day, P && P.avg_day, { pct: true })}</td></tr>`,
        `<tr><td>Playlists now</td><td class="r num">${fmt(F.playlists_cur)}</td><td class="r">${delta(F.playlists_cur, P && P.playlists_cur)}</td></tr>`,
        `<tr><td>Playlist reach</td><td class="r num">${human(F.reach)}</td><td class="r">${delta(F.reach, P && P.reach)}</td></tr>`,
        `<tr><td>Editorial</td><td class="r num">${fmt(F.editorial_cur || 0)}</td><td class="r"></td></tr>`,
        ...(F.dropped || []).slice(0, 4).map(p => `<tr><td><span class="act find">Re-pitch</span> ${esc(p.name)}</td><td class="r num">${human(p.followers)}</td><td class="r muted mono" style="font-size:11px">${esc(p.removed)}</td></tr>`)])}</div>
  </section>`;
  return kp + status + flagRow + charts + moves;
}

function tRadio(s, A, Ap, sn, week){
  const F = A.F;
  const nw = (F.new_major || []).concat(F.new_minor || []);
  const air = (A.airplay || []).filter(a => a.peak).sort((a, b) => (parseInt(a.peak) || 999) - (parseInt(b.peak) || 999));
  const now = (F.airplay || []).map(([c, p]) => [S.E.rmName(c), p]);
  return `<section class="cols">
    <div class="panel glass c5"><div class="ph"><h2>On air in</h2><span class="s">radio plays to date</span></div>${bars((F.markets || []).slice(0, 10))}</div>
    <div class="panel glass c7"><div class="ph"><h2>New on air this week</h2><span class="s">${nw.length} station${nw.length === 1 ? '' : 's'} · first play in the last 7 days</span></div>
      ${nw.length ? `<div class="tw"><table><thead><tr><th>Station</th><th>Market</th><th class="r">First play</th><th class="r">Plays</th></tr></thead><tbody>${nw.slice(0, 14).map(x => `<tr><td>${x.tier === 1 || x.tier === 2 ? '<span class="star">★</span> ' : ''}${esc(x.station)}</td><td class="muted">${esc(x.country)}</td><td class="r num muted">${esc(x.first || '')}</td><td class="r num">${fmt(x.plays)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No first plays this week.</div>'}</div>
    <div class="panel glass c12"><div class="ph"><h2>Airplay charts</h2><span class="s">Radiomonitor · this week and best positions</span></div>
      ${now.length ? `<div class="row" style="margin-bottom:12px">${now.map(([m, p]) => `<span class="chip"><b>#${p}</b> ${esc(m)}</span>`).join('')}</div>` : ''}
      ${air.length ? `<div class="tw"><table><thead><tr><th>Market</th><th class="r">Now</th><th class="r">Peak</th><th class="r">Weeks</th><th class="r">Chart</th></tr></thead><tbody>${air.map(a => `<tr><td>${esc(S.E.rmName(a.market))}</td><td class="r num">${esc(a.current)}</td><td class="r num"><b>#${esc(a.peak)}</b></td><td class="r num muted">${esc(a.weeks)}</td><td class="r num muted">Top ${esc(a.tier)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No airplay chart positions recorded.</div>'}</div>
    <div class="panel glass c12" id="stpanel"><div class="ph"><h2>All stations</h2><span class="s" id="stcount"></span></div>${stationFilters(A, Ap)}
      <div class="tw"><table id="sttable" class="sortable-own"><thead><tr>${ST_COLS.filter(c => c[0] !== 'gain' || Ap).map(([k, l, r]) => `<th${r ? ' class="r"' : ''} data-sk="${k}" aria-sort="none">${l}</th>`).join('')}</tr></thead><tbody></tbody></table></div>
      <p class="note">★ priority station in its market · click a column to sort, again to reverse</p></div></section>`;
}

/* ---- All stations: exact filters + sort on every column ---- */
const ST_COLS = [['station', 'Station'], ['country', 'Market'], ['source', 'Source'], ['mailed', 'Mailed'], ['first', 'First play', 1], ['plays', 'Plays', 1], ['gain', 'Change', 1]];
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function dayMonth(t){ const m = String(t || '').match(/(\d{1,2})\s+([A-Za-z]{3})/); if (!m || MON[m[2].toLowerCase()] == null) return null;   // "08 Jun", no year: never later than today
  const now = new Date(), d = new Date(now.getFullYear(), MON[m[2].toLowerCase()], +m[1]); if (d - now > 7 * 864e5) d.setFullYear(d.getFullYear() - 1); return +d; }
function stationRows(A, Ap){
  const prev = new Map(((Ap && !(Ap.F && Ap.F.legacy)) ? Ap.stations : []).map(x => [S.E.norm(x.station) + '|' + S.E.norm(x.country), x.plays || 0]));
  return A.stations.map(x => ({ ...x, prio: x.tier === 1 || x.tier === 2, home: x.source === 'home', mailed: x.mailed ? 'yes' : x.contacted ? 'list' : 'no', firstT: dayMonth(x.first),
    gain: Ap ? (x.plays || 0) - (prev.get(S.E.norm(x.station) + '|' + S.E.norm(x.country)) || 0) : null }));
}
function stView(){ return S.view.st = S.view.st || { q: '', market: '', source: '', mailed: '', prio: false, isNew: false, abroad: false, sort: 'plays', dir: -1 }; }
function stationFilters(A, Ap){
  const v = stView(), rows = stationRows(A, Ap), cnt = {};
  rows.forEach(x => cnt[x.country] = (cnt[x.country] || 0) + 1);
  const mk = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || a.localeCompare(b));
  if (v.market && !cnt[v.market]) v.market = '';
  const srcs = [['', 'All sources']].concat(Object.entries(SRC).map(([k, [l]]) => [k, l]), [['home', 'Home market']]);
  const chip = (k, l) => `<button class="toggle ${v[k] ? 'on' : ''}" data-stf="${k}">${l}</button>`;
  return `<div class="row stbar"><input class="search" id="stq" placeholder="Station or market" aria-label="Search stations" value="${esc(v.q)}">
    <select class="pill" id="stMarket" aria-label="Market"><option value="">All markets (${mk.length})</option>${mk.map(m => `<option value="${esc(m)}" ${m === v.market ? 'selected' : ''}>${esc(m)} · ${cnt[m]}</option>`).join('')}</select>
    <select class="pill" id="stSource" aria-label="Source">${srcs.map(([k, l]) => `<option value="${k}" ${k === v.source ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <select class="pill" id="stMailed" aria-label="Mailed by us">${[['', 'Mailed or not'], ['yes', 'Mailed for this track'], ['list', 'On our list, territory not sent'], ['no', 'Not on our list']].map(([k, l]) => `<option value="${k}" ${k === v.mailed ? 'selected' : ''}>${l}</option>`).join('')}</select>
    ${chip('prio', '★ Priority')}${chip('isNew', 'New this week')}${chip('abroad', 'Abroad only')}
    <button class="btn sm" id="stReset">Reset</button></div>`;
}
function renderStations(A, Ap){
  const v = stView(), q = S.E.norm(v.q), tb = $('#sttable tbody'); if (!tb) return;
  let rows = stationRows(A, Ap).filter(x => (!q || S.E.norm(x.station + ' ' + x.country + ' ' + (x.location || '')).includes(q))
    && (!v.market || x.country === v.market) && (!v.source || x.source === v.source) && (!v.mailed || v.mailed === x.mailed)
    && (!v.prio || x.prio) && (!v.isNew || x.isNew) && (!v.abroad || !x.home));
  const key = { station: x => S.E.norm(x.station), country: x => S.E.norm(x.country) + ' ' + S.E.norm(x.location || ''), source: x => x.source || '', mailed: x => ({ yes: 2, list: 1, no: 0 })[x.mailed],
    first: x => x.firstT, plays: x => x.plays || 0, gain: x => x.gain }[v.sort] || (x => x.plays || 0);
  rows.sort((a, b) => { const ka = key(a), kb = key(b); if (ka == null && kb == null) return 0; if (ka == null) return 1; if (kb == null) return -1;   // blanks always last
    return (ka < kb ? -1 : ka > kb ? 1 : 0) * v.dir || (b.plays || 0) - (a.plays || 0); });
  const src = x => x.source === 'home' ? '<span class="faint">home</span>' : SRC[x.source] ? `<i class="sw" style="background:${SRC[x.source][1]}"></i>${SRC[x.source][0]}` : '—';
  tb.innerHTML = rows.map(x => `<tr><td>${x.prio ? '<span class="star">★</span> ' : ''}${esc(x.station)}${x.isNew ? ' <span class="tag hot">new</span>' : ''}</td>
    <td>${esc(x.country)}${(l => l ? `<div class="faint" style="font-size:11px">${esc(l)}</div>` : '')(String(x.location || '').replace(' · ' + x.country, '').replace(x.country, '').trim())}</td><td>${src(x)}</td><td class="muted">${{ yes: 'yes', list: '<span class="faint" title="On our contact list, but this territory is not marked Sent in Setup">on list</span>', no: '—' }[x.mailed]}</td>
    <td class="r num muted">${esc(x.first || '')}</td><td class="r num">${fmt(x.plays)}</td>${Ap ? `<td class="r num">${x.gain ? `<span class="delta ${x.gain > 0 ? 'up' : 'dn'}">${x.gain > 0 ? '+' : '−'}${fmt(Math.abs(x.gain))}</span>` : '<span class="faint">—</span>'}</td>` : ''}</tr>`).join('')
    || `<tr><td colspan="${Ap ? 7 : 6}" class="empty">No station matches these filters.</td></tr>`;
  const all = A.stations.length, plays = rows.reduce((t, x) => t + (x.plays || 0), 0);
  $('#stcount').textContent = `${rows.length === all ? all + ' stations' : `${rows.length} of ${all} stations`} · ${fmt(plays)} plays`;
  document.querySelectorAll('#sttable th[data-sk]').forEach(th => th.setAttribute('aria-sort', th.dataset.sk === v.sort ? (v.dir > 0 ? 'ascending' : 'descending') : 'none'));
}
function bindStations(A, Ap, id){
  if (!$('#sttable')) return;
  const v = stView(), go = () => renderStations(A, Ap);
  $('#stq').oninput = e => { v.q = e.target.value; go(); };
  $('#stMarket').onchange = e => { v.market = e.target.value; if (v.market && v.abroad){ v.abroad = false; $('[data-stf="abroad"]').classList.remove('on'); } go(); };   // a market wins over Abroad only
  $('#stSource').onchange = e => { v.source = e.target.value; go(); };
  $('#stMailed').onchange = e => { v.mailed = e.target.value; go(); };
  document.querySelectorAll('[data-stf]').forEach(b => b.onclick = () => { const k = b.dataset.stf; v[k] = !v[k]; b.classList.toggle('on', v[k]);
    if (k === 'abroad' && v.abroad && v.market && S.E.ctryKey(v.market) === S.E.ctryKey(S.E.HOME_MARKET)){ v.market = ''; $('#stMarket').value = ''; } go(); });
  $('#stReset').onclick = () => { S.view.st = null; viewTrack(id); };
  document.querySelectorAll('#sttable th[data-sk]').forEach(th => th.onclick = () => { const k = th.dataset.sk;
    if (v.sort === k) v.dir = -v.dir; else { v.sort = k; v.dir = ['station', 'country', 'source'].includes(k) ? 1 : -1; } go(); });
  go();
}

const SRC = { us: ['Us', 'var(--up)'], usplug: ['Us + radio plugger', 'var(--accent)'], plug: ['Radio plugger', 'var(--pink)'],
  shared: ['Us + licensing', 'var(--green-brand)'], partner: ['Licensing partner', 'var(--info)'], organic: ['Organic', 'var(--faint)'] };
const SRC_RULE = { us: 'Mailed by us (on our list, territory sent)', usplug: 'Mailed by us · plugger works the market · first play after the plugger started',
  plug: 'Not mailed · plugger works the market · first play after the plugger started', shared: 'Mailed by us · licensing partner active · cannot be split',
  partner: 'Not mailed · licensing partner active in market', organic: 'Not mailed · no plugger or licensing behind it' };
function tServicing(s, A){
  const SV = A.servicing, AT = A.attribution;
  if (!SV || !SV.contactsOk) return `<section class="panel glass"><div class="ph"><h2>Servicing</h2></div><div class="empty">No contact list loaded.</div></section>`;
  const r = rr(SV);
  const k = `<section class="kpis glass" style="grid-template-columns:repeat(4,1fr)">
    ${kpi('Territories sent', fmt(SV.sentCount), '', SV.planned.length ? `${SV.planned.length} planned` : '')}
    ${kpi('Stations mailed', fmt(SV.contacted), '', 'on our list')}
    ${kpi('Playing', fmt(SV.playing), SV.newPlaying ? `<span class="delta up">+${SV.newPlaying} new</span>` : '', `${fmt(SV.plays)} plays`)}
    ${kpi('Response rate', r == null ? '—' : r.toFixed(0) + '%', '', 'mailed → on air')}</section>`;
  const tot = AT.total || 0, pc = v => tot ? (v / tot * 100) : 0;
  const mk = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([m, p]) => `${esc(m)} ${human(p)}`).join(', ');
  const hasPlug = (AT.pluggers || []).length || AT.usplug || AT.plug, hasLic = (AT.licensed || []).length || AT.shared || AT.partner;
  const rowsA = [['us', ''], ...(hasPlug ? [['usplug', mk(AT.usplugMarkets || {})], ['plug', mk(AT.plugMarkets || {})]] : []),
    ...(hasLic ? [['shared', mk(AT.sharedMarkets)], ['partner', mk(AT.partnerMarkets)]] : []), ['organic', '']];
  const attr = `<section class="panel glass"><div class="ph"><h2>Where the radio abroad comes from</h2><span class="s">${fmt(tot)} plays outside ${esc(S.E.HOME_MARKET)}</span></div>
    <div class="stack">${rowsA.map(([b]) => AT[b] ? `<span style="width:${pc(AT[b]).toFixed(2)}%;background:${SRC[b][1]}" title="${SRC[b][0]}"></span>` : '').join('')}</div>
    <div class="tw"><table class="fixed"><thead><tr><th>Source</th><th>Rule</th><th class="r">Plays</th><th class="r">Share</th><th>Markets</th></tr></thead><tbody>
      ${rowsA.map(([b, m]) => `<tr><td><i class="sw" style="background:${SRC[b][1]}"></i><b>${SRC[b][0]}</b></td><td class="muted">${SRC_RULE[b]}</td><td class="r num">${fmt(AT[b])}</td><td class="r num">${pc(AT[b]).toFixed(0)}%</td><td class="muted" style="font-size:12px">${m || '—'}</td></tr>`).join('')}
    </tbody></table></div>
    ${(AT.pluggers || []).length ? `<div class="flags">${AT.pluggers.map(p => `<span class="flag">Radio plugger · ${esc(p.name)}${p.who ? ' (' + esc(p.who) + ')' : ''} · from ${esc(p.since)}${p.status === 'ended' ? ' · ended' : ''}</span>`).join('')}</div>` : ''}
    ${AT.overlap.length ? `<div class="flags"><span class="flag warn">Sent + licensed: ${esc(AT.overlap.join(', '))} · not separable</span></div>` : ''}</section>`;
  const rows = SV.rows || [];
  const chan = t => t.licensed ? `<span class="act shared">Direct + ${esc(t.licensed)}</span>` : esc(t.channel);
  const table = `<section class="panel glass"><div class="ph"><h2>By territory</h2><span class="s">${rows.length} with contacts</span></div>
    ${rows.length ? `<div class="tw"><table><thead><tr><th>Territory</th><th>Wave</th><th>Channel</th><th class="r">Mailed</th><th class="r">Playing</th><th style="width:18%">Conversion</th><th class="r">Plays</th></tr></thead><tbody>
    ${rows.map(t => `<tr><td><b>${esc(t.name)}</b></td><td class="muted">${esc(t.wave)}</td><td>${chan(t)}</td><td class="r num">${t.contacted}</td><td class="r num">${t.playing}</td><td><div class="conv"><i style="width:${t.contacted ? (t.playing / t.contacted * 100).toFixed(0) : 0}%"></i></div></td><td class="r num">${fmt(t.plays)}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">No territory marked as sent. Set it in Setup.</div>'}
    ${SV.noContacts.length || SV.planned.length ? `<div class="flags">${SV.noContacts.length ? `<span class="flag bad">Sent, no contacts: ${esc(SV.noContacts.join(', '))}</span>` : ''}${SV.planned.length ? `<span class="flag">Planned: ${esc(SV.planned.join(', '))}</span>` : ''}</div>` : ''}</section>`;
  const leg = A.F.legacy ? `<div class="flags"><span class="flag">Imported week · top 60 stations · response rate undercounted</span></div>` : '';
  const acts = (s.actions || []).filter(a => a.action).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const actPanel = `<section class="panel glass"><div class="ph"><h2>Extra actions</h2><span class="s">${acts.length || 'none yet · add them in Setup'}</span></div>
    ${acts.length ? `<div class="tw"><table class="fixed"><thead><tr><th>Date</th><th>Territory</th><th>What we did</th><th class="r">Status</th></tr></thead><tbody>${acts.map(a => `<tr><td class="num muted" style="white-space:nowrap">${esc(a.date ? dFmt(a.date) : wk(a.week))}</td><td><b>${esc(a.country || '—')}</b></td><td>${esc(a.action)}</td><td class="r"><span class="act ${a.status === 'planned' ? 'find' : 'push'}">${esc(a.status || 'done')}</span></td></tr>`).join('')}</tbody></table></div>` : ''}</section>`;
  return k + leg + attr + table + actPanel;
}

function tStreaming(s, A, Ap, sn, week, cmp){
  const F = A.F, P = A.prev, vs = vsLabel(cmp);
  const k = `<section class="kpis glass">
    ${kpi('Spotify / day', human(F.avg_day), delta(F.avg_day, P && P.avg_day, { pct: true }), vs)}
    ${kpi('Streams', human(F.combined), delta(F.combined, P && P.combined), 'Spotify + YouTube')}
    ${kpi('Playlists', `${fmt(F.playlists_cur)}<span class="faint" style="font-size:15px"> / ${fmt(F.playlists_total)}</span>`, delta(F.playlists_cur, P && P.playlists_cur), 'current / ever')}
    ${kpi('Shazam charts', fmt(F.shazam_rows || 0), delta(F.shazam_rows, P && P.shazam_rows), 'charting now')}
    ${kpi('TikTok views', human(F.tk_views), delta(F.tk_views, P && P.tk_views), F.tk_vids ? fmt(F.tk_vids) + ' videos' : '')}
    ${kpi('YouTube views', human(F.yt_views), delta(F.yt_views, P && P.yt_views), F.yt_sh_views ? human(F.yt_sh_views) + ' in Shorts' : '')}</section>`;
  const pl = (F.playlists || []), dr = (F.dropped || []);
  return k + `<section class="cols"><div class="panel glass c7"><div class="ph"><h2>Spotify streams per day</h2><span class="s">7-day average, Spotify for Artists</span></div>${areaChart(sn.map(r => ({ w: r.week, v: r.f.avg_day })), { cur: week, cmp })}</div>
    <div class="panel glass c5"><div class="ph"><h2>Shazam</h2><span class="s">chart · now · peak</span></div>${(F.shazam || []).length ? `<ul class="list">${F.shazam.map(z => `<li><span class="x"><b>${esc(z.name)}</b><span>${esc(z.type)} · ${esc(z.days)} days</span></span><span class="r">${z.now ? '#' + esc(z.now) + ' now · ' : ''}peak ${esc(z.peak)}</span></li>`).join('')}</ul>` : '<div class="empty">Not on Shazam charts.</div>'}</div>
    <div class="panel glass c7"><div class="ph"><h2>On playlists</h2><span class="s">by followers</span></div>${pl.length ? `<div class="tw"><table><thead><tr><th>Playlist</th><th>Curator</th><th class="r">Position</th><th class="r">Followers</th></tr></thead><tbody>${pl.map(p => `<tr><td>${/^spotify$/i.test(p.owner) ? '<span class="star">★</span> ' : ''}${esc(p.name)}</td><td class="muted">${esc(p.owner)}</td><td class="r num muted">${esc(p.pos)}</td><td class="r num">${human(p.followers)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No playlists with followers.</div>'}</div>
    <div class="panel glass c5"><div class="ph"><h2>Dropped from</h2><span class="s">worth a re-pitch</span></div>${dr.length ? `<ul class="list">${dr.map(p => `<li><span class="x"><b>${esc(p.name)}</b><span>${esc(p.owner)} · since ${esc(p.removed)}</span></span><span class="r">${human(p.followers)}</span></li>`).join('')}</ul>` : '<div class="empty">No drops.</div>'}</div>
    <div class="panel glass c12"><div class="ph"><h2>Social</h2><span class="s">views to date</span></div>${bars([['TikTok', F.tk_views || 0], ['Instagram', F.ig_views || 0], ['YouTube', F.yt_views || 0], ['YouTube Shorts', F.yt_sh_views || 0]])}</div></section>`;
}

/* ---- setup (territories, pluggers, licensing) ---- */
/* pluggers, licensing, DJ promo: same model as the old app */
const DEALS = {
  actions: { title: 'Extra actions', add: 'Add action', list: '', status: ['done', 'planned'], stamp: 'week',
    cols: [['country', 'Territory', 'countries'], ['action', 'What we did', ''], ['date', 'Date', '', 'date']], hint: 'e.g. Reminder after the YouTube results · second mailout to CHR stations' },
  pluggers: { title: 'Pluggers', add: 'Add plugger', list: 'pluggers', status: ['shown', 'planning to show', 'active', 'ended'], stamp: 'since',
    cols: [['region', 'Territory', 'countries'], ['name', 'Plugger', 'pluggers'], ['feedback', 'Feedback', '']],
    hint: '“active” or “ended” credits the plugger: stations in that territory whose first play is from the Since week on count as Radio plugger.' },
  licensing: { title: 'Licensing', add: 'Add licensing', list: 'licensors', status: ['shown', 'planning to show', 'sent', 'started', 'stopped'], stamp: 'week',
    cols: [['country', 'Territory', 'countries'], ['company', 'Company', 'licensors'], ['note', 'Note', '']], hint: '“started” counts as an active partner. Use “Russia + CIS” or “WW” for worldwide.' },
  djpromo: { title: 'DJ promo', add: 'Add DJ pool', list: 'djpools', status: ['shown', 'planning to show', 'promo started', 'promo ended'], stamp: 'since',
    cols: [['pool', 'DJ pool', 'djpools'], ['countries', 'Countries', 'countries']] },
};
function dealTable(s, kind){
  const D = DEALS[kind], rows = s[kind] = s[kind] || [];
  const val = (r, k) => Array.isArray(r[k]) ? r[k].join(', ') : (r[k] || '');
  return `<section class="panel glass"><div class="ph"><h2>${D.title}</h2><span class="s">${rows.length || 'none'}</span></div>
    ${rows.length ? `<div class="tw"><table class="deals"><thead><tr>${D.cols.map(c => `<th>${c[1]}</th>`).join('')}<th>Status</th>${kind === 'actions' ? '' : '<th>Since</th>'}<th></th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr>${D.cols.map(([k, , dl, type]) => `<td${k === 'action' ? ' class="wide"' : ''}><input class="cell-in" ${type ? `type="${type}"` : ''} data-deal="${kind}:${i}:${k}" value="${esc(val(r, k))}" ${dl ? `list="dl-${dl}"` : ''} aria-label="${k}"></td>`).join('')}
      <td><select class="pill sm" data-deal="${kind}:${i}:status" aria-label="Status">${D.status.map(o => `<option ${o === (r.status || 'shown') ? 'selected' : ''}>${o}</option>`).join('')}</select></td>
      ${kind === 'actions' ? '' : `<td><input class="cell-in since" type="week" data-stamp="${kind}:${i}" value="${esc(/^\d{4}-W\d{2}$/.test(weekId(r[D.stamp] || '')) ? weekId(r[D.stamp]) : '')}" aria-label="Since" title="Since which week"></td>`}
      <td><button class="toggle" data-deal-rm="${kind}:${i}" aria-label="Remove">×</button></td></tr>`).join('')}
    </tbody></table></div>` : ''}
    <div class="row" style="margin-top:10px"><button class="btn sm" data-deal-add="${kind}">+ ${D.add}</button>${D.hint ? `<span class="note">${D.hint}</span>` : ''}</div></section>`;
}
function dataLists(){
  const L = S.D.lists || {}, opt = a => (a || []).map(x => `<option value="${esc(x)}">`).join('');
  return `<datalist id="dl-countries">${opt(S.E.COUNTRIES.concat(['Russia + CIS', 'WW']))}</datalist><datalist id="dl-pluggers">${opt(L.pluggers)}</datalist><datalist id="dl-licensors">${opt(L.licensors)}</datalist><datalist id="dl-djpools">${opt(L.djpools)}</datalist>`;
}
// setup edits save themselves 1.5 s after the last change: one commit per burst of edits
let _saveT = null;
function autosave(s){ clearTimeout(_saveT); touch(s.id); const b = $('#btnSave'); if (b) b.textContent = 'Saving…';
  _saveT = setTimeout(async () => { try { await saveSongs(`Update ${s.name} setup`, s.id); const b2 = $('#btnSave'); if (b2) b2.textContent = 'Saved'; } catch {} }, 1500); }
function bindDeals(s, re){
  document.querySelectorAll('[data-deal]').forEach(x => x.onchange = () => { const [kind, i, k] = x.dataset.deal.split(':');
    const r = s[kind][+i]; r[k] = k === 'countries' ? x.value.split(',').map(v => v.trim()).filter(Boolean) : x.value.trim(); autosave(s); });
  // "Since" starts at the week the row was added and can be moved to any week
  document.querySelectorAll('[data-stamp]').forEach(x => x.onchange = () => { const [kind, i] = x.dataset.stamp.split(':'), m = x.value.match(/^(\d{4})-W(\d{2})$/);
    s[kind][+i][DEALS[kind].stamp] = m ? `Week ${+m[2]} ${m[1]}` : ''; autosave(s); });
  document.querySelectorAll('[data-deal-rm]').forEach(b => b.onclick = () => { const [kind, i] = b.dataset.dealRm.split(':'); s[kind].splice(+i, 1); re(); });
  document.querySelectorAll('[data-deal-add]').forEach(b => b.onclick = () => { const kind = b.dataset.dealAdd, D = DEALS[kind], r = { status: 'shown' };
    D.cols.forEach(([k]) => r[k] = k === 'countries' ? [] : k === 'date' ? new Date().toISOString().slice(0, 10) : ''); r[D.stamp] = S.E.weekLabelFor(new Date()); if (kind === 'actions') r.status = 'done'; (s[kind] = s[kind] || []).push(r); re();
    setTimeout(() => { const ins = document.querySelectorAll(`[data-deal^="${kind}:${s[kind].length - 1}:"]`); if (ins[0]) ins[0].focus(); }, 30); });
}
// names typed in the deal tables join the suggestion lists
function learnLists(){
  const L = S.D.lists = S.D.lists || {}; let changed = false;
  const add = (key, v) => { v = String(v || '').trim(); if (!v) return; L[key] = L[key] || []; if (!L[key].some(x => x.toLowerCase() === v.toLowerCase())){ L[key].push(v); changed = true; } };
  for (const s of S.D.songs){ (s.pluggers || []).forEach(p => add('pluggers', p.name)); (s.licensing || []).forEach(l => add('licensors', l.company)); (s.djpromo || []).forEach(d => add('djpools', d.pool)); }
  return changed;
}
function setupPanel(s){
  const T = s.territories || [];
  const status = (opts, v) => opts.map(o => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('');
  const WV = [[1, 'Wave 1'], [2, 'Wave 2'], [3, 'Extra']];
  const order = T.map((t, i) => [t, i]).sort((a, b) => ((a[0].wave || 1) - (b[0].wave || 1)) || a[0].name.localeCompare(b[0].name));
  return dataLists() + `<section class="panel glass" id="setup"><div class="ph"><h2>Territories</h2><span class="s">${T.filter(t => t.sent).length} sent of ${T.length} · sent ones count for the response rate</span></div>
    ${T.length ? `<div class="tw"><table class="deals"><thead><tr><th>Territory</th><th>Wave</th><th>Sent</th><th></th></tr></thead><tbody>
    ${order.map(([t, i]) => `<tr><td><b>${esc(t.name)}</b></td>
      <td><span class="seg wave" role="group" aria-label="Wave for ${esc(t.name)}">${WV.map(([w, l]) => `<button data-wave="${i}:${w}" class="${(t.wave || 1) === w ? 'on' : ''}">${l}</button>`).join('')}</span></td>
      <td><button class="toggle ${t.sent ? 'on' : ''}" data-sent="${i}">${t.sent ? '✓ Sent' : 'Not sent'}</button></td>
      <td class="r"><button class="toggle" data-rm="${i}" aria-label="Remove ${esc(t.name)}">×</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">No territories yet.</div>'}
    <div class="row" style="margin-top:10px"><select class="pill" id="addTerr" aria-label="Add territory"><option value="">+ Add territory</option>${S.E.COUNTRIES.filter(c => !T.some(t => t.name === c)).map(c => `<option>${esc(c)}</option>`).join('')}</select></div></section>
  ${dealTable(s, 'actions')}${dealTable(s, 'pluggers')}${dealTable(s, 'licensing')}${dealTable(s, 'djpromo')}
  <section class="panel glass"><div class="ph"><h2>Track</h2><span class="s">a new name keeps every past week and still matches files that use the old one</span></div>
    <div class="row" style="margin-bottom:10px"><label class="note" for="tname">Name</label><input id="tname" class="search" style="max-width:340px" value="${esc(s.name)}">
    <label class="note" for="tartist">Artist</label><input id="tartist" class="search" style="max-width:300px" value="${esc(s.artist || '')}"></div>
    <div class="row">
    <label class="note" for="ssid">Songstats ID</label><input id="ssid" class="search" style="max-width:160px" value="${esc(s.songstatsId || '')}" placeholder="e.g. 75j2lkun">
    <span style="flex:1"></span><button class="btn" id="btnArchive">${s.archived ? 'Bring back' : 'Archive'}</button><button class="btn primary" id="btnSave">Save changes</button></div>
</section>`;
}
function bindSetup(s){
  const T = s.territories = s.territories || [], re = () => { viewTrack(s.id); autosave(s); };
  document.querySelectorAll('[data-wave]').forEach(b => b.onclick = () => { const [i, w] = b.dataset.wave.split(':').map(Number); T[i].wave = w; re(); });
  document.querySelectorAll('[data-sent]').forEach(b => b.onclick = () => { const t = T[+b.dataset.sent]; t.sent = !t.sent; re(); });
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { T.splice(+b.dataset.rm, 1); re(); });
  const add = $('#addTerr'); if (add) add.onchange = () => { if (add.value){ T.push({ name: add.value, wave: 1, sent: false }); re(); } };
  bindDeals(s, re);
  const nm = $('#tname'); if (nm) nm.onchange = () => {
    const v = nm.value.replace(/\s+/g, ' ').trim(), old = s.name;
    if (!v){ nm.value = old; toast('The name cannot be empty'); return; }
    if (v === old) return;
    if (S.D.songs.some(x => x !== s && S.E.norm(x.name) === S.E.norm(v))){ nm.value = old; toast('Another track already has that name'); return; }
    s.aliases = (s.aliases || []).filter(a => S.E.norm(a) !== S.E.norm(v));          // the old name stays as an alias, so files and
    if (!s.aliases.some(a => S.E.norm(a) === S.E.norm(old))) s.aliases.push(old);    // reports that still use it keep matching
    s.name = v; re(); toast(`Renamed to ${v}`); };
  const ar2 = $('#tartist'); if (ar2) ar2.onchange = () => { const v = ar2.value.replace(/\s+/g, ' ').trim(); if (v === (s.artist || '')) return; s.artist = v; re(); };
  const ss = $('#ssid'); if (ss) ss.onchange = () => { s.songstatsId = ss.value.trim(); touch(s.id); };
  const ar = $('#btnArchive'); if (ar) ar.onclick = async () => { s.archived = !s.archived; await saveSongs(`${s.archived ? 'Archive' : 'Restore'} ${s.name}`, s.id); re(); };
  const sv = $('#btnSave'); if (sv) sv.onclick = async () => { clearTimeout(_saveT); await saveSongs(`Update ${s.name} setup`, s.id); sv.textContent = 'Saved'; };
}
// A save sends only the tracks this tab changed: they are laid over the latest songs.json on GitHub, and every other
// track is refreshed from it. A tab left open for days can no longer undo an archive or an edit made elsewhere.
const touch = id => S.dirty.set(id, (S.dirty.get(id) || 0) + 1);
function adoptSongs(remote, keep){
  const byId = new Map(S.D.songs.map(s => [s.id, s])), out = [];
  for (const r of remote){
    const l = byId.get(r.id);
    if (keep.has(r.id)){ if (l) out.push(l); continue; }                 // ours wins; gone here means removed here
    if (l){ for (const k of Object.keys(l)) delete l[k]; Object.assign(l, r); out.push(l); } else out.push(r);   // same object, latest content
  }
  for (const id of keep) if (!remote.some(r => r.id === id) && byId.has(id)) out.push(byId.get(id));   // added here
  return out;
}
function mergeLists(remote){
  const R = remote ? JSON.parse(remote) : {}, L = S.D.lists || {};
  for (const [k, v] of Object.entries(L)){ R[k] = R[k] || []; for (const x of v || []) if (!R[k].some(y => String(y).toLowerCase() === String(x).toLowerCase())) R[k].push(x); }
  return R;
}
async function saveSongs(msg, id){
  if (id) touch(id);
  const sent = new Map(S.dirty);
  let merged = null, lists = null;
  const files = [{ path: DATA.songs, merge: remote => JSON.stringify(merged = adoptSongs(remote ? JSON.parse(remote) : [], new Set(sent.keys())), null, 1) }];
  if (learnLists()) files.push({ path: DATA.lists, merge: remote => JSON.stringify(lists = mergeLists(remote), null, 1) });
  S.saving++;
  try {
    await S.store.commit(files, msg);
    if (merged) S.D.songs = merged; if (lists) S.D.lists = lists;
    for (const [k, v] of sent) if (S.dirty.get(k) === v) S.dirty.delete(k);   // edited again while saving: stays for the next save
    engine();
  }
  catch (e){ toast('Could not save: ' + e.message, 5000); throw e; }
  finally { S.saving--; }
}

/* ---- partner report sheet ---- */
const PERIOD_TABS = [['week', 'This week'], ['days7', 'Last 7 days'], ['month', 'Last 30 days'], ['year', 'Last 12 months'], ['release', 'Since release'], ['custom', 'Custom']];
const PARTNER_DESIGN_SINCE = '2026-12-07T16:00:00Z';   // partner report v3: four pages, weekly charts
async function partnerSheet(s, week){
  const today = new Date().toISOString().slice(0, 10), b = S.E.weekBounds(week);
  const st = S.view.partner || (S.view.partner = { period: 'week', from: s.releaseDate || '', to: b ? b.end.toISOString().slice(0, 10) : today });
  const sc = document.createElement('div'); sc.className = 'scrim';
  sc.innerHTML = `<div class="sheet glass" role="dialog" aria-label="Partner report"><div class="sheet-h">
      <select class="pill sm" id="pWeek" aria-label="Report week">${snaps(s).map(r => r.week).reverse().map(w => `<option ${w === week ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select>
      <div class="seg period" role="tablist" aria-label="Period">${PERIOD_TABS.map(([k, l]) => `<button data-p="${k}">${l}</button>`).join('')}</div>
      <span class="custom-range" id="cr"><input type="date" id="pFrom" aria-label="From"><span class="faint">→</span><input type="date" id="pTo" aria-label="To"></span>
      <span class="grow"></span><button class="btn sm" id="cl">Close</button></div>
    <div class="sheet-h sub"><span class="grow mono" id="pFile"></span><span class="note" id="pdfState"></span><button class="btn primary sm" id="dl">Download PDF</button></div>
    <iframe title="Partner report preview"></iframe></div>`;
  document.body.appendChild(sc);
  const close = () => { clearInterval(sc._poll); sc.remove(); };
  $('#cl', sc).onclick = close; sc.onclick = e => { if (e.target === sc) close(); };
  const state = $('#pdfState', sc), dl = $('#dl', sc), fromI = $('#pFrom', sc), toI = $('#pTo', sc);
  fromI.value = st.from; toI.value = st.to; fromI.max = toI.max = today;
  const opt = () => ({ period: st.period, from: st.from, to: st.to });
  const fileOf = () => S.E.partnerFileName(s.name, week, opt());
  const draw = () => {
    sc.querySelectorAll('[data-p]').forEach(x => x.classList.toggle('on', x.dataset.p === st.period));
    $('#cr', sc).hidden = st.period !== 'custom';
    if (st.period === 'custom' && (!st.from || !st.to || st.from > st.to)){ $('#pFile', sc).textContent = 'Pick a start and an end date'; dl.disabled = true; return; }
    const html = S.E.renderPartner(s.name, week, opt());
    $('#pFile', sc).textContent = fileOf() + '.pdf'; $('iframe', sc).srcdoc = html || '<p style="font:14px sans-serif;padding:20px">No report week in that period.</p>';
    dl.disabled = !html || S.store.mode === 'demo'; state.textContent = S.store.mode === 'demo' ? 'Download works once connected to GitHub' : '';
    clearInterval(sc._poll);
  };
  sc.querySelectorAll('[data-p]').forEach(x => x.onclick = () => { st.period = x.dataset.p; draw(); });
  $('#pWeek', sc).onchange = e => { week = e.target.value; const wb = S.E.weekBounds(week); if (wb && st.period !== 'custom') st.to = wb.end.toISOString().slice(0, 10); draw(); };
  fromI.onchange = () => { st.from = fromI.value; draw(); }; toI.onchange = () => { st.to = toI.value; draw(); };
  draw();
  const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name + '.pdf'; a.click(); };
  dl.onclick = async () => {
    const file = fileOf(), path = `reports/${weekId(week)}/${file}.pdf`;
    dl.disabled = true; state.textContent = 'Fetching…';
    try {
      // a PDF rendered before the current partner report design is rendered again instead of served
      const at = await S.store.lastCommitAt(path).catch(() => null);
      let blob = at && at >= PARTNER_DESIGN_SINCE ? await S.store.readBlob(path) : null;
      if (blob){ save(blob, file); state.textContent = ''; dl.disabled = false; return; }
      const asked = new Date(Date.now() - 10e3).toISOString();
      await S.store.dispatch('render-partner.yml', { week: weekId(week), song: s.id, period: st.period, from: st.period === 'custom' ? st.from : '', to: st.period === 'custom' ? st.to : '' });
      state.textContent = 'Rendering on GitHub, about a minute…'; let tries = 0;
      sc._poll = setInterval(async () => {
        if (++tries > 24){ clearInterval(sc._poll); state.textContent = 'Still rendering. Try Download again shortly.'; dl.disabled = false; return; }
        const at2 = await S.store.lastCommitAt(path).catch(() => null);   // wait for the new render, not the old file
        blob = at2 && at2 >= asked ? await S.store.readBlob(path).catch(() => null) : null;
        if (blob){ clearInterval(sc._poll); save(blob, file); state.textContent = 'Downloaded'; dl.disabled = false; }
      }, 8000);
    } catch (e){ state.textContent = e.message; dl.disabled = false; }
  };
}

/* tracks grouped by our artist (Raluka: BUMP, Body On Me… / Misha Miller: …), artists A–Z, newest release first */
const ROSTER = ['Akcent', 'Alexandra Stan', 'Bastien', 'Bianca Tilici', 'Bitza', 'Eligarf', 'Fly Project', 'Mihail', 'Misha Miller', 'Otilia', 'Raluka', 'Utopia Crew', 'VH2'];
function artistOf(s){ const a = String(s.artist || ''), low = a.toLowerCase();
  const hit = ROSTER.map(r => [r, low.indexOf(r.toLowerCase())]).filter(x => x[1] >= 0).sort((x, y) => x[1] - y[1])[0];
  return hit ? hit[0] : (a.split(/\s+(?:x|&|feat\.?|ft\.?)\s+|,/i)[0].trim() || 'Other'); }
function byArtist(list){ return list.slice().sort((a, b) => artistOf(a).localeCompare(artistOf(b)) || String(b.releaseDate || '').localeCompare(String(a.releaseDate || '')) || a.name.localeCompare(b.name)); }
function artistHead(s){ const a = artistOf(s), i = byArtist(S.D.songs.filter(x => !x.archived)).indexOf(s), prev = i > 0 ? artistOf(byArtist(S.D.songs.filter(x => !x.archived))[i - 1]) : null;
  return a !== prev ? `<li class="ahead">${esc(a)}</li>` : ''; }

/* ---------------- This week ---------------- */
// The week being built: this week, or one already over (Monday and Tuesday default to last week, since the data
// gathered then describes the week that just ended).
function buildWeeks(){ const now = new Date(), out = []; for (let i = 0; i < 3; i++) out.push(S.E.weekLabelFor(new Date(now.getTime() - i * 7 * 864e5))); return out; }
function buildWeekChoice(){ const W = buildWeeks(), d = new Date().getDay();
  if (!W.includes(S.view.buildWeek)) S.view.buildWeek = (d === 1 || d === 2) ? W[1] : W[0]; return S.view.buildWeek; }
async function viewWeek(){
  const week = buildWeekChoice(), id = weekId(week), W = buildWeeks(), b = S.E.weekBounds(week), past = week !== W[0];
  const span = b ? `${b.start.getUTCDate()} ${b.start.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} – ${b.end.getUTCDate()} ${b.end.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })}` : '';
  const active = byArtist(S.D.songs.filter(s => !s.archived));
  app().innerHTML = `<section class="head"><div><div class="eyebrow">Weekly update</div>
    <div class="row" style="gap:10px;align-items:center"><select class="pill h1sel" id="selBuild" aria-label="Week to build">${W.map((w, i) => `<option value="${esc(w)}" ${w === week ? 'selected' : ''}>${esc(w)}${i === 0 ? ' · this week' : i === 1 ? ' · last week' : ''}</option>`).join('')}</select>
    <span class="note mono">${esc(span)} · ${past ? 'new stations = first play inside these 7 days; later stations and streams are left out' : 'new stations = first play in the last 7 days'}</span></div></div></section><div id="wk">Loading…</div>`;
  $('#selBuild').onchange = e => { S.view.buildWeek = e.target.value; viewWeek(); };
  const meta = await S.store.readJSON(`songstats/${id}/_meta.json`).catch(() => null);
  const built = new Set(Object.entries(S.D.history).filter(([, l]) => l.some(r => r.week === week)).map(([k]) => k));
  const { bySong, unmatched } = matchTimelines(S.E, S.inbox.timelines);
  const ssApi = sid => meta && meta.tracks && meta.tracks[sid] && meta.tracks[sid].ok, ssOk = sid => ssApi(sid) || !!S.inbox.zips[sid];
  const ssCount = active.filter(s => ssOk(s.id)).length;
  const synced = meta && meta.syncedAt ? new Date(meta.syncedAt).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }) : null;
  const rm = S.inbox.rm ? S.E.radiomonCheck(S.inbox.rm.text, active.map(s => s.name)) : null;
  const ready = active.filter(s => ssOk(s.id) || bySong[s.id]);
  $('#wk').outerHTML = `<section class="steps">
    <div class="step glass"><div class="sn"><b>STEP 1 · ${meta ? 'AUTOMATIC' : 'YOU'}</b><i class="dot ${ssCount ? 'ok' : 'warn'}"></i></div><h3>Songstats</h3>
      <p class="mono" style="font-size:12px">${ssCount}/${active.length} · ${synced ? 'synced ' + esc(synced) : 'Track Report ZIP per track'}</p>
      <label class="drop" id="dropZip"><input type="file" accept=".zip" multiple hidden id="fileZip"><b>Drop the Track Report ZIPs</b><br>or click to choose</label>
      <ul class="checklist">${active.map(s => `${artistHead(s)}<li><span class="tick ${ssOk(s.id) ? 'on' : ''}">✓</span><span class="nm">${esc(s.name)}</span>${built.has(s.id) ? '<span class="tag ok">built</span>' : `<span class="faint mono" style="font-size:11px">${esc(updText(lastUpdate(s), true))}</span>`}</li>`).join('')}</ul>
      ${meta ? '<button class="btn sm" id="syncNow">Sync now</button>' : ''}
      ${S.inbox.zipMiss && S.inbox.zipMiss.length ? `<p class="note">Not matched to a track: ${esc(S.inbox.zipMiss.join(', '))}</p>` : ''}</div>
    <div class="step glass"><div class="sn"><b>STEP 2 · YOU</b><i class="dot ${Object.keys(bySong).length ? 'ok' : 'warn'}"></i></div><h3>Spotify for Artists</h3>
      <p class="mono" style="font-size:12px">${Object.keys(bySong).length}/${active.length} · timeline CSV per track</p>
      <label class="drop" id="dropS4A"><input type="file" accept=".csv" multiple hidden id="fileS4A"><b>Drop the timeline CSVs</b><br>or click to choose</label>
      <ul class="checklist">${active.map(s => `${artistHead(s)}<li><span class="tick ${bySong[s.id] ? 'on' : ''}">✓</span><span class="nm">${esc(s.name)}</span><span class="faint mono" style="font-size:11px">${bySong[s.id] ? 'ready' : 'to download'}</span></li>`).join('')}</ul>
      ${unmatched.length ? `<p class="note">Not matched to a track: ${esc(unmatched.join(', '))}</p>` : ''}</div>
    <div class="step glass"><div class="sn"><b>STEP 3 · YOU</b><i class="dot ${S.inbox.rm ? 'ok' : 'warn'}"></i></div><h3>Radiomonitor</h3>
      <p class="mono" style="font-size:12px">${S.inbox.rm ? '1 file' : '0 files'} · one file, all tracks</p>
      <label class="drop" id="dropRM"><input type="file" accept=".csv,.xlsx,.xls" hidden id="fileRM"><b>Drop the Radiomonitor file</b><br>CSV or Excel</label>
      ${rm ? `<p class="note"><b>${esc(S.inbox.rm.name)}</b> · ${active.length - rm.missing.length} of ${active.length} tracks in it.</p>
      ${rm.missing.length ? `<p class="mono" style="font-size:12px;margin:10px 0 4px">MISSING FROM THE REPORT · ${rm.missing.length}</p>
      <ul class="checklist">${active.filter(s => rm.missing.includes(s.name)).map(s => `<li><span class="tick">✓</span><span class="nm">${esc(s.name)}</span><span class="faint mono" style="font-size:11px">${esc(artistOf(s))}</span></li>`).join('')}</ul>` : '<p class="note">All active tracks are in the report.</p>'}
      ${rm.listed.length ? `<p class="note">In the file but with no chart position this week: ${esc(rm.listed.join(', '))}</p>` : ''}` : '<p class="note">Optional · positions carry over</p>'}</div>
  </section>
  <section class="buildbar glass"><div class="grow"><b>Build ${esc(week)}</b><div class="note mono">${ready.length}/${active.length} ready${built.size ? ` · ${built.size} built (rebuild replaces)` : ''} · partner PDFs follow</div><div class="progress"><i id="prog"></i></div></div>
    ${built.size ? `<button class="btn" id="btnUnbuild" title="Removes ${esc(week)} from every track">Remove ${esc(wk(week))}</button>` : ''}
    <button class="btn primary" id="btnBuild" ${ready.length ? '' : 'disabled'}>Build ${esc(wk(week))}</button></section>`;
  bindDrop('dropS4A', 'fileS4A', async files => { for (const f of files) S.inbox.timelines.push({ name: f.name, text: await f.text() }); viewWeek(); });
  bindDrop('dropRM', 'fileRM', async files => { const f = files[0]; S.inbox.rm = { name: f.name, text: /\.xlsx?$/i.test(f.name) ? await xlsxToCsv(f) : await f.text() }; viewWeek(); });
  bindDrop('dropZip', 'fileZip', async files => {
    const JSZip = await jszip(); S.inbox.zipMiss = [];
    for (const f of files){ const z = await JSZip.loadAsync(await f.arrayBuffer()), list = [];
      for (const n of Object.keys(z.files)) if (!z.files[n].dir) list.push({ name: n, text: await z.files[n].async('string') });
      const song = S.E.songFor(zipTitle(f.name)), sec = zipSections(S.E, list);
      if (song && sec){ S.inbox.zips[song.id] = sec; (S.inbox.zipFiles = S.inbox.zipFiles || []).push(f); } else S.inbox.zipMiss.push(f.name); }
    viewWeek(); });
  if ($('#syncNow')) $('#syncNow').onclick = async () => { await S.store.dispatch('songstats-sync.yml', { week: id }); toast(S.store.mode === 'demo' ? 'Preview: nothing to sync' : 'Songstats sync started. About 2 minutes.'); };
  $('#btnBuild').onclick = () => runBuild(week, ready);
  const ub = $('#btnUnbuild'); if (ub) ub.onclick = async () => {
    if (ub.dataset.sure !== '1'){ ub.dataset.sure = '1'; ub.textContent = `Click again to remove ${wk(week)}`; setTimeout(() => { if (ub.isConnected){ ub.dataset.sure = ''; ub.textContent = `Remove ${wk(week)}`; } }, 4000); return; }
    ub.disabled = true; ub.textContent = 'Removing…';
    const drop = h => { for (const k of Object.keys(h)) h[k] = h[k].filter(r => r.week !== week); return h; };
    try { await S.store.commit([{ path: DATA.history, merge: remote => JSON.stringify(drop(remote ? JSON.parse(remote) : S.D.history), null, 1) }], `Remove ${week}`);
      drop(S.D.history); engine(); toast(`${week} removed`); viewWeek(); }
    catch (e){ toast('Could not remove: ' + e.message, 6000); ub.disabled = false; ub.textContent = `Remove ${wk(week)}`; } };
}
function bindDrop(zoneId, inputId, cb){
  const z = $('#' + zoneId), inp = $('#' + inputId);
  inp.onchange = () => inp.files.length && cb([...inp.files]);
  z.ondragover = e => { e.preventDefault(); z.classList.add('over'); }; z.ondragleave = () => z.classList.remove('over');
  z.ondrop = e => { e.preventDefault(); z.classList.remove('over'); if (e.dataTransfer.files.length) cb([...e.dataTransfer.files]); };
}
let JSZipLib = null;
async function jszip(){ if (JSZipLib) return JSZipLib; await new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'; sc.onload = ok; sc.onerror = no; document.head.appendChild(sc); }); return (JSZipLib = window.JSZip); }
let XLSXlib = null;
async function sheetjs(){ if (XLSXlib) return XLSXlib; await new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; sc.onload = ok; sc.onerror = no; document.head.appendChild(sc); }); return (XLSXlib = window.XLSX); }
async function xlsxToCsv(f){ const X = await sheetjs(), wb = X.read(await f.arrayBuffer()); return X.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]); }

async function runBuild(week, songs){
  if (S.busy) return; S.busy = true; const btn = $('#btnBuild'), prog = $('#prog'); btn.disabled = true;
  const step = (p, t) => { prog.style.width = p + '%'; btn.textContent = t; };
  try {
    const id = weekId(week), songstats = {};
    step(5, 'Reading the latest data…');
    if (S.dirty.size) await saveSongs('Save pending setup edits');
    await load();   // build on what is on GitHub now, not on what this tab loaded hours ago
    const ids = new Set(songs.map(s => s.id)); songs = S.D.songs.filter(s => ids.has(s.id) && !s.archived);
    step(10, 'Reading Songstats…');
    await Promise.all(songs.map(async s => { const r = await S.store.readJSON(`songstats/${id}/${s.id}.json`).catch(() => null); if (r) songstats[s.id] = r; }));
    step(35, 'Running the rules…');
    const { bySong } = matchTimelines(S.E, S.inbox.timelines);
    const res = buildWeek({ engine: S.E, week, songs, songstats, zips: S.inbox.zips, timelines: bySong, radiomon: S.inbox.rm && S.inbox.rm.text });
    const DB = S.E.DB;
    S.D.history = DB.history; S.D.registry = DB.registry; S.D.airplay = { manual: DB.airplayManual, tracker: DB.airplayTracker }; S.D.tasks = { tasks: DB.tasks, cands: DB.cands };
    step(65, 'Saving to GitHub…');
    const files = [
      { path: DATA.history, text: JSON.stringify(S.D.history, null, 1) }, { path: DATA.airplay, text: JSON.stringify(S.D.airplay, null, 1) },
      { path: DATA.tasks, text: JSON.stringify(S.D.tasks, null, 1) }, { path: DATA.registry, text: JSON.stringify(S.D.registry, null, 1) },
      { path: DATA.songs, merge: remote => { const R = remote ? JSON.parse(remote) : S.D.songs; for (const r of R){ const l = S.D.songs.find(x => x.id === r.id); if (l && l.cover && !r.cover) r.cover = l.cover; } return JSON.stringify(R, null, 1); } },
      ...S.inbox.timelines.map(f => ({ path: `inputs/${id}/s4a/${f.name}`, text: f.text })),
      ...(S.inbox.rm ? [{ path: `inputs/${id}/radiomonitor.csv`, text: S.inbox.rm.text }] : []),
      ...Object.entries(S.inbox.zips).map(([sid, sec]) => ({ path: `inputs/${id}/songstats-zip/${sid}.json`, text: JSON.stringify(sec) })),
      { path: `inputs/${id}/build.json`, text: JSON.stringify({ week, builtAt: new Date().toISOString(), built: res.built, skipped: res.skipped }, null, 1) },
    ];
    await S.store.commit(files, `Build ${week}: ${res.built.length} tracks`);
    engine(); S.inbox = { timelines: [], rm: null, zips: {} };
    step(100, 'Done');
    toast(`${week} built for ${res.built.length} tracks`);
    setTimeout(() => go('tracks'), 700);
  } catch (e){ toast('Build failed: ' + e.message, 6000); btn.disabled = false; btn.textContent = 'Build week'; }
  finally { S.busy = false; }
}

/* ---------------- Contacts ---------------- */
function viewContacts(){
  const T = S.D.tasks.tasks || [], lw = latestWeek(), wi = widx(lw);
  const open = T.filter(t => t.status === 'open'), st = open.filter(t => t.kind === 'station').sort((a, b) => b.plays - a.plays), mk = open.filter(t => t.kind === 'market');
  const newN = open.filter(t => t.firstWeek === lw).length, done = T.filter(t => t.status === 'done').sort((a, b) => widx(b.closedWeek) - widx(a.closedWeek)).slice(0, 12);
  const C = S.D.contacts, info = S.E.contactListInfo(), counts = S.E.contactListCounts();
  const age = t => { const n = wi - widx(t.firstWeek) + 1; return n <= 1 ? '<span class="tag hot">new</span>' : `<span class="tag">open ${n} wks</span>`; };
  app().innerHTML = `<section class="head"><div><div class="eyebrow">All tracks · ${esc(lw || '')}</div><h1 class="h1">New contacts to find</h1></div></section>
    <section class="kpis glass" style="grid-template-columns:repeat(4,1fr)">${kpi('Open', fmt(open.length), '', `${st.length} stations, ${mk.length} markets`)}${kpi('New this week', fmt(newN), '', '')}${kpi('Carried over', fmt(open.length - newN), '', 'still open')}${kpi('Done', fmt(done.length), '', 'contact now on the list')}</section>
    <section class="cols"><div class="panel glass c8"><div class="ph"><h2>Stations</h2><span class="s">ranked by plays across all our tracks</span></div>
      ${st.length ? `<div class="tw"><table><thead><tr><th>#</th><th>Station</th><th>Market</th><th>Tracks</th><th class="r">Plays</th><th class="r">Status</th></tr></thead><tbody>${st.slice(0, S.view.allTasks ? st.length : 25).map((t, i) => `<tr><td class="num faint">${String(i + 1).padStart(2, '0')}</td><td><b>${esc(t.station)}</b></td><td class="muted">${esc(t.country)}</td><td class="muted" style="font-size:12px">${esc(t.tracks)}</td><td class="r num">${fmt(t.plays)}</td><td class="r">${age(t)}</td></tr>`).join('')}</tbody></table></div>${st.length > 25 ? `<button class="btn sm" id="moreTasks" style="margin-top:12px">${S.view.allTasks ? 'Show top 25' : 'Show all ' + st.length}</button>` : ''}` : '<div class="empty">Every station playing our tracks abroad has a contact.</div>'}</div>
    <div class="c4" style="display:grid;gap:14px;align-content:start">
      <div class="panel glass"><div class="ph"><h2>Contact list</h2><i class="dot ${C ? 'ok' : 'bad'}"></i></div>
        ${C ? `<a class="src" href="https://docs.google.com/spreadsheets/d/${esc((C.source && C.source.id) || SHEET_ID)}/edit" target="_blank" rel="noopener"><b>${esc(C.name)}</b><span>Google Sheet ↗</span></a>
        <dl class="dl"><dt>Contacts</dt><dd>${fmt(info && info.stations)}</dd><dt>Countries</dt><dd>${C.stats ? C.stats.countries : Object.keys(counts).length}</dd><dt>Sheet edited</dt><dd>${esc(((C.source && C.source.modified) || C.updated || '').slice(0, 10))}</dd><dt>Counts</dt><dd>Corectă + Neverificată</dd></dl>` : '<div class="empty">No list yet.</div>'}
        <div class="row" style="margin-top:12px"><button class="btn sm" id="syncC">Sync from sheet</button><label class="btn sm" id="dropC" style="cursor:pointer"><input type="file" accept=".xlsx" hidden id="fileC">Upload .xlsx</label></div></div>
      <div class="panel glass"><div class="ph"><h2>Markets to build</h2><span class="s">traction, no contact</span></div>${mk.length ? `<ul class="list">${mk.map(t => `<li><span class="x"><b>${esc(t.station)}</b><span>${esc(t.signal || t.tracks)}</span></span><span class="r">${age(t)}</span></li>`).join('')}</ul>` : '<div class="empty">None this week.</div>'}</div>
      <div class="panel glass"><div class="ph"><h2>Done recently</h2></div>${done.length ? `<ul class="list">${done.map(t => `<li><span class="x"><b>${esc(t.station)}</b><span>${esc(t.country)}</span></span><span class="r">${wk(t.closedWeek)}</span></li>`).join('')}</ul>` : '<div class="empty">Nothing closed yet.</div>'}</div></div></section>`;
  $('#syncC').onclick = async () => { try { await S.store.dispatch('contacts-sync.yml'); toast(S.store.mode === 'demo' ? 'Preview: sync runs in the live app' : 'Syncing the contact list. About a minute.'); } catch (e){ toast(e.message, 5000); } };
  const mt = $('#moreTasks'); if (mt) mt.onclick = () => { S.view.allTasks = !S.view.allTasks; viewContacts(); };
  bindDrop('dropC', 'fileC', async files => {
    try {
      const X = await sheetjs(), wb = X.read(await files[0].arrayBuffer());
      const sheets = wb.SheetNames.map(n => ({ name: n, rows: X.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }) }));
      const cls = C ? classifier(S.E, [C.header].concat(C.rows)) : null;
      const next = importContactWorkbook(sheets, { classify: cls, name: files[0].name.replace(/\.xlsx$/i, '') });
      if (!next.rows.length) throw new Error('No stations with a Corectă or Neverificată address were found in that file.');
      await S.store.commit([{ path: DATA.contacts, text: JSON.stringify(next, null, 1) }], `Contact list: ${next.stats.contacts} contacts, ${next.stats.countries} countries`);
      S.D.contacts = next; engine(); toast(`Contact list updated: ${next.stats.contacts} contacts`); viewContacts();
    } catch (e){ toast(e.message, 6000); }
  });
}

/* ---------------- Settings / connect ---------------- */
function viewSettings(){
  const c = savedConnection() || {};
  app().innerHTML = `<section class="head"><div><div class="eyebrow">Settings</div><h1 class="h1">Connection</h1><p class="lede">The numbers live in a private GitHub repository. Each person connects once per device with their own access token.</p></div></section>
    <section class="cols"><form class="panel glass form c6" id="connForm"><label>Owner<input id="cOwner" value="${esc(c.owner || 'rotonappscript-droid')}" autocomplete="off"></label>
      <label>Data repository<input id="cRepo" value="${esc(c.repo || 'roton-stats-data')}" autocomplete="off"></label>
      <label>Access token<input id="cToken" type="password" value="${esc(c.token || '')}" placeholder="github_pat_…" autocomplete="off"></label>
      <div class="row"><button class="btn primary" type="submit">Connect</button>${c.token ? '<button class="btn" type="button" id="cOut">Disconnect this device</button>' : ''}</div></form>
    <div class="panel glass c6"><div class="ph"><h2>Making a token</h2></div><ol class="muted" style="margin:0;padding-left:18px;line-height:1.8">
      <li>GitHub › Settings › Developer settings › Fine-grained tokens › Generate new token.</li><li>Repository access: only <b>roton-stats-data</b>.</li>
      <li>Permissions: Contents <b>Read and write</b>, Actions <b>Read and write</b>.</li><li>Paste it here. It stays in this browser only.</li></ol></div></section>`;
  $('#connForm').onsubmit = async e => { e.preventDefault();
    const conn = { owner: $('#cOwner').value.trim(), repo: $('#cRepo').value.trim(), token: $('#cToken').value.trim() };
    try { const st = new GitHubStore(conn); await st.check(); saveConnection(conn); location.hash = 'tracks'; location.reload(); } catch (err){ toast(err.message, 6000); } };
  const out = $('#cOut'); if (out) out.onclick = () => { saveConnection(null); location.reload(); };
}

/* ---- every other table: click a column header to sort, again to reverse ---- */
function cellKey(td){
  const t = td.textContent.replace(/[★,\s]+/g, ' ').trim(), dm = dayMonth(t);
  if (dm != null && /^\d{1,2} [A-Za-z]{3}$/.test(t)) return dm;
  const n = t.replace(/^[#+]|%$/g, '').replace('−', '-').match(/^-?\d+(\.\d+)?([KM])?$/i);
  if (n) return parseFloat(n[0]) * ({ k: 1e3, m: 1e6 }[String(n[2] || '').toLowerCase()] || 1);
  return t === '—' || t === '' ? null : t.toLowerCase();
}
document.addEventListener('click', e => {
  const th = e.target.closest('th'); if (!th) return;
  const table = th.closest('table'); if (!table || table.classList.contains('deals') || table.classList.contains('sortable-own') || !table.tBodies[0]) return;
  const tb = table.tBodies[0], rows = [...tb.rows]; if (rows.length < 2 || rows.some(r => r.cells.length !== th.parentNode.cells.length)) return;
  const i = [...th.parentNode.cells].indexOf(th), dir = th.getAttribute('aria-sort') === 'descending' ? 1 : -1;
  [...th.parentNode.cells].forEach(c => c.setAttribute('aria-sort', 'none')); th.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending');
  rows.map((r, j) => [r, cellKey(r.cells[i]), j]).sort((a, b) => { if (a[1] == null || b[1] == null) return (a[1] == null) - (b[1] == null) || a[2] - b[2];
    if (typeof a[1] !== typeof b[1]) return typeof a[1] === 'number' ? -1 : 1; return (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) * dir || a[2] - b[2]; })
    .forEach(([r]) => tb.appendChild(r));
});

/* ---------------- boot ---------------- */
async function boot(){
  const conn = savedConnection();
  if (window.__DEMO__ && !conn) S.store = new DemoStore(window.__DEMO__);
  else if (conn) S.store = new GitHubStore(conn);
  else { S.store = new DemoStore({}); }
  try { await load(); } catch (e){ (document.getElementById('root') || document.body).innerHTML = `<main><section class="panel glass"><h2>Could not load the data</h2><p class="muted">${esc(e.message)}</p><button class="btn" onclick="localStorage.clear();location.reload()">Reset connection</button></section></main>`; return; }
  shell();
  if (S.store.mode === 'demo' && !window.__DEMO__) location.hash = 'connect';
  window.addEventListener('hashchange', route); route();
  // a tab left open for a while reloads when you come back to it: latest data and latest app version
  let hiddenAt = 0;
  const idle = () => !S.busy && !S.saving && !S.dirty.size && !S.inbox.timelines.length && !S.inbox.rm && !Object.keys(S.inbox.zips).length;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden){ hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 15 * 60e3 && idle()) location.reload();
  });
}
boot();
