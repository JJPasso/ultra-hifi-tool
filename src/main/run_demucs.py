"""
Wrapper to run demucs with patched torchaudio (soundfile backend).
Prints STEM_FILE:<path> for each output file so the caller can find them.
"""
import sys, os
import soundfile as sf
import torch
import torchaudio

_saved_files = []

def patched_load(uri, *args, **kwargs):
    data, sr = sf.read(str(uri), dtype='float32', always_2d=True)
    return torch.from_numpy(data.T), sr

def patched_save(uri, src, sample_rate, *args, **kwargs):
    p = str(uri)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    sf.write(p, src.cpu().numpy().T, sample_rate, subtype='FLOAT')
    _saved_files.append(p)
    print(f"STEM_FILE:{p}", flush=True)

torchaudio.load = patched_load
torchaudio.save = patched_save

from demucs.separate import main as demucs_main
demucs_main()

# Print summary
for f in _saved_files:
    print(f"STEM_DONE:{f}", flush=True)
