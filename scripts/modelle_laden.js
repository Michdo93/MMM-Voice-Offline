/* Lädt Whisper (tiny | base | small) und Silero-VAD von den sherpa-onnx-Releases nach models/.
 * Aufruf im Modulordner: node scripts/modelle_laden.js [base]
 */
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");

const BASIS = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/";
const modell = process.argv[2] || "base";
if (!["tiny", "base", "small", "medium"].includes(modell)) {
  console.error("Modell muss tiny, base, small oder medium sein"); process.exit(1);
}
const ordner = path.join(__dirname, "..", "models");
fs.mkdirSync(ordner, { recursive: true });

async function laden (url) {
  const antwort = await fetch(url);
  if (!antwort.ok) throw new Error(`${url}: HTTP ${antwort.status}`);
  return antwort;
}

(async () => {
  const vad = path.join(ordner, "silero_vad.onnx");
  if (!fs.existsSync(vad)) {
    console.log("lade silero_vad.onnx …");
    fs.writeFileSync(vad, Buffer.from(await (await laden(BASIS + "silero_vad.onnx")).arrayBuffer()));
  }
  const ziel = path.join(ordner, `sherpa-onnx-whisper-${modell}`);
  if (fs.existsSync(path.join(ziel, `${modell}-tokens.txt`))) {
    console.log(`Whisper ${modell} ist schon vorhanden.`); return;
  }
  console.log(`lade Whisper ${modell} (tiny ≈ 110 MB, base ≈ 200 MB, small ≈ 610 MB) …`);
  const antwort = await laden(`${BASIS}sherpa-onnx-whisper-${modell}.tar.bz2`);
  const tar = spawn("tar", ["-xjf", "-", "-C", ordner], { stdio: ["pipe", "inherit", "inherit"] });
  Readable.fromWeb(antwort.body).pipe(tar.stdin);
  await new Promise((ok, fehler) => tar.on("exit", (c) => (c === 0 ? ok() : fehler(new Error(`tar: ${c}`)))));
  // Nur die int8-Dateien werden gebraucht – das spart Platz auf der SD-Karte
  for (const f of fs.readdirSync(ziel)) {
    if (f.endsWith(".onnx") && !f.includes(".int8.")) fs.rmSync(path.join(ziel, f));
  }
  fs.rmSync(path.join(ziel, "test_wavs"), { recursive: true, force: true });
  console.log(`Fertig: ${ziel}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
