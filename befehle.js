/* MMM-Voice-Offline – Weckwort und Befehle in erkanntem Text finden.
 *
 * Spracherkennung ist nie perfekt ("Spiege", "Licht im Bart"). Darum wird unscharf verglichen:
 * Wörter gelten als gleich, wenn sie sich nur in wenigen Buchstaben unterscheiden.
 */

// Kleinbuchstaben, Satzzeichen weg, Leerzeichen vereinheitlichen
function normalisieren (text) {
  return String(text).toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function woerter (text) {
  const n = normalisieren(text);
  return n ? n.split(" ") : [];
}

// Levenshtein-Abstand: wie viele Buchstaben muss man ändern?
function abstand (a, b) {
  const zeile = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let links = i, diag = i - 1;
    for (let j = 1; j <= b.length; j++) {
      const oben = zeile[j];
      zeile[j] = Math.min(oben + 1, links + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = oben;
      links = zeile[j];
    }
  }
  return zeile[b.length];
}

// 1 = gleich, 0 = völlig verschieden
function aehnlichkeit (a, b) {
  if (!a.length && !b.length) return 1;
  return 1 - abstand(a, b) / Math.max(a.length, b.length);
}

/* Sucht eine Phrase (mehrere Wörter) im Text. Liefert { wert, start, ende } der besten Stelle.
 * Platzhalter wie {name} passen auf genau ein beliebiges Wort und werden in "werte" zurückgegeben.
 */
function phraseFinden (textWoerter, phrase) {
  // Platzhalter vor dem Normalisieren herauslösen ("{name}" → "§name")
  const pw = String(phrase).split(/\s+/).flatMap((t) => (/^\{\w+\}$/.test(t) ? [`§${t.slice(1, -1)}`] : woerter(t)));
  let best = { wert: 0, start: -1, ende: -1, werte: {} };
  for (let s = 0; s + pw.length <= textWoerter.length; s++) {
    let summe = 0;
    const werte = {};
    for (let i = 0; i < pw.length; i++) {
      if (pw[i].startsWith("§")) {
        werte[pw[i].slice(1)] = textWoerter[s + i];
        summe += 1;
      } else {
        summe += aehnlichkeit(pw[i], textWoerter[s + i]);
      }
    }
    const wert = summe / pw.length;
    if (wert > best.wert) best = { wert, start: s, ende: s + pw.length, werte };
  }
  return best;
}

/* Weckwort am Anfang? Liefert den Rest des Satzes (evtl. "") oder null.
 * Erlaubt bis zu zwei kurze Füllwörter davor ("ok", "hey", "al no …") und zusammengezogene
 * Wörter, wie Whisper sie manchmal schreibt: "Heißpiegel" (hey + Spiegel), "Spiegelhilfe".
 */
function weckwortPruefen (text, weckwoerter, schwelle = 0.7) {
  const tw = woerter(text);
  for (const w of weckwoerter) {
    const ww = woerter(w);
    for (let start = 0; start <= Math.min(2, tw.length - ww.length); start++) {
      const vorher = tw.slice(0, start);
      if (vorher.some((v) => v.length > 5)) break;         // vor dem Weckwort nur kurze Füllwörter
      const fenster = tw.slice(start, start + ww.length);
      const noetig = schwelle + 0.1 * start;                // je später, desto genauer
      // Befehl am Weckwort angehängt: "hallo spiegelhilfe" → Rest "hilfe"
      const letzt = ww[ww.length - 1];
      const angehaengt = fenster[fenster.length - 1] || "";
      if (angehaengt.length >= letzt.length + 3) {
        const kurz = [...fenster.slice(0, -1), angehaengt.slice(0, letzt.length)];
        if (phraseFinden(kurz, w).wert >= noetig + 0.1) {
          return [angehaengt.slice(letzt.length), ...tw.slice(start + ww.length)].join(" ");
        }
      }
      if (phraseFinden(fenster, w).wert >= noetig) return tw.slice(start + ww.length).join(" ");
    }
    // zusammengezogen: letztes Weckwort steckt am Anfang oder Ende des ersten Worts
    const letztes = ww[ww.length - 1];
    const erstes = tw[0] || "";
    if (ww.length === 1 && erstes.length > letztes.length + 2) {
      if (aehnlichkeit(erstes.slice(0, letztes.length), letztes) >= 0.85) {
        return [erstes.slice(letztes.length), ...tw.slice(1)].join(" ");
      }
      if (aehnlichkeit(erstes.slice(-letztes.length), letztes) >= 0.85 && erstes.length <= letztes.length + 5) {
        return tw.slice(1).join(" ");
      }
    }
  }
  return null;
}

/* Bester Befehl für einen Text.
 * befehle: [{ id, phrases: ["nächste seite", "hier ist {name}"], … }]
 * Liefert { befehl, wert, werte } oder null.
 */
function befehlFinden (text, befehle, schwelle = 0.75) {
  const tw = woerter(text);
  let best = null;
  for (const befehl of befehle) {
    for (const phrase of befehl.phrases || []) {
      const t = phraseFinden(tw, phrase);
      // Whisper trennt Wörter manchmal falsch ("fern sehr an" statt "fernseher an"):
      // bei Sätzen ohne Platzhalter auch ohne Leerzeichen vergleichen
      const pw = woerter(phrase);
      if (pw.length > 1 && !phrase.includes("{")) {
        const ganz = aehnlichkeit(tw.join(""), pw.join(""));
        if (ganz > t.wert) { t.wert = ganz; t.werte = {}; }
      }
      // Ein-Wort-Befehle ("weiter") müssen fast genau passen, sonst wird aus "wetter" ein Befehl
      const noetig = woerter(phrase).length === 1 ? Math.max(schwelle, 0.8) : schwelle;
      if (t.wert < noetig) continue;
      // ganze Sätze bevorzugen: überzählige Wörter kosten ein wenig
      const wert = t.wert - 0.02 * Math.max(0, tw.length - woerter(phrase).length);
      if (!best || wert > best.wert) best = { befehl, wert, werte: t.werte };
    }
  }
  return best;
}

/* Erkannten Namen auf den ähnlichsten bekannten Namen abbilden ("einer" → nichts, "anner" → "anna"). */
function namenZuordnen (name, bekannte, schwelle = 0.6) {
  if (!bekannte || bekannte.length === 0) return name;
  let best = null, wert = 0;
  for (const b of bekannte) {
    const w = aehnlichkeit(normalisieren(name), normalisieren(b));
    if (w > wert) { best = b; wert = w; }
  }
  return wert >= schwelle ? best : null;
}

const api = { normalisieren, woerter, abstand, aehnlichkeit, phraseFinden, weckwortPruefen, befehlFinden, namenZuordnen };
if (typeof module !== "undefined" && module.exports) module.exports = api;
