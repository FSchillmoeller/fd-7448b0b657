"use strict";
/* Immobilien-CRM – Board wie Trello, Veranstaltungen, Verkäufe, Statistik.
   Daten: crm.enc (mit dem Namensschlüssel verschlüsselt, nur auf deinen Geräten lesbar).
   Änderungen: werden sofort hier angezeigt und verschlüsselt in den privaten Briefkasten (GitHub) gelegt;
   der Mac holt sie ab und übernimmt sie. Ohne Briefkasten: „Als Datei senden“ (iCloud › 000_Finanzen Eingang). */

let CRM = null, CRM_NK = null, CRM_GELADEN = 0, CRM_OFFEN = [], CRM_FREMD = [];
let crmWelt = "meine", crmBerater = "", crmSuche = "", crmArchiv = false, crmDetail = null, crmVerkaufEdit = null;
const crmAAD = enc.encode("finanz-crm v1"), opAAD = enc.encode("finanz-crm-op v1");

// ------------------------------------------------------------------ Krypto & Laden
async function crmAes(nk, nutzung) { return crypto.subtle.importKey("raw", nk, "AES-GCM", false, nutzung); }
async function gunzipJson(buf) { return JSON.parse(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text()); }
async function gzip(text) { return new Uint8Array(await new Response(new Blob([enc.encode(text)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()); }
async function crmVerschluesseln(obj) {
  const iv = zufall(12), key = await crmAes(CRM_NK, ["encrypt"]);
  return { v: 1, iv: b64e(iv), ct: b64e(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: opAAD }, key, await gzip(JSON.stringify(obj)))) };
}
async function crmEntschluesseln(paket, aad = opAAD) {
  const key = await crmAes(CRM_NK, ["decrypt"]);
  return gunzipJson(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(paket.iv), additionalData: aad }, key, b64d(paket.ct)));
}
async function crmNkAus(kek, id) {
  const liste = (ZUGANG && ZUGANG.namen) || [];
  for (const e of [...liste.filter(x => x.id === id), ...liste.filter(x => x.id !== id)]) {
    try { return await entpacken(kek, e.wrapped); } catch { /* anderer Passkey */ }
  }
  return null;
}
async function crmNachLogin(kek, id) {
  try { CRM_NK = await crmNkAus(kek, id); if (CRM_NK) await crmNeuLaden(); } catch (e) { console.error("CRM", e); }
}
async function crmEntsperren() {
  const { id, prf } = await passkeyPrf(ZUGANG);
  CRM_NK = await crmNkAus(await kekAusPrf(prf), id);
  if (!CRM_NK) throw new Error("Kein Namensschlüssel auf diesem Gerät – bitte zuerst „Namen freischalten“ (Seite im Ordner Finanzen-Privat).");
  await crmNeuLaden();
}
async function crmNeuLaden() {
  let paket;
  try { paket = await laden("crm.enc"); } catch { CRM = { leer: true }; CRM_GELADEN = Date.now(); return; }
  CRM = await crmEntschluesseln(paket, crmAAD);
  CRM_GELADEN = Date.now();
  await offenLaden();
  const erledigt = new Set(CRM.angewandt || []);
  CRM_OFFEN = CRM_OFFEN.filter(o => !erledigt.has(o.id));
  await offenSpeichern();
  await fremdeLaden();
  senden();
}
function crmSperren() { CRM = null; CRM_NK = null; CRM_OFFEN = []; CRM_FREMD = []; crmDetail = null; }

// offene (noch nicht vom Mac übernommene) Änderungen: verschlüsselt im Gerät
async function offenSpeichern() { try { localStorage.setItem("crm-offen", JSON.stringify(await crmVerschluesseln(CRM_OFFEN))); } catch (e) { console.error(e); } }
async function offenLaden() {
  try { const s = localStorage.getItem("crm-offen"); if (s) { const alt = await crmEntschluesseln(JSON.parse(s)); const ids = new Set(CRM_OFFEN.map(o => o.id)); CRM_OFFEN = [...CRM_OFFEN, ...alt.filter(o => !ids.has(o.id))]; } } catch (e) { console.error(e); }
}

// ------------------------------------------------------------------ Briefkasten (privates GitHub-Repo)
const gh = () => CRM && CRM._schreiben;
async function ghFetch(pfad, opt = {}) {
  const z = gh();
  return fetch(`https://api.github.com/repos/${z.repo}/contents/${pfad}`, { ...opt,
    headers: { Authorization: "Bearer " + z.token, Accept: "application/vnd.github+json", "Content-Type": "application/json" } });
}
let sendetGerade = false;
async function senden() {
  if (!gh() || sendetGerade) return;
  const offen = CRM_OFFEN.filter(o => !o._gesendet);
  if (!offen.length) return;
  sendetGerade = true;
  try {
    const name = `ops/${new Date().toISOString().replace(/[:.]/g, "-")}-${b64ue(zufall(4))}.json`;
    const inhalt = btoa(JSON.stringify(await crmVerschluesseln(offen.map(({ _gesendet, ...o }) => o))));
    const r = await ghFetch(name, { method: "PUT", body: JSON.stringify({ message: "crm", content: inhalt }) });
    if (!r.ok) throw new Error("Briefkasten: " + r.status);
    offen.forEach(o => o._gesendet = true);
    await offenSpeichern();
  } catch (e) { console.error(e); }
  finally { sendetGerade = false; crmStatus(); }
}
async function fremdeLaden() {   // Änderungen anderer Geräte, die der Mac noch nicht abgeholt hat
  CRM_FREMD = [];
  if (!gh()) return;
  try {
    const r = await ghFetch("ops");
    if (!r.ok) return;
    const eigene = new Set(CRM_OFFEN.map(o => o.id)), erledigt = new Set(CRM.angewandt || []);
    for (const e of (await r.json()).filter(e => e.name.endsWith(".json"))) {
      const f = await ghFetch(e.path);
      if (!f.ok) continue;
      const ops = await crmEntschluesseln(JSON.parse(atob((await f.json()).content.replace(/\n/g, ""))));
      CRM_FREMD.push(...ops.filter(o => !o.modul && !eigene.has(o.id) && !erledigt.has(o.id)));
    }
  } catch (e) { console.error(e); }
}
async function alsDateiSenden() {
  const offen = CRM_OFFEN.map(({ _gesendet, ...o }) => o);
  if (!offen.length) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ paket: await crmVerschluesseln(offen) })], { type: "application/json" }));
  a.download = `crm-iphone-${Date.now()}.json`;
  a.click();
  hinweisBanner("Datei <b>crm-iphone-….json</b> in iCloud Drive › <b>000_Finanzen Eingang</b> sichern (oder auf dem Mac in den Eingang ziehen).");
}

// ------------------------------------------------------------------ Änderungen anwenden (wie crm.py, für die Sofort-Anzeige)
function opNeu(art, daten) {
  const op = { id: "o" + Date.now().toString(36) + b64ue(zufall(4)), zeit: new Date().toISOString().slice(0, 19), art, quelle: /iPhone|iPad/.test(navigator.userAgent) ? "iPhone" : "Dashboard", ...daten };
  CRM_OFFEN.push(op);
  offenSpeichern().then(senden);
  crmZeichnen();
}
function stand() {   // CRM + offene Änderungen
  const d = JSON.parse(JSON.stringify({ personen: CRM.personen || {}, verkaeufe: CRM.verkaeufe || {}, berater: CRM.berater || {}, veranstaltungen: CRM.veranstaltungen || {} }));
  const PH = Object.fromEntries(CRM.phasen || []);
  for (const op of [...CRM_FREMD, ...CRM_OFFEN].sort((a, b) => (a.zeit || "").localeCompare(b.zeit || ""))) {
    try {
      const z = op.zeit || "", p = d.personen[op.pid];
      if (op.art === "person_neu") {
        const f = { ...(op.felder || {}) };
        d.personen[op.pid] = { name: f.name, phase: op.phase || "ansprechen", erstellt: z.slice(0, 10), verlauf: [{ datum: z.slice(0, 10), art: "import", text: "Angelegt" }], merkmale: [], berater: CRM.ich, ...f };
        if (op.text) d.personen[op.pid].verlauf.push({ datum: z.slice(0, 10), art: "notiz", text: op.text });
      } else if (op.art === "person_aendern" && p) {
        for (const [k, v] of Object.entries(op.felder || {})) { if (v === "" || v == null || (Array.isArray(v) && !v.length)) delete p[k]; else p[k] = v; }
      } else if (op.art === "phase" && p) {
        if (p.phase !== op.phase) { p.verlauf.push({ datum: z.slice(0, 10), art: "phase", text: `${PH[p.phase] || p.phase} → ${PH[op.phase]}` }); p.phase = op.phase; }
      } else if (op.art === "notiz" && p) {
        p.verlauf.push({ datum: (op.datum || z).slice(0, 10), art: op.typ || "notiz", text: op.text });
      } else if (op.art === "person_archivieren" && p) { p.archiviert = true; }
      if (p && "wiedervorlage" in op) { if (op.wiedervorlage) p.wiedervorlage = op.wiedervorlage; else delete p.wiedervorlage; }
      if (op.art === "verkauf") {
        const v = d.verkaeufe[op.vid] = { ...(d.verkaeufe[op.vid] || {}), ...(op.felder || {}) };
        if (v.pid && d.personen[v.pid]) { v.berater = v.berater || d.personen[v.pid].berater; d.personen[v.pid].phase = "gekauft"; }
      } else if (op.art === "veranstaltung") {
        const ev = d.veranstaltungen[op.eid] = d.veranstaltungen[op.eid] || { teilnehmer: [] };
        if (op.titel) ev.titel = op.titel; if (op.datum) ev.datum = op.datum; ev.art = op.typ || ev.art || "Veranstaltung";
        for (const t of op.teilnehmer || []) if (d.personen[t.pid] && !ev.teilnehmer.some(x => x.pid === t.pid)) {
          ev.teilnehmer.push({ gekommen: true, ja: false, ...t, berater: d.personen[t.pid].berater });
          d.personen[t.pid].verlauf.push({ datum: ev.datum || z.slice(0, 10), art: "veranstaltung", text: `${ev.titel}: ${t.gekommen === false ? "nicht gekommen" : "dabei"}` });
        }
      } else if (op.art === "verkauf_loeschen") delete d.verkaeufe[op.vid];
      else if (op.art === "berater_umbenennen" && d.berater[op.name]) { d.berater[op.neu] = { ...d.berater[op.name], kuerzel: false }; delete d.berater[op.name]; Object.values(d.personen).forEach(x => { if (x.berater === op.name) x.berater = op.neu; }); Object.values(d.verkaeufe).forEach(x => { if (x.berater === op.name) x.berater = op.neu; }); }
      else if (op.art === "berater") d.berater[op.name] = { ...(d.berater[op.name] || {}), ...(("orga" in op) ? { orga: op.orga } : {}), ...(("ehemalig" in op) ? { ehemalig: op.ehemalig } : {}) };
      if (p) p.verlauf.sort((a, b) => a.datum.localeCompare(b.datum));
    } catch (e) { console.error(e); }
  }
  return d;
}

// ------------------------------------------------------------------ Hilfen
const heute = () => new Date().toISOString().slice(0, 10);
const meineWelt = (d, b) => !!b && !!(d.berater[b] && (d.berater[b].ich || d.berater[b].orga));
function inWelt(d, p) {
  if (crmWelt === "alle") return true;
  const meine = meineWelt(d, p.berater) || meineWelt(d, p.closer);   // auch als Closer
  return crmWelt === "meine" ? meine : !meine;
}
const zahl = n => Number(n || 0).toLocaleString("de-DE");
const tsd = v => v == null ? "" : (v >= 1e6 ? (v / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 2 }) + " Mio. €" : Math.round(v / 1000).toLocaleString("de-DE") + " T€");
const ART = { notiz: "📝", termin: "📅", telefonat: "📞", unterlagen: "📎", mail: "✉️", veranstaltung: "🎓", phase: "➡️", reaktion: "👍", import: "•" };
function balken(items, fmt = zahl) {
  const mx = Math.max(...items.map(i => i.wert), 1);
  return `<div class="hb">${items.map(i => `<div class="lab" title="${esc(i.label)}">${esc(i.label)}</div>
    <div><div class="bar" style="width:${i.wert / mx * 100}%;background:${i.farbe || css("--s1")}"></div></div>
    <div class="val">${fmt(i.wert)}${i.zusatz ? ` <span style="color:var(--t3);font-weight:400">${i.zusatz}</span>` : ""}</div>`).join("")}</div>`;
}
function beraterListe(d) {
  return Object.keys(d.berater).sort((a, b) => (d.berater[b].ich ? 1 : 0) - (d.berater[a].ich ? 1 : 0) || (meineWelt(d, b) - meineWelt(d, a)) || a.localeCompare(b, "de"));
}
function filterKopf(d, mitArchiv) {
  const bl = beraterListe(d).filter(b => crmWelt === "alle" || (crmWelt === "meine") === meineWelt(d, b));
  return `<div class="crm-kopf">
    <div class="seg crm-welt">${[["meine", "Meine Welt"], ["kollegen", "Kollegen"], ["alle", "Alle"]].map(([k, t]) => `<button data-welt="${k}" aria-pressed="${crmWelt === k}">${t}</button>`).join("")}</div>
    <select class="crm-sel crm-f-ber"><option value="">${crmWelt === "meine" ? "Ich + Orga" : "Alle Berater"}</option>${bl.map(b => `<option ${b === crmBerater ? "selected" : ""}>${esc(b)}</option>`).join("")}<option value="__ohne" ${crmBerater === "__ohne" ? "selected" : ""}>– ohne Berater –</option></select>
    <input type="search" class="crm-sel crm-f-such" placeholder="Name, Ort, Notiz …" value="${esc(crmSuche)}">
    ${mitArchiv ? `<label class="crm-check"><input type="checkbox" class="crm-f-arch" ${crmArchiv ? "checked" : ""}> „Kein Interesse“ zeigen</label>` : ""}
  </div>`;
}
function filterBinden(root, neuZeichnen) {
  root.querySelectorAll(".crm-welt button").forEach(b => b.onclick = () => { crmWelt = b.dataset.welt; crmBerater = ""; neuZeichnen(); });
  const s = $(".crm-f-ber", root); if (s) s.onchange = () => { crmBerater = s.value; neuZeichnen(); };
  const a = $(".crm-f-arch", root); if (a) a.onchange = () => { crmArchiv = a.checked; neuZeichnen(); };
  const q = $(".crm-f-such", root);
  if (q) q.oninput = e => {
    crmSuche = e.target.value; const pos = e.target.selectionStart; neuZeichnen();
    const n = document.querySelector("section.on .crm-f-such"); if (n) { n.focus(); n.setSelectionRange(pos, pos); }
  };
}
function passt(d, p) {
  if (!inWelt(d, p)) return false;
  if (crmBerater === "__ohne" ? !!p.berater : (crmBerater && p.berater !== crmBerater)) return false;
  const q = crmSuche.trim().toLowerCase();
  if (q && ![p.name, p.email, p.telefon, p.notiz, p.wunsch, p.quelle, p.berater, p.closer, (p.objekte || []).join(" "), (p.merkmale || []).join(" "), ...(p.verlauf || []).map(v => v.text)].join(" ").toLowerCase().includes(q)) return false;
  return true;
}
function crmStatus() {
  document.querySelectorAll(".crm-status").forEach(crmStatusEl);
}
function crmStatusEl(el) {
  const offen = CRM_OFFEN.length, ungesendet = CRM_OFFEN.filter(o => !o._gesendet).length;
  el.innerHTML = !offen ? "" : gh()
    ? `<span class="kl">${offen} Änderung(en) ${ungesendet ? "werden gesendet …" : "unterwegs zum Mac"} – erscheinen in ein paar Minuten fest.</span>`
    : `<span class="crm-warn">${offen} Änderung(en) nur auf diesem Gerät.</span> <button class="link crm-datei">Als Datei senden</button>`;
  const b = $(".crm-datei", el); if (b) b.onclick = alsDateiSenden;
}

// ------------------------------------------------------------------ Board
function zeichneBoard(d) {
  const PH = CRM.phasen.filter(([k]) => crmArchiv || k !== "abgesagt");
  const ps = Object.entries(d.personen).filter(([, p]) => !p.archiviert && passt(d, p));
  const faellig = ps.filter(([, p]) => p.wiedervorlage && p.wiedervorlage <= heute() && !["gekauft", "abgesagt"].includes(p.phase))
                    .sort((a, b) => a[1].wiedervorlage.localeCompare(b[1].wiedervorlage));
  let h = filterKopf(d, true) + `<div class="crm-status"></div>`;
  if (faellig.length) h += `<div class="card crm-faellig"><h2>Wiedervorlage fällig (${faellig.length})</h2>${faellig.map(([pid, p]) => `<button class="crm-chipbtn" data-pid="${pid}">${esc(p.name)} <span class="kl">${datumDe(p.wiedervorlage)}</span></button>`).join("")}</div>`;
  h += `<div class="crm-board">` + PH.map(([k, titel]) => {
    const karten = ps.filter(([, p]) => p.phase === k).sort((a, b) => (b[1].heiss ? 1 : 0) - (a[1].heiss ? 1 : 0) || letzte(b[1]).localeCompare(letzte(a[1])));
    return `<div class="crm-spalte" data-phase="${k}"><div class="crm-sp-kopf">${esc(titel)} <span class="kl">${karten.length}</span>${k === "ansprechen" ? ` <button class="crm-plus" id="crm-neu" title="Person anlegen">＋</button>` : ""}</div>
      <div class="crm-karten">${karten.slice(0, 150).map(([pid, p]) => karte(d, pid, p)).join("")}${karten.length > 150 ? `<div class="kl">… ${karten.length - 150} weitere (Suche nutzen)</div>` : ""}</div></div>`;
  }).join("") + `</div>`;
  const root = $("#crm-board"), sl = ($(".crm-board", root) || {}).scrollLeft || 0;
  root.innerHTML = h;
  $(".crm-board", root).scrollLeft = sl;
  filterBinden(root, crmZeichnen);
  crmStatus();
  document.querySelectorAll("#crm-board [data-pid]").forEach(el => el.onclick = () => detailOeffnen(el.dataset.pid));
  const n = $("#crm-neu"); if (n) n.onclick = e => { e.stopPropagation(); neuePerson(); };
  // Ziehen & Ablegen (Mac/iPad)
  document.querySelectorAll(".crm-karte").forEach(k => k.addEventListener("dragstart", e => { e.dataTransfer.setData("text/plain", k.dataset.pid); k.classList.add("zieht"); }));
  document.querySelectorAll(".crm-spalte").forEach(s => {
    s.addEventListener("dragover", e => { e.preventDefault(); s.classList.add("ueber"); });
    s.addEventListener("dragleave", () => s.classList.remove("ueber"));
    s.addEventListener("drop", e => { e.preventDefault(); s.classList.remove("ueber"); const pid = e.dataTransfer.getData("text/plain"); if (pid && d.personen[pid] && d.personen[pid].phase !== s.dataset.phase) opNeu("phase", { pid, phase: s.dataset.phase }); });
  });
}
const letzte = p => ((p.verlauf || []).slice(-1)[0] || {}).datum || p.erstellt || "";
function karte(d, pid, p) {
  const chips = [];
  if (p.heiss) chips.push(`<span class="crm-chip heiss">🔥 heiß</span>`);
  if (p.einwertung) chips.push(`<span class="crm-chip">${tsd(p.einwertung)}</span>`);
  (p.objekte || []).forEach(o => chips.push(`<span class="crm-chip obj">${esc(o)}</span>`));
  if ((p.merkmale || []).includes("Investor")) chips.push(`<span class="crm-chip">Investor</span>`);
  if (p.wiedervorlage) chips.push(`<span class="crm-chip ${p.wiedervorlage <= heute() ? "rot" : ""}">⏰ ${datumDe(p.wiedervorlage)}</span>`);
  const ev = (p.verlauf || []).filter(v => v.art === "veranstaltung").length;
  if (ev) chips.push(`<span class="crm-chip">🎓 ${ev}</span>`);
  const b = p.berater && p.berater !== CRM.ich ? `<div class="crm-ber">${esc(p.berater)}</div>` : "";
  const l = (p.verlauf || []).slice(-1)[0];
  return `<div class="crm-karte" draggable="true" data-pid="${pid}"><div class="crm-name">${esc(p.name)}</div>${b}
    ${p.naechster_schritt ? `<div class="crm-next">→ ${esc(p.naechster_schritt)}</div>` : ""}
    ${chips.length ? `<div class="crm-chips">${chips.join("")}</div>` : ""}
    ${l ? `<div class="crm-letzt">${datumDe(l.datum)} · ${esc(l.text.slice(0, 70))}</div>` : ""}</div>`;
}

// ------------------------------------------------------------------ Detail
function modal(html) {
  let m = $("#crm-modal");
  if (!m) { m = document.createElement("div"); m.id = "crm-modal"; m.className = "sicherheit"; document.body.appendChild(m); }
  m.innerHTML = `<div class="sich-karte crm-detail">${html}</div>`;
  m.hidden = false;
  m.onclick = e => { if (e.target === m) modalZu(); };
  return m;
}
function modalZu() { const m = $("#crm-modal"); if (m) m.hidden = true; crmDetail = null; crmVerkaufEdit = null; }
const feld = (k, l, v, typ = "text", extra = "") => `<label class="crm-f"><span>${l}</span><input data-f="${k}" type="${typ}" value="${esc(v ?? "")}" ${extra}></label>`;

function detailOeffnen(pid) {
  crmDetail = pid;
  const d = stand(), p = d.personen[pid];
  if (!p) return;
  const bl = beraterListe(d);
  const verk = Object.entries(d.verkaeufe).filter(([, v]) => v.pid === pid);
  const tel = p.telefon ? ` <a href="tel:${esc(p.telefon.replace(/[^\d+]/g, ""))}">anrufen</a>` : "";
  const mail = p.email ? ` <a href="mailto:${esc(p.email)}">Mail</a>` : "";
  const m = modal(`
    <div class="crm-dkopf"><input class="crm-dname" data-f="name" value="${esc(p.name)}"><button class="icon-btn" id="crm-zu">Schließen</button></div>
    <div class="crm-phasen">${CRM.phasen.map(([k, t]) => `<button data-ph="${k}" aria-pressed="${p.phase === k}">${esc(t)}</button>`).join("")}</div>
    <div class="crm-grid">
      ${feld("email", "E-Mail" + mail, p.email, "email")}
      ${feld("telefon", "Telefon" + tel, p.telefon, "tel")}
      <label class="crm-f"><span>Berater</span><select data-f="berater"><option value=""></option>${bl.map(b => `<option ${b === p.berater ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>
      <label class="crm-f"><span>Closer</span><select data-f="closer"><option value=""></option>${bl.map(b => `<option ${b === p.closer ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>
      ${feld("quelle", "Quelle", p.quelle)}
      ${feld("einwertung", "Einwertung (€)", p.einwertung, "number", 'inputmode="numeric"')}
      ${feld("ek", "Eigenkapital (€)", p.ek, "number", 'inputmode="numeric"')}
      ${feld("wunsch", "Wunsch (Region, Größe …)", p.wunsch)}
      ${feld("objekte", "Objekte (Komma)", (p.objekte || []).join(", "))}
      ${feld("merkmale", "Merkmale (Komma)", (p.merkmale || []).join(", "))}
      ${feld("wiedervorlage", "Wiedervorlage", p.wiedervorlage, "date")}
      ${feld("naechster_schritt", "Nächster Schritt", p.naechster_schritt)}
      <label class="crm-f crm-check"><input type="checkbox" data-f="heiss" ${p.heiss ? "checked" : ""}> 🔥 heiß</label>
    </div>
    <label class="crm-f"><span>Notiz</span><textarea data-f="notiz" rows="3">${esc(p.notiz || "")}</textarea></label>
    <div class="crm-zeile"><button class="crm-btn" id="crm-speichern">Speichern</button> <span id="crm-gespeichert" class="kl"></span></div>
    <h3>Neuer Eintrag</h3>
    <div class="crm-neu-eintrag"><select id="crm-ea"><option value="notiz">📝 Notiz</option><option value="termin">📅 Termin</option><option value="telefonat">📞 Telefonat</option><option value="unterlagen">📎 Unterlagen</option><option value="mail">✉️ Mail</option></select>
      <input type="date" id="crm-ed" value="${heute()}"><input id="crm-et" placeholder="Was ist passiert?"><button class="crm-btn" id="crm-eadd">＋</button></div>
    <h3>Verlauf</h3>
    <ul class="crm-verlauf">${[...(p.verlauf || [])].reverse().map(v => `<li><span class="kl">${datumDe(v.datum)}</span> ${ART[v.art] || "•"} ${esc(v.text)}</li>`).join("") || "<li class='kl'>noch nichts</li>"}</ul>
    <h3>Verkäufe</h3>
    ${verk.map(([vid, v]) => `<div class="crm-zeile"><button class="link" data-vid="${vid}">${(v.anzahl || 1) > 1 ? v.anzahl + " × " : ""}${esc(v.objekt || "Objekt offen")}${v.einheit ? " · " + esc(v.einheit) : ""}${v.kaufpreis ? " · " + eur(v.kaufpreis) : ""}${v.datum ? " · " + datumDe(v.datum) : ""}${v.gf_einheiten ? " · " + Math.round(v.gf_einheiten) + " Einh." : ""}${v.stellplatz ? " · Stellplatz" : ""}</button></div>`).join("")}
    <button class="link" id="crm-verkauf-neu">＋ Verkauf erfassen</button>
    <div class="crm-zeile" style="justify-content:space-between;margin-top:10px"><span class="kl">angelegt ${datumDe(p.erstellt)}</span><button class="link" id="crm-archivieren" style="color:var(--rot)">Archivieren</button></div>`);
  $("#crm-zu").onclick = modalZu;
  m.querySelectorAll("[data-ph]").forEach(b => b.onclick = () => { if (b.dataset.ph !== p.phase) { opNeu("phase", { pid, phase: b.dataset.ph }); detailOeffnen(pid); } });
  $("#crm-speichern").onclick = () => {
    const f = {};
    m.querySelectorAll("[data-f]").forEach(el => {
      const k = el.dataset.f;
      let v = el.type === "checkbox" ? el.checked : el.value.trim();
      if (k === "objekte" || k === "merkmale") v = v ? v.split(",").map(s => s.trim()).filter(Boolean) : [];
      if ((k === "einwertung" || k === "ek") && v !== "") v = Number(v);
      const alt = p[k] ?? (k === "heiss" ? false : Array.isArray(v) ? [] : "");
      if (JSON.stringify(v) !== JSON.stringify(alt)) f[k] = v === false ? null : v;
    });
    const wv = "wiedervorlage" in f ? { wiedervorlage: f.wiedervorlage || null } : {};
    delete f.wiedervorlage;
    if (Object.keys(f).length || "wiedervorlage" in wv) { opNeu("person_aendern", { pid, felder: f, ...wv }); detailOeffnen(pid); $("#crm-gespeichert").textContent = "✓ gespeichert"; }
    else $("#crm-gespeichert").textContent = "keine Änderung";
  };
  $("#crm-eadd").onclick = () => {
    const t = $("#crm-et").value.trim(); if (!t) return;
    opNeu("notiz", { pid, typ: $("#crm-ea").value, datum: $("#crm-ed").value || heute(), text: t }); detailOeffnen(pid);
  };
  $("#crm-et").addEventListener("keydown", e => { if (e.key === "Enter") $("#crm-eadd").click(); });
  m.querySelectorAll("[data-vid]").forEach(b => b.onclick = () => verkaufForm(b.dataset.vid));
  $("#crm-verkauf-neu").onclick = () => verkaufForm(null, pid);
  $("#crm-archivieren").onclick = () => { if (confirmLeise("Person archivieren? Sie verschwindet vom Board (bleibt gespeichert).")) { opNeu("person_archivieren", { pid }); modalZu(); } };
}
function confirmLeise(t) {   // kein Browser-Dialog: zweiter Klick bestätigt
  const b = $("#crm-archivieren");
  if (b && b.dataset.sicher) return true;
  if (b) { b.dataset.sicher = "1"; b.textContent = "Wirklich archivieren?"; }
  return false;
}
function neuePerson(phase) {
  const d = stand();
  const m = modal(`<div class="crm-dkopf"><h2 style="margin:0">Neue Person</h2><button class="icon-btn" id="crm-zu">Abbrechen</button></div>
    <div class="crm-grid">${feld("name", "Name", "")}${feld("telefon", "Telefon", "", "tel")}${feld("email", "E-Mail", "", "email")}${feld("quelle", "Quelle (z. B. Empfehlung)", "")}
    <label class="crm-f"><span>Berater</span><select data-f="berater">${beraterListe(d).map(b => `<option ${b === CRM.ich ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>
    <label class="crm-f"><span>Phase</span><select id="crm-nph">${CRM.phasen.map(([k, t]) => `<option value="${k}" ${k === phase ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label></div>
    <label class="crm-f"><span>Notiz</span><textarea id="crm-ntext" rows="3"></textarea></label>
    <div class="crm-zeile"><button class="crm-btn" id="crm-anlegen">Anlegen</button></div>`);
  $("#crm-zu").onclick = modalZu;
  $("#crm-anlegen").onclick = () => {
    const f = {}; m.querySelectorAll("[data-f]").forEach(el => { if (el.value.trim()) f[el.dataset.f] = el.value.trim(); });
    if (!f.name) return;
    const pid = "p" + b64ue(zufall(5)).replace(/[-_]/g, "x").toLowerCase();
    opNeu("person_neu", { pid, felder: f, phase: $("#crm-nph").value, text: $("#crm-ntext").value.trim() || undefined });
    detailOeffnen(pid);
  };
}
function verkaufForm(vid, pid) {
  const d = stand(), v = vid ? d.verkaeufe[vid] : { pid, berater: pid && d.personen[pid] ? d.personen[pid].berater : CRM.ich };
  crmVerkaufEdit = vid || "neu";
  const personen = Object.entries(d.personen).filter(([, p]) => !p.archiviert).sort((a, b) => a[1].name.localeCompare(b[1].name, "de"));
  const m = modal(`<div class="crm-dkopf"><h2 style="margin:0">${vid ? "Verkauf" : "Neuer Verkauf"}</h2><button class="icon-btn" id="crm-zu">Schließen</button></div>
    <div class="crm-grid">
      <label class="crm-f"><span>Käufer</span><select data-f="pid"><option value="">– (nur Name unten)</option>${personen.map(([id, p]) => `<option value="${id}" ${id === v.pid ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
      ${feld("kaeufer", "Käufer (falls nicht im CRM)", v.kaeufer)}
      <label class="crm-f"><span>Vermittelt von</span><select data-f="berater">${beraterListe(d).map(b => `<option ${b === v.berater ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>
      ${feld("objekt", "Objekt / Projekt", v.objekt)}${feld("anzahl", "Anzahl Einheiten", v.anzahl || 1, "number", 'inputmode="numeric" min="1"')}${feld("einheit", "Einheit (WE-Nr.)", v.einheit)}${feld("ort", "Ort", v.ort)}
      ${feld("kaufpreis", "Kaufpreis (€)", v.kaufpreis, "number", 'inputmode="numeric"')}${feld("provision", "Provision (€)", v.provision, "number", 'inputmode="decimal"')}
      ${feld("datum", "Datum (Notar)", v.datum, "date")}
    </div>
    <div class="crm-zeile"><button class="crm-btn" id="crm-vsp">Speichern</button>${vid ? ` <button class="link" id="crm-vdel" style="color:var(--rot)">Löschen</button>` : ""}</div>`);
  $("#crm-zu").onclick = modalZu;
  $("#crm-vsp").onclick = () => {
    const f = {};
    m.querySelectorAll("[data-f]").forEach(el => { let w = el.value.trim(); if (["kaufpreis", "provision", "anzahl"].includes(el.dataset.f) && w !== "") w = Number(w); if (w !== "" && JSON.stringify(w) !== JSON.stringify((vid ? v[el.dataset.f] : "") ?? "")) f[el.dataset.f] = w; });
    if (Object.keys(f).length) opNeu("verkauf", { vid: vid || "v" + b64ue(zufall(5)).replace(/[-_]/g, "x").toLowerCase(), felder: f });
    const p = f.pid || v.pid; if (p) detailOeffnen(p); else modalZu();
  };
  const del = $("#crm-vdel");
  if (del) del.onclick = () => { if (del.dataset.sicher) { opNeu("verkauf_loeschen", { vid }); modalZu(); } else { del.dataset.sicher = "1"; del.textContent = "Wirklich löschen?"; } };
}

// ------------------------------------------------------------------ Veranstaltungen
function zeichneVeranstaltungen(d, root = $("#crm-events"), kopf = true) {
  const evs = Object.entries(d.veranstaltungen).sort((a, b) => (b[1].datum || "").localeCompare(a[1].datum || ""));
  const weiter = new Set(["gespraech", "beratung", "einwertung", "warteliste", "reservierung", "notar", "gekauft"]);
  let h = (kopf ? filterKopf(d, false) : "") + `<div><button class="crm-btn im-ev-neu">＋ Veranstaltung</button></div>`;
  if (!evs.length) h += leer("Noch keine Veranstaltung. Wirf die Webinar-Auswertung (Excel) in den Eingang.");
  for (const [eid, e] of evs) {
    const g = (e.teilnehmer || []).filter(t => t.pid && d.personen[t.pid] && passt(d, d.personen[t.pid]));
    const dabei = g.filter(t => t.gekommen), ja = g.filter(t => t.ja), wt = g.filter(t => weiter.has(d.personen[t.pid].phase));
    const proB = {};
    g.forEach(t => { const b = d.personen[t.pid].berater || "– ohne Berater –"; const x = proB[b] = proB[b] || { a: 0, d: 0, j: 0, w: 0 }; x.a++; if (t.gekommen) x.d++; if (t.ja) x.j++; if (weiter.has(d.personen[t.pid].phase)) x.w++; });
    const berZeilen = Object.entries(proB).sort((a, b) => b[1].a - a[1].a).map(([b, x]) => [esc(b), x.a, x.d, x.j, x.w]);
    const liste = g.sort((a, b) => (b.ja - a.ja) || (b.gekommen - a.gekommen) || d.personen[a.pid].name.localeCompare(d.personen[b.pid].name, "de"))
      .map(t => { const p = d.personen[t.pid]; return `<li><button class="link crm-pl" data-pid="${t.pid}">${esc(p.name)}</button> <span class="kl">${t.gekommen ? "dabei" + (t.minuten ? " " + t.minuten + " Min." : "") : "nicht gekommen"}${t.ja ? " · <b>Ja</b>" : ""} · ${esc(Object.fromEntries(CRM.phasen)[p.phase] || "")}${p.berater && crmWelt !== "meine" ? " · " + esc(p.berater) : ""}</span></li>`; }).join("");
    h += card(`${esc(e.titel)} <span class="kl">${datumDe(e.datum)} · ${esc(e.art || "Webinar")}</span>`,
      `<div class="grid kpis">${kpi("Angemeldet", zahl(g.length))}${kpi("Dabei", zahl(dabei.length), g.length ? Math.round(dabei.length / g.length * 100) + " %" : "")}${kpi("„Ja“ gesagt", zahl(ja.length))}${kpi("Heute im Gespräch oder weiter", zahl(wt.length))}</div>`
      + (berZeilen.length > 1 || crmWelt !== "meine" ? `<div style="margin-top:10px">${tabelle([["Berater"], ["Angem.", 1], ["Dabei", 1], ["Ja", 1], ["Weiter", 1]], berZeilen)}</div>` : "")
      + `<details class="konten"><summary>Gäste (${g.length})</summary><ul class="crm-liste">${liste}</ul></details><button class="link" data-gast="${esc(eid)}">＋ Gast eintragen</button>`);
  }
  root.innerHTML = h;
  if (kopf) filterBinden(root, crmZeichnen);
  $(".im-ev-neu", root).onclick = imVeranstaltung;
  root.querySelectorAll("[data-gast]").forEach(el => el.onclick = () => imGast(el.dataset.gast));
  root.querySelectorAll("[data-pid]").forEach(el => el.onclick = () => detailOeffnen(el.dataset.pid));
}

// ------------------------------------------------------------------ Verkäufe
function zeichneVerkaeufe(d, root = $("#crm-verkauf"), kopf = true) {
  const alleV = Object.entries(d.verkaeufe).filter(([, v]) => {
    const b = v.berater || (v.pid && d.personen[v.pid] && d.personen[v.pid].berater);
    if (crmWelt !== "alle" && (crmWelt === "meine") !== meineWelt(d, b)) return false;
    if (crmBerater && crmBerater !== "__ohne" && b !== crmBerater) return false;
    const q = crmSuche.trim().toLowerCase();
    return !q || [v.objekt, v.ort, v.einheit, v.kaeufer, b, v.pid && d.personen[v.pid] && d.personen[v.pid].name].join(" ").toLowerCase().includes(q);
  });
  const vs = alleV.filter(([, v]) => !v.kategorie), leads = alleV.filter(([, v]) => v.kategorie);
  const name = v => v.pid && d.personen[v.pid] ? d.personen[v.pid].name : (v.kaeufer || "–");
  const anz = v => v.stellplatz ? 0 : (v.anzahl ?? 1), einh = vs.reduce((s, [, v]) => s + anz(v), 0);
  const gfe = vs.reduce((s, [, v]) => s + (v.gf_einheiten || 0), 0), mitAbr = vs.filter(([, v]) => v.gf_einheiten).length;
  const vol = vs.reduce((s, [, v]) => s + (v.kaufpreis || 0), 0), prov = vs.reduce((s, [, v]) => s + (v.provision || 0), 0);
  const ohnePreis = vs.filter(([, v]) => !v.kaufpreis).length;
  const gruppe = f => { const g = {}; vs.forEach(([, v]) => { const k = f(v) || "unbekannt"; g[k] = (g[k] || 0) + anz(v); }); return Object.entries(g).sort((a, b) => b[1] - a[1]).map(([label, wert]) => ({ label, wert })); };
  let h = kopf ? filterKopf(d, false) + `<div class="crm-status"></div>` : "";
  h += `<div class="grid kpis">${kpi("Verkaufte Wohnungen", zahl(einh), new Set(vs.map(([, v]) => v.pid || v.kaeufer)).size + " Käufer" + (vs.some(([, v]) => v.stellplatz) ? ` · ${vs.filter(([, v]) => v.stellplatz).length} Stellplätze extra` : ""))}${kpi("Volumen", vol ? eur(vol) : "–", ohnePreis ? `${ohnePreis} ohne Kaufpreis` : "")}${kpi("Einheiten (abgerechnet)", gfe ? Math.round(gfe).toLocaleString("de-DE") : "–", mitAbr ? `aus ${mitAbr} Abrechnungspositionen` : "")}${kpi("Deine Provision", prov ? eur(prov) : "–")}${kpi("Objekte", zahl(new Set(vs.map(([, v]) => v.objekt).filter(Boolean)).size))}</div>`;
  h += `<div class="grid crm-2">` + card("Nach Objekt", vs.length ? balken(gruppe(v => v.objekt)) : leer("–"))
    + card("Nach Berater", vs.length ? balken(gruppe(v => v.berater || (v.pid && d.personen[v.pid] && d.personen[v.pid].berater)).map(g => { const e = vs.filter(([, v]) => (v.berater || (v.pid && d.personen[v.pid] && d.personen[v.pid].berater) || "unbekannt") === g.label).reduce((s, [, v]) => s + (v.gf_einheiten || 0), 0); return { ...g, zusatz: e ? Math.round(e).toLocaleString("de-DE") + " Einh." : "" }; }), x => x) : leer("–"), "Wohnungen · abgerechnete Einheiten")
    + card("Nach Jahr", vs.length ? balken(gruppe(v => (v.datum || "").slice(0, 4) || "ohne Datum").sort((a, b) => a.label.localeCompare(b.label))) : leer("–")) + `</div>`;
  const zeilen = vs.sort((a, b) => (b[1].datum || "").localeCompare(a[1].datum || "")).map(([vid, v]) =>
    [`<button class="link crm-pl" data-vid="${vid}">${esc(name(v))}</button>`, (anz(v) > 1 ? anz(v) + " × " : "") + (v.stellplatz ? "🅿️ " : "") + esc(v.objekt || "Objekt offen") + (v.einheit ? ` <span class="kl">${esc(v.einheit)}</span>` : ""), esc(v.berater || "") + (v.geteilt_mit ? ` <span class="kl">(geteilt mit ${esc(v.geteilt_mit)})</span>` : ""), v.datum ? datumDe(v.datum) : "–", v.kaufpreis ? eur(v.kaufpreis) : "–", v.gf_einheiten ? Math.round(v.gf_einheiten).toLocaleString("de-DE") : "–"]);
  h += card(`Alle Verkäufe <button class="icon-btn crm-v-neu" style="float:right">＋ Verkauf</button>`, zeilen.length ? tabelle([["Käufer"], ["Objekt"], ["Berater"], ["Datum"], ["Kaufpreis", 1], ["Einh.", 1]], zeilen) : leer("Noch keine Verkäufe in dieser Ansicht."),
    "Quelle: Vertragsliste (alle abgerechneten Verträge), Objekte aus den Projektordnern, Kaufpreise, Provision und Einheiten aus deinen Provisionsabrechnungen.");
  if (leads.length) h += card(`Separat: ${esc([...new Set(leads.map(([, v]) => v.kategorie))].join(", "))} <span class="kl">${leads.length}</span>`,
    tabelle([["Kunde"], ["Art"], ["Berater"], ["Datum"]], leads.sort((a, b) => (b[1].datum || "").localeCompare(a[1].datum || "")).map(([vid, v]) => [`<button class="link crm-pl" data-vid="${vid}">${esc(name(v))}</button>`, esc(v.kategorie.split(" (")[0]), esc(v.berater || "offen"), v.datum ? datumDe(v.datum) : "–"])),
    "Nicht in den Immobilien-Verkäufen gezählt: PlanetHome ist nur Lead-Vermittlung, Altbestand sind Verträge mit Beginn vor 2015 (vorhandene Immobilien, kein Verkauf aus der Orga).");
  root.innerHTML = h;
  if (kopf) filterBinden(root, crmZeichnen);
  crmStatus();
  root.querySelectorAll("[data-vid]").forEach(el => el.onclick = () => verkaufForm(el.dataset.vid));
  $(".crm-v-neu", root).onclick = () => verkaufForm(null, null);
}

// ------------------------------------------------------------------ Statistik
function zeichneStatistik(d, root = $("#crm-stat"), kopf = true) {
  const ps = Object.values(d.personen).filter(p => !p.archiviert && passt(d, p));
  const PH = CRM.phasen;
  const offen = ps.filter(p => !["gekauft", "abgesagt"].includes(p.phase));
  const heiss = offen.filter(p => p.heiss).length;
  const wv = offen.filter(p => p.wiedervorlage && p.wiedervorlage <= heute()).length;
  const vor90 = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const aktiv = ps.filter(p => letzte(p) >= vor90).length;
  let h = kopf ? filterKopf(d, false) : "";
  h += `<div class="grid kpis">${kpi("Personen", zahl(ps.length), `${zahl(offen.length)} offen`)}${kpi("🔥 heiß", zahl(heiss))}${kpi("Gekauft", zahl(ps.filter(p => p.phase === "gekauft").length))}${kpi("Wiedervorlage fällig", zahl(wv))}${kpi("Aktiv (90 Tage)", zahl(aktiv))}</div>`;
  const farbe = k => css({ einwertung: "--s3", warteliste: "--s3", reservierung: "--s4", notar: "--s4", gekauft: "--s2", parkplatz: "--t3", abgesagt: "--t3" }[k] || "--s1");
  h += `<div class="grid crm-2">` + card("Pipeline", balken(PH.map(([k, t]) => ({ label: t, wert: ps.filter(p => p.phase === k).length, farbe: farbe(k) }))));
  const q = {}; ps.forEach(p => { const k = (p.quelle || "unbekannt").replace(/^Webinar .*/, "Webinar"); q[k] = (q[k] || 0) + 1; });
  const qk = {}; ps.filter(p => p.phase === "gekauft").forEach(p => { const k = (p.quelle || "unbekannt").replace(/^Webinar .*/, "Webinar"); qk[k] = (qk[k] || 0) + 1; });
  h += card("Woher kommen die Leute?", balken(Object.entries(q).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([label, wert]) => ({ label, wert, zusatz: qk[label] ? `${qk[label]} gekauft` : "" }))));
  const pb = {}; ps.forEach(p => { const b = p.berater || "– ohne Berater –"; const x = pb[b] = pb[b] || { n: 0, w: 0, g: 0 }; x.n++; if (["gespraech", "beratung", "einwertung", "warteliste", "reservierung", "notar"].includes(p.phase)) x.w++; if (p.phase === "gekauft") x.g++; });
  h += card("Nach Berater", tabelle([["Berater"], ["Personen", 1], ["in Arbeit", 1], ["gekauft", 1]], Object.entries(pb).sort((a, b) => b[1].n - a[1].n).map(([b, x]) => [esc(b), x.n, x.w, x.g]))) + `</div>`;
  const mon = {}; ps.forEach(p => { const m = (p.erstellt || "").slice(0, 7); if (m >= "2024-01") mon[m] = (mon[m] || 0) + 1; });
  const ms = Object.keys(mon).sort();
  if (ms.length > 1) {
    const alle = []; for (let [j, m] = ms[0].split("-").map(Number); `${j}-${String(m).padStart(2, "0")}` <= ms[ms.length - 1]; m === 12 ? (j++, m = 1) : m++) alle.push(`${j}-${String(m).padStart(2, "0")}`);
    h += card("Neue Kontakte pro Monat", platz(root.id + "-mon", { labels: alle, serien: [{ name: "Neu", farbe: css("--s1"), werte: alle.map(m => mon[m] || 0) }], art: "balken", hoehe: 180, xfmt: monat }));
  }
  root.innerHTML = h;
  if (kopf) filterBinden(root, crmZeichnen);
  requestAnimationFrame(diagrammeZeichnen);
}

// ------------------------------------------------------------------ Berater / Orga
function zeichneBerater(d, root = $("#crm-orga")) {
  const ps = Object.values(d.personen).filter(p => !p.archiviert);
  const zeilen = beraterListe(d).map(b => {
    const x = d.berater[b], n = ps.filter(p => p.berater === b).length, g = Object.values(d.verkaeufe).filter(v => v.berater === b).reduce((s, v) => s + (v.stellplatz ? 0 : (v.anzahl ?? 1)), 0);
    const ev = Object.values(d.veranstaltungen).filter(e => (e.teilnehmer || []).some(t => t.berater === b || t.berater_selbst === b)).length;
    const sch = x.ich ? `<span class="kl">ich</span>` : `<label class="crm-check"><input type="checkbox" data-orga="${esc(b)}" ${x.orga ? "checked" : ""}> Orga</label> <label class="crm-check"><input type="checkbox" data-ehem="${esc(b)}" ${x.ehemalig ? "checked" : ""} ${x.orga ? "" : "disabled"}> früher</label>`;
    return [esc(b) + (x.kuerzel ? ` <button class="link crm-pl" data-umben="${esc(b)}">umbenennen</button>` : ""), sch, n, ev, g];
  });
  root.innerHTML = card("Berater & Orga", tabelle([["Name"], ["Welt"], ["Personen", 1], ["Veranst.", 1], ["Verkäufe", 1]], zeilen),
    "Haken bei „Orga“ = gehört zu „Meine Welt“ (deine aktuellen und früheren Mitarbeiter). Alle anderen sind Kollegen.") + `<div class="crm-status"></div>`;
  crmStatus();
  root.querySelectorAll("[data-umben]").forEach(btn => btn.onclick = () => {
    const td = btn.parentElement; const alt = btn.dataset.umben;
    td.innerHTML = `<input class="crm-sel" value="${esc(alt)}" style="width:170px"> <button class="link">OK</button>`;
    td.querySelector("button").onclick = () => { const neu = td.querySelector("input").value.trim(); if (neu && neu !== alt) opNeu("berater_umbenennen", { name: alt, neu }); };
  });
  root.querySelectorAll("[data-orga]").forEach(c => c.onchange = () => opNeu("berater", { name: c.dataset.orga, orga: c.checked }));
  root.querySelectorAll("[data-ehem]").forEach(c => c.onchange = () => opNeu("berater", { name: c.dataset.ehem, ehemalig: c.checked }));
}

// ------------------------------------------------------------------ Einstieg
function crmZeichnen() {
  imZeichnen();
  const ziele = ["crm-board", "crm-events", "crm-verkauf", "crm-stat", "crm-orga"].map(id => document.getElementById(id));
  if (ziele.some(z => !z)) return;
  if (!CRM) {
    const html = card("Immobilien-CRM", `<p>Das CRM enthält Namen und ist deshalb extra geschützt.</p><button class="crm-btn" id="crm-auf">Mit Face ID öffnen</button> <span id="crm-auf-f" class="kl"></span>`);
    ziele.forEach(z => z.innerHTML = html);
    document.querySelectorAll("#crm-auf").forEach(b => b.onclick = async () => {
      try { await crmEntsperren(); crmZeichnen(); } catch (e) { document.querySelectorAll("#crm-auf-f").forEach(x => x.textContent = e.name === "NotAllowedError" ? "Abgebrochen." : (e.message || String(e))); }
    });
    return;
  }
  if (CRM.leer) { ziele.forEach(z => z.innerHTML = leer("Noch keine CRM-Daten. Wirf den Trello-Export oder eine Webinar-Auswertung in den Eingang.")); return; }
  const d = stand();
  zeichneBoard(d); zeichneVeranstaltungen(d); zeichneVerkaeufe(d); zeichneStatistik(d); zeichneBerater(d);
  if (crmDetail && $("#crm-modal") && !$("#crm-modal").hidden && d.personen[crmDetail] && !crmVerkaufEdit) { /* Detail offen lassen */ }
}
function zeichneCRM() {
  if (CRM_NK && Date.now() - CRM_GELADEN > 60000) crmNeuLaden().then(crmZeichnen).catch(e => console.error(e));
  crmZeichnen();
}
