# MMM-Voice-Offline

A [MagicMirror²](https://magicmirror.builders) module for **offline voice control** with a wake word. Say *"Hallo Spiegel, nächste Seite"* or *"Magic Mirror, this is Anna"* – the mirror changes the page, switches the profile, hides modules or sends any notification you configure.

Modern fork of [fewieden/MMM-voice](https://github.com/fewieden/MMM-voice). Speech recognition runs **on the device**: [Whisper](https://github.com/openai/whisper) and [Silero VAD](https://github.com/snakers4/silero-vad) through [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) – no cloud, no API key, no Python, German and English (and every other Whisper language for your own commands).

| | MMM-voice 1.0 | MMM-Voice-Offline 1.0 |
|---|---|---|
| Recognition | PocketSphinx (`pocketsphinx_continuous`, removed in current distributions) | Whisper via sherpa-onnx (Node.js addon, prebuilt for Raspberry Pi) |
| Language model | CMU lmtool (online service, gone) | none needed |
| Languages | English | German, English, … |
| Wake word | `MAGIC MIRROR` | configurable, tolerant to recognition errors |
| Protocol for other modules | `REGISTER_VOICE_MODULE`, `VOICE_<MODE>` | **unchanged**, plus `VOICE_TEXT` |

![Help view on the mirror](img/screenshot.png)

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-☕-yellow)](https://buymeacoffee.com/Michdo93)

## Installation

```bash
cd ~/MagicMirror/modules
git clone https://github.com/Michdo93/MMM-Voice-Offline.git
cd MMM-Voice-Offline
npm install
node scripts/modelle_laden.js base     # Whisper base (~160 MB on disk) + Silero VAD
```

A USB microphone (or a USB speakerphone) is enough. Check it with `arecord -l` and a test recording:

```bash
arecord -d 3 -f S16_LE -r 16000 -c 1 test.wav && aplay test.wav
```

If the microphone is not the default device, set `device` (e.g. `"plughw:1,0"`).

## Configuration

```js
{
  module: "MMM-Voice-Offline",
  position: "bottom_left",
  config: {
    language: "de",
    wakeWords: ["Hallo Spiegel", "Spiegel", "Magic Mirror"],
    profiles: ["anna", "ben"],            // for "Hallo Spiegel, hier ist Anna"
    commands: [
      { phrases: ["licht im bad an", "schalte das licht im bad ein"],
        notification: "BATHROOM_LIGHT", payload: "ON", answer: "Licht im Bad an" },
      { phrases: ["spiele musik", "musik an"], notification: "MUSIC_PLAY" }
    ]
  }
}
```

You can say the command in one go (*"Hallo Spiegel, nächste Seite"*) or wake the mirror first (*"Hallo Spiegel"* … *"nächste Seite"*). Sentences without the wake word are ignored.

### Built-in commands

| German | English | Action |
|---|---|---|
| hier ist {name} / ich bin {name} | this is {name} / i am {name} | `CURRENT_PROFILE` name (for MMM-ProfileSwitcher) |
| tschüss / abmelden | goodbye / log out | `CURRENT_PROFILE` `defaultProfile` |
| nächste Seite / vorherige Seite | next page / previous page | `PAGE_INCREMENT` / `PAGE_DECREMENT` (MMM-pages) |
| Module ausblenden / einblenden | hide / show modules | hide / show all modules |
| Hilfe / Hilfe schließen | help / close help | show / hide the list of commands |

### Options

| Option | Default | Description |
|---|---|---|
| `wakeWords` | `["Hallo Spiegel", "Spiegel", "Magic Mirror"]` | phrases that wake the mirror |
| `language` | `"de"` | Whisper language and built-in commands (`de`, `en`) |
| `model` | `"base"` | `tiny`, `base` (recommended), `small` |
| `device` | `"default"` | ALSA capture device |
| `recordCommand` | `null` | own capture command producing raw 16-bit, 16 kHz, mono on stdout |
| `threads` | `2` | CPU threads for Whisper |
| `silence` | `0.5` | seconds of silence that end a sentence |
| `timeout` | `8` | seconds to wait for a command after the wake word alone |
| `wakeThreshold` / `commandThreshold` | `0.7` / `0.75` | how tolerant the matching is (0…1) |
| `profiles` | `[]` | known profile names; a misheard name is mapped to the closest one |
| `defaultProfile` | `"default"` | profile for "tschüss" |
| `commands` | `[]` | own commands: `phrases`, `notification`, `payload`, `answer` |
| `feedback` | `"overlay"` | `"overlay"`: big feedback in the middle of the mirror (microphone while listening, spinner while thinking, ✓ or ? with the sentence); `"line"`: status line only |
| `overlayDuration` | `2500` | how long the result stays in the middle (ms) |
| `answerTimeout` | `4000` | free text (no built-in command): wait this long for `VOICE_ANSWER` from another module, e.g. openHAB's interpreter via MMM-openHAB-Remote |
| `showText` | `true` | show what was understood |

### What you see

1. Idle: a small line *Say “Hallo Spiegel” …*.
2. Someone speaks: the microphone in the line pulses (*Listening …*).
3. The sentence is over: a spinner (*Thinking …*) while Whisper transcribes.
4. Wake word only (“Hallo Spiegel” – pause): a big pulsing microphone appears in the middle, *I'm listening – speak now*.
5. Result: a big ✓ with the sentence, or ? *Not understood* – then the mirror goes back to idle.

### Notifications

| Sent | Payload |
|---|---|
| `VOICE_TEXT` | `{ text, original, command }` – every sentence after the wake word; `command` is `null` if nothing matched, so other modules can handle free text |
| `CURRENT_PROFILE`, `PAGE_INCREMENT`, `PAGE_DECREMENT`, your notifications | see above |
| `VOICE_MODE_CHANGED`, `VOICE_<MODE>` | as in MMM-voice |
| `VOICE_STATE` | `{ state }` – `BEREIT`, `SPRICHT` (someone speaks), `VERSTEHE` (Whisper is working), `WACH` (wake word heard, waiting for the command), `SCHLAEFT`, `FEHLER` |

| Received | |
|---|---|
| `VOICE_ANSWER` | `{ ok, text }` – answer to free text, shown in the overlay (sent by MMM-openHAB-Remote 1.2.0) |
| `REGISTER_VOICE_MODULE` | `{ mode, sentences }` – as in MMM-voice; say the mode name to enter it |
| `VOICE_INPUT_TEXT` | text instead of speech (for tests or a keyboard) |

## How well does it work?

Measured with 40 sentences from five synthetic German voices (Piper) on two CPU cores: Whisper *base* recognized wake word and command correctly in 35 of 40 cases in about 0.35 s per sentence (*small*: 33/40, 1.1 s; *tiny*: 24/40, 0.26 s). Two-word wake words such as *"Hallo Spiegel"* work better than a single *"Spiegel"*, because Whisper often garbles the very first word. A Raspberry Pi is noticeably slower – start with *tiny* or *base* there.

## Tests

```bash
npm test
```

## Deutsch

Offline-Sprachsteuerung für MagicMirror² mit Weckwort („Hallo Spiegel, nächste Seite“, „Hallo Spiegel, hier ist Anna“). Spracherkennung mit Whisper und Silero-VAD über sherpa-onnx direkt auf dem Gerät – ohne Cloud, ohne Python. Moderner Fork von MMM-voice; andere Module können sich wie bisher mit `REGISTER_VOICE_MODULE` anmelden. Installation: Modul klonen, `npm install`, `node scripts/modelle_laden.js base`.

## Changelog

- **1.1.0** – visual feedback: state *thinking* and a big overlay for listening and results (`feedback`, `overlayDuration`); notification `VOICE_STATE`.
- **1.0.1** – commands that Whisper glues to the wake word without a pause ("Hallo Spiegelnächste Seite") are recognized.
- **1.0.0** – first release.

## License

MIT – see [LICENSE](LICENSE). Based on MMM-voice by fewieden.
