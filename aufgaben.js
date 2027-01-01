"use strict";
/* Aufgaben-CRM – eine Gesamtliste: To-dos, Reagieren, Warte auf Antwort, Wiedervorlagen.
   Daten: aufgaben.enc (mit dem Namensschlüssel verschlüsselt, nur auf deinen Geräten lesbar).
   Änderungen: sofort hier sichtbar, verschlüsselt in denselben privaten Briefkasten wie das Immobilien-CRM
   (Ops mit modul "aufgaben"); ohne Briefkasten „Als Datei senden“ (iCloud › 000_Finanzen Eingang).
   Wiedervorlagen aus dem Immobilien-CRM erscheinen mit, werden aber dort bearbeitet. */

let AUFG = null, AUFG_GELADEN = 0, AUFG_OFFEN = [], AUFG_FREMD = [];
let aBereich = "", aSuche = "", aVorschlagAlle = false;
const aufgAAD = enc.encode("finanz-aufgaben v1");
const A_DRINGEND = ["ueberfaellig", "heute", "nachfassen", "reagieren"];

// ------------------------------------------------------------------ Laden & Speichern
async function aufgNachLogin() { try { if (CRM_NK) await aufgNeuLaden(); } catch (e) { console.error("Aufgaben", e); } aufgZeichnen(); }
async function aufgNeuLaden() {
  if (!CRM_NK) return;
  let paket;
  try { paket = await laden("aufgaben.enc"); } catch { AUFG = { leer: true }; AUFG_GELADEN = Date.now(); return; }
  AUFG = await crmEntschluesseln(paket, aufgAAD);
  AUFG_GELADEN = Date.now();
  await aOffenLaden();
  const erledigt = new Set(AUFG.angewandt || []);
  AUFG_OFFEN = AUFG_OFFEN.filter(o => !erledigt.has(o.id));
  await aOffenSpeichern();
  await aFremdeLaden();
  aSenden();
}
function aufgSperren() { AUFG = null; AUFG_OFFEN = []; AUFG_FREMD = []; }
async function aOffenSpeichern() { try { localStorage.setItem("aufg-offen", JSON.stringify(await crmVerschluesseln(AUFG_OFFEN))); } catch (e) { console.error(e); } }
async function aOffenLaden() {
  try {
    const s = localStorage.getItem("aufg-offen");
    if (s) { const alt = await crmEntschluesseln(JSON.parse(s)); const ids = new Set(AUFG_OFFEN.map(o => o.id)); AUFG_OFFEN = [...AUFG_OFFEN, ...alt.filter(o => !ids.has(o.id))]; }
  } catch (e) { console.error(e); }
}

// ------------------------------------------------------------------ Briefkasten (gleiches Repo wie das Immobilien-CRM)
const aGh = () => (AUFG && AUFG._schreiben) || (typeof CRM !== "undefined" && CRM && CRM._schreiben) || null;
async function aGhFetch(pfad, opt = {}) {
  const z = aGh();
  return fetch(`https://api.github.com/repos/${z.repo}/contents/${pfad}`, { ...opt,
    headers: { Authorization: "Bearer " + z.token, Accept: "application/vnd.github+json", "Content-Type": "application/json" } });
}
let aSendetGerade = false;
async function aSenden() {
  if (!aGh() || aSendetGerade) return;
  const offen = AUFG_OFFEN.filter(o => !o._gesendet);
  if (!offen.length) return;
  aSendetGerade = true;
  try {
    const name = `ops/${new Date().toISOString().replace(/[:.]/g, "-")}-a-${b64ue(zufall(4))}.json`;
    const inhalt = btoa(JSON.stringify(await crmVerschluesseln(offen.map(({ _gesendet, ...o }) => o))));
    const r = await aGhFetch(name, { method: "PUT", body: JSON.stringify({ message: "aufgaben", content: inhalt }) });
    if (!r.ok) throw new Error("Briefkasten: " + r.status);
    offen.forEach(o => o._gesendet = true);
    await aOffenSpeichern();
  } catch (e) { console.error(e); }
  finally { aSendetGerade = false; aStatus(); }
}
async function aFremdeLaden() {   // Änderungen anderer Geräte, die der Mac noch nicht abgeholt hat
  AUFG_FREMD = [];
  if (!aGh()) return;
  try {
    const r = await aGhFetch("ops");
    if (!r.ok) return;
    const eigene = new Set(AUFG_OFFEN.map(o => o.id)), erledigt = new Set(AUFG.angewandt || []);
    for (const e of (await r.json()).filter(e => e.name.endsWith(".json"))) {
      const f = await aGhFetch(e.path);
      if (!f.ok) continue;
      const ops = await crmEntschluesseln(JSON.parse(atob((await f.json()).content.replace(/\n/g, ""))));
      AUFG_FREMD.push(...(Array.isArray(ops) ? ops : [ops]).filter(o => o.modul === "aufgaben" && !eigene.has(o.id) && !erledigt.has(o.id)));
    }
  } catch (e) { console.error(e); }
}
async function aAlsDateiSenden() {
  const offen = AUFG_OFFEN.map(({ _gesendet, ...o }) => o);
  if (!offen.length) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ paket: await crmVerschluesseln(offen) })], { type: "application/json" }));
  a.download = `aufgaben-iphone-${Date.now()}.json`;
  a.click();
  hinweisBanner("Datei <b>aufgaben-iphone-….json</b> in iCloud Drive › <b>000_Finanzen Eingang</b> sichern (oder auf dem Mac in den Eingang ziehen).");
}
function aStatus() {
  document.querySelectorAll(".a-status").forEach(el => {
    const offen = AUFG_OFFEN.length, ungesendet = AUFG_OFFEN.filter(o => !o._gesendet).length;
    el.innerHTML = !offen ? "" : aGh()
      ? `<span class="kl">${offen} Änderung(en) ${ungesendet ? "werden gesendet …" : "unterwegs zum Mac"} – erscheinen in ein paar Minuten fest.</span>`
      : `<span class="crm-warn">${offen} Änderung(en) nur auf diesem Gerät.</span> <button class="link a-datei">Als Datei senden</button>`;
    const b = $(".a-datei", el); if (b) b.onclick = aAlsDateiSenden;
  });
}

// ------------------------------------------------------------------ Änderungen (wie aufgaben.py, für die Sofort-Anzeige)
function aOp(art, daten) {
  const op = { id: "o" + Date.now().toString(36) + b64ue(zufall(4)), zeit: aJetzt(), art, modul: "aufgaben",
               quelle: /iPhone|iPad/.test(navigator.userAgent) ? "iPhone" : "Dashboard", ...daten };
  AUFG_OFFEN.push(op);
  aOffenSpeichern().then(aSenden);
  aufgZeichnen();
}
function aJetzt() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19); }
const aHeute = () => aJetzt().slice(0, 10);
function aPlusTage(iso, n) { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); }
function aTageSeit(iso) { return iso ? Math.round((new Date(aHeute() + "T12:00:00") - new Date(iso.slice(0, 10) + "T12:00:00")) / 864e5) : null; }

function aStand() {
  const d = JSON.parse(JSON.stringify(AUFG.aufgaben || {}));
  const setze = (a, f) => { for (const [k, v] of Object.entries(f || {})) { if (v === "" || v == null || v === false) delete a[k]; else a[k] = v; } };
  for (const op of [...AUFG_FREMD, ...AUFG_OFFEN].sort((x, y) => (x.zeit || "").localeCompare(y.zeit || ""))) {
    try {
      const z = op.zeit || aJetzt(), v = (art, text) => (a.verlauf = a.verlauf || []).push({ zeit: z, art, text });
      if (op.art === "neu") {
        const f = { art: "todo", bereich: "sonstiges", ...(op.felder || {}) };
        if (f.art === "warten" && !f.gesendet_am) f.gesendet_am = z.slice(0, 10);
        const notiz = f.notiz; delete f.notiz;
        d[op.aid] = { status: "offen", erstellt: z, geaendert: z, quelle: op.quelle, verlauf: [{ zeit: z, art: "angelegt", text: "Angelegt" }] };
        if (notiz) d[op.aid].verlauf.push({ zeit: z, art: "notiz", text: notiz });
        setze(d[op.aid], f);
        continue;
      }
      if (op.art === "vorschlag_annehmen") {
        const vs = (AUFG.vorschlaege || {})[op.vid];
        if (!vs || d[op.aid]) continue;
        d[op.aid] = { status: "offen", erstellt: z, geaendert: z, quelle: vs.quelle || "Mail", titel: vs.titel, art: vs.art, bereich: vs.bereich,
                      kontakt: vs.kontakt, kanal: vs.kanal || (vs.quelle === "Notiz" ? undefined : "mail"), betreff: vs.betreff, ...(vs.faellig ? { faellig: vs.faellig } : {}), ...(vs.kundennr ? { kundennr: vs.kundennr } : {}), verlauf: [{ zeit: z, art: "angelegt", text: `Aus ${vs.quelle || "Mail"} übernommen` }],
                      ...(vs.art === "warten" ? { gesendet_am: (vs.datum || z).slice(0, 10) } : {}), ...(op.felder || {}) };
        continue;
      }
      var a = d[op.aid];
      if (!a) continue;
      a.geaendert = z;
      if (op.art === "aendern") setze(a, op.felder);
      else if (["erledigt", "verworfen", "wieder_offen"].includes(op.art)) {
        a.status = op.art === "wieder_offen" ? "offen" : op.art;
        if (op.art === "erledigt") a.erledigt_am = z.slice(0, 10);
        v(op.art, op.text || { erledigt: "Erledigt", verworfen: "Verworfen", wieder_offen: "Wieder offen" }[op.art]);
      } else if (op.art === "antwort_erhalten") {
        v("antwort", op.text || "Antwort erhalten");
        if (op.weiter_als) { a.art = op.weiter_als; if (op.faellig) a.faellig = op.faellig; } else { a.status = "erledigt"; a.erledigt_am = z.slice(0, 10); }
      } else if (op.art === "nachgefasst") {
        a.gesendet_am = z.slice(0, 10); a.nachgefasst = (a.nachgefasst || 0) + 1; v("nachgefasst", op.text || `${a.nachgefasst}. Mal nachgefasst`);
      } else if (op.art === "verschieben") {
        if (op.faellig) a.faellig = op.faellig; else delete a.faellig; v("verschoben", "Neu fällig: " + (op.faellig ? datumDe(op.faellig) : "ohne Datum"));
      } else if (op.art === "notiz" && op.text) v("notiz", op.text);
    } catch (e) { console.error(e); }
  }
  return d;
}

function aGruppen(d) {
  const heute = aHeute(), woche = aPlusTage(heute, 7), std = AUFG.nachfassen_tage || 21;
  const offen = [...Object.entries(d).filter(([, a]) => a.status === "offen").map(([id, a]) => ({ id, ...a })), ...(AUFG.aus_crm || [])];
  const g = { ueberfaellig: [], heute: [], nachfassen: [], reagieren: [], woche: [], warten: [], spaeter: [], ohne_datum: [] };
  for (const a of offen) {
    if (a.art === "warten") {
      a.tage_offen = aTageSeit(a.gesendet_am) || 0;
      const grenze = Number(a.nachfassen_tage || std);
      a.nachfassen_ab = a.gesendet_am ? aPlusTage(a.gesendet_am, grenze) : null;
      (a.tage_offen >= grenze || (a.faellig && a.faellig <= heute) ? g.nachfassen : g.warten).push(a);
      continue;
    }
    const f = a.faellig;
    if (f && f < heute) g.ueberfaellig.push(a);
    else if (f && f === heute) g.heute.push(a);
    else if (a.art === "reagieren" && !f) g.reagieren.push(a);
    else if (f && f <= woche) g.woche.push(a);
    else if (f) g.spaeter.push(a);
    else g.ohne_datum.push(a);
  }
  const sort = (x, y) => (!!y.wichtig - !!x.wichtig) || (x.faellig || "9999").localeCompare(y.faellig || "9999") || (x.erstellt || "").localeCompare(y.erstellt || "");
  for (const k in g) g[k].sort(k === "nachfassen" || k === "warten" ? (x, y) => y.tage_offen - x.tage_offen : sort);
  return g;
}

function aVorschlaege() {   // noch offene Vorschläge (ohne die, die hier schon angenommen/abgelehnt wurden)
  const V = { ...(AUFG.vorschlaege || {}) };
  for (const op of [...AUFG_FREMD, ...AUFG_OFFEN]) {
    if (op.art !== "vorschlag_annehmen" && op.art !== "vorschlag_ablehnen") continue;
    const v = V[op.vid]; delete V[op.vid];
    if (op.absender_ignorieren && v && v.adresse) for (const k of Object.keys(V)) if (V[k].adresse === v.adresse) delete V[k];
  }
  return Object.entries(V).sort((x, y) => (y[1].quelle === "Notiz") - (x[1].quelle === "Notiz") || (y[1].datum || "").localeCompare(x[1].datum || ""));   // eigene Notizen zuerst
}
function aVorschlagKarte() {
  const L = aVorschlaege(), B = AUFG.bereiche || {};
  if (!L.length) return "";
  const zeigen = aVorschlagAlle ? L : L.slice(0, 12);
  const zeilen = zeigen.map(([vid, v]) => `<div class="a-zeile a-vorschlag"><span class="a-haken a-leer">${v.art === "warten" ? "⏳" : "↩︎"}</span>
    <div class="a-mitte"><div class="a-titel">${esc(v.titel)}</div>
      <div class="crm-chips"><span class="crm-chip">${esc((AUFG.arten || {})[v.art] || "Reagieren")}</span>
        ${v.kontakt ? `<span class="crm-chip obj">${esc(v.kontakt)}</span>` : ""}<span class="crm-chip">${datumDe((v.datum || "").slice(0, 10))}</span>
        <select class="a-v-ber" data-vid="${esc(vid)}">${Object.entries(B).map(([k, t]) => `<option value="${k}" ${k === v.bereich ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
      <div class="crm-letzt">${v.quelle === "Notiz" ? "📝" : v.quelle === "WhatsApp" ? "💬" : "✉️"} ${esc(v.betreff || "")}</div></div>
    <div class="a-knoepfe"><button class="a-k a-ja" data-vid="${esc(vid)}">Übernehmen</button><button class="a-k" data-nein="${esc(vid)}">Nein</button>${v.quelle === "Notiz" ? "" : `<button class="a-k" data-nie="${esc(vid)}" title="${v.quelle === "WhatsApp" ? "Diesen Chat" : "Diesen Absender"} nie mehr vorschlagen">${v.quelle === "WhatsApp" ? "Chat nie" : "Absender nie"}</button>`}</div></div>`).join("");
  const quellen = [...new Set(L.map(([, v]) => v.quelle || "Mail"))].join(" & ");
  return card(`Vorschläge aus ${esc(quellen)} <span class="kl">${L.length}</span>`, `<div class="a-liste">${zeilen}</div>`
    + (L.length > zeigen.length ? `<button class="link a-v-alle">Alle ${L.length} anzeigen</button>` : ""),
    "Von deiner lokalen KI auf dem Mac erkannt – erst mit „Übernehmen“ wird daraus eine Aufgabe. Antwortest du (per Mail bzw. im Chat), verschwindet der Vorschlag von selbst.");
}

// ------------------------------------------------------------------ Darstellung
const A_ICON = { todo: "☐", reagieren: "↩︎", warten: "⏳", wiedervorlage: "⏰" };
function aZeile(a) {
  const B = AUFG.bereiche || {}, heute = aHeute(), chips = [];
  if (a.wichtig) chips.push(`<span class="crm-chip heiss">wichtig</span>`);
  chips.push(`<span class="crm-chip">${esc(B[a.bereich] || a.bereich || "")}</span>`);
  if (a.kontakt) chips.push(`<span class="crm-chip obj">${esc(a.kontakt)}</span>`);
  if (a.art === "warten") {
    const grenze = Number(a.nachfassen_tage || AUFG.nachfassen_tage || 21), t = a.tage_offen || 0;
    chips.push(`<span class="crm-chip ${t >= grenze + 7 ? "rot" : t >= grenze ? "a-gelb" : ""}">seit ${t} Tag${t === 1 ? "" : "en"}${a.nachgefasst ? ` · ${a.nachgefasst}× nachgefasst` : ""}</span>`);
    if (t < grenze && a.nachfassen_ab) chips.push(`<span class="crm-chip">nachfassen ab ${datumDe(a.nachfassen_ab)}</span>`);
  } else if (a.faellig) chips.push(`<span class="crm-chip ${a.faellig < heute ? "rot" : ""}">${a.faellig === heute ? "heute" : datumDe(a.faellig)}</span>`);
  if (a.nur_lesen) chips.push(`<span class="crm-chip">Immobilien-CRM${a.phase ? " · " + esc(a.phase) : ""}</span>`);
  let knoepfe = "";
  if (a.nur_lesen) knoepfe = `<button class="a-k" data-crm="${esc(a.id.slice(4))}">öffnen</button>`;
  else if (a.status !== "offen") knoepfe = `<button class="a-k" data-op="wieder_offen" data-aid="${a.id}">wieder öffnen</button>`;
  else if (a.art === "warten") knoepfe = `<button class="a-k" data-op="nachgefasst" data-aid="${a.id}">nachgefasst</button><button class="a-k" data-op="antwort" data-aid="${a.id}">Antwort da</button>`;
  else knoepfe = `<button class="a-k" data-op="morgen" data-aid="${a.id}">morgen</button>`;
  const haken = a.nur_lesen ? `<span class="a-haken a-leer">${A_ICON[a.art] || "•"}</span>`
    : a.status === "offen" ? `<button class="a-haken" data-op="erledigt" data-aid="${a.id}" title="Erledigt">${A_ICON[a.art] || "☐"}</button>`
    : `<span class="a-haken a-leer">${a.status === "erledigt" ? "✓" : "✕"}</span>`;
  const letzte = (a.verlauf || []).filter(v => v.art === "notiz").slice(-1)[0];
  return `<div class="a-zeile ${a.status !== "offen" ? "a-zu" : ""}">${haken}
    <div class="a-mitte" ${a.nur_lesen ? `data-crm="${esc(a.id.slice(4))}"` : `data-detail="${a.id}"`}>
      <div class="a-titel">${esc(a.titel)}</div>
      <div class="crm-chips">${chips.join("")}</div>
      ${letzte ? `<div class="crm-letzt">📝 ${esc(letzte.text)}</div>` : ""}
    </div><div class="a-knoepfe">${knoepfe}</div></div>`;
}
function aListe(titel, liste, sub = "") {
  return card(`${titel} <span class="kl">${liste.length}</span>`, liste.length ? `<div class="a-liste">${liste.map(aZeile).join("")}</div>` : leer("Nichts offen."), sub);
}
function aKopf(mitFilter) {
  return `<div class="crm-kopf"><button class="crm-btn a-neu">+ Neue Aufgabe</button>
    ${mitFilter ? `<select class="crm-sel a-f-ber"><option value="">Alle Bereiche</option>${Object.entries(AUFG.bereiche || {}).map(([k, t]) => `<option value="${k}" ${k === aBereich ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>
    <input type="search" class="crm-sel a-f-such" placeholder="Titel, Kontakt, Notiz …" value="${esc(aSuche)}">` : ""}</div><div class="a-status crm-status"></div>`;
}
function aPasst(a) {
  if (aBereich && a.bereich !== aBereich) return false;
  const q = aSuche.trim().toLowerCase();
  return !q || [a.titel, a.kontakt, a.kundennr, ...(a.verlauf || []).map(v => v.text)].join(" ").toLowerCase().includes(q);
}

function zeichneAHeute(g) {
  const n = k => g[k].length;
  const kopf = `<div class="a-kacheln">${[["ueberfaellig", "überfällig", "rot"], ["heute", "heute", ""], ["nachfassen", "nachfassen", "a-gelb"], ["reagieren", "reagieren", ""], ["warten", "warte auf Antwort", ""]]
    .map(([k, t, c]) => `<div class="a-kachel ${n(k) ? c : ""}"><b>${n(k)}</b><span>${t}</span></div>`).join("")}</div>`;
  let h = aKopf(false) + kopf + aVorschlagKarte();
  const T = AUFG.gruppen_titel || {};
  for (const k of [...A_DRINGEND, "woche"]) if (g[k].length || A_DRINGEND.includes(k)) h += aListe(T[k] || k, g[k]);
  if (!A_DRINGEND.some(k => g[k].length)) h = h.replace(/(<div class="card">)/, `$1<p class="a-gut">Heute ist nichts Dringendes offen.</p>`);
  $("#a-heute").innerHTML = h;
}
function zeichneAWarten(g) {
  const std = AUFG.nachfassen_tage || 21;
  $("#a-warten").innerHTML = aKopf(false) + aListe("Nachfassen fällig", g.nachfassen, `Länger als ${std} Tage ohne Antwort (je Aufgabe änderbar).`)
    + aListe("Ich warte auf Antwort", g.warten);
}
function zeichneAAlle(g) {
  const alle = Object.values(g).flat().filter(aPasst), B = AUFG.bereiche || {};
  const je = {}; alle.forEach(a => (je[a.bereich || "sonstiges"] = je[a.bereich || "sonstiges"] || []).push(a));
  let h = aKopf(true);
  const reihen = Object.keys(B).filter(k => je[k]);
  h += reihen.length ? reihen.map(k => aListe(B[k], je[k])).join("") : leer("Keine offenen Aufgaben" + (aBereich || aSuche ? " für diesen Filter." : "."));
  $("#a-alle").innerHTML = h;
}
function zeichneAErledigt(d) {
  const zu = Object.entries(d).filter(([, a]) => a.status !== "offen").map(([id, a]) => ({ id, ...a })).filter(aPasst)
    .sort((x, y) => (y.erledigt_am || y.geaendert || "").localeCompare(x.erledigt_am || x.geaendert || ""));
  $("#a-erledigt").innerHTML = aKopf(true) + aListe("Erledigt & verworfen (90 Tage)", zu.slice(0, 200));
}

function aBinden() {
  const root = document;
  root.querySelectorAll(".a-neu").forEach(b => b.onclick = () => aEditor(null));
  root.querySelectorAll(".a-f-ber").forEach(s => s.onchange = () => { aBereich = s.value; aufgZeichnen(); });
  root.querySelectorAll(".a-f-such").forEach(q => q.oninput = e => {
    aSuche = e.target.value; const pos = e.target.selectionStart; aufgZeichnen();
    const n = document.querySelector("section.on .a-f-such"); if (n) { n.focus(); n.setSelectionRange(pos, pos); }
  });
  root.querySelectorAll("[data-detail]").forEach(el => el.onclick = () => aEditor(el.dataset.detail));
  root.querySelectorAll(".a-ja").forEach(b => b.onclick = () => {
    const sel = document.querySelector(`.a-v-ber[data-vid="${CSS.escape(b.dataset.vid)}"]`), v = (AUFG.vorschlaege || {})[b.dataset.vid] || {};
    aOp("vorschlag_annehmen", { vid: b.dataset.vid, aid: "a" + [...zufall(5)].map(x => x.toString(16).padStart(2, "0")).join(""),
                                ...(sel && sel.value !== v.bereich ? { felder: { bereich: sel.value } } : {}) });
  });
  root.querySelectorAll("[data-nein]").forEach(b => b.onclick = () => aOp("vorschlag_ablehnen", { vid: b.dataset.nein }));
  root.querySelectorAll("[data-nie]").forEach(b => b.onclick = () => aOp("vorschlag_ablehnen", { vid: b.dataset.nie, absender_ignorieren: true }));
  root.querySelectorAll(".a-v-alle").forEach(b => b.onclick = () => { aVorschlagAlle = true; aufgZeichnen(); });
  root.querySelectorAll("#a-heute [data-crm], #a-warten [data-crm], #a-alle [data-crm]").forEach(el => el.onclick = () => {
    if (typeof CRM !== "undefined" && CRM && CRM.personen && CRM.personen[el.dataset.crm]) detailOeffnen(el.dataset.crm);
    else hinweisBanner("Diese Wiedervorlage gehört zum Immobilien-CRM – bitte dort öffnen.");
  });
  root.querySelectorAll(".a-haken[data-op], .a-k[data-op]").forEach(b => b.onclick = e => {
    e.stopPropagation();
    const aid = b.dataset.aid, op = b.dataset.op;
    if (op === "morgen") aOp("verschieben", { aid, faellig: aPlusTage(aHeute(), 1) });
    else if (op === "antwort") aAntwort(aid);
    else aOp(op, { aid });
  });
  aStatus();
}


// ------------------------------------------------------------------ Board (verschiebbare Kacheln wie im Immobilien-CRM)
const A_SPALTEN = [["vorschlag", "Vorschläge"], ["reagieren", "Reagieren"], ["todo", "To-do"], ["warten", "Warte auf Antwort"],
                   ["wiedervorlage", "Wiedervorlage"], ["erledigt", "Erledigt (14 Tage)"]];
function aKachel(a, spalte) {
  const B = AUFG.bereiche || {}, heute = aHeute(), chips = [];
  if (a.wichtig) chips.push(`<span class="crm-chip heiss">wichtig</span>`);
  if (a.kontakt) chips.push(`<span class="crm-chip obj">${esc(a.kontakt)}</span>`);
  chips.push(`<span class="crm-chip">${esc(B[a.bereich] || a.bereich || "")}</span>`);
  if (spalte === "warten") {
    const grenze = Number(a.nachfassen_tage || AUFG.nachfassen_tage || 21), t = a.tage_offen || 0;
    chips.push(`<span class="crm-chip ${t >= grenze + 7 ? "rot" : t >= grenze ? "a-gelb" : ""}">seit ${t} T.</span>`);
  } else if (a.faellig && spalte !== "erledigt") chips.push(`<span class="crm-chip ${a.faellig < heute ? "rot" : ""}">⏰ ${a.faellig === heute ? "heute" : datumDe(a.faellig)}</span>`);
  if (a.nur_lesen) chips.push(`<span class="crm-chip">Immobilien-CRM</span>`);
  const quelle = a.kanal === "whatsapp" || a.quelle === "WhatsApp" ? "💬 " : a.kanal === "mail" || a.quelle === "Mail" ? "✉️ " : "";
  const zieh = a.nur_lesen ? "" : `draggable="true"`;
  const attr = a._vid ? `data-k-vid="${esc(a._vid)}"` : a.nur_lesen ? `data-k-crm="${esc(a.id.slice(4))}"` : `data-k-aid="${esc(a.id)}"`;
  const knoepfe = a._vid ? `<div class="a-kk"><button class="a-k a-ja" data-vid="${esc(a._vid)}">Übernehmen</button><button class="a-k" data-nein="${esc(a._vid)}">Nein</button></div>` : "";
  return `<div class="crm-karte a-karte ${spalte === "erledigt" ? "a-zu" : ""}" ${zieh} ${attr}>
    <div class="crm-name">${quelle}${esc(a.titel)}</div><div class="crm-chips">${chips.join("")}</div>
    ${a._vid && a.betreff ? `<div class="crm-letzt">${esc(a.betreff)}</div>` : ""}${knoepfe}</div>`;
}
function zeichneABoard(d, g) {
  const offen = Object.values(g).flat().filter(aPasst);
  const grenze = aPlusTage(aHeute(), -14);
  const spalten = {
    vorschlag: aVorschlaege().map(([vid, v]) => ({ ...v, _vid: vid, id: vid })).filter(aPasst),
    reagieren: offen.filter(a => a.art === "reagieren"), todo: offen.filter(a => a.art === "todo"),
    warten: offen.filter(a => a.art === "warten").sort((x, y) => (y.tage_offen || 0) - (x.tage_offen || 0)),
    wiedervorlage: offen.filter(a => a.art === "wiedervorlage"),
    erledigt: Object.entries(d).filter(([, a]) => a.status === "erledigt" && (a.erledigt_am || "") >= grenze).map(([id, a]) => ({ id, ...a })).filter(aPasst)
      .sort((x, y) => (y.erledigt_am || "").localeCompare(x.erledigt_am || "")),
  };
  const nachDatum = (x, y) => (!!y.wichtig - !!x.wichtig) || (x.faellig || "9999").localeCompare(y.faellig || "9999");
  ["reagieren", "todo", "wiedervorlage"].forEach(k => spalten[k].sort(nachDatum));
  $("#a-board").innerHTML = aKopf(true) + `<div class="crm-board">${A_SPALTEN.map(([k, t]) => `<div class="crm-spalte" data-a-spalte="${k}">
      <div class="crm-sp-kopf">${t} <span class="kl">${spalten[k].length}</span>${["reagieren", "todo", "warten", "wiedervorlage"].includes(k) ? `<button class="crm-plus" data-a-neu="${k}" title="Neue Aufgabe">+</button>` : ""}</div>
      <div class="crm-karten">${spalten[k].map(a => aKachel(a, k)).join("") || `<div class="kl a-leer-sp">${k === "vorschlag" ? "Keine offenen Vorschläge" : "–"}</div>`}</div></div>`).join("")}</div>
    <div class="kl" style="margin-top:6px">Kacheln ziehen, um sie zu verschieben (Mac/iPad). Auf dem iPhone: Kachel antippen und die Art im Editor ändern.</div>`;
  const root = $("#a-board");
  root.querySelectorAll("[data-k-aid]").forEach(el => el.onclick = e => { if (!e.target.closest("button")) aEditor(el.dataset.kAid); });
  root.querySelectorAll("[data-k-crm]").forEach(el => el.onclick = () => {
    if (typeof CRM !== "undefined" && CRM && CRM.personen && CRM.personen[el.dataset.kCrm]) detailOeffnen(el.dataset.kCrm);
    else hinweisBanner("Diese Wiedervorlage gehört zum Immobilien-CRM – bitte dort öffnen.");
  });
  root.querySelectorAll("[data-a-neu]").forEach(b => b.onclick = () => aEditor(null, b.dataset.aNeu));
  root.querySelectorAll(".a-karte[draggable]").forEach(k => k.addEventListener("dragstart", e => {
    e.dataTransfer.setData("text/plain", JSON.stringify({ aid: k.dataset.kAid, vid: k.dataset.kVid, von: k.closest("[data-a-spalte]").dataset.aSpalte }));
    k.classList.add("zieht");
  }));
  root.querySelectorAll("[data-a-spalte]").forEach(sp => {
    sp.addEventListener("dragover", e => { e.preventDefault(); sp.classList.add("ueber"); });
    sp.addEventListener("dragleave", () => sp.classList.remove("ueber"));
    sp.addEventListener("drop", e => {
      e.preventDefault(); sp.classList.remove("ueber");
      let x; try { x = JSON.parse(e.dataTransfer.getData("text/plain")); } catch { return; }
      aVerschieben(x, sp.dataset.aSpalte, d);
    });
  });
}
function aVerschieben({ aid, vid, von }, nach, d) {
  if (!nach || von === nach) return;
  if (vid) {   // Vorschlag
    if (nach === "erledigt") aOp("vorschlag_ablehnen", { vid });
    else if (nach !== "vorschlag") aOp("vorschlag_annehmen", { vid, aid: "a" + [...zufall(5)].map(b => b.toString(16).padStart(2, "0")).join(""), felder: { art: nach } });
    return;
  }
  if (!aid || nach === "vorschlag") return;
  const a = d[aid] || {};
  if (nach === "erledigt") return aOp("erledigt", { aid });
  if (von === "erledigt") aOp("wieder_offen", { aid });
  if (a.art === "warten" && nach === "reagieren" && von !== "erledigt") return aOp("antwort_erhalten", { aid, weiter_als: "reagieren" });
  if (a.art !== nach) aOp("aendern", { aid, felder: { art: nach, ...(nach === "warten" && !a.gesendet_am ? { gesendet_am: aHeute() } : {}) } });
}

// ------------------------------------------------------------------ Editor
function aEditor(aid, artNeu) {
  const d = aStand(), a = aid ? d[aid] : { art: artNeu || "todo", bereich: aBereich || "sonstiges" }, B = AUFG.bereiche || {}, AR = AUFG.arten || {};
  if (aid && !a) return;
  const sel = (k, l, opts, v) => `<label class="crm-f"><span>${l}</span><select data-f="${k}">${Object.entries(opts).map(([o, t]) => `<option value="${o}" ${o === v ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  const verlauf = (a.verlauf || []).slice().reverse().map(v => `<li><span class="kl">${datumDe((v.zeit || "").slice(0, 10))}</span> ${esc(v.text)}</li>`).join("");
  const m = modal(`<div class="crm-dkopf"><input class="crm-dname" data-f="titel" placeholder="Was ist zu tun?" value="${esc(a.titel || "")}"><button class="link a-zu-btn">Schließen</button></div>
    <div class="crm-grid" style="margin-top:12px">
      ${sel("art", "Art", AR, a.art)}${sel("bereich", "Bereich", B, a.bereich)}
      ${feld("kontakt", "Kontakt", a.kontakt)}${feld("kundennr", "Kundennummer", a.kundennr)}
      ${feld("faellig", "Fällig am", a.faellig, "date")}
      <span class="a-nur-warten">${feld("gesendet_am", "Rausgeschickt am", a.gesendet_am, "date")}</span>
      <span class="a-nur-warten">${feld("nachfassen_tage", "Nachfassen nach … Tagen", a.nachfassen_tage || "", "number", `placeholder="${AUFG.nachfassen_tage || 21}" min="1"`)}</span>
      ${sel("kanal", "Kanal", { "": "–", mail: "Mail", whatsapp: "WhatsApp", telefon: "Telefon", post: "Post", persoenlich: "Persönlich" }, a.kanal || "")}
      <label class="crm-f crm-check"><input type="checkbox" data-f="wichtig" ${a.wichtig ? "checked" : ""}> wichtig</label>
    </div>
    <label class="crm-f" style="margin-top:10px"><span>${aid ? "Neue Notiz" : "Notiz"}</span><textarea data-notiz rows="2"></textarea></label>
    <div class="crm-zeile" style="margin-top:12px"><button class="crm-btn a-speichern">${aid ? "Speichern" : "Anlegen"}</button>
      ${aid && a.status === "offen" ? `<button class="link" data-x="erledigt">Erledigt</button> <button class="link" data-x="verworfen">Verwerfen</button>` : ""}
      ${aid && a.status !== "offen" ? `<button class="link" data-x="wieder_offen">Wieder öffnen</button>` : ""}
      <span class="kl a-meld"></span></div>
    ${verlauf ? `<h3 style="margin:14px 0 6px;font-size:14px">Verlauf</h3><ul class="crm-verlauf">${verlauf}</ul>` : ""}`);
  const warten = () => m.querySelectorAll(".a-nur-warten").forEach(x => x.style.display = $('[data-f="art"]', m).value === "warten" ? "" : "none");
  $('[data-f="art"]', m).onchange = warten; warten();
  $(".a-zu-btn", m).onclick = modalZu;
  m.querySelectorAll("[data-x]").forEach(b => b.onclick = () => { aOp(b.dataset.x, { aid }); modalZu(); });
  $(".a-speichern", m).onclick = () => {
    const f = {};
    m.querySelectorAll("[data-f]").forEach(el => { f[el.dataset.f] = el.type === "checkbox" ? el.checked : el.value.trim(); });
    if (f.nachfassen_tage) f.nachfassen_tage = Number(f.nachfassen_tage);
    if (f.art !== "warten") { delete f.gesendet_am; delete f.nachfassen_tage; }
    const notiz = $("[data-notiz]", m).value.trim();
    if (!f.titel) { $(".a-meld", m).textContent = "Bitte einen Titel eingeben."; return; }
    if (!aid) {
      for (const k of Object.keys(f)) if (f[k] === "" || f[k] === false) delete f[k];
      if (notiz) f.notiz = notiz;
      aOp("neu", { aid: "a" + [...zufall(5)].map(x => x.toString(16).padStart(2, "0")).join(""), felder: f });
    } else {
      const geaendert = {};
      for (const [k, v] of Object.entries(f)) if ((a[k] ?? (typeof v === "boolean" ? false : "")) !== v) geaendert[k] = v === false ? null : v;
      if (Object.keys(geaendert).length) aOp("aendern", { aid, felder: geaendert });
      if (notiz) aOp("notiz", { aid, text: notiz });
    }
    modalZu();
  };
}
function aAntwort(aid) {
  const m = modal(`<h2 style="margin-top:0">Antwort erhalten</h2>
    <label class="crm-f"><span>Was kam zurück? (optional)</span><textarea data-t rows="2"></textarea></label>
    <div class="crm-zeile" style="margin-top:12px"><button class="crm-btn" data-w="">Erledigt</button>
    <button class="crm-btn" data-w="reagieren">Jetzt muss ich reagieren</button><button class="link a-zu-btn">Abbrechen</button></div>`);
  $(".a-zu-btn", m).onclick = modalZu;
  m.querySelectorAll("[data-w]").forEach(b => b.onclick = () => {
    const text = $("[data-t]", m).value.trim();
    aOp("antwort_erhalten", { aid, ...(text ? { text } : {}), ...(b.dataset.w ? { weiter_als: b.dataset.w } : {}) });
    modalZu();
  });
}

// ------------------------------------------------------------------ Einstieg
function aufgZeichnen() {
  const ziele = ["a-heute", "a-board", "a-warten", "a-alle", "a-erledigt"].map(id => document.getElementById(id));
  if (ziele.some(z => !z)) return;
  if (!AUFG) {
    const html = card("Aufgaben", `<p>Die Aufgabenliste enthält Namen und ist deshalb extra geschützt.</p><button class="crm-btn" id="a-auf">Mit Face ID öffnen</button> <span id="a-auf-f" class="kl"></span>`);
    ziele.forEach(z => z.innerHTML = html);
    document.querySelectorAll("#a-auf").forEach(b => b.onclick = async () => {
      try { if (!CRM_NK) await crmEntsperren(); await aufgNeuLaden(); aufgZeichnen(); if (typeof crmZeichnen === "function") crmZeichnen(); }
      catch (e) { document.querySelectorAll("#a-auf-f").forEach(x => x.textContent = e.name === "NotAllowedError" ? "Abgebrochen." : (e.message || String(e))); }
    });
    return;
  }
  if (AUFG.leer) { AUFG = { aufgaben: {}, aus_crm: [], bereiche: {}, arten: {}, gruppen_titel: {} }; }
  const d = aStand(), g = aGruppen(d);
  zeichneAHeute(g); zeichneABoard(d, g); zeichneAWarten(g); zeichneAAlle(g); zeichneAErledigt(d);
  aBinden();
  aZaehler(A_DRINGEND.reduce((s, k) => s + g[k].length, 0));
}
function aZaehler(n) {   // Zahl an „CRM“ und am Reiter „Aufgaben“ (überfällig + heute + nachfassen + reagieren)
  const zahl = n ? ` <span class="a-badge">${n}</span>` : "";
  const c = document.querySelector('.ebenen button[data-ebene="crm"]'), b = document.querySelector('#tabs-crm button[data-tab="crm-aufgaben"]');
  if (c) c.innerHTML = "CRM" + zahl;
  if (b) b.innerHTML = "Aufgaben" + zahl;
}
function zeichneAufgaben(D) {
  if (!AUFG && D && D.aufgaben) aZaehler(A_DRINGEND.reduce((s, k) => s + (D.aufgaben[k] || 0), 0));   // ohne Face ID: nur Zahlen
  if (CRM_NK && Date.now() - AUFG_GELADEN > 60000) aufgNeuLaden().then(aufgZeichnen).catch(e => console.error(e));
  aufgZeichnen();
}
