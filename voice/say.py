"""Records the narration with Qwen3-TTS on a machine without a graphics card.
say.py <voice> <takes> [line ...] writes out/<voice>/<line>-<take>.wav"""
import sys, os, torch, soundfile as sf
from qwen_tts import Qwen3TTSModel
from say_lines import LINES
HOW = "Calm, confident and close to the microphone, with a dry smile. Conversational, never like an announcer. Short pauses at the full stops."
# Voices that don't exist: described in words, recorded once, and then used for every line. Nobody real is imitated.
MADE = {
 "man": "A man in his early thirties with a warm, low, slightly textured voice and a neutral international accent. He speaks close to the microphone, calm and sure, with a dry smile, like someone who knows a good secret. Conversational, never like an announcer.",
 "woman": "A woman in her thirties with a warm, clear, slightly low voice and a neutral international accent. She speaks close to the microphone, calm and sure, with a dry smile, like someone who knows a good secret. Conversational, never like an announcer."}
FIRST = "Gold's up, and so are you. Then the bill lands. You could sell, wait for the cash, and miss the rest. Or, you could pay the bill with the trade."
voice, takes, want = sys.argv[1], int(sys.argv[2]), sys.argv[3:] or list(LINES)
torch.set_num_threads(os.cpu_count()); os.makedirs(f"out/{voice}", exist_ok=True)
load = lambda kind: Qwen3TTSModel.from_pretrained(f"Qwen/Qwen3-TTS-12Hz-1.7B-{kind}", device_map="cpu", dtype=torch.float32)
if voice in MADE:
    torch.manual_seed(7); m = load("VoiceDesign"); w, sr = m.generate_voice_design(text=FIRST, language="English", instruct=MADE[voice]); sf.write(f"out/{voice}/first.wav", w[0], sr); del m
    m = load("Base"); same = m.create_voice_clone_prompt(ref_audio=(w[0], sr), ref_text=FIRST); say = lambda text: m.generate_voice_clone(text=text, language="English", voice_clone_prompt=same)
else:
    m = load("CustomVoice"); say = lambda text: m.generate_custom_voice(text=text, language="English", speaker=voice, instruct=HOW)
for t in range(takes):
    for k in want:
        torch.manual_seed(100 * int(k) + t); w, sr = say(LINES[k])
        sf.write(f"out/{voice}/{k}-{t}.wav", w[0], sr); print("SAID", voice, k, t, f"{len(w[0]) / sr:.2f} s", flush=True)
