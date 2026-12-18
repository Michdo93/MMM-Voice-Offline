/* MagicMirror²
 * Module: MMM-Voice-Offline
 *
 * Startet die Spracherkennung (erkenner.js) als eigenen Prozess, prüft Weckwort und Befehle
 * und schickt dem Modul, was zu tun ist. Fork von MMM-voice (fewieden). MIT Licensed.
 */
const NodeHelper = require("node_helper");
const Log = require("logger");
const { fork } = require("node:child_process");
const path = require("node:path");
const B = require("./befehle.js");
const STANDARD = require("./standardbefehle.js");

module.exports = NodeHelper.create({
  start () {
    this.prozess = null;
    this.beendet = false;
    this.wach = false;
    this.modus = "VOICE";
    this.modi = [];
  },

  socketNotificationReceived (notification, payload) {
    if (notification === "START" && !this.prozess) {
      this.config = payload.config;
      this.modi = payload.modules || [];
      this.starten();
    } else if (notification === "REGISTER") {
      if (!this.modi.some((m) => m.mode === payload.mode)) this.modi.push(payload);
    } else if (notification === "TEXT") {
      this.verarbeiten(payload);                      // Text von außen, z. B. Tastatur/Tests
    }
  },

  starten () {
    const k = this.config;
    const einstellungen = { model: k.model, language: k.language, device: k.device,
      recordCommand: k.recordCommand, threads: k.threads, vadThreshold: k.vadThreshold,
      silence: k.silence, preRoll: k.preRoll, modelDir: k.modelDir };
    this.prozess = fork(path.join(__dirname, "erkenner.js"), [JSON.stringify(einstellungen)],
      { silent: true });
    this.prozess.stderr.on("data", (d) => {
      const s = String(d).trim();
      if (s && !s.includes("Warning")) Log.warn(`${s}`);
    });
    this.prozess.on("message", (m) => this.nachricht(m));
    this.prozess.on("exit", (code) => {
      this.prozess = null;
      if (this.beendet) return;
      Log.warn(`Spracherkennung beendet (Code ${code}) – Neustart in 10 s`);
      this.sendSocketNotification("STATUS", { zustand: "FEHLER", text: `Code ${code}` });
      setTimeout(() => { if (!this.beendet && !this.prozess) this.starten(); }, 10000);
    });
  },

  nachricht (m) {
    if (m.typ === "bereit") {
      Log.info(`Spracherkennung bereit (Whisper ${m.modell})`);
      this.sendSocketNotification("STATUS", { zustand: "BEREIT" });
    } else if (m.typ === "spricht") {
      this.sendSocketNotification("STATUS", { zustand: "SPRICHT" });
    } else if (m.typ === "verarbeitet") {
      this.sendSocketNotification("STATUS", { zustand: "VERSTEHE", wach: !!this.wach });
    } else if (m.typ === "leer") {
      this.sendSocketNotification("STATUS", { zustand: this.wach ? "WACH" : "BEREIT" });
    } else if (m.typ === "text") {
      Log.info(`erkannt (${m.ms} ms): ${m.text}`);
      this.verarbeiten(m.text);
    } else if (m.typ === "fehler") {
      Log.error(m.text);
      this.sendSocketNotification("STATUS", { zustand: "FEHLER", text: m.text });
    }
  },

  // ---- Weckwort, Befehle, Modi ----------------------------------------------
  verarbeiten (text) {
    const k = this.config;
    let rest = text;
    if (!this.wach) {
      rest = B.weckwortPruefen(text, k.wakeWords, k.wakeThreshold);
      if (rest === null) {
        this.sendSocketNotification("STATUS", { zustand: "SCHLAEFT" });
        if (k.debug) this.sendSocketNotification("GEHOERT", { text, befehl: null, ignoriert: true });
        return;                                       // kein Weckwort: nichts tun
      }
      if (rest === "") {                               // nur "Spiegel" → auf den Befehl warten
        this.aufwecken();
        return;
      }
    }
    this.schlafen();
    this.befehl(rest, text);
  },

  aufwecken () {
    this.wach = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.schlafen(true), this.config.timeout * 1000);
    this.sendSocketNotification("STATUS", { zustand: "WACH" });
  },

  schlafen (meldung = false) {
    this.wach = false;
    clearTimeout(this.timer);
    if (meldung) this.sendSocketNotification("STATUS", { zustand: "SCHLAEFT" });
  },

  befehl (text, original) {
    const k = this.config;
    const sprache = STANDARD[k.language] ? k.language : "en";
    const eigene = (k.commands || []).map((c, i) => ({ ...c, id: c.id || `COMMAND_${i}`, eigen: true }));
    const modi = this.modi.map((m) => ({ id: `MODE:${m.mode}`, phrases: [m.mode.toLowerCase(), `modus ${m.mode.toLowerCase()}`] }));
    // Im Modus eines anderen Moduls geht jeder Satz an dieses Modul (wie bei MMM-voice) –
    // außer es wird ein anderer Modus oder ein eingebauter Befehl genannt.
    const treffer = B.befehlFinden(text, [...eigene, ...STANDARD[sprache], ...modi], k.commandThreshold);
    const ergebnis = { text, original, befehl: treffer ? treffer.befehl.id : null };

    if (treffer && treffer.befehl.id.startsWith("MODE:")) {
      const neu = treffer.befehl.id.slice(5);
      this.sendSocketNotification("AKTION", { art: "modus", alt: this.modus, neu });
      this.modus = neu;
    } else if (treffer && treffer.befehl.eigen) {
      const c = treffer.befehl;
      this.sendSocketNotification("AKTION", { art: "notification", notification: c.notification,
        payload: c.payload, antwort: c.answer });
    } else if (treffer) {
      this.eingebaut(treffer, ergebnis);
    } else if (this.modus !== "VOICE") {
      this.sendSocketNotification("AKTION", { art: "modus_text", modus: this.modus, text: text.toUpperCase() });
      ergebnis.befehl = `VOICE_${this.modus}`;
    }
    this.sendSocketNotification("GEHOERT", ergebnis);
  },

  eingebaut (treffer, ergebnis) {
    const k = this.config;
    const senden = (notification, payload) =>
      this.sendSocketNotification("AKTION", { art: "notification", notification, payload });
    switch (treffer.befehl.id) {
      case "PROFILE": {
        const name = B.namenZuordnen(treffer.werte.name || "", k.profiles);
        if (name) senden("CURRENT_PROFILE", name);
        else ergebnis.befehl = null;                 // Name unbekannt
        ergebnis.profil = name;
        break;
      }
      case "PROFILE_END": senden("CURRENT_PROFILE", k.defaultProfile); break;
      case "PAGE_NEXT": senden("PAGE_INCREMENT"); break;
      case "PAGE_PREVIOUS": senden("PAGE_DECREMENT"); break;
      case "HIDE": this.sendSocketNotification("AKTION", { art: "ausblenden" }); break;
      case "SHOW": this.sendSocketNotification("AKTION", { art: "einblenden" }); break;
      case "HELP_OPEN": this.sendSocketNotification("AKTION", { art: "hilfe", offen: true }); break;
      case "HELP_CLOSE": this.sendSocketNotification("AKTION", { art: "hilfe", offen: false }); break;
    }
  },

  stop () {
    this.beendet = true;
    if (this.prozess) this.prozess.kill();
  }
});
