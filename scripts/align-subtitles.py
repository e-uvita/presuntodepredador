#!/usr/bin/env python3
"""Comprueba y alinea un SRT con el audio real de su vídeo.

Transcribe el audio del vídeo con marcas de tiempo por palabra (faster-whisper),
empareja esas palabras con el texto del SRT y mide, frase a frase, cuánto se
adelanta o retrasa cada subtítulo. Con --write retemporiza el SRT conservando su
texto: cada frase empieza con su primera palabra y termina tras la última.

Uso:
  uv run --with faster-whisper python scripts/align-subtitles.py \\
    --video URL_O_ARCHIVO --srt "public/transcripciones/TIBURONES PT. 1.srt" [--write]

Requiere ffmpeg en el PATH (o --ffmpeg). La primera ejecución descarga el modelo.
"""

from argparse import ArgumentParser
from pathlib import Path
import difflib
import re
import statistics
import subprocess
import unicodedata

import numpy as np

parser = ArgumentParser()
parser.add_argument("--video", required=True, help="Vídeo o audio (ruta o URL)")
parser.add_argument("--srt", type=Path, required=True)
parser.add_argument("--write", action="store_true", help="Reescribe el SRT alineado")
parser.add_argument("--model", default="small", help="Modelo de faster-whisper")
parser.add_argument("--ffmpeg", default="ffmpeg")
parser.add_argument("--hold", type=float, default=0.3, help="Segundos tras la última palabra")
parser.add_argument("--min-duration", type=float, default=1.0)
args = parser.parse_args()

SAMPLE_RATE = 16000
TIMING = re.compile(r"(\d+:\d\d:\d\d[,.]\d{3})\s*-->\s*(\d+:\d\d:\d\d[,.]\d{3})")


def to_seconds(stamp):
    hours, minutes, seconds, millis = map(int, re.split("[:,.]", stamp))
    return hours * 3600 + minutes * 60 + seconds + millis / 1000


def to_stamp(seconds):
    millis = max(0, round(seconds * 1000))
    return f"{millis // 3600000:02}:{millis // 60000 % 60:02}:{millis // 1000 % 60:02},{millis % 1000:03}"


def normalize(word):
    word = unicodedata.normalize("NFD", word.lower())
    word = "".join(c for c in word if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9ñ]", "", word)


def read_cues(path):
    cues = []
    text = path.read_text(encoding="utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")
    for block in re.split(r"\n{2,}", text.strip()):
        lines = block.split("\n")
        index = next((i for i, line in enumerate(lines) if TIMING.search(line)), None)
        if index is None:
            continue
        start, end = map(to_seconds, TIMING.search(lines[index]).groups())
        cues.append({"start": start, "end": end, "lines": lines[index + 1 :]})
    return cues


def transcribe(source):
    # ffmpeg decodifica (también URLs) a PCM mono 16 kHz; así se evita PyAV.
    pcm = subprocess.run(
        [args.ffmpeg, "-v", "error", "-i", source, "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "s16le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    audio = np.frombuffer(pcm, "<i2").astype(np.float32) / 32768
    from faster_whisper import WhisperModel

    model = WhisperModel(args.model, device="cpu", compute_type="int8")
    segments, _ = model.transcribe(audio, language="es", word_timestamps=True, vad_filter=True)
    words = [{"word": normalize(w.word), "start": w.start, "end": w.end} for s in segments for w in s.words]
    return [w for w in words if w["word"]], len(audio) / SAMPLE_RATE


cues = read_cues(args.srt)
words, duration = transcribe(args.video)

srt_words, owners = [], []
for number, cue in enumerate(cues):
    for token in " ".join(cue["lines"]).split():
        if normalize(token):
            srt_words.append(normalize(token))
            owners.append(number)
matcher = difflib.SequenceMatcher(None, srt_words, [w["word"] for w in words], autojunk=False)
matches = {block.a + k: block.b + k for block in matcher.get_matching_blocks() for k in range(block.size)}
print(f"Audio {duration:.2f} s · palabras SRT {len(srt_words)} · emparejadas {len(matches)} ({100 * len(matches) / max(1, len(srt_words)):.0f}%)")

voiced = []
for number, cue in enumerate(cues):
    hits = [matches[k] for k, owner in enumerate(owners) if owner == number and k in matches]
    voiced.append((words[min(hits)]["start"], words[max(hits)]["end"]) if hits else None)

deltas = [cue["start"] - v[0] for cue, v in zip(cues, voiced) if v]
median = statistics.median(deltas) if deltas else 0.0
state = "alineados" if abs(median) < 0.1 else "subtítulos tarde" if median > 0 else "subtítulos pronto"
print(f"Desfase mediano: {median:+.2f} s ({state}); rango {min(deltas):+.2f} a {max(deltas):+.2f} s")
for number, (cue, v) in enumerate(zip(cues, voiced), 1):
    text = " ".join(cue["lines"])[:48]
    if v:
        print(f"{number:>3}  SRT {cue['start']:7.2f}  voz {v[0]:7.2f}  Δ {cue['start'] - v[0]:+5.2f} s  {text}")
    else:
        print(f"{number:>3}  SRT {cue['start']:7.2f}  sin voz emparejada; se moverá {-median:+.2f} s  {text}")

if args.write:
    timed = []
    for cue, v in zip(cues, voiced):
        start, end = v if v else (cue["start"] - median, cue["end"] - median)
        timed.append([max(0.0, start), max(0.0, end) + (args.hold if v else 0)])
    for i, (start, end) in enumerate(timed):
        following = timed[i + 1][0] if i + 1 < len(timed) else duration
        # Sin solaparse con la siguiente frase y con un mínimo legible.
        timed[i][1] = min(max(end, start + args.min_duration), following, duration)
    blocks = [
        f"{n}\n{to_stamp(start)} --> {to_stamp(end)}\n" + "\n".join(cue["lines"])
        for n, (cue, (start, end)) in enumerate(zip(cues, timed), 1)
    ]
    args.srt.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")
    print(f"Escrito {args.srt}")
