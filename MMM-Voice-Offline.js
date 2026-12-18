/* MagicMirror²
 * Module: MMM-Voice-Offline
 *
 * Offline-Sprachsteuerung mit Weckwort: Whisper und Silero-VAD über sherpa-onnx, ohne Cloud.
 * Moderner Fork von MMM-voice (fewieden) – das Protokoll für andere Module bleibt gleich
 * (REGISTER_VOICE_MODULE, VOICE_<MODE>, VOICE_MODE_CHANGED). MIT Licensed.
 */
/* global Module, Log, MM */

Module.register("MMM-Voice-Offline", {
  defaults: {
    wakeWords: ["Hallo Spiegel", "Spiegel", "Magic Mirror"],
    language: "de",              // Sprache für Whisper und die eingebauten Befehle (de, en)
    model: "base",               // tiny (schnell), base (empfohlen), small (genauer, langsamer)
    device: "default",           // ALSA-Gerät des Mikrofons, z. B. "plughw:1,0"
    recordCommand: null,         // eigener Aufnahmebefehl (rohe 16-Bit-Werte, 16 kHz, mono)
    threads: 2,
    vadThreshold: 0.5,
    silence: 0.5,                // Sekunden Stille beenden einen Satz
    preRoll: 0.5,
    timeout: 8,                  // Sekunden wach nach "Spiegel" ohne Befehl
    wakeThreshold: 0.7,
    commandThreshold: 0.75,
    profiles: [],                // bekannte Profilnamen für "Hier ist …", z. B. ["anna", "ben"]
    defaultProfile: "default",
    commands: [],                // eigene Befehle: { phrases: [...], notification, payload, answer }
    showText: true,              // erkannten Text anzeigen
    textDuration: 6000,
    debug: false
  },

  getStyles () {
    return ["font-awesome.css", "MMM-Voice-Offline.css"];
  },

  getTranslations () {
    return { de: "translations/de.json", en: "translations/en.json" };
  },

  start () {
    this.zustand = "INIT";
    this.modus = "VOICE";
    this.modi = [];
    this.gehoert = null;
    this.hilfe = false;
  },

  notificationReceived (notification, payload) {
    if (notification === "DOM_OBJECTS_CREATED") {
      this.sendSocketNotification("START", { config: this.config, modules: this.modi });
    } else if (notification === "REGISTER_VOICE_MODULE" && payload && payload.mode && payload.sentences) {
      if (!this.modi.some((m) => m.mode === payload.mode)) this.modi.push(payload);
      this.sendSocketNotification("REGISTER", payload);
    } else if (notification === "VOICE_INPUT_TEXT") {
      this.sendSocketNotification("TEXT", payload);   // Text statt Sprache (zum Testen)
    }
  },

  socketNotificationReceived (notification, payload) {
    if (notification === "STATUS") {
      this.zustand = payload.zustand;
      if (payload.text) Log.error(`${this.name}: ${payload.text}`);
    } else if (notification === "GEHOERT") {
      this.gehoert = payload;
      this.sendNotification("VOICE_TEXT", { text: payload.text, original: payload.original, command: payload.befehl });
      clearTimeout(this.textTimer);
      this.textTimer = setTimeout(() => { this.gehoert = null; this.updateDom(500); }, this.config.textDuration);
      if (this.zustand !== "FEHLER") this.zustand = "BEREIT";
    } else if (notification === "AKTION") {
      this.ausfuehren(payload);
    }
    this.updateDom(200);
  },

  ausfuehren (a) {
    if (a.art === "notification") {
      this.sendNotification(a.notification, a.payload);
      if (a.antwort) this.sendNotification("SHOW_ALERT", { type: "notification", title: "", message: a.antwort, timer: 3000 });
    } else if (a.art === "modus") {
      this.sendNotification("VOICE_MODE_CHANGED", { old: a.alt, new: a.neu });
      this.modus = a.neu;
    } else if (a.art === "modus_text") {
      this.sendNotification(`VOICE_${a.modus}`, a.text);
    } else if (a.art === "ausblenden") {
      MM.getModules().exceptModule(this).enumerate((m) => m.hide(1000, () => {}, { lockString: this.identifier }));
    } else if (a.art === "einblenden") {
      MM.getModules().exceptModule(this).enumerate((m) => m.show(1000, () => {}, { lockString: this.identifier }));
    } else if (a.art === "hilfe") {
      this.hilfe = a.offen;
    }
  },

  getDom () {
    const wrapper = document.createElement("div");
    wrapper.className = "voice-offline small";
    const zeile = document.createElement("div");
    const symbol = { INIT: "fa-microphone-slash", FEHLER: "fa-microphone-slash" }[this.zustand] || "fa-microphone";
    const aktiv = ["WACH", "SPRICHT"].includes(this.zustand);
    zeile.innerHTML = `<i class="fa ${symbol} icon ${aktiv ? "aktiv" : ""}"></i>` +
      `<span class="${aktiv ? "bright" : "dimmed"}">${this.translate(this.zustand)}</span>` +
      (this.modus !== "VOICE" ? ` <span class="xsmall dimmed">(${this.modus})</span>` : "");
    wrapper.appendChild(zeile);

    if (this.config.showText && this.gehoert) {
      const text = document.createElement("div");
      text.className = `gehoert ${this.gehoert.befehl ? "bright" : "dimmed"}`;
      text.innerHTML = `${this.gehoert.befehl ? "✓" : "?"} „${this.gehoert.original || this.gehoert.text}“`;
      wrapper.appendChild(text);
    }
    if (this.hilfe) wrapper.appendChild(this.hilfeDom());
    return wrapper;
  },

  hilfeDom () {
    const box = document.createElement("div");
    box.className = "hilfe";
    const w = this.config.wakeWords[0];
    const beispiele = this.translate("HELP_EXAMPLES").split("|");
    const eigene = (this.config.commands || []).map((c) => c.phrases[0]);
    const modi = this.modi.map((m) => m.mode.toLowerCase());
    box.innerHTML = `<div class="bright">${this.translate("HELP_TITLE").replace("%w", w)}</div><ul>` +
      [...beispiele, ...eigene, ...modi].map((s) => `<li>${w}, ${s}</li>`).join("") + "</ul>";
    return box;
  }
});
