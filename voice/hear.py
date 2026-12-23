"""Listens to every recording: what a speech recogniser understands, when each word falls, and how clean it sounds.
hear.py <voice> writes out/<voice>/heard.json"""
import sys, glob, json, os, numpy as np, soundfile as sf, librosa
from faster_whisper import WhisperModel
from say_lines import LINES
from torchmetrics.functional.audio.dnsmos import deep_noise_suppression_mean_opinion_score as dnsmos
import torch
v = sys.argv[1]; m = WhisperModel("small.en", device="cpu", compute_type="int8"); R = {}
for p in sorted(glob.glob(f"out/{v}/[0-9]*.wav")):
    seg, _ = m.transcribe(librosa.resample(sf.read(p)[0], orig_sr=sf.info(p).samplerate, target_sr=16000).astype(np.float32), word_timestamps=True, beam_size=5); seg = list(seg); words = [(w.word.strip(), round(w.start, 2), round(w.end, 2), round(w.probability, 2)) for s in seg for w in s.words]
    x, sr = sf.read(p); y = librosa.resample(x, orig_sr=sr, target_sr=16000).astype(np.float32); f0, _, _ = librosa.pyin(y, fmin=65, fmax=400, sr=16000); f0 = f0[~np.isnan(f0)]
    try: mos = [round(float(a), 2) for a in dnsmos(torch.tensor(y), 16000, False)]
    except Exception as e: mos = [str(e)[:80]]
    n = os.path.basename(p)[:-4]; R[n] = dict(text=" ".join(w[0] for w in words), words=words, seconds=round(len(x) / sr, 2), mos=mos, pitch=round(float(np.median(f0)), 1) if len(f0) else 0, range=round(float(12 * np.log2(np.percentile(f0, 95) / np.percentile(f0, 5))), 1) if len(f0) else 0)
    print("HEARD", v, n, R[n]["seconds"], mos, R[n]["pitch"], R[n]["range"], "|", R[n]["text"], flush=True)
json.dump(R, open(f"out/{v}/heard.json", "w"))
