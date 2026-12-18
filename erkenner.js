/* MMM-Voice-Offline – Spracherkennung im eigenen Prozess (vom node_helper per fork gestartet).
 *
 * Mikrofon (arecord) → Silero-VAD schneidet Sprachabschnitte aus → Whisper (sherpa-onnx) macht Text.
 * Alles offline. Nachrichten an den node_helper:
 *   { typ: "bereit", modell }  { typ: "spricht" }  { typ: "text", text, ms, sekunden }  { typ: "fehler", text }
 */
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const sherpa = require("sherpa-onnx-node");

const k = JSON.parse(process.argv[2] || "{}");
const RATE = 16000;
const FENSTER = 512;                         // Silero-VAD arbeitet in Blöcken zu 512 Werten
const VORLAUF = Math.round((k.preRoll ?? 0.5) * RATE);
const NACHLAUF = Math.round(0.2 * RATE);

function melden (nachricht) { if (process.send) process.send(nachricht); }

function modellDateien () {
  const ordner = path.resolve(__dirname, k.modelDir || "models", `sherpa-onnx-whisper-${k.model || "base"}`);
  const name = k.model || "base";
  const datei = (teil) => {
    const int8 = path.join(ordner, `${name}-${teil}.int8.onnx`);
    return fs.existsSync(int8) ? int8 : path.join(ordner, `${name}-${teil}.onnx`);
  };
  const tokens = path.join(ordner, `${name}-tokens.txt`);
  if (!fs.existsSync(tokens)) throw new Error(`Modell fehlt: ${ordner} – erst "node scripts/modelle_laden.js ${name}" ausführen`);
  return { encoder: datei("encoder"), decoder: datei("decoder"), tokens };
}

const m = modellDateien();
const erkenner = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: RATE, featureDim: 80 },
  modelConfig: {
    whisper: { encoder: m.encoder, decoder: m.decoder, language: k.language || "de", task: "transcribe" },
    tokens: m.tokens, numThreads: k.threads || 2, provider: "cpu", debug: 0
  }
});
const vadDatei = path.resolve(__dirname, k.modelDir || "models", "silero_vad.onnx");
const vad = new sherpa.Vad({
  sileroVad: { model: vadDatei, threshold: k.vadThreshold ?? 0.5, minSpeechDuration: 0.25,
    minSilenceDuration: k.silence ?? 0.5, maxSpeechDuration: 15, windowSize: FENSTER },
  sampleRate: RATE, numThreads: 1
}, 60);

// Ringpuffer der letzten 30 s – für den Vorlauf vor jedem Sprachabschnitt
const PUFFER = 30 * RATE;
const puffer = new Float32Array(PUFFER);
let gesamt = 0;                              // Anzahl aller bisher gelesenen Werte
function ablegen (werte) {
  for (let i = 0; i < werte.length; i++) puffer[(gesamt + i) % PUFFER] = werte[i];
  gesamt += werte.length;
}
function ausschnitt (von, bis) {
  von = Math.max(von, gesamt - PUFFER + 1, 0);
  bis = Math.min(bis, gesamt);
  const out = new Float32Array(Math.max(0, bis - von));
  for (let i = 0; i < out.length; i++) out[i] = puffer[(von + i) % PUFFER];
  return out;
}

function erkennen (segment) {
  const start = segment.start;
  const samples = ausschnitt(start - VORLAUF, start + segment.samples.length + NACHLAUF);
  const t0 = Date.now();
  melden({ typ: "verarbeitet" });                    // Satz zu Ende, Whisper rechnet
  const stream = erkenner.createStream();
  stream.acceptWaveform({ samples, sampleRate: RATE });
  erkenner.decode(stream);
  const text = erkenner.getResult(stream).text.trim();
  if (text) melden({ typ: "text", text, ms: Date.now() - t0, sekunden: +(samples.length / RATE).toFixed(2) });
  else melden({ typ: "leer" });
}

// Aufnahme: rohe 16-Bit-Werte, 16 kHz, mono
const befehl = k.recordCommand ||
  `arecord -q -D ${k.device || "default"} -f S16_LE -r ${RATE} -c 1 -t raw`;
const aufnahme = spawn("sh", ["-c", befehl], { stdio: ["ignore", "pipe", "pipe"] });
aufnahme.stderr.on("data", (d) => melden({ typ: "fehler", text: String(d).trim() }));
aufnahme.on("exit", (code) => {
  melden({ typ: "ende", code });
  process.exit(code === 0 ? 0 : 3);
});

let rest = Buffer.alloc(0);
let block = new Float32Array(0);
let sprach = false;
aufnahme.stdout.on("data", (daten) => {
  const roh = Buffer.concat([rest, daten]);
  const anzahl = Math.floor(roh.length / 2);
  rest = roh.subarray(anzahl * 2);
  const werte = new Float32Array(anzahl);
  for (let i = 0; i < anzahl; i++) werte[i] = roh.readInt16LE(i * 2) / 32768;
  ablegen(werte);
  // in VAD-Blöcke zerlegen
  const alle = new Float32Array(block.length + werte.length);
  alle.set(block); alle.set(werte, block.length);
  let i = 0;
  for (; i + FENSTER <= alle.length; i += FENSTER) {
    vad.acceptWaveform(alle.subarray(i, i + FENSTER));
    const jetzt = vad.isDetected();
    if (jetzt && !sprach) melden({ typ: "spricht" });
    sprach = jetzt;
    while (!vad.isEmpty()) {
      const segment = vad.front();
      vad.pop();
      erkennen(segment);
    }
  }
  block = alle.slice(i);
});

process.on("SIGTERM", () => { aufnahme.kill(); process.exit(0); });
process.on("disconnect", () => { aufnahme.kill(); process.exit(0); });
melden({ typ: "bereit", modell: k.model || "base" });
