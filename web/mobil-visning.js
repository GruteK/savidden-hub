/* Det gk-admins preview.js och tablet-preview.js läser ur admin-sidan, här fyllt med en enhet från Mobilkontroll.
 * Så finns efterbildningen av launchern bara på ett ställe (gk-admin). Ändras namnen där måste de ändras här. */
var S = null, LAYOUTS = {}, SHARED = { theme: null, wallpaper: null, update: null }, EDITS = {}, THUMBS = {};
var DATA = { build: { run: null }, backups: [] }, DEVICES = [], PHONES = [], VIEW = 'preview', LOOK = '';
var TEXT_SCALES = [[0.85, 'Liten'], [1, 'Normal'], [1.15, 'Stor'], [1.3, 'Störst']], ICON_SCALES = [[0.85, 'Liten'], [1, 'Normal'], [1.15, 'Stor']];
var PLATTA = false, VISAD = null;

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
function when(iso) { var d = new Date(iso); return isNaN(d) ? '–' : d.toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }); }
function ago(iso) { return when(iso); }
function toast(text) { var t = document.getElementById('toast'); t.textContent = text; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2500); }
function phone(id) { return PHONES.filter(function (p) { return p.id === id; })[0] || null; }
function phonePref(id, k) { var p = phone(id); return p ? p.prefs[k] : null; }
function phoneName(id) { var p = phone(id); return p ? p.name : ''; }
function phoneDockFor(id) { var p = phone(id); return p && p.prefs.phoneDock ? { phone: id, dock: p.prefs.phoneDock } : null; }
function themeDefaults(id) {
  var g = { drawerCols: 4, drawerRows: 6, homeCols: 4, homeRows: 5 };
  return id === 'grafit' || id === 'skiffer'
    ? { themeId: id, accent: null, transparency: 0, blurDp: 0, fadeTop: false, fadeTopStrength: 40, fadeBottom: false, fadeBottomStrength: 70, textScale: 1, iconScale: 1, grid: g }
    : { themeId: id === 'jessi' || id === 'jessi2' ? id : 'glas', accent: null, transparency: 70, blurDp: 20, fadeTop: true, fadeTopStrength: 40, fadeBottom: true, fadeBottomStrength: 70, textScale: 1, iconScale: 1, grid: g };
}
/* Kopian är redan med i det som skickades hit: inget hämtas och inget sparas. */
function api(action) { return action === 'adminFile' && VISAD && VISAD.backup ? Promise.resolve({ data: { prefs: VISAD.backup.prefs } }) : Promise.reject(new Error('Bara visning')); }
function render() {}
function setLookTheme() {}
window.mobIsPlatta = function () { return PLATTA; };
window.mobEffective = function () { var p = PHONES[0]; return Object.assign({}, SHARED.theme || {}, (p && p.prefs.theme) || {}); };

window.addEventListener('message', function (e) {
  if (e.source !== window.parent || !e.data || e.data.typ !== 'visning') return;
  var d = e.data.data;
  VISAD = d; PLATTA = !!e.data.platta;
  S = { tabs: d.tabs, apps: d.apps, folders: d.folders };
  LAYOUTS = { '': S };
  SHARED = { theme: d.theme, wallpaper: null, update: null };
  DEVICES = d.devices;
  PHONES = [{ id: d.id, name: d.name, prefs: { theme: d.phoneTheme, phoneDock: d.phoneDock } }];
  DATA.backups = d.backup ? [{ id: 'kopia', deviceId: d.id, created: d.backup.created }] : [];
  VIEW = PLATTA ? 'mobil' : 'preview';
  document.querySelector('section[data-view="preview"]').hidden = PLATTA;
  document.querySelector('section[data-view="mobil"]').hidden = !PLATTA;
  var PV = window.PV_STATE;
  if (PV) { PV.phone = d.id; PV.backups = {}; PV.sig = ''; }
  if (PLATTA) window.pvTabletRefresh(); else window.pvRefresh(true);
});
