"use strict";
/* Immobilien – neues Board unter CRM › Immobilien. Ersetzt den alten Bereich (Board, Veranstaltungen, Verkäufe,
   Statistik, Orga), arbeitet aber auf denselben Daten: crm.enc, Änderungen über crm.js (opNeu) und crm.py.
   Eine Karte ist eine Person, die Spalte ist ihre Phase. Ziehen und Aussehen kommen aus board.js/board.css. */

let imTeil = "board";
const IM_TEILE = [["board", "Board"], ["events", "Veranstaltungen"], ["stat", "Statistik & Verkäufe"], ["orga", "Berater"]];
const IM_UNTEN = ["parkplatz", "abgesagt"], IM_MAX = 150;

const imVerkaeufe = (d, pid) => Object.values(d.verkaeufe).filter(v => v.pid === pid && !v.kategorie);
const imWohnungen = V => V.reduce((s, v) => s + (v.stellplatz ? 0 : (v.anzahl ?? 1)), 0);

function imZeichnen() {
  const ziel = $("#crm-immobilien");
  if (!ziel) return;
  if (bdZug) { bdNachholen = true; return; }   // nicht mitten im Ziehen neu zeichnen
  if (!CRM) {
    ziel.innerHTML = card("Immobilien", `<p>Dieser Bereich enthält Namen und ist deshalb extra geschützt.</p><button class="crm-btn im-auf">Mit Face ID öffnen</button> <span class="kl im-auf-f"></span>`);
    $(".im-auf", ziel).onclick = async () => {
      try { await crmEntsperren(); crmZeichnen(); await bdNeuLaden(); bdZeichnen(); }
      catch (e) { const f = $(".im-auf-f", ziel); if (f) f.textContent = e.name === "NotAllowedError" ? "Abgebrochen." : (e.message || String(e)); }
    };
    return;
  }
  if (CRM.leer) { ziel.innerHTML = leer("Noch keine Immobilien-Daten."); return; }
  const d = stand(), links = ($(".bd-spalten", ziel) || {}).scrollLeft || 0, hoch = {};
  ziel.querySelectorAll("[data-bd-spalte]").forEach(s => { hoch[s.dataset.bdSpalte] = $(".bd-karten", s).scrollTop; });
  ziel.innerHTML = `<div class="seg im-teile">${IM_TEILE.map(([k, t]) => `<button data-im="${k}" aria-pressed="${imTeil === k}">${t}</button>`).join("")}</div>`
    + (imTeil === "orga" ? "" : filterKopf(d, false))
    + { board: () => imBoard(d), events: () => `<div id="im-events" class="im-teil"></div>`, orga: () => `<div id="im-orga" class="im-teil"></div>`,
        stat: () => `<div id="im-stat" class="im-teil"></div><div id="im-verkauf" class="im-teil"></div>` }[imTeil]()
    + `<div class="crm-status"></div><div class="im-alt"><button class="link">${$("#tabs-crm [data-alt]").hidden ? "Alten Bereich einblenden" : "Alten Bereich ausblenden"}</button> <span class="kl">Er zeigt dieselben Daten und bleibt zur Sicherheit erhalten.</span></div>`;
  if (imTeil === "events") zeichneVeranstaltungen(d, $("#im-events"), false);
  if (imTeil === "stat") { zeichneStatistik(d, $("#im-stat"), false); zeichneVerkaeufe(d, $("#im-verkauf"), false); }
  if (imTeil === "orga") zeichneBerater(d, $("#im-orga"));
  if (imTeil === "board") imBoardBinden(ziel, d, links, hoch);
  filterBinden(ziel, crmZeichnen);
  ziel.querySelectorAll("[data-im]").forEach(b => b.onclick = () => { imTeil = b.dataset.im; imZeichnen(); });
  $(".im-alt button", ziel).onclick = () => { document.querySelectorAll("#tabs-crm [data-alt]").forEach(b => b.hidden = !b.hidden); imZeichnen(); window.scrollTo({ top: 0 }); };
  crmStatus();
}

// ------------------------------------------------------------------ Board
function imBoard(d) {
  const P = Object.entries(d.personen).filter(([, p]) => !p.archiviert && passt(d, p)), h = heute();
  const faellig = P.filter(([, p]) => p.wiedervorlage && p.wiedervorlage <= h && !["gekauft", "abgesagt"].includes(p.phase)).sort((a, b) => a[1].wiedervorlage.localeCompare(b[1].wiedervorlage));
  const spalte = ([k, titel]) => {
    const unten = IM_UNTEN.includes(k), K = P.filter(([, p]) => p.phase === k).sort((a, b) =>
      (k === "parkplatz" ? (a[1].wiedervorlage || "9999").localeCompare(b[1].wiedervorlage || "9999") : 0) || (b[1].heiss ? 1 : 0) - (a[1].heiss ? 1 : 0) || letzte(b[1]).localeCompare(letzte(a[1])));
    const whg = k === "gekauft" ? K.reduce((s, [pid]) => s + imWohnungen(imVerkaeufe(d, pid)), 0) : 0;
    return `<div class="bd-spalte" data-bd-spalte="${k}"><div class="bd-sp-kopf"><span>${esc(titel)} <span class="bd-zahl">${K.length}${whg ? ` · ${zahl(whg)} Wohnungen` : ""}</span></span>
        ${unten ? "" : `<button class="bd-plus" data-im-neu="${k}" aria-label="Neue Karte in ${esc(titel)}">+</button>`}</div>
      <div class="bd-karten">${K.slice(0, IM_MAX).map(([pid, p]) => imKarte(d, pid, p)).join("") || `<div class="bd-leer">${unten ? "Karte hierher ziehen" : "Keine Karten"}</div>`}${K.length > IM_MAX ? `<div class="bd-leer">${K.length - IM_MAX} weitere, bitte suchen</div>` : ""}</div></div>`;
  };
  return `<div class="bd im"><div class="bd-kopf"><h2>Immobilienprozess</h2><span class="bd-info">${zahl(P.length)} Karte${P.length === 1 ? "" : "n"}${faellig.length ? ` · <b>${faellig.length} fällig</b>` : ""}</span>
      <button class="bd-neu" data-im-neu="ansprechen">Neue Karte</button></div>
    ${faellig.length ? `<div class="bd-chips im-faellig">${faellig.slice(0, 12).map(([pid, p]) => `<button class="bd-chip gold" data-im-auf="${esc(pid)}">${esc(p.name)} · ${datumDe(p.wiedervorlage)}</button>`).join("")}</div>` : ""}
    <div class="bd-spalten">${CRM.phasen.filter(([k]) => !IM_UNTEN.includes(k)).map(spalte).join("")}</div>
    <div class="bd-unten">${CRM.phasen.filter(([k]) => IM_UNTEN.includes(k)).map(spalte).join("")}</div>
    <div class="bd-hinweis">Karte ziehen zum Verschieben, auf dem iPhone vorher kurz gedrückt halten. Antippen öffnet die Karte mit Verlauf und Verkäufen.</div></div>`;
}
function imKarte(d, pid, p) {
  const c = [], V = imVerkaeufe(d, pid), n = imWohnungen(V), preis = V.reduce((s, v) => s + (v.kaufpreis || 0), 0);
  const obj = [...new Set([...V.map(v => v.objekt), ...(p.objekte || [])].filter(Boolean))], ev = (p.verlauf || []).filter(v => v.art === "veranstaltung").length, l = (p.verlauf || []).slice(-1)[0];
  if ((p.merkmale || []).includes("Branche")) c.push(`<span class="bd-chip">Kollege / Branche</span>`);   // kein Interessent
  if (p.heiss) c.push(`<span class="bd-chip gold">Heiß</span>`);
  if (V.length) c.push(`<span class="bd-chip an">${n ? `${zahl(n)} Wohnung${n === 1 ? "" : "en"}` : "Stellplatz"}${preis ? " · " + tsd(preis) : ""}</span>`);
  obj.forEach(o => c.push(`<span class="bd-chip">${esc(o)}</span>`));
  if (p.einwertung) c.push(`<span class="bd-chip">Einwertung ${tsd(p.einwertung)}</span>`);
  if (ev) c.push(`<span class="bd-chip">${ev} Veranstaltung${ev === 1 ? "" : "en"}</span>`);
  const re = (p.verlauf || []).filter(v => v.art === "reaktion");   // Likes/Kommentare auf Beiträge (crm.py, Op „reaktion“)
  if (re.length) c.push(`<span class="bd-chip gold">${esc(re[re.length - 1].text.split(" zu „")[0])}${re.length > 1 ? ` · ${re.length} Reaktionen` : ""}</span>`);
  if (p.wiedervorlage && !["gekauft", "abgesagt"].includes(p.phase)) c.push(`<span class="bd-chip ${p.wiedervorlage <= heute() ? "rot" : ""}">ab ${datumDe(p.wiedervorlage)}</span>`);
  return `<div class="bd-karte" data-kid="${esc(pid)}" tabindex="0" role="button"><div class="bd-name">${esc(p.name)}</div>
    ${p.berater && p.berater !== CRM.ich ? `<div class="bd-komm">${esc(p.berater)}${p.closer ? ` · Closer: ${esc(p.closer)}` : ""}</div>` : ""}${p.naechster_schritt ? `<div class="bd-thema">→ ${esc(p.naechster_schritt)}</div>` : ""}
    ${l ? `<div class="bd-komm">${datumDe(l.datum)} · ${esc(String(l.text || "").slice(0, 70))}</div>` : ""}<div class="bd-chips">${c.join("")}</div></div>`;
}
function imBoardBinden(ziel, d, links, hoch) {
  $(".bd-spalten", ziel).scrollLeft = links;
  ziel.querySelectorAll("[data-bd-spalte]").forEach(s => { $(".bd-karten", s).scrollTop = hoch[s.dataset.bdSpalte] || 0; });
  ziel.querySelectorAll("[data-im-neu]").forEach(b => b.onclick = () => neuePerson(b.dataset.imNeu));
  ziel.querySelectorAll("[data-im-auf]").forEach(b => b.onclick = () => detailOeffnen(b.dataset.imAuf));
  ziel.querySelectorAll(".bd-karte").forEach(el => {
    el.onclick = () => { if (Date.now() > bdKlickSperre) detailOeffnen(el.dataset.kid); };
    el.onkeydown = e => { if (e.target === el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); detailOeffnen(el.dataset.kid); } };
    el.onpointerdown = e => bdZugStart(e, el);
    el.oncontextmenu = e => { if (bdZug) e.preventDefault(); };
  });
}
function imAblegen(pid, phase) {   // aus board.js nach dem Loslassen
  const d = stand(), p = d.personen[pid];
  if (!p || p.phase === phase) return imZeichnen();
  if (phase === "parkplatz") { imZeichnen(); return imWann(pid, p); }
  opNeu("phase", { pid, phase });
  if (phase === "gekauft" && !imVerkaeufe(d, pid).length) verkaufForm(null, pid);   // Verkauf gleich miterfassen; Schließen geht auch
}
function imWann(pid, p) {
  const m = modal(`<h2>Wann wieder ansprechen?</h2><p class="kl">${esc(p.name)}</p>
    <div class="bd-schnell">${[[1, "1 Monat"], [3, "3 Monate"], [6, "6 Monate"], [12, "1 Jahr"]].map(([n, t]) => `<button class="crm-chipbtn" data-m="${n}">${t}</button>`).join("")}</div>
    ${feld("wieder", "Datum", p.wiedervorlage && p.wiedervorlage > heute() ? p.wiedervorlage : bdInMonaten(3), "date", `min="${heute()}"`)}
    <div class="crm-zeile" style="margin-top:12px"><button class="crm-btn im-ok">Verschieben</button><button class="link im-zu">Abbrechen</button><span class="rot im-meld"></span></div>`);
  const w = $('[data-f="wieder"]', m);
  m.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { w.value = bdInMonaten(Number(b.dataset.m)); });
  $(".im-zu", m).onclick = modalZu;
  $(".im-ok", m).onclick = () => {
    if (!w.value) { $(".im-meld", m).textContent = "Bitte ein Datum wählen."; return; }
    modalZu(); opNeu("phase", { pid, phase: "parkplatz", wiedervorlage: w.value });
  };
}

// ------------------------------------------------------------------ Veranstaltungen anlegen, Gäste eintragen
function imVeranstaltung() {
  const m = modal(`<div class="crm-dkopf"><h2 style="margin:0">Neue Veranstaltung</h2><button class="icon-btn im-zu">Abbrechen</button></div>
    <div class="crm-grid">${feld("titel", "Titel", "", "text", 'placeholder="z. B. Immobilien-Abend"')}${feld("datum", "Datum", heute(), "date")}
      <label class="crm-f"><span>Art</span><select data-f="typ"><option>Webinar</option><option>Vor Ort</option></select></label></div>
    <div class="crm-zeile"><button class="crm-btn im-ok">Anlegen</button><span class="rot im-meld"></span></div>`);
  const w = n => $(`[data-f="${n}"]`, m).value.trim();
  $(".im-zu", m).onclick = modalZu;
  $(".im-ok", m).onclick = () => {
    if (!w("titel") || !w("datum")) { $(".im-meld", m).textContent = "Bitte Titel und Datum eingeben."; return; }
    const op = { eid: "e" + w("datum").replace(/-/g, "") + b64ue(zufall(3)).replace(/[-_]/g, "x").toLowerCase(), titel: w("titel"), datum: w("datum"), typ: w("typ") };
    modalZu(); opNeu("veranstaltung", op);
  };
}
function imGast(eid) {
  const d = stand(), ev = d.veranstaltungen[eid], da = new Set((ev.teilnehmer || []).map(t => t.pid));
  const P = Object.entries(d.personen).filter(([pid, p]) => !p.archiviert && !da.has(pid)).sort((a, b) => a[1].name.localeCompare(b[1].name, "de"));
  const m = modal(`<div class="crm-dkopf"><h2 style="margin:0">Gast eintragen</h2><button class="icon-btn im-zu">Schließen</button></div><p class="kl">${esc(ev.titel)} · ${datumDe(ev.datum)}</p>
    <label class="crm-f"><span>Person (muss im Immobilien-Board sein)</span><select class="im-pid"><option value="">Bitte wählen</option>${P.map(([id, p]) => `<option value="${esc(id)}">${esc(p.name)}</option>`).join("")}</select></label>
    <label class="crm-f crm-check"><input type="checkbox" class="im-da" checked> War dabei</label>
    <label class="crm-f crm-check"><input type="checkbox" class="im-ja"> Hat Interesse („Ja“)</label>
    <div class="crm-zeile"><button class="crm-btn im-ok">Eintragen</button><span class="rot im-meld"></span></div>`);
  $(".im-zu", m).onclick = modalZu;
  $(".im-ok", m).onclick = () => {
    const pid = $(".im-pid", m).value;
    if (!pid) { $(".im-meld", m).textContent = "Bitte eine Person wählen."; return; }
    opNeu("veranstaltung", { eid, teilnehmer: [{ pid, gekommen: $(".im-da", m).checked, ja: $(".im-ja", m).checked }] });
    imGast(eid);   // gleich den nächsten Gast
  };
}
