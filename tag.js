"use strict";
/* Aufgaben – erste Seite im CRM: Was muss ich wann erledigen? Oben heute nach Tageszeit, unten die nächsten Tage,
   in jeder Spalte das Dringendste zuerst. Arbeitet auf denselben Daten wie der bisherige Aufgaben-Bereich (aufgaben.js
   bleibt unverändert, Änderungen über aOp); neu sind die Felder tageszeit, uhrzeit und dringlichkeit ("niedrig").
   „Dringend“ ist das bisherige Feld „wichtig“. Fällige Karten aus Beratung, Finanzierung und Immobilien erscheinen mit. */

const TG_ZEITEN = [["morgens", "Morgens", "bis 11 Uhr"], ["mittags", "Mittags", "11 bis 14 Uhr"], ["nachmittags", "Nachmittags", "14 bis 18 Uhr"], ["abends", "Abends", "ab 18 Uhr"]];
const TG_UNTEN = [["morgen", "Morgen"], ["woche", "Nächste 7 Tage"], ["spaeter", "Später"], ["ohne", "Ohne Datum"]];
const TG_DRING = [["hoch", "Dringend"], ["normal", "Normal"], ["niedrig", "Kann warten"]];
let tgSuche = "", tgVorschlagAlle = false;

const tgZeitVon = u => { const h = Number(u.slice(0, 2)); return h < 11 ? "morgens" : h < 14 ? "mittags" : h < 18 ? "nachmittags" : "abends"; };
const tgZeit = a => a.uhrzeit ? tgZeitVon(a.uhrzeit) : a.tageszeit;
const tgDring = a => a.wichtig ? "hoch" : a.dringlichkeit === "niedrig" ? "niedrig" : "normal";
function tgDatum(a) {   // bei „Warte auf Antwort“ zählt der Tag, an dem nachgefasst werden soll
  if (a.faellig || a.art !== "warten") return a.faellig || null;
  return a.gesendet_am ? aPlusTage(a.gesendet_am, Number(a.nachfassen_tage || AUFG.nachfassen_tage || 21)) : null;
}
function tgSpalte(a) {
  const d = tgDatum(a), h = aHeute();
  if (!d) return "ohne";
  if (d < h) return "ueberfaellig";
  if (d === h) return tgZeit(a) || "heute";
  return d === aPlusTage(h, 1) ? "morgen" : d <= aPlusTage(h, 7) ? "woche" : "spaeter";
}
function tgAusBoards() {   // Karten mit Datum aus Beratung und Finanzierung
  if (!BD) return [];
  return Object.keys(BD_ORTE).filter(b => BD.boards[b]).flatMap(b => bdStand(b).filter(k => !k.archiviert).map(k => {
    const f = k.spalte === "spaeter" ? k.wieder_am : k.spalte === "nachbetreuung" ? k.service_am : null;
    return f && { id: "bd:" + k.id, board: b, kid: k.id, fremd: true, titel: k.spalte === "spaeter" ? "Wieder ansprechen" : "Service", kontakt: k.name, faellig: f, wichtig: k.wichtig, woher: b === "beratung" ? "Beratung" : "Finanzierung" };
  }).filter(Boolean));
}
function tgListe(d) {
  const q = tgSuche.trim().toLowerCase();
  return [...Object.entries(d).filter(([, a]) => a.status === "offen").map(([id, a]) => ({ id, ...a })),
          ...(AUFG.aus_crm || []).map(a => ({ ...a, fremd: true, pid: a.id.slice(4), woher: "Immobilien" })), ...tgAusBoards()]
    .filter(a => !q || [a.titel, a.kontakt, a.kundennr, ...(a.verlauf || []).map(v => v.text)].join(" ").toLowerCase().includes(q));
}
function tgSortiert(L, s) {
  const D = { hoch: 0, normal: 1, niedrig: 2 }, tag = ["ueberfaellig", "woche", "spaeter"].includes(s);
  const datum = (x, y) => (tgDatum(x) || "").localeCompare(tgDatum(y) || ""), dring = (x, y) => D[tgDring(x)] - D[tgDring(y)];
  return L.filter(a => tgSpalte(a) === s).sort((x, y) => (s === "woche" || s === "spaeter" ? datum(x, y) || dring(x, y) : dring(x, y) || (tag ? datum(x, y) : 0))
    || (x.uhrzeit || "99").localeCompare(y.uhrzeit || "99") || (x.erstellt || "").localeCompare(y.erstellt || ""));
}

// ------------------------------------------------------------------ Darstellung
function tgKarte(a, s) {
  const c = [], dr = tgDring(a), z = (TG_ZEITEN.find(t => t[0] === tgZeit(a)) || [])[1];
  if (dr === "hoch") c.push(`<span class="bd-chip gold">Dringend</span>`);
  if (dr === "niedrig") c.push(`<span class="bd-chip">Kann warten</span>`);
  if (["ueberfaellig", "woche", "spaeter"].includes(s)) c.push(`<span class="bd-chip ${s === "ueberfaellig" ? "rot" : ""}">${datumDe(tgDatum(a))}</span>`);
  if (a.uhrzeit) c.push(`<span class="bd-chip an">${esc(a.uhrzeit)} Uhr</span>`);
  else if (z && !TG_ZEITEN.some(t => t[0] === s)) c.push(`<span class="bd-chip">${z}</span>`);
  if (a.art === "warten") c.push(`<span class="bd-chip">Nachfassen${a.gesendet_am ? ", wartet seit " + datumDe(a.gesendet_am) : ""}</span>`);
  if (a.art === "reagieren") c.push(`<span class="bd-chip">Antworten</span>`);
  c.push(`<span class="bd-chip">${esc(a.fremd ? a.woher : (AUFG.bereiche || {})[a.bereich] || "Sonstiges")}</span>`);
  const k = (op, t) => `<button class="tg-k" data-tg-op="${op}">${t}</button>`;
  const knoepfe = a.fremd ? "" : a.art === "warten" ? k("antwort", "Antwort da") + k("nachgefasst", "Nachgefasst") : k("erledigt", "✓ Erledigt") + (a.fertig_text ? k("dochnicht", "Noch offen") : "");
  return `<div class="bd-karte ${a.fremd ? "tg-fest" : ""}" data-kid="${esc(a.id)}" tabindex="0" role="button"><div class="bd-name">${esc(a.titel)}</div>
    ${a.kontakt ? `<div class="bd-thema">${esc(a.kontakt)}</div>` : ""}<div class="bd-chips">${c.join("")}</div>${!a.fremd && a.fertig_text && a.art !== "warten" ? `<div class="tg-fertig"><b>Sieht erledigt aus.</b> ${esc(a.fertig_text)}</div>` : ""}${knoepfe ? `<div class="tg-knoepfe">${knoepfe}</div>` : ""}</div>`;
}
function tgVorschlaege() {
  const V = aVorschlaege();
  if (!V.length) return "";
  const zeigen = tgVorschlagAlle ? V : V.slice(0, 5);
  return card(`Vorschläge aus Notizen, Mail und WhatsApp <span class="kl">${V.length}</span>`, zeigen.map(([vid, v]) => `<div class="tg-vor"><div><b>${esc(v.titel)}</b>
      <div class="kl">${[v.quelle === "Notiz" ? "Deine Notiz" : "", v.kontakt, datumDe((v.datum || "").slice(0, 10)), v.betreff].filter(Boolean).map(esc).join(" · ")}</div></div>
      <div class="tg-vk" data-vid="${esc(vid)}">${v.faellig && v.faellig > aPlusTage(aHeute(), 1) ? `<button class="crm-chipbtn" data-tg-v="${esc(v.faellig)}">${datumDe(v.faellig)}</button>` : ""}<button class="crm-chipbtn" data-tg-v="0">Heute</button><button class="crm-chipbtn" data-tg-v="1">Morgen</button><button class="crm-chipbtn" data-tg-v="nein">Nein</button></div></div>`).join("")
    + (V.length > zeigen.length ? `<button class="link tg-v-alle">Alle ${V.length} anzeigen</button>` : ""), "Mit einem Tipp auf den Tag wird daraus eine Aufgabe.");
}
function tagZeichnen() {
  const ziel = $("#crm-aufgaben");
  if (!ziel) return;
  if (bdZug) { bdNachholen = true; return; }   // nicht mitten im Ziehen neu zeichnen
  if (!AUFG || !AUFG.aufgaben) {
    ziel.innerHTML = card("Aufgaben", `<p>Deine Aufgaben enthalten Namen und sind deshalb extra geschützt.</p><button class="crm-btn tg-auf">Mit Face ID öffnen</button> <span class="kl tg-auf-f"></span>`);
    $(".tg-auf", ziel).onclick = async () => {
      try { if (!CRM_NK) await crmEntsperren(); await aufgNeuLaden(); await bdNeuLaden(); crmZeichnen(); aufgZeichnen(); bdZeichnen(); }
      catch (e) { const f = $(".tg-auf-f", ziel); if (f) f.textContent = e.name === "NotAllowedError" ? "Abgebrochen." : (e.message || String(e)); }
    };
    return;
  }
  const L = tgListe(aStand()), jetzt = tgZeitVon(aJetzt().slice(11, 16)), links = ($(".bd-spalten", ziel) || {}).scrollLeft || 0;
  const spalte = (s, titel, sub, plus = true) => {
    const K = tgSortiert(L, s);
    return `<div class="bd-spalte ${s === jetzt ? "tg-jetzt" : ""}" ${s === "ueberfaellig" ? "" : `data-bd-spalte="${s}"`}><div class="bd-sp-kopf"><span>${titel} <span class="bd-zahl">${K.length}</span>${sub ? `<br><span class="bd-zahl tg-sub">${sub}</span>` : ""}</span>
        ${plus ? `<button class="bd-plus" data-tg-neu="${s}" aria-label="Neue Aufgabe: ${titel}">+</button>` : ""}</div>
      <div class="bd-karten">${K.map(a => tgKarte(a, s)).join("") || `<div class="bd-leer">Nichts offen</div>`}</div></div>`;
  };
  const zuSpaet = tgSortiert(L, "ueberfaellig").length, heute = ["heute", ...TG_ZEITEN.map(t => t[0])].reduce((n, s) => n + tgSortiert(L, s).length, 0);
  ziel.innerHTML = `<div class="bd tg"><div class="bd-kopf"><h2>Meine Aufgaben</h2><span class="bd-info">${new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })} · ${heute} heute${zuSpaet ? ` · <b>${zuSpaet} überfällig</b>` : ""}</span>
      <input type="search" class="bd-such" placeholder="Aufgabe suchen" aria-label="Aufgabe suchen" value="${esc(tgSuche)}"><button class="bd-neu" data-tg-neu="heute">Neue Aufgabe</button></div>
    <div class="bd-spalten">${zuSpaet ? spalte("ueberfaellig", "Überfällig", "zuerst erledigen", false) : ""}${spalte("heute", "Heute", "ohne feste Zeit")}${TG_ZEITEN.map(([k, t, u]) => spalte(k, t, k === jetzt ? u + " · jetzt" : u)).join("")}</div>
    <div class="bd-unten">${TG_UNTEN.map(([k, t]) => spalte(k, t)).join("")}</div>
    <div class="a-status tg-status"></div>
    <div class="bd-hinweis">Aufgabe ziehen, um sie einzuplanen, auf dem iPhone vorher kurz gedrückt halten. Antippen öffnet sie. <button class="bd-leise tg-alt">Zum bisherigen Aufgaben-Bereich</button></div></div>${tgVorschlaege()}`;
  tgBinden(ziel, L);
  $(".bd-spalten", ziel).scrollLeft = links;
  aStatus();
}
function tgBinden(ziel, L) {
  const auf = id => {
    const a = L.find(x => x.id === id);
    if (!a) return;
    if (a.board) bdEditor(a.board, a.kid);
    else if (a.fremd) { if (CRM && CRM.personen && CRM.personen[a.pid]) detailOeffnen(a.pid); }
    else tgEditor(id);
  };
  ziel.querySelectorAll("[data-tg-neu]").forEach(b => b.onclick = () => tgEditor(null, b.dataset.tgNeu));
  ziel.querySelectorAll(".bd-karte").forEach(el => {
    el.onclick = e => { if (!e.target.closest("button") && Date.now() > bdKlickSperre) auf(el.dataset.kid); };
    el.onkeydown = e => { if (e.target === el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); auf(el.dataset.kid); } };
    if (!el.classList.contains("tg-fest")) el.onpointerdown = e => bdZugStart(e, el);
    el.oncontextmenu = e => { if (bdZug) e.preventDefault(); };
  });
  ziel.querySelectorAll("[data-tg-op]").forEach(b => b.onclick = () => {
    const aid = b.closest("[data-kid]").dataset.kid, a = L.find(x => x.id === aid), op = b.dataset.tgOp;
    if (op === "antwort") return aAntwort(aid);
    if (op === "dochnicht") return aOp("aendern", { aid, felder: { fertig_text: null }, text: "Noch offen" });
    if (op === "nachgefasst" && a.faellig) aOp("aendern", { aid, felder: { faellig: null }, text: "Datum entfernt, Frist zum Nachfassen läuft neu" });
    aOp(op, { aid });
  });
  ziel.querySelectorAll("[data-tg-v]").forEach(b => b.onclick = () => {
    const vid = b.parentNode.dataset.vid, w = b.dataset.tgV;
    if (w === "nein") return aOp("vorschlag_ablehnen", { vid });
    aOp("vorschlag_annehmen", { vid, aid: "a" + [...zufall(5)].map(x => x.toString(16).padStart(2, "0")).join(""), felder: { faellig: w.length === 10 ? w : aPlusTage(aHeute(), Number(w)) } });
  });
  const alle = $(".tg-v-alle", ziel); if (alle) alle.onclick = () => { tgVorschlagAlle = true; tagZeichnen(); };
  $(".tg-alt", ziel).onclick = () => bereichWechseln("aufgaben");
  $(".bd-such", ziel).oninput = e => {
    tgSuche = e.target.value; const pos = e.target.selectionStart; tagZeichnen();
    const n = $(".bd-such", ziel); n.focus(); n.setSelectionRange(pos, pos);
  };
}

// ------------------------------------------------------------------ Einplanen
function tagAblegen(aid, s) {   // aus board.js nach dem Loslassen
  const a = aStand()[aid];
  if (!a || tgSpalte(a) === s) return tagZeichnen();
  const h = aHeute(), zeit = TG_ZEITEN.find(t => t[0] === s);
  const setze = (felder, text) => aOp("aendern", { aid, felder, text });
  if (zeit) return setze({ faellig: h, tageszeit: s, ...(a.uhrzeit && tgZeitVon(a.uhrzeit) !== s ? { uhrzeit: null } : {}) }, `Eingeplant: ${datumDe(h)}, ${zeit[1].toLowerCase()}`);
  if (s === "heute") return setze({ faellig: h, tageszeit: null, uhrzeit: null }, "Eingeplant: " + datumDe(h));
  if (s === "morgen") return setze({ faellig: aPlusTage(h, 1) }, "Eingeplant: " + datumDe(aPlusTage(h, 1)));
  if (s === "ohne") return setze({ faellig: null, tageszeit: null, uhrzeit: null }, "Datum entfernt");
  tagZeichnen();
  const m = modal(`<h2>Auf welchen Tag?</h2><p class="kl">${esc(a.titel)}</p>
    <div class="bd-schnell">${(s === "woche" ? [[2, "Übermorgen"], [3, "In 3 Tagen"], [7, "In 1 Woche"]] : [[14, "In 2 Wochen"], [30, "In 30 Tagen"], [90, "In 90 Tagen"]]).map(([n, t]) => `<button class="crm-chipbtn" data-n="${n}">${t}</button>`).join("")}</div>
    ${feld("tag", "Datum", aPlusTage(h, s === "woche" ? 2 : 14), "date", `min="${h}"`)}
    <div class="crm-zeile" style="margin-top:12px"><button class="crm-btn tg-ok">Einplanen</button><button class="link tg-zu">Abbrechen</button><span class="rot tg-meld"></span></div>`);
  const d = $('[data-f="tag"]', m);
  m.querySelectorAll("[data-n]").forEach(b => b.onclick = () => { d.value = aPlusTage(h, Number(b.dataset.n)); });
  $(".tg-zu", m).onclick = modalZu;
  $(".tg-ok", m).onclick = () => { if (!d.value) { $(".tg-meld", m).textContent = "Bitte ein Datum wählen."; return; } modalZu(); setze({ faellig: d.value }, "Eingeplant: " + datumDe(d.value)); };
}

// ------------------------------------------------------------------ Karte: bisheriger Editor, ergänzt um Tageszeit, Uhrzeit, Dringlichkeit
function tgEditor(aid, s) {
  aEditor(aid);
  const m = $("#crm-modal"), a = aid ? aStand()[aid] : {}, F = n => $(`[data-f="${n}"]`, m), h = aHeute();
  if (!m || !F("faellig")) return;
  if (!aid) { a.tageszeit = TG_ZEITEN.some(t => t[0] === s) ? s : ""; F("faellig").value = s === "ohne" ? "" : aPlusTage(h, { morgen: 1, woche: 2, spaeter: 14 }[s] || 0); }
  const opt = (L, v) => L.map(([k, t]) => `<option value="${k}" ${k === (v || "") ? "selected" : ""}>${t}</option>`).join("");
  F("faellig").closest("label").insertAdjacentHTML("afterend", `<label class="crm-f"><span>Tageszeit</span><select data-f="tageszeit">${opt([["", "Egal"], ...TG_ZEITEN], a.tageszeit)}</select></label>
    ${feld("uhrzeit", "Uhrzeit (wenn fest)", a.uhrzeit, "time")}
    <label class="crm-f"><span>Dringlichkeit</span><select class="tg-dr">${opt(TG_DRING, tgDring(a))}</select></label><input type="hidden" data-f="dringlichkeit" value="${a.dringlichkeit || ""}">`);
  F("wichtig").closest("label").style.display = "none";   // steckt jetzt in der Dringlichkeit
  $(".tg-dr", m).onchange = e => { F("wichtig").checked = e.target.value === "hoch"; F("dringlichkeit").value = e.target.value === "niedrig" ? "niedrig" : ""; };
  F("uhrzeit").onchange = () => { if (F("uhrzeit").value) F("tageszeit").value = tgZeitVon(F("uhrzeit").value); };
  F("tageszeit").onchange = () => { if (F("uhrzeit").value && tgZeitVon(F("uhrzeit").value) !== F("tageszeit").value) F("uhrzeit").value = ""; };
  // Kundenvorschläge wie im Beratungs-Board
  F("kontakt").autocomplete = "off";
  F("kontakt").closest("label").parentNode.insertAdjacentHTML("afterend", `<div class="bd-vor" hidden></div><div class="bd-wer kl"></div>`);
  bdVorschlaege(m, "kontakt");
  if (!aid) F("titel").focus();
}

// ------------------------------------------------------------------ Einstieg: immer mitzeichnen, wenn sich Aufgaben ändern
{
  const bisher = window.aufgZeichnen;
  window.aufgZeichnen = function () { bisher(); tagZeichnen(); };
}
