const { test } = require("node:test");
const assert = require("node:assert");
const B = require("../befehle.js");
const STANDARD = require("../standardbefehle.js");

const W = ["Spiegel", "Magic Mirror"];

test("Normalisieren: Satzzeichen, Großbuchstaben, ß", () => {
  assert.strictEqual(B.normalisieren("Spiegel, schließe die Hilfe!"), "spiegel schliesse die hilfe");
});

test("Weckwort auch bei Erkennungsfehlern", () => {
  assert.strictEqual(B.weckwortPruefen("Spiegel, zeige die nächste Seite.", W), "zeige die nächste seite");
  assert.strictEqual(B.weckwortPruefen("Spiege hier ist Anna.", W), "hier ist anna");
  assert.strictEqual(B.weckwortPruefen("Spiegi, hier ist Anna.", W), "hier ist anna");
  assert.strictEqual(B.weckwortPruefen("Magic Mirror, next page", W), "next page");
  assert.strictEqual(B.weckwortPruefen("Hey Spiegel, Hilfe", W), "hilfe");
  assert.strictEqual(B.weckwortPruefen("Spiegel.", W), "");
});

test("Befehl am Weckwort angehängt", () => {
  assert.strictEqual(B.weckwortPruefen("Hallo, Spiegelhilfe.", ["Hallo Spiegel"]), "hilfe");
  assert.strictEqual(B.weckwortPruefen("Spiegelhilfe", ["Spiegel"]), "hilfe");
});

test("Ohne Weckwort: null", () => {
  assert.strictEqual(B.weckwortPruefen("Wie wird das Wetter morgen?", W), null);
  assert.strictEqual(B.weckwortPruefen("Piggy, hier ist Anna.", W), null);
  assert.strictEqual(B.weckwortPruefen("Ich gehe zum Spiegel", W), null);
});

test("Eingebaute Befehle", () => {
  const f = (t) => (B.befehlFinden(t, STANDARD.de) || { befehl: { id: null } }).befehl.id;
  assert.strictEqual(f("zeige die nächste seite"), "PAGE_NEXT");
  assert.strictEqual(f("vorherige Seite"), "PAGE_PREVIOUS");
  assert.strictEqual(f("Module ausblenden"), "HIDE");
  assert.strictEqual(f("Hilfe schließen"), "HELP_CLOSE");
  assert.strictEqual(f("Hilfe"), "HELP_OPEN");
  assert.strictEqual(f("tschüss"), "PROFILE_END");
  assert.strictEqual(f("wie wird das wetter"), null);
});

test("Profil mit Platzhalter und Namenszuordnung", () => {
  const t = B.befehlFinden("hier ist Anner", STANDARD.de);
  assert.strictEqual(t.befehl.id, "PROFILE");
  assert.strictEqual(t.werte.name, "anner");
  assert.strictEqual(B.namenZuordnen("anner", ["anna", "ben"]), "anna");
  assert.strictEqual(B.namenZuordnen("einer", ["anna", "ben"]), null);
  assert.strictEqual(B.namenZuordnen("lisa", []), "lisa");
});

test("Eigene Befehle mit Erkennungsfehlern", () => {
  const eigene = [{ id: "BAD", phrases: ["licht im bad an", "schalte das licht im bad ein"] },
    { id: "MUSIK", phrases: ["musik an", "spiele musik"] }];
  assert.strictEqual(B.befehlFinden("schaltet das Licht im Wart ein", eigene).befehl.id, "BAD");
  assert.strictEqual(B.befehlFinden("spiele Musik", eigene).befehl.id, "MUSIK");
  assert.strictEqual(B.befehlFinden("wie spät ist es", eigene), null);
});

test("falsch getrennte Wörter (Whisper: \"fern sehr an\")", () => {
  const befehle = [{ id: "AN", phrases: ["fernseher an"] }, { id: "AUS", phrases: ["fernseher aus"] }];
  assert.equal(B.befehlFinden("fern sehr an", befehle).befehl.id, "AN");
  assert.equal(B.befehlFinden("fern sie aus", befehle).befehl.id, "AUS");
});
