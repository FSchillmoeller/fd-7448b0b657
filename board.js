"use strict";
/* Boards – Trello-artig, unter CRM › Beratung und Finanzierung. Das Ziehen nutzen auch immo.js (Immobilien) und tag.js (Aufgaben). Das alte Aufgaben-Board (aufgaben.js) bleibt davon unberührt.
   Daten: board.enc (mit dem Namensschlüssel verschlüsselt, Kontext "finanz-board v1", nur auf deinen Geräten lesbar).
   Änderungen: sofort hier sichtbar, verschlüsselt in denselben privaten Briefkasten wie das Immobilien-CRM
   (Ops mit modul "board"); ohne Briefkasten „Als Datei senden“ (iCloud › 000_Finanzen Eingang). */

let BD = null, BD_GELADEN = 0, BD_OFFEN = [], BD_FREMD = [], BD_FEHLER = "";
let bdSuche = {}, bdZug = null, bdKlickSperre = 0, bdNachholen = false;
const bdAAD = enc.encode("finanz-board v1");
const BD_ORTE = { beratung: "crm-beratung", finanzierung: "crm-finanzierung" };   // Board → Reiter
const bdOrt = b => $("#" + BD_ORTE[b]);

// ------------------------------------------------------------------ Laden & Speichern
async function bdNachLogin() { if (CRM_NK) await bdNeuLaden(); bdZeichnen(); }
async function bdNeuLaden() {
  if (!CRM_NK) return;
  BD_GELADEN = Date.now();
  let neu;
  try { neu = await crmEntschluesseln(await laden("board.enc"), bdAAD); BD_FEHLER = ""; }
  catch (e) { console.error("Board", e); BD_FEHLER = "Das Board konnte nicht geladen werden. Bitte später auf „Aktualisieren“ tippen."; return; }
  if (!CRM_NK) return;   // inzwischen gesperrt
  BD = neu;
  await bdOffenLaden();
  const erledigt = new Set(BD.angewandt || []);
  BD_OFFEN = BD_OFFEN.filter(o => !erledigt.has(o.id));
  await bdOffenSpeichern();
  await bdFremdeLaden();
  bdSenden();
}
function bdSperren() { BD = null; BD_KUNDEN = null; bdVorschlagZu(); BD_OFFEN = []; BD_FREMD = []; BD_FEHLER = ""; BD_GELADEN = 0; bdSuche = {}; bdZugEnde(); }
async function bdOffenSpeichern() {
  if (!CRM_NK) return;
  try { localStorage.setItem("board-offen", JSON.stringify(await crmVerschluesseln(BD_OFFEN))); } catch (e) { console.error(e); }
}
async function bdOffenLaden() {
  try {
    const s = localStorage.getItem("board-offen");
    if (!s) return;
    const alt = await crmEntschluesseln(JSON.parse(s)), ids = new Set(BD_OFFEN.map(o => o.id));
    BD_OFFEN = [...alt.filter(o => !ids.has(o.id)), ...BD_OFFEN];
  } catch (e) { console.error(e); }
}
const bdGh = () => (BD && BD._schreiben) || (CRM && CRM._schreiben) || null;
async function bdGhFetch(pfad, opt = {}) {
  const z = bdGh();
  return fetch(`https://api.github.com/repos/${z.repo}/contents/${pfad}`, { ...opt,
    headers: { Authorization: "Bearer " + z.token, Accept: "application/vnd.github+json", "Content-Type": "application/json" } });
}
let bdSendet = false;
async function bdSenden() {
  if (!bdGh() || bdSendet) return;
  const offen = BD_OFFEN.filter(o => !o._gesendet);
  if (!offen.length) return;
  bdSendet = true;
  let ok = false;
  try {
    const name = `ops/${new Date().toISOString().replace(/[:.]/g, "-")}-b-${b64ue(zufall(4))}.json`;
    const inhalt = btoa(JSON.stringify(await crmVerschluesseln(offen.map(({ _gesendet, ...o }) => o))));
    const r = await bdGhFetch(name, { method: "PUT", body: JSON.stringify({ message: "board", content: inhalt }) });
    if (!r.ok) throw new Error("Briefkasten: " + r.status);
    offen.forEach(o => o._gesendet = true);
    await bdOffenSpeichern();
    ok = true;
  } catch (e) { console.error(e); }
  finally { bdSendet = false; bdStatus(); }
  if (ok && BD_OFFEN.some(o => !o._gesendet)) bdSenden();   // während des Sendens dazugekommen
}
async function bdFremdeLaden() {   // Änderungen anderer Geräte, die der Mac noch nicht abgeholt hat
  BD_FREMD = [];
  if (!bdGh()) return;
  try {
    const r = await bdGhFetch("ops");
    if (!r.ok) return;
    const eigene = new Set(BD_OFFEN.map(o => o.id)), erledigt = new Set(BD.angewandt || []), neu = [];
    for (const e of (await r.json()).filter(e => e.name.endsWith(".json") && e.name.includes("-b-"))) {
      const f = await bdGhFetch(e.path);
      if (!f.ok) continue;
      const ops = await crmEntschluesseln(JSON.parse(atob((await f.json()).content.replace(/\n/g, ""))));
      neu.push(...(Array.isArray(ops) ? ops : [ops]).filter(o => o.modul === "board" && !eigene.has(o.id) && !erledigt.has(o.id)));
    }
    if (BD) BD_FREMD = neu;
  } catch (e) { console.error(e); }
}
async function bdAlsDatei() {
  const offen = BD_OFFEN.map(({ _gesendet, ...o }) => o);
  if (!offen.length) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ paket: await crmVerschluesseln(offen) })], { type: "application/json" }));
  a.download = `finanzboard-${Date.now()}.json`;
  a.click();
  hinweisBanner("Datei <b>finanzboard-….json</b> in iCloud Drive › <b>000_Finanzen Eingang</b> sichern (oder auf dem Mac in den Eingang ziehen).");
}
function bdStatus() { document.querySelectorAll(".bd-status").forEach(bdStatusIn); }
function bdStatusIn(el) {
  const n = BD_OFFEN.length, ungesendet = BD_OFFEN.some(o => !o._gesendet), t = `${n} Änderung${n === 1 ? "" : "en"}`;
  el.innerHTML = !n ? "" : bdGh() ? `${t} ${ungesendet ? "noch nicht gesendet" : "unterwegs zum Mac"}. Auf diesem Gerät sind sie schon gespeichert.`
    : `${t} nur auf diesem Gerät. <button class="bd-leise bd-datei">Als Datei senden</button>`;
  const b = $(".bd-datei", el); if (b) b.onclick = bdAlsDatei;
}

// ------------------------------------------------------------------ Änderungen (wie board.py, für die Sofort-Anzeige)
const bdJetzt = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 23); };
const bdHeute = () => bdJetzt().slice(0, 10);
function bdInMonaten(n) {
  const [j, m, t] = bdHeute().split("-").map(Number), letzter = new Date(Date.UTC(j, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(j, m - 1 + n, Math.min(t, letzter))).toISOString().slice(0, 10);
}
const bdNeueId = () => "k" + [...zufall(5)].map(x => x.toString(16).padStart(2, "0")).join("");
function bdOp(art, daten) {
  BD_OFFEN.push({ id: "o" + Date.now().toString(36) + b64ue(zufall(4)), zeit: bdJetzt(), modul: "board", art, ...daten });
  bdOffenSpeichern().then(bdSenden);
  bdZeichnen();
}
const bdAlleSpalten = b => (BD.boards[b] || { spalten: [] }).spalten;
const bdDatumsfeld = k => k.board === "beratung" ? (BD.vertragsweg || {})[k.spalte] : null;   // „Antrag raus“, „Police da“, „Geld erhalten“
const bdTitel = (b, s) => (bdAlleSpalten(b).find(x => x[0] === s) || [s, s])[1];
function bdStand(board) {   // alle Karten eines Boards
  const d = JSON.parse(JSON.stringify(BD.karten || {}));
  const setze = (k, f) => { for (const [n, v] of Object.entries(f || {})) { if (v === "" || v == null || v === false) delete k[n]; else k[n] = v; } };
  const stempel = (k, zeit) => { const f = bdDatumsfeld(k); if (f && !k[f]) k[f] = zeit.slice(0, 10); };
  for (const op of [...BD_FREMD, ...BD_OFFEN].sort((x, y) => (x.zeit || "").localeCompare(y.zeit || ""))) {
    const zeit = op.zeit || "", log = text => (k.verlauf = k.verlauf || []).push({ zeit, art: op.art, text });
    let k = d[op.kid];
    if (op.art === "neu") {
      if (k) continue;
      k = d[op.kid] = { board: op.board, spalte: op.spalte, pos: op.pos, erstellt: zeit };
      setze(k, op.felder); stempel(k, zeit); log(`Angelegt in „${bdTitel(op.board, op.spalte)}“`);
      continue;
    }
    if (!k) continue;
    if (op.art === "aendern") setze(k, op.felder);
    else if (op.art === "verschieben") {
      const neuHier = op.spalte !== k.spalte;
      if (neuHier) { log(`${bdTitel(k.board, k.spalte)} → ${bdTitel(k.board, op.spalte)}`); if (k.spalte === "spaeter") delete k.wieder_am; }
      k.spalte = op.spalte; k.pos = op.pos; setze(k, op.felder);
      if (neuHier) stempel(k, zeit);
    } else if (op.art === "notiz") log(op.text);
    else if (op.art === "archivieren") { k.archiviert = true; log("Archiviert"); }
    else if (op.art === "zurueckholen") { delete k.archiviert; log("Aus dem Archiv geholt"); }
  }
  return Object.entries(d).map(([id, k]) => ({ id, ...k })).filter(k => k.board === board);
}
const bdSortiert = (L, s) => L.filter(k => k.spalte === s && !k.archiviert).sort((x, y) =>
  (s === "spaeter" ? (x.wieder_am || "9999").localeCompare(y.wieder_am || "9999") : 0) || (x.pos || 0) - (y.pos || 0) || (x.erstellt || "").localeCompare(y.erstellt || ""));
const bdObenPos = (L, s) => Math.min(1, ...L.filter(k => k.spalte === s).map(k => k.pos || 0)) - 1;
function bdFrist(k) {   // Tag, ab dem bei „Antrag raus“ (Police) und „Police da“ (Abrechnung) nachgefragt werden sollte
  const f = bdDatumsfeld(k), tage = (BD.fristen || {})[k.spalte];
  if (!f || !tage || !k[f]) return null;
  return new Date(Date.parse(k[f]) + tage * 864e5).toISOString().slice(0, 10);
}
function bdFaellig(k) {
  const h = bdHeute(), frist = bdFrist(k);
  if (frist) return frist <= h;
  return (k.spalte === "spaeter" && k.wieder_am && k.wieder_am <= h) || (k.spalte === "nachbetreuung" && k.service_am && k.service_am <= h);
}
const bdPasst = k => { const q = (bdSuche[k.board] || "").trim().toLowerCase(); return !q || [k.name, k.kundennr, k.thema, k.kommentar, k.gesellschaft, k.sparte, k.police, k.antragsnr].join(" ").toLowerCase().includes(q); };

// ------------------------------------------------------------------ Darstellung
const bdEuro = n => Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
function bdVertraege() {   // Verträge ohne Abrechnung, die keine eigene Karte haben (aus der Vertragsliste)
  const V = BD.vertraege || [];
  if (!V.length) return "";
  const nach = new Map();
  for (const v of V) nach.set(v.kunde, [...(nach.get(v.kunde) || []), v]);
  return `<details class="bd-archiv bd-vertraege"><summary>Übernahmen und ältere Verträge ohne Abrechnung (${V.length})</summary><ul>${[...nach].map(([kunde, L]) =>
    `<li><b>${esc(kunde)}</b><ul>${L.map(v => `<li>${esc([v.gesellschaft, v.sparte, v.police].filter(Boolean).join(" · "))}${v.notiz ? ` <span class="kl">${esc(v.notiz)}</span>` : ""}</li>`).join("")}</ul></li>`).join("")}</ul></details>`;
}
function bdKarte(k) {
  const c = [], h = bdHeute();
  if (k.wichtig) c.push(`<span class="bd-chip gold">Wichtig</span>`);
  if (k.kundennr) c.push(`<span class="bd-chip">${esc(k.kundennr)}</span>`);
  if (k.termin_am && k.termin_am.slice(0, 10) >= h) c.push(`<span class="bd-chip an">Termin ${datumDe(k.termin_am.slice(0, 10))}, ${esc(k.termin_am.slice(11, 16))}</span>`);   // aus dem Kalender
  if (bdDatumsfeld(k)) {
    const tag = k[bdDatumsfeld(k)], spaet = bdFaellig(k);
    if (tag) c.push(`<span class="bd-chip ${k.spalte === "geld" ? "an" : ""}">${{ antrag: "Eingereicht", police: "Police", geld: "Abgerechnet" }[k.spalte]} ${datumDe(tag)}</span>`);
    if (k.spalte === "geld" && k.geld_netto) c.push(`<span class="bd-chip an">${bdEuro(k.geld_netto)}</span>`);
    if (spaet) c.push(`<span class="bd-chip gold">${k.spalte === "antrag" ? "Nach Police fragen" : "Abrechnung fehlt"}</span>`);
    if (k.spalte === "police" && !k.police) c.push(`<span class="bd-chip rot">Nummer fehlt</span>`);
  }
  if (k.spalte === "nachbetreuung" || k.spalte === "bewertung") {
    c.push(`<button class="bd-chip ${k.bewertung === "erhalten" ? "an" : ""}" data-bd-bewertung title="Antippen zum Weiterschalten">${k.bewertung ? (k.bewertung === "erhalten" ? "✓ " : "") + esc(BD.bewertung[k.bewertung]) : "Bewertung offen"}</button>`);
    c.push(`<button class="bd-chip ${k.empfehlung ? "an" : ""}" data-bd-empfehlung title="Antippen zum Umschalten">${k.empfehlung ? "✓ Empfehlung gefragt" : "Empfehlung offen"}</button>`);
    if (k.spalte === "nachbetreuung") c.push(`<span class="bd-chip ${k.service_am && k.service_am <= h ? "rot" : ""}">${k.service_am ? "Service am " + datumDe(k.service_am) : "Service ohne Datum"}</span>`);
  }
  if (k.spalte === "spaeter") c.push(k.wieder_am && k.wieder_am <= h ? `<span class="bd-chip gold">Jetzt ansprechen</span>` : `<span class="bd-chip">${k.wieder_am ? "ab " + datumDe(k.wieder_am) : "ohne Datum"}</span>`);
  return `<div class="bd-karte" data-kid="${esc(k.id)}" tabindex="0" role="button">
    <div class="bd-name">${esc(k.name)}</div>${k.gesellschaft || k.sparte ? `<div class="bd-thema">${esc([k.gesellschaft, k.sparte].filter(Boolean).join(" · "))}</div>` : ""}${k.thema ? `<div class="bd-thema">${esc(k.thema)}</div>` : ""}
    ${k.kommentar ? `<div class="bd-komm">${esc(k.kommentar)}</div>` : ""}<div class="bd-chips">${c.join("")}</div></div>`;
}
function bdSpalte([s, titel, platz], L) {
  const K = bdSortiert(L, s), sicht = K.filter(bdPasst);
  return `<div class="bd-spalte" data-bd-spalte="${s}"><div class="bd-sp-kopf"><span>${esc(titel)} <span class="bd-zahl">${K.length}</span></span>
      ${platz === "oben" ? `<button class="bd-plus" data-bd-neu="${s}" aria-label="Neue Karte in ${esc(titel)}">+</button>` : ""}</div>
    <div class="bd-karten">${sicht.map(bdKarte).join("") || `<div class="bd-leer">${K.length ? "Kein Treffer" : platz === "oben" ? "Noch keine Karten" : "Karte hierher ziehen"}</div>`}</div></div>`;
}
function bdZeichnen() {
  if (bdZug) { bdNachholen = true; return; }   // nicht mitten im Ziehen oder Antippen neu zeichnen
  bdNachholen = false;
  for (const b of Object.keys(BD_ORTE)) bdBoardZeichnen(b);
  bdStatus();
  imZeichnen();
  tagZeichnen();
  netzZeichnen();
}
function bdBoardZeichnen(board) {
  const ziel = bdOrt(board);
  if (!ziel) return;
  if (BD && !BD.boards[board]) { ziel.innerHTML = card("Board", "<p>Dieses Board ist gleich da. Bitte in ein paar Minuten auf „Aktualisieren“ tippen.</p>"); return; }
  if (!BD) {
    ziel.innerHTML = card({ beratung: "Beratungs-Board", finanzierung: "Finanzierungs-Board" }[board], BD_FEHLER ? `<p>${esc(BD_FEHLER)}</p><button class="crm-btn bd-auf">Erneut versuchen</button>`
      : `<p>Das Board enthält Namen und ist deshalb extra geschützt.</p><button class="crm-btn bd-auf">Mit Face ID öffnen</button> <span class="kl bd-auf-f"></span>`);
    $(".bd-auf", ziel).onclick = async () => {
      try { if (!CRM_NK) { await crmEntsperren(); crmZeichnen(); } await bdNeuLaden(); bdZeichnen(); }
      catch (e) { const f = $(".bd-auf-f", ziel); if (f) f.textContent = e.name === "NotAllowedError" ? "Abgebrochen." : (e.message || String(e)); }
    };
    return;
  }
  const L = bdStand(board), S = bdAlleSpalten(board), suche = bdSuche[board] || "", aktiv = L.filter(k => !k.archiviert), faellig = aktiv.filter(bdFaellig).length, archiv = L.filter(k => k.archiviert);
  const links = ($(".bd-spalten", ziel) || {}).scrollLeft || 0, archivOffen = !!$(".bd-archiv[open]:not(.bd-vertraege)", ziel), vertraegeOffen = !!$(".bd-vertraege[open]", ziel);
  ziel.innerHTML = `<div class="bd"><div class="bd-kopf"><h2>${esc(BD.boards[board].titel)}</h2>
      <span class="bd-info">${aktiv.length} Karte${aktiv.length === 1 ? "" : "n"}${faellig ? ` · <b>${faellig} fällig</b>` : ""}</span>
      <input type="search" class="bd-such" placeholder="Karte suchen" aria-label="Karte suchen" value="${esc(suche)}">
      <button class="bd-neu" data-bd-neu="${S[0][0]}">Neue Karte</button></div>
    <div class="bd-spalten">${S.filter(s => s[2] === "oben").map(s => bdSpalte(s, L)).join("")}</div>
    <div class="bd-unten">${S.filter(s => s[2] === "unten").map(s => bdSpalte(s, L)).join("")}</div>
    ${board === "beratung" ? bdVertraege() : ""}
    ${archiv.length ? `<details class="bd-archiv" ${archivOffen ? "open" : ""}><summary>Archiv (${archiv.length})</summary><ul>${archiv.map(k => `<li>${esc(k.name)} <button class="bd-leise" data-bd-zurueck="${esc(k.id)}">Zurückholen</button></li>`).join("")}</ul></details>` : ""}
    <div class="bd-status" role="status"></div>
    <div class="bd-hinweis">Karte ziehen zum Verschieben, auf dem iPhone vorher kurz gedrückt halten. Antippen öffnet die Karte.</div></div>`;
  $(".bd-spalten", ziel).scrollLeft = links;
  if (vertraegeOffen && $(".bd-vertraege", ziel)) $(".bd-vertraege", ziel).open = true;
  const karte = el => L.find(k => k.id === el.closest("[data-kid]").dataset.kid);
  ziel.querySelectorAll("[data-bd-neu]").forEach(b => b.onclick = () => bdEditor(board, null, b.dataset.bdNeu));
  ziel.querySelectorAll("[data-bd-zurueck]").forEach(b => b.onclick = () => bdOp("zurueckholen", { kid: b.dataset.bdZurueck }));
  ziel.querySelectorAll("[data-bd-bewertung]").forEach(b => b.onclick = () => { const k = karte(b); bdOp("aendern", { kid: k.id, felder: { bewertung: { "": "angefragt", angefragt: "erhalten", erhalten: null }[k.bewertung || ""] } }); });
  ziel.querySelectorAll("[data-bd-empfehlung]").forEach(b => b.onclick = () => { const k = karte(b); bdOp("aendern", { kid: k.id, felder: { empfehlung: k.empfehlung ? null : true } }); });
  $(".bd-such", ziel).oninput = e => {
    bdSuche[board] = e.target.value; const pos = e.target.selectionStart; bdZeichnen();
    const n = $(".bd-such", ziel); n.focus(); n.setSelectionRange(pos, pos);
  };
  ziel.querySelectorAll(".bd-karte").forEach(el => {
    el.onclick = e => { if (!e.target.closest("button") && Date.now() > bdKlickSperre) bdEditor(board, el.dataset.kid); };
    el.onkeydown = e => { if (e.target === el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); bdEditor(board, el.dataset.kid); } };
    el.onpointerdown = e => bdZugStart(e, el);
    el.oncontextmenu = e => { if (bdZug) e.preventDefault(); };
  });
}

// ------------------------------------------------------------------ Ziehen (Maus sofort, Finger nach kurzem Halten)
function bdZugStart(e, el) {
  if (e.button || bdZug || e.target.closest("button")) return;
  bdZug = { el, id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, aktiv: false, maus: e.pointerType === "mouse" };
  if (!bdZug.maus) bdZug.timer = setTimeout(bdZugAktiv, 280);
}
function bdZugAktiv() {
  const z = bdZug;
  if (!z || !z.el.isConnected) return bdZugEnde();
  const r = z.el.getBoundingClientRect();
  z.aktiv = true; z.dx = z.x0 - r.left; z.dy = z.y0 - r.top;
  z.geist = z.el.cloneNode(true);
  z.geist.classList.add("bd-geist");
  z.geist.style.width = r.width + "px";
  z.el.closest(".bd").appendChild(z.geist);
  z.platz = document.createElement("div");
  z.platz.className = "bd-platz"; z.platz.style.height = r.height + "px";
  z.el.after(z.platz);
  z.el.classList.add("weg");
  z.el.closest(".bd").classList.add("zieht");
  document.body.classList.add("bd-ziehen");
  bdZugBewegen(); bdZugRollen();
}
function bdZugBewegen() {
  const z = bdZug;
  z.geist.style.left = z.x - z.dx + "px"; z.geist.style.top = z.y - z.dy + "px";
  const unter = document.elementFromPoint(z.x, z.y), sp = unter && unter.closest("[data-bd-spalte]");
  document.querySelectorAll(".bd-spalte.ueber").forEach(s => s !== sp && s.classList.remove("ueber"));
  z.ziel = sp ? sp.dataset.bdSpalte : null;
  if (!sp) return;
  sp.classList.add("ueber");
  const liste = $(".bd-karten", sp), karten = [...liste.querySelectorAll(".bd-karte:not(.weg)")];
  const vor = karten.find(k => { const r = k.getBoundingClientRect(); return z.y < r.top + r.height / 2; }) || null;
  if (z.platz.parentNode !== liste || z.platz.nextElementSibling !== vor) liste.insertBefore(z.platz, vor);
}
function bdZugRollen() {   // am Rand weiterrollen
  const z = bdZug;
  if (!z || !z.aktiv) return;
  const sp = $(".bd-spalten", z.geist.parentNode), r = sp.getBoundingClientRect(), rand = 50;
  const links = sp.scrollLeft, oben = window.scrollY;
  if (z.y < r.bottom) { if (z.x < r.left + rand) sp.scrollLeft -= 12; else if (z.x > r.right - rand) sp.scrollLeft += 12; }
  if (z.y < rand) window.scrollBy(0, -10); else if (z.y > innerHeight - 24) window.scrollBy(0, 10);
  if (sp.scrollLeft !== links || window.scrollY !== oben) bdZugBewegen();
  requestAnimationFrame(bdZugRollen);
}
function bdZugEnde() {
  const z = bdZug;
  bdZug = null;
  if (!z) return;
  clearTimeout(z.timer);
  if (!z.aktiv) { if (bdNachholen) setTimeout(bdZeichnen); return; }   // erst nach dem Klick, sonst geht er verloren
  z.geist.remove(); z.platz.remove(); z.el.classList.remove("weg");
  document.body.classList.remove("bd-ziehen");
  document.querySelectorAll(".bd.zieht").forEach(x => x.classList.remove("zieht"));
  document.querySelectorAll(".bd-spalte.ueber").forEach(x => x.classList.remove("ueber"));
  bdKlickSperre = Date.now() + 300;
}
document.addEventListener("pointermove", e => {
  const z = bdZug;
  if (!z || e.pointerId !== z.id) return;
  z.x = e.clientX; z.y = e.clientY;
  if (z.aktiv) return bdZugBewegen();
  if (Math.hypot(z.x - z.x0, z.y - z.y0) < 6) return;
  if (z.maus) bdZugAktiv(); else bdZugEnde();   // Finger wischt: normales Blättern
});
document.addEventListener("pointerup", e => {
  const z = bdZug;
  if (!z || e.pointerId !== z.id) return;
  if (!z.aktiv) return bdZugEnde();
  if (!z.ziel) { bdZugEnde(); return bdZeichnen(); }
  const nachbar = (el, r) => { do el = el[r]; while (el && !el.matches(".bd-karte:not(.weg)")); return el ? el.dataset.kid : null; };
  const kid = z.el.dataset.kid, ziel = z.ziel, vor = nachbar(z.platz, "previousElementSibling"), nach = nachbar(z.platz, "nextElementSibling");
  const board = Object.keys(BD_ORTE).find(b => bdOrt(b).contains(z.el));
  const aufgabe = $("#crm-aufgaben").contains(z.el);
  bdZugEnde();
  if (!board) return aufgabe ? tagAblegen(kid, ziel) : imAblegen(kid, ziel);
  bdAblegen(board, kid, ziel, vor, nach);
});
document.addEventListener("pointercancel", e => { if (bdZug && e.pointerId === bdZug.id) { bdZugEnde(); bdZeichnen(); } });
document.addEventListener("keydown", e => { if (e.key === "Escape" && bdZug) { bdZugEnde(); bdZeichnen(); } });
document.addEventListener("touchmove", e => { if (bdZug && bdZug.aktiv) e.preventDefault(); }, { passive: false });

function bdAblegen(board, kid, spalte, vorId, nachId) {
  const L = bdStand(board), k = L.find(x => x.id === kid), pos = id => { const x = L.find(y => y.id === id); return x ? x.pos || 0 : null; };
  if (!k) return bdZeichnen();
  const a = pos(vorId), b = pos(nachId);
  const neu = a == null && b == null ? 0 : a == null ? b - 1 : b == null ? a + 1 : (a + b) / 2;
  if (spalte === k.spalte && (spalte === "spaeter" || neu === k.pos || (a == null && b == null))) return bdZeichnen();
  bdVerschieben(k, spalte, neu);
}
function bdVerschieben(k, spalte, pos) {
  if (spalte === "spaeter" && k.spalte !== "spaeter") { bdZeichnen(); return bdWann(k, pos); }
  bdOp("verschieben", { kid: k.id, spalte, pos });
}
function bdWann(k, pos) {   // „Später wieder ansprechen“: Datum abfragen; Abbrechen lässt die Karte, wo sie war
  const m = modal(`<h2>Wann wieder ansprechen?</h2><p class="kl">${esc(k.name)}</p>
    <div class="bd-schnell">${[[1, "1 Monat"], [3, "3 Monate"], [6, "6 Monate"], [12, "1 Jahr"]].map(([n, t]) => `<button class="crm-chipbtn" data-m="${n}">${t}</button>`).join("")}</div>
    ${feld("wieder_am", "Datum", bdInMonaten(3), "date", `min="${bdHeute()}"`)}
    <div class="crm-zeile" style="margin-top:12px"><button class="crm-btn bd-ok">Verschieben</button><button class="link bd-zu">Abbrechen</button><span class="rot bd-meld"></span></div>`);
  const d = $('[data-f="wieder_am"]', m);
  m.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { d.value = bdInMonaten(Number(b.dataset.m)); });
  $(".bd-zu", m).onclick = modalZu;
  $(".bd-ok", m).onclick = () => {
    if (!d.value) { $(".bd-meld", m).textContent = "Bitte ein Datum wählen."; return; }
    modalZu(); bdOp("verschieben", { kid: k.id, spalte: "spaeter", pos, felder: { wieder_am: d.value } });
  };
}

// ------------------------------------------------------------------ Kundenvorschläge beim Tippen des Namens
// Die Namen kommen aus namen.enc (nur mit dem Namensschlüssel lesbar) und bleiben nur im Speicher: Beim Sperren und
// sobald die App in den Hintergrund geht, sind sie wieder weg – wie bei „Namen einblenden“.
let BD_KUNDEN = null;   // [{ nr, name, such }]
const bdNorm = t => String(t || "").toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
async function bdKundenLaden() {
  if (BD_KUNDEN || !CRM_NK) return;
  const n = await namenEntschluesseln(CRM_NK, await laden("namen.enc"));
  if (!CRM_NK || document.hidden) return;   // inzwischen gesperrt oder im Hintergrund
  BD_KUNDEN = Object.entries(n).filter(([nr, name]) => /^K\d{5}$/.test(nr) && typeof name === "string")
    .map(([nr, name]) => ({ nr, name, such: " " + bdNorm(name) }));
}
function bdKundenSuche(text) {   // jedes getippte Wort muss ein Wortanfang im Namen sein, Reihenfolge egal
  const w = bdNorm(text).split(" ").filter(Boolean);
  if (!BD_KUNDEN || w.join("").length < 2) return [];
  return BD_KUNDEN.filter(k => w.every(x => k.such.includes(" " + x))).sort((a, b) => a.name.localeCompare(b.name, "de") || a.nr.localeCompare(b.nr));
}
function bdVorschlagZu() { document.querySelectorAll(".bd-vor").forEach(x => { x.hidden = true; x.innerHTML = ""; }); document.querySelectorAll(".bd-wer").forEach(x => x.textContent = ""); }
document.addEventListener("visibilitychange", () => { if (document.hidden) { BD_KUNDEN = null; bdVorschlagZu(); } });
function bdVorschlaege(m, nameFeld = "name") {
  const name = $(`[data-f="${nameFeld}"]`, m), nr = $('[data-f="kundennr"]', m), box = $(".bd-vor", m), wer = $(".bd-wer", m);
  let gewaehlt = "", lauf = 0;   // gewaehlt: Nummer, die gerade über einen Vorschlag kam
  const werZeigen = () => {
    const v = nr.value.trim().toUpperCase(), k = v && BD_KUNDEN && BD_KUNDEN.find(x => x.nr === v);
    wer.textContent = k ? "✓ " + k.name : v && BD_KUNDEN ? "Diese Nummer gibt es nicht im Bestand." : "";
  };
  const zu = () => { box.hidden = true; box.innerHTML = ""; };
  const nimm = k => { name.value = k.name; nr.value = gewaehlt = k.nr; lauf++; zu(); werZeigen(); name.focus(); };
  const zeigen = async () => {
    const l = ++lauf;
    if (bdNorm(name.value).replace(/ /g, "").length < 2) return zu();
    try { await bdKundenLaden(); } catch (e) { console.error("Kundenvorschläge", e); return zu(); }
    if (l !== lauf) return;
    const t = bdKundenSuche(name.value), rest = t.length - 6;
    if (!t.length) return zu();
    box.innerHTML = t.slice(0, 6).map(k => `<button type="button" data-nr="${k.nr}"><span>${esc(k.name)}</span><span class="kl">${k.nr}</span></button>`).join("")
      + (rest > 0 ? `<div class="kl">und ${rest} weitere – einfach weitertippen</div>` : "");
    box.hidden = false;
    box.querySelectorAll("button").forEach(b => b.onclick = () => { const k = BD_KUNDEN && BD_KUNDEN.find(x => x.nr === b.dataset.nr); if (k) nimm(k); });
  };
  name.addEventListener("input", () => {
    if (gewaehlt && nr.value === gewaehlt) { nr.value = ""; werZeigen(); }   // anderer Name → Nummer passt nicht mehr
    gewaehlt = ""; zeigen();
  });
  nr.addEventListener("input", () => { gewaehlt = ""; werZeigen(); });
  const tasten = e => {
    const b = [...box.querySelectorAll("button")], i = b.indexOf(document.activeElement);
    if (box.hidden || !b.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); b[Math.min(i + 1, b.length - 1)].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); i <= 0 ? name.focus() : b[i - 1].focus(); }
    else if (e.key === "Escape") { e.preventDefault(); zu(); name.focus(); }
  };
  name.addEventListener("keydown", tasten); box.addEventListener("keydown", tasten);
  bdKundenLaden().then(werZeigen).catch(e => console.error("Kundenvorschläge", e));
}

// ------------------------------------------------------------------ Karte anlegen und bearbeiten
function bdEditor(board, kid, spalteNeu) {
  const L = bdStand(board), k = kid ? L.find(x => x.id === kid) : { spalte: spalteNeu };
  if (!k) return;
  const wahl = (n, l, opts, v) => `<label class="crm-f"><span>${l}</span><select data-f="${n}">${opts.map(([o, t]) => `<option value="${o}" ${o === (v || "") ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  const nur = (s, html) => `<div data-nur="${s}" style="display:contents">${html}</div>`;
  const verlauf = (k.verlauf || []).slice().reverse().map(v => `<li><span class="kl">${datumDe((v.zeit || "").slice(0, 10))}</span> ${esc(v.text)}</li>`).join("");
  const m = modal(`<div class="crm-dkopf"><input class="crm-dname" data-f="name" aria-label="Name" placeholder="Name" autocomplete="off" value="${esc(k.name || "")}"><button class="link bd-zu">Schließen</button></div>
    <div class="bd-vor" hidden></div>
    <div class="crm-grid">
      <label class="crm-f"><span>Spalte</span><select class="bd-sp">${bdAlleSpalten(board).map(([s, t]) => `<option value="${s}" ${s === k.spalte ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
      <div>${feld("kundennr", "Kundennummer", k.kundennr, "text", `placeholder="kommt über den Namen" autocomplete="off"`)}<div class="bd-wer kl"></div></div>
      ${feld("thema", "Thema", k.thema, "text", `placeholder="${esc(BD.boards[board].beispiel || "z. B. Altersvorsorge")}"`)}
      ${board === "beratung" ? nur("antrag police geld", feld("gesellschaft", "Gesellschaft", k.gesellschaft) + feld("sparte", "Sparte", k.sparte)
        + feld("antragsnr", "Antragsnummer", k.antragsnr) + feld("police", "Policennummer", k.police)
        + feld("eingereicht_am", "Eingereicht am", k.eingereicht_am, "date") + feld("police_am", "Police erhalten am", k.police_am, "date")
        + feld("geld_am", "Abgerechnet am", k.geld_am, "date")) : ""}
      ${nur("nachbetreuung bewertung", wahl("bewertung", "Bewertung", [["", "Offen"], ...Object.entries(BD.bewertung)], k.bewertung)
        + `<label class="crm-f crm-check"><input type="checkbox" data-f="empfehlung" ${k.empfehlung ? "checked" : ""}> Empfehlung gefragt</label>`)}
      ${nur("nachbetreuung", feld("service_am", "Nächster Service am", k.service_am, "date"))}
      ${nur("spaeter", feld("wieder_am", "Wieder ansprechen am", k.wieder_am, "date"))}
      <label class="crm-f crm-check"><input type="checkbox" data-f="wichtig" ${k.wichtig ? "checked" : ""}> Wichtig</label>
    </div>
    <label class="crm-f"><span>Kurzer Kommentar (steht auf der Karte)</span><textarea data-f="kommentar" rows="2">${esc(k.kommentar || "")}</textarea></label>
    ${kid ? `<label class="crm-f"><span>Neue Notiz für den Verlauf</span><textarea class="bd-notiz" rows="2"></textarea></label>` : ""}
    <div class="crm-zeile"><button class="crm-btn bd-ok">${kid ? "Speichern" : "Karte anlegen"}</button>${kid ? `<button class="link bd-arch">Archivieren</button>` : ""}<span class="rot bd-meld"></span></div>
    ${verlauf ? `<h3>Verlauf</h3><ul class="crm-verlauf">${verlauf}</ul>` : ""}`);
  const sp = $(".bd-sp", m), zeigen = () => m.querySelectorAll("[data-nur]").forEach(x => x.style.display = x.dataset.nur.split(" ").includes(sp.value) ? "contents" : "none");
  sp.onchange = () => { zeigen(); const w = $('[data-f="wieder_am"]', m); if (sp.value === "spaeter" && !w.value) w.value = bdInMonaten(3); };
  zeigen();
  $(".bd-zu", m).onclick = modalZu;
  bdVorschlaege(m);
  if (!kid) $('[data-f="name"]', m).focus();
  if (kid) $(".bd-arch", m).onclick = () => { modalZu(); bdOp("archivieren", { kid }); };
  $(".bd-ok", m).onclick = () => {
    const f = {}, meld = t => { $(".bd-meld", m).textContent = t; };
    m.querySelectorAll("[data-f]").forEach(el => {
      const n = el.closest("[data-nur]");
      if (!n || n.dataset.nur.split(" ").includes(sp.value)) f[el.dataset.f] = el.type === "checkbox" ? el.checked : el.value.trim();
    });
    if (!f.name) return meld("Bitte einen Namen eingeben.");
    if (sp.value === "spaeter" && !f.wieder_am) return meld("Bitte ein Datum zum Wiederansprechen wählen.");
    modalZu();
    if (!kid) {
      for (const n of Object.keys(f)) if (!f[n]) delete f[n];
      return bdOp("neu", { kid: bdNeueId(), board, spalte: sp.value, pos: bdObenPos(L, sp.value), felder: f });
    }
    const neu = {};
    for (const [n, v] of Object.entries(f)) if ((k[n] ?? (typeof v === "boolean" ? false : "")) !== v) neu[n] = v || null;
    const notiz = $(".bd-notiz", m).value.trim();
    if (sp.value !== k.spalte) bdOp("verschieben", { kid, spalte: sp.value, pos: bdObenPos(L, sp.value), felder: neu });
    else if (Object.keys(neu).length) bdOp("aendern", { kid, felder: neu });
    if (notiz) bdOp("notiz", { kid, text: notiz });
  };
}

// ------------------------------------------------------------------ Einstieg (aus app.js)
function zeichneBeratungsBoard() {
  if (CRM_NK && Date.now() - BD_GELADEN > 60000) bdNeuLaden().then(bdZeichnen).catch(e => console.error(e));
  bdZeichnen();
}
