"use strict";
/* Empfehlungen (mit Belohnung), Netzwerk („wen kenne ich über wen“) und Bewertungen.
   Daten kommen mit board.enc (Namensschlüssel), Änderungen gehen über bdOp in denselben Briefkasten (netzwerk.py). */
const NZ_ICH = "Fabian", NZ_FARBEN = ["#1f62b0", "#1a9467", "#d99a14", "#e0702f", "#7a55b8", "#b93a6b", "#2a8fa3", "#6b7a2a", "#8a5a3c", "#51606f"];
const NZ_GRUPPEN = ["Familie", "Freunde", "Kunden", "Kollegen", "Geschäftspartner"];
let nzSuche = "", nzFilter = "alle", nzNur = "kunden", nzZoom = 0, bwSuche = "", bwPortal = "alle";

// ------------------------------------------------------------------ Stand (wie netzwerk.py, für die Sofort-Anzeige)
function nzStand() {
  const d = JSON.parse(JSON.stringify({ netz: BD.netz || {}, gruppen: BD.gruppen || {}, bew: BD.bewertungen || {}, portale: BD.portale || {} }));
  const setze = (e, f) => { for (const [k, v] of Object.entries(f || {})) { if (v === "" || v == null) delete e[k]; else e[k] = v; } };
  for (const op of [...BD_FREMD, ...BD_OFFEN].sort((x, y) => (x.zeit || "").localeCompare(y.zeit || ""))) {
    const [modul, was] = String(op.art).split("_");
    if (op.art === "netz_gruppe") { setze(d.gruppen, { [op.person]: op.gruppe }); continue; }
    const T = modul === "netz" ? d.netz : modul === "bew" ? d.bew : null;
    if (!T || !op.nid) continue;
    if (was === "neu" && !T[op.nid]) { T[op.nid] = { erstellt: op.zeit }; setze(T[op.nid], op.felder); }
    else if (T[op.nid] && was === "aendern") setze(T[op.nid], op.felder);
    else if (T[op.nid] && was === "archivieren") T[op.nid].archiviert = true;
    else if (T[op.nid] && was === "zurueckholen") delete T[op.nid].archiviert;
  }
  const liste = T => Object.entries(T).map(([id, e]) => ({ id, ...e }));
  return { netz: liste(d.netz), gruppen: d.gruppen, bew: liste(d.bew), portale: d.portale };
}
const nzNeueId = p => p + [...zufall(5)].map(x => x.toString(16).padStart(2, "0")).join("");
// Kunde? Kommt fertig vom Mac (netzwerk.kunden); frisch im Dashboard eingetragene Nummern zählen sofort mit
function nzKunden(S) {
  const M = new Map(Object.entries(BD.netz_kunden || {}).map(([n, r]) => [bdNorm(n), r]));
  for (const x of S.netz) if (!x.archiviert && x.kundennr) { const k = bdNorm(x.name), r = M.get(k) || { nr: [], ohne: 0, offen: [] }; if (!r.nr.includes(x.kundennr)) M.set(k, { nr: r.offen.length ? [x.kundennr] : [...r.nr, x.kundennr], ohne: 0, offen: [] }); }
  return M;
}
const nzNeueste = (a, b) => (b.datum || "").localeCompare(a.datum || "") || (a.name || "").localeCompare(b.name || "", "de");
const nzPasst = (q, ...t) => { const n = bdNorm(q); return !n || n.split(" ").every(w => bdNorm(t.join(" ")).includes(w)); };
function nzDatum(e) {
  if (!e.datum) return "–";
  return e.genau === "jahr" ? "ca. " + e.datum.slice(0, 4) : e.genau === "monat" ? "ca. " + e.datum.slice(5, 7) + "." + e.datum.slice(0, 4) : datumDe(e.datum);
}

// ------------------------------------------------------------------ Zeichnen
function nzGesperrt(ziel, titel) {
  ziel.innerHTML = card(titel, BD_FEHLER ? `<p>${esc(BD_FEHLER)}</p><button class="crm-btn nz-auf">Erneut versuchen</button>`
    : `<p>Diese Seite enthält Namen und ist deshalb extra geschützt.</p><button class="crm-btn nz-auf">Mit Face ID öffnen</button> <span class="kl nz-auf-f"></span>`);
  $(".nz-auf", ziel).onclick = async () => {
    try { if (!CRM_NK) { await crmEntsperren(); crmZeichnen(); } await bdNeuLaden(); bdZeichnen(); }
    catch (e) { const f = $(".nz-auf-f", ziel); if (f) f.textContent = e.name === "NotAllowedError" ? "Abgebrochen." : (e.message || String(e)); }
  };
}
function netzZeichnen() {
  const e = $("#n-empfehlungen"), b = $("#n-bewertungen");
  if (!e || !b) return;
  if (!BD) { nzGesperrt(e, "Empfehlungen"); nzGesperrt(b, "Bewertungen"); return; }
  const S = nzStand();
  nzEmpfZeichnen(e, S); bwZeichnen(b, S); bdStatus();
}
function nzStatusKnopf(x) {
  if (x.belohnung === "gesendet") return `<button class="nz-st fertig" data-st title="Antippen zum Ändern">✓ gesendet${x.belohnt_am ? " " + datumDe(x.belohnt_am) : ""}</button>`;
  if (x.belohnung === "keine") return `<button class="nz-st fertig" data-st>✓ nicht nötig</button>`;
  return x.belohnung === "offen" ? `<button class="nz-st offen" data-st>offen</button>` : `<button class="nz-st" data-st>noch klären</button>`;
}
function nzEmpfZeichnen(ziel, S) {
  const E = S.netz.filter(x => !x.archiviert && x.art !== "bekannt").sort(nzNeueste), offen = E.filter(x => x.belohnung === "offen").length, unklar = E.filter(x => !x.belohnung).length;
  const archiv = S.netz.filter(x => x.archiviert);
  const links = $(".nz-netz", ziel), alt = links && links.dataset.mitte ? [links.scrollLeft, links.scrollTop] : null;
  ziel.innerHTML = `<div class="nz"><div class="nz-kopf"><h2>Empfehlungen erhalten</h2>
      <span class="nz-zahl">${E.length} insgesamt${offen ? ` · <b class="rot">${offen} Belohnung offen</b>` : ""}${unklar ? ` · ${unklar} noch klären` : ""}</span>
      <input type="search" class="nz-such" placeholder="Name suchen" aria-label="Name suchen" value="${esc(nzSuche)}">
      <span class="seg nz-filter">${[["alle", "Alle"], ["offen", "Nicht erledigt"]].map(([k, t]) => `<button data-v="${k}" aria-pressed="${k === nzFilter}">${t}</button>`).join("")}</span>
      <button class="bd-neu nz-neu">Neue Empfehlung</button></div>
    <div class="nz-liste"></div>
    <div class="nz-kopf"><h2>Netzwerk</h2><span class="nz-zahl">Wen kenne ich über wen?</span>
      <span class="seg nz-nur">${[["kunden", "Kunden"], ["alle", "Alle"]].map(([k, t]) => `<button data-v="${k}" aria-pressed="${k === nzNur}">${t}</button>`).join("")}</span>
      <button class="nz-knopf" data-zoom="-1" aria-label="Kleiner">−</button><button class="nz-knopf" data-zoom="1" aria-label="Größer">+</button>
      <button class="nz-knopf nz-kontakt">Kontakt eintragen</button></div>
    <div class="nz-netz"></div><div class="nz-legende"></div>
    ${archiv.length ? `<details class="bd-archiv"><summary>Archiv (${archiv.length})</summary><ul>${archiv.map(x => `<li>${esc(x.name)} <button class="bd-leise" data-zurueck="${esc(x.id)}">Zurückholen</button></li>`).join("")}</ul></details>` : ""}
    <div class="bd-status" role="status"></div></div>`;
  const liste = () => {
    const L = E.filter(x => nzPasst(nzSuche, x.name, x.von, x.notiz, x.was) && (nzFilter === "alle" || !["gesendet", "keine"].includes(x.belohnung)));
    const box = $(".nz-liste", ziel);
    box.innerHTML = L.length ? `<table class="nz-emp"><thead><tr><th>Empfohlen von</th><th>Neuer Kontakt</th><th>Wann</th><th>Belohnung</th></tr></thead><tbody>${L.map(x =>
      `<tr data-nid="${esc(x.id)}"><td><b>${esc(x.von || "–")}</b></td><td>${esc(x.name)}</td><td>${nzDatum(x)}</td><td>${nzStatusKnopf(x)}</td></tr>`).join("")}</tbody></table>`
      : `<div class="nz-leer">${E.length ? "Kein Treffer." : "Noch keine Empfehlungen eingetragen."}</div>`;
    box.querySelectorAll("tr[data-nid]").forEach(tr => tr.onclick = ev => { const x = E.find(y => y.id === tr.dataset.nid); ev.target.closest("[data-st]") ? nzBelohnung(x) : nzEditor(x); });
    nzMarkieren(ziel);
  };
  nzNetz($(".nz-netz", ziel), $(".nz-legende", ziel), S);
  liste();
  if (alt) { const n = $(".nz-netz", ziel); n.scrollLeft = alt[0]; n.scrollTop = alt[1]; }
  $(".nz-such", ziel).oninput = ev => { nzSuche = ev.target.value; liste(); };
  ziel.querySelectorAll(".nz-filter button").forEach(b => b.onclick = () => { nzFilter = b.dataset.v; ziel.querySelectorAll(".nz-filter button").forEach(x => x.setAttribute("aria-pressed", x === b)); liste(); });
  ziel.querySelectorAll(".nz-nur button").forEach(b => b.onclick = () => { nzNur = b.dataset.v; ziel.querySelectorAll(".nz-nur button").forEach(x => x.setAttribute("aria-pressed", x === b)); nzNetz($(".nz-netz", ziel), $(".nz-legende", ziel), S); nzMarkieren(ziel); });
  $(".nz-neu", ziel).onclick = () => nzEditor({ art: "empfehlung" });
  $(".nz-kontakt", ziel).onclick = () => nzEditor({ art: "bekannt" });
  ziel.querySelectorAll("[data-zoom]").forEach(b => b.onclick = () => { nzZoom = Math.max(-3, Math.min(4, nzZoom + Number(b.dataset.zoom))); nzNetz($(".nz-netz", ziel), $(".nz-legende", ziel), S); nzMarkieren(ziel); });
  ziel.querySelectorAll("[data-zurueck]").forEach(b => b.onclick = () => bdOp("netz_zurueckholen", { nid: b.dataset.zurueck }));
}
function nzMarkieren(ziel) {   // Suche hebt auch im Netzwerk hervor
  ziel.querySelectorAll(".nz-netz .kn[data-p]").forEach(g => g.classList.toggle("matt", !!nzSuche.trim() && !nzPasst(nzSuche, g.dataset.p)));
}

// ------------------------------------------------------------------ Netzwerk: Mitte → Gruppen → Personen → von ihnen Empfohlene
function nzBaum(S) {
  const P = new Map(), hol = name => { const k = bdNorm(name); if (!k) return null; if (!P.has(k)) P.set(k, { k, name: name.trim(), kinder: [], eltern: null, gruppe: "" }); return P.get(k); };
  const quer = [];
  for (const x of S.netz.filter(x => !x.archiviert).sort((a, b) => (a.art === "bekannt") - (b.art === "bekannt") || (a.erstellt || "").localeCompare(b.erstellt || ""))) {
    const kind = hol(x.name), von = x.von && bdNorm(x.von) !== bdNorm(NZ_ICH) ? hol(x.von) : null;
    if (!kind || !von || kind === von) continue;
    let ring = false; for (let p = von; p; p = p.eltern) if (p === kind) ring = true;
    if (kind.eltern || ring) { if (kind.eltern !== von) quer.push([von, kind]); continue; }
    kind.eltern = von; kind.art = x.art; von.kinder.push(kind);
  }
  for (const [n, g] of Object.entries(S.gruppen)) { const p = P.get(bdNorm(n)); if (p) p.gruppe = g; }
  const K = nzKunden(S); for (const p of P.values()) p.kunde = K.has(p.k);
  if (nzNur === "kunden") {   // nur Kunden – wer kein Kunde ist, bleibt nur als Verbindung zu einem Kunden stehen
    const bleibt = p => { p.kinder = p.kinder.filter(bleibt); return p.kunde || p.kinder.length > 0; };
    const weg = new Set([...P.values()].filter(p => !p.eltern && !bleibt(p))), da = new Set(), sammle = p => { da.add(p); p.kinder.forEach(sammle); };
    [...P.values()].filter(p => !p.eltern && !weg.has(p)).forEach(sammle);
    for (const [k, p] of [...P]) if (!da.has(p)) P.delete(k);
  }
  return { P, quer: quer.filter(([a, b]) => P.has(a.k) && P.has(b.k)), wurzeln: [...P.values()].filter(p => !p.eltern) };
}
function nzNetz(box, legende, S) {
  const { P, quer, wurzeln } = nzBaum(S);
  if (!P.size) { box.innerHTML = `<div class="nz-leer">Sobald Empfehlungen oder Kontakte eingetragen sind, entsteht hier dein Netzwerk.</div>`; legende.innerHTML = ""; return; }
  const gruppen = [...new Set(wurzeln.map(p => p.gruppe).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de"));
  const alle = [...new Set([...P.values()].map(p => p.gruppe).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de")), farbe = g => g ? NZ_FARBEN[alle.indexOf(g) % NZ_FARBEN.length] : "#5f83b0";
  const sterne = S.bew.filter(b => !b.archiviert).map(b => bdNorm(b.name).split(" ")).filter(w => w.length > 1 && w.every(x => x.length > 2));   // nur volle Namen, auch bei Paaren („Nine und Jens …“)
  const bewertet = k => { const w = k.split(" "); return sterne.some(b => b.every(x => w.includes(x))); };
  const summe = n => n.kinder.reduce((s, k) => s + bl(k), 0), bl = n => n.kinder.length ? Math.max(n.gruppenname ? 3 : 1, summe(n)) : 1, tief = n => 1 + Math.max(0, ...n.kinder.map(tief));
  const sortiert = L => L.slice().sort((a, b) => bl(b) - bl(a) || a.name.localeCompare(b.name, "de"));
  const mitte = { kinder: [...gruppen.map(g => ({ gruppenname: g, gruppe: g, kinder: sortiert(wurzeln.filter(p => p.gruppe === g)) })), ...sortiert(wurzeln.filter(p => !p.gruppe))] };
  const blaetter = summe(mitte), tiefe = tief(mitte) - 1, schritt = Math.max(190, (blaetter * 21) / (2 * Math.PI) / Math.max(1, tiefe - .4));
  const rand = [-60, -60, 60, 60];   // links, oben, rechts, unten
  const pos = (w, r) => [Math.cos(w) * r, Math.sin(w) * r], kanten = [], knoten = [];
  const lege = (n, von, bis, ebene, g) => {
    n.w = (von + bis) / 2; n.r = ebene * schritt; n.f = farbe(g);
    let a = von; const ges = summe(n);
    const start = n.gruppenname ? Math.max(n.r, 62 + Math.min(36, n.gruppenname.length) * 6.9 + 22) : n.r;
    for (const k of n.kinder) {
      const b = a + (bis - von) * bl(k) / ges; lege(k, a, b, ebene + 1, k.gruppe || g); a = b;
      const [x1, y1] = pos(n.w, start), [x2, y2] = pos(k.w, k.r), m = (start + k.r) / 2, [c1, d1] = pos(n.w, n.r ? m : 0), [c2, d2] = pos(k.w, m);
      kanten.push(`<path class="kante ${k.art === "bekannt" ? "bek" : ""}" d="M${x1.toFixed(1)} ${y1.toFixed(1)}C${c1.toFixed(1)} ${d1.toFixed(1)} ${c2.toFixed(1)} ${d2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}"/>`);
    }
    if (!ebene) return;
    const [x, y] = pos(n.w, n.r), grad = n.w * 180 / Math.PI, links = Math.cos(n.w) < 0, stern = n.k && bewertet(n.k), innen = n.kinder.length > 0;
    const t = (n.gruppenname || n.name) + (stern ? " ★" : ""), max = n.gruppenname ? 36 : innen ? 24 : 30, kurz = t.length > max ? t.slice(0, max - 1) + "…" : t;
    const [ex, ey] = pos(n.w, n.r + 24 + kurz.length * 7.2); rand[0] = Math.min(rand[0], ex - 16); rand[1] = Math.min(rand[1], ey - 16); rand[2] = Math.max(rand[2], ex + 16); rand[3] = Math.max(rand[3], ey + 16);
    if (n.gruppenname) {   // Schild in Strahlrichtung, damit sich viele Gruppen nicht überdecken
      const b = kurz.length * 6.9 + 22, [gx, gy] = pos(n.w, 62 + b / 2);
      knoten.push(`<g transform="translate(${gx.toFixed(1)} ${gy.toFixed(1)}) rotate(${(links ? grad + 180 : grad).toFixed(1)})"><rect x="${-b / 2}" y="-12" width="${b}" height="24" rx="12" fill="${n.f}"/><text text-anchor="middle" y="4.5" fill="#fff" font-weight="650" font-size="12.5">${esc(kurz)}</text></g>`); return;
    }
    knoten.push(`<g class="kn ${innen ? "hat" : ""}" data-p="${esc(n.name)}" tabindex="0" role="button" aria-label="${esc(n.name)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(links ? grad + 180 : grad).toFixed(1)})">
      <circle r="14" fill="transparent"/><circle r="${innen ? 7 + Math.min(5, n.kinder.length) : 5}" fill="${n.kunde ? n.f : "#fff"}" ${stern ? `stroke="#e0a92e" stroke-width="3"` : n.kunde ? "" : `stroke="${n.f}" stroke-width="2"`}/>
      <text x="${(links ? -1 : 1) * (innen ? 17 : 11)}" y="4.5" text-anchor="${links ? "end" : "start"}" paint-order="stroke" stroke="#fff" stroke-width="4">${esc(kurz)}</text></g>`);
  };
  lege(mitte, -Math.PI / 2, 1.5 * Math.PI, 0, "");
  const querstriche = quer.map(([a, b]) => { const [x1, y1] = pos(a.w, a.r), [x2, y2] = pos(b.w, b.r); return `<path class="kante bek" d="M${x1.toFixed(1)} ${y1.toFixed(1)}Q0 0 ${x2.toFixed(1)} ${y2.toFixed(1)}"/>`; });
  const bw = rand[2] - rand[0], bh = rand[3] - rand[1], mass = Math.max(.8, Math.min(1.1, ((box.clientWidth || 900) - 4) / bw)) * Math.pow(1.25, nzZoom), breite = Math.round(bw * mass), hoehe = Math.round(bh * mass);
  box.innerHTML = `<svg width="${breite}" height="${hoehe}" viewBox="${rand[0]} ${rand[1]} ${bw} ${bh}" role="group" aria-label="Netzwerk">${kanten.join("")}${querstriche.join("")}${knoten.join("")}
    <circle r="36" fill="#002551"/><text text-anchor="middle" y="5" fill="#fff" font-weight="650" font-size="15">${NZ_ICH}</text></svg>`;
  if (box.clientWidth) { box.dataset.mitte = "1"; box.scrollLeft = -rand[0] * mass - box.clientWidth / 2; box.scrollTop = -rand[1] * mass - box.clientHeight / 2; }   // „Fabian“ in die Mitte
  legende.innerHTML = `<span><i class="strich"></i>Empfehlung</span><span><i class="strich g"></i>kenne ich über</span><span><i style="border:3px solid #e0a92e;background:none"></i>hat eine Bewertung geschrieben</span><span><i style="border:2px solid #5f83b0;background:none"></i>kein Kunde</span>`
    + alle.map(g => `<span><i style="background:${farbe(g)}"></i>${esc(g)}</span>`).join("") + `<span>Person antippen für Details und Gruppe</span>`;
  box.querySelectorAll(".kn").forEach(g => { g.onclick = () => nzPerson(g.dataset.p); g.onkeydown = ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); nzPerson(g.dataset.p); } }; });
}

// ------------------------------------------------------------------ Fenster
const nzNamen = S => [...new Set(S.netz.filter(x => !x.archiviert).flatMap(x => [x.name, x.von]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de"));
function nzPerson(name) {
  const S = nzStand(), k = bdNorm(name), kd = nzKunden(S).get(k), da = S.netz.filter(x => !x.archiviert), her = da.filter(x => bdNorm(x.name) === k), hin = da.filter(x => bdNorm(x.von) === k), bew = S.bew.filter(b => !b.archiviert && bdNorm(b.name) === k);
  const schluessel = Object.keys(S.gruppen).find(n => bdNorm(n) === k), gruppe = schluessel ? S.gruppen[schluessel] : "", alle = [...new Set([...NZ_GRUPPEN, ...Object.values(S.gruppen)])];
  const m = modal(`<div class="crm-dkopf"><h2>${esc(name)}</h2><button class="link bd-zu">Schließen</button></div>
    <p class="kl">${!kd ? "Nicht im Kundenbestand gefunden." : [kd.nr.length ? "Kunde " + kd.nr.map(esc).join(", ") : "", kd.ohne ? "Kunde, noch ohne Kundennummer" : "", kd.offen.length ? "Kunde, aber mehrere mit diesem Namen: bitte beim Eintrag die Kundennummer wählen" : ""].filter(Boolean).join(" · ")}</p>
    ${her.length ? `<p>${her.map(x => `${x.art === "bekannt" ? "Kenne ich über" : "Empfohlen von"} <b>${esc(x.von || "–")}</b>${x.datum ? " am " + nzDatum(x) : ""} <button class="link" data-eintrag="${esc(x.id)}">Bearbeiten</button>`).join("<br>")}</p>` : ""}
    ${bew.length ? `<p>★ Bewertung: ${bew.map(b => esc((S.portale[b.portal] || {}).titel || b.portal) + ", " + nzDatum(b)).join("; ")}</p>` : ""}
    ${hin.length ? `<h3>Über ${esc(name)} kenne ich</h3><ul class="nz-personen">${hin.map(x => `<li><button class="link" data-eintrag="${esc(x.id)}">${esc(x.name)}</button>${x.art === "bekannt" ? "" : ` <span class="kl">${esc({ offen: "Belohnung offen", gesendet: "belohnt", keine: "keine Belohnung nötig" }[x.belohnung] || "Belohnung noch klären")}</span>`}</li>`).join("")}</ul>` : ""}
    <label class="crm-f"><span>Gruppe</span><input class="nz-gr" list="nz-gruppen" autocomplete="off" placeholder="z. B. Familie" value="${esc(gruppe)}"></label><datalist id="nz-gruppen">${alle.map(g => `<option value="${esc(g)}">`).join("")}</datalist>
    <div class="crm-zeile"><button class="crm-btn nz-ok">Gruppe speichern</button><button class="link nz-dazu">Empfehlung von ${esc(name)} eintragen</button></div>`);
  $(".bd-zu", m).onclick = modalZu;
  $(".nz-ok", m).onclick = () => { const g = $(".nz-gr", m).value.trim(); modalZu(); if (g !== gruppe) bdOp("netz_gruppe", { person: schluessel || name, gruppe: g }); };
  $(".nz-dazu", m).onclick = () => nzEditor({ art: "empfehlung", von: name });
  m.querySelectorAll("[data-eintrag]").forEach(b => b.onclick = () => nzEditor(da.find(x => x.id === b.dataset.eintrag)));
}
function nzBelohnung(x) {
  const m = modal(`<div class="crm-dkopf"><h2>Belohnung für ${esc(x.von || "die Empfehlung")}</h2><button class="link bd-zu">Schließen</button></div>
    <p>Hat ${esc(x.name)} empfohlen.</p><div class="crm-grid">${feld("belohnt_am", "Gesendet am", x.belohnt_am || bdHeute(), "date")}${feld("was", "Was (freiwillig)", x.was, "text", `placeholder="z. B. Gutschein" autocomplete="off"`)}</div>
    <div class="crm-zeile"><button class="crm-btn" data-b="gesendet">Gesendet, erledigt</button><button class="link" data-b="offen">Noch offen</button><button class="link" data-b="keine">Nicht nötig</button></div>`);
  $(".bd-zu", m).onclick = modalZu;
  m.querySelectorAll("[data-b]").forEach(b => b.onclick = () => {
    const ja = b.dataset.b === "gesendet", felder = { belohnung: b.dataset.b, belohnt_am: ja ? $('[data-f="belohnt_am"]', m).value || bdHeute() : null, was: $('[data-f="was"]', m).value.trim() || null };
    modalZu(); bdOp("netz_aendern", { nid: x.id, felder });
  });
}
function nzEditor(x) {
  const S = nzStand(), neu = !x.id, wahl = (n, l, o, v) => `<label class="crm-f"><span>${l}</span><select data-f="${n}">${o.map(([k, t]) => `<option value="${k}" ${k === (v || "") ? "selected" : ""}>${t}</option>`).join("")}</select></label>`;
  const m = modal(`<div class="crm-dkopf"><input class="crm-dname" data-f="name" aria-label="Neuer Kontakt" placeholder="Name des neuen Kontakts" autocomplete="off" value="${esc(x.name || "")}"><button class="link bd-zu">Schließen</button></div>
    <div class="bd-vor" hidden></div>
    <div class="crm-grid">${feld("von", "Empfohlen von / kenne ich über", x.von, "text", `list="nz-namen" autocomplete="off"`)}<datalist id="nz-namen">${nzNamen(S).map(n => `<option value="${esc(n)}">`).join("")}</datalist>
      ${wahl("art", "Art", [["empfehlung", "Empfehlung"], ["bekannt", "Kenne ich über"]], x.art || "empfehlung")}
      ${feld("datum", "Wann", neu && x.art === "empfehlung" ? bdHeute() : x.datum, "date")}
      <div>${feld("kundennr", "Kundennummer", x.kundennr, "text", `placeholder="kommt über den Namen" autocomplete="off"`)}<div class="bd-wer kl"></div></div>
      <div class="nz-bel" style="display:contents">${wahl("belohnung", "Belohnung", [["", "Noch klären"], ["offen", "Offen"], ["gesendet", "Gesendet"], ["keine", "Nicht nötig"]], neu ? "offen" : x.belohnung)}
      ${feld("belohnt_am", "Gesendet am", x.belohnt_am, "date")}${feld("was", "Was wurde gesendet", x.was, "text", `placeholder="z. B. Gutschein" autocomplete="off"`)}</div></div>
    <label class="crm-f"><span>Notiz</span><textarea data-f="notiz" rows="2">${esc(x.notiz || "")}</textarea></label>
    <div class="crm-zeile"><button class="crm-btn bd-ok">${neu ? "Eintragen" : "Speichern"}</button>${neu ? "" : `<button class="link bd-arch">Archivieren</button>`}<span class="rot bd-meld"></span></div>`);
  const art = $('[data-f="art"]', m), zeigen = () => $(".nz-bel", m).style.display = art.value === "empfehlung" ? "contents" : "none";
  art.onchange = zeigen; zeigen();
  $(".bd-zu", m).onclick = modalZu;
  bdVorschlaege(m);
  if (neu) $('[data-f="name"]', m).focus(); else $(".bd-arch", m).onclick = () => { modalZu(); bdOp("netz_archivieren", { nid: x.id }); };
  $(".bd-ok", m).onclick = () => {
    const f = {}; m.querySelectorAll("[data-f]").forEach(el => f[el.dataset.f] = el.value.trim());
    if (!f.name) return $(".bd-meld", m).textContent = "Bitte einen Namen eingeben.";
    if (f.art === "empfehlung" && !f.von) return $(".bd-meld", m).textContent = "Bitte eintragen, von wem die Empfehlung kam.";
    if (f.art === "bekannt") f.belohnung = f.belohnt_am = f.was = "";
    if (f.belohnung === "gesendet" && !f.belohnt_am) f.belohnt_am = bdHeute();
    if (f.belohnung !== "gesendet") f.belohnt_am = "";
    nzSpeichern("netz", x, f);
  };
}
function nzSpeichern(modul, x, f) {
  modalZu();
  if (!x.id) { for (const k of Object.keys(f)) if (f[k] === "") delete f[k]; return bdOp(modul + "_neu", { nid: nzNeueId(modul[0]), felder: f }); }
  const neu = {}; for (const [k, v] of Object.entries(f)) if ((x[k] ?? "") !== v) neu[k] = v === "" ? null : v;
  if (Object.keys(neu).length) bdOp(modul + "_aendern", { nid: x.id, felder: neu });
}

// ------------------------------------------------------------------ Bewertungen
function bwZeichnen(ziel, S) {
  const B = S.bew.filter(b => !b.archiviert).sort(nzNeueste), Pt = Object.entries(S.portale), gesamt = Pt.reduce((s, [, p]) => s + (p.gesamt || 0), 0), name = k => (S.portale[k] || {}).titel || k || "–";
  const schnitt = gesamt ? Pt.reduce((s, [, p]) => s + (p.gesamt || 0) * (p.schnitt || 0), 0) / gesamt : 0;
  if (bwPortal !== "alle" && !B.some(b => b.portal === bwPortal)) bwPortal = "alle";
  ziel.innerHTML = `<div class="nz"><div class="nz-kopf"><h2>Bewertungen erhalten</h2><span class="nz-zahl">${gesamt ? `${gesamt} auf allen Portalen · ${schnitt.toFixed(1).replace(".", ",")} Sterne · ` : ""}${B.length} mit Namen erfasst</span>
      <button class="bd-neu bw-neu">Neue Bewertung</button></div>
    <div class="nz-portale">${Pt.map(([k, p]) => `<a class="nz-portal" ${p.link ? `href="${esc(p.link)}" target="_blank" rel="noopener noreferrer"` : ""}><div>${esc(p.titel || k)}</div><b>${p.gesamt ?? "–"}</b> <span class="gold">★ ${String((p.schnitt || 0).toFixed(1)).replace(".", ",")}</span><div class="kl">${B.filter(b => b.portal === k).length} erfasst · Stand ${datumDe(p.stand)}</div></a>`).join("")}</div>
    <div class="nz-kopf"><input type="search" class="nz-such" placeholder="Name suchen" aria-label="Name suchen" value="${esc(bwSuche)}">
      <select class="crm-sel bw-portal" aria-label="Portal"><option value="alle">Alle Portale</option>${[...new Set(B.map(b => b.portal))].map(k => `<option value="${esc(k)}" ${k === bwPortal ? "selected" : ""}>${esc(name(k))}</option>`).join("")}</select></div>
    <div class="nz-liste" style="max-height:none"></div><div class="bd-status" role="status"></div></div>`;
  const liste = () => {
    const L = B.filter(b => (bwPortal === "alle" || b.portal === bwPortal) && nzPasst(bwSuche, b.name, b.notiz)), box = $(".nz-liste", ziel);
    box.innerHTML = L.length ? `<table><thead><tr><th>Von</th><th>Wann</th><th>Portal</th><th>Sterne</th></tr></thead><tbody>${L.map(b => `<tr data-nid="${esc(b.id)}"><td><b>${esc(b.name)}</b></td><td>${nzDatum(b)}</td><td>${esc(name(b.portal))}</td><td class="gold">${b.sterne ? "★ " + String(b.sterne).replace(".", ",") : "–"}</td></tr>`).join("")}</tbody></table>`
      : `<div class="nz-leer">${B.length ? "Kein Treffer." : "Noch keine Bewertungen erfasst."}</div>`;
    box.querySelectorAll("tr[data-nid]").forEach(tr => tr.onclick = () => bwEditor(B.find(b => b.id === tr.dataset.nid)));
  };
  liste();
  $(".nz-such", ziel).oninput = ev => { bwSuche = ev.target.value; liste(); };
  $(".bw-portal", ziel).onchange = ev => { bwPortal = ev.target.value; liste(); };
  $(".bw-neu", ziel).onclick = () => bwEditor({});
}
function bwEditor(x) {
  const S = nzStand(), neu = !x.id, P = Object.entries(S.portale).map(([k, p]) => [k, p.titel || k]);
  if (!P.some(([k]) => k === "sonstiges")) P.push(["sonstiges", "Sonstiges"]);
  const m = modal(`<div class="crm-dkopf"><input class="crm-dname" data-f="name" aria-label="Name" placeholder="Wer hat bewertet?" autocomplete="off" value="${esc(x.name || "")}"><button class="link bd-zu">Schließen</button></div><div class="bd-vor" hidden></div>
    <div class="crm-grid"><label class="crm-f"><span>Portal</span><select data-f="portal">${P.map(([k, t]) => `<option value="${esc(k)}" ${k === x.portal ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
      ${feld("datum", "Wann", neu ? bdHeute() : x.datum, "date")}${feld("sterne", "Sterne", x.sterne ?? 5, "number", `min="1" max="5" step="0.25"`)}
      <div>${feld("kundennr", "Kundennummer", x.kundennr, "text", `placeholder="kommt über den Namen" autocomplete="off"`)}<div class="bd-wer kl"></div></div></div>
    <label class="crm-f"><span>Notiz</span><textarea data-f="notiz" rows="2">${esc(x.notiz || "")}</textarea></label>
    <div class="crm-zeile"><button class="crm-btn bd-ok">${neu ? "Eintragen" : "Speichern"}</button>${neu ? "" : `<button class="link bd-arch">Archivieren</button>`}<span class="rot bd-meld"></span></div>`);
  $(".bd-zu", m).onclick = modalZu; bdVorschlaege(m);
  if (!neu) $(".bd-arch", m).onclick = () => { modalZu(); bdOp("bew_archivieren", { nid: x.id }); };
  $(".bd-ok", m).onclick = () => {
    const f = {}; m.querySelectorAll("[data-f]").forEach(el => f[el.dataset.f] = el.value.trim());
    f.sterne = f.sterne ? Number(f.sterne) : "";
    if (!f.name) return $(".bd-meld", m).textContent = "Bitte einen Namen eingeben.";
    if (f.sterne !== "" && !(f.sterne >= 1 && f.sterne <= 5)) return $(".bd-meld", m).textContent = "Bitte 1 bis 5 Sterne eintragen.";
    if (!neu && f.datum !== (x.datum || "")) f.genau = "tag";
    nzSpeichern("bew", x, f);
  };
}
