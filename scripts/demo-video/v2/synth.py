"""Procedural soundtrack for the demo video, synced to cues.json (numpy only, no samples, no licensing issues).
usage: python3 synth.py cues.json out.wav
"""
import json, sys, wave
import numpy as np

SR = 44100
rng = np.random.default_rng(7)
cues = json.load(open(sys.argv[1]))
END = next((c['t'] for c in cues if c['kind'] == 'end'), max(c['t'] for c in cues)) + 0.5
N = int(END * SR)
L = np.zeros(N); R = np.zeros(N)

def add(sig, t0, gain=1.0, pan=0.0):
    i = int(t0 * SR)
    if i >= N or i + len(sig) <= 0: return
    j = min(N, i + len(sig)); s = sig[: j - i] * gain
    L[i:j] += s * np.sqrt(0.5 * (1 - pan)) * 1.414
    R[i:j] += s * np.sqrt(0.5 * (1 + pan)) * 1.414

def tail(x, ms=12):
    k = min(len(x), int(ms / 1000 * SR)); x = x.copy(); x[-k:] *= np.linspace(1, 0, k); return x

def midi(m): return 440.0 * 2 ** ((m - 69) / 12)
def env_adsr(n, a, d, s, r):
    t = np.arange(n) / SR; T = n / SR
    e = np.where(t < a, t / a, np.where(t < a + d, 1 - (1 - s) * (t - a) / d, s))
    return e * np.clip((T - t) / r, 0, 1)

def bandnoise(n, lo, hi):
    x = rng.standard_normal(n); X = np.fft.rfft(x); f = np.fft.rfftfreq(n, 1 / SR)
    X *= np.exp(-0.5 * ((np.log(f + 1) - np.log((lo * hi) ** 0.5)) / (0.5 * np.log(hi / lo) + 1e-9)) ** 2)
    y = np.fft.irfft(X, n); return y / (np.abs(y).max() + 1e-9)

# ---- section gains (pad, bass, arp, kick, hat) -------------------------------------------------
PROFILE = {
    'intro':   (0.9, 0.0, 0.0, 0.0, 0.0),
    'build':   (0.9, 0.5, 0.55, 0.0, 0.25),
    'war':     (0.8, 0.8, 0.8, 0.7, 0.5),
    'peak':    (0.9, 1.0, 1.0, 1.0, 0.7),
    'calm':    (0.85, 0.4, 0.6, 0.0, 0.2),
    'resolve': (0.9, 0.6, 0.7, 0.3, 0.3),
    'outro':   (1.0, 0.9, 0.9, 0.8, 0.5),
}
secs = [(c['t'], c['section']) for c in cues if c['kind'] == 'music' and c.get('section')]
# a 'peak' lasts ~22 s then falls back to 'war'
expanded = []
for i, (t, s) in enumerate(secs):
    expanded.append((t, s))
    if s == 'peak':
        nxt = secs[i + 1][0] if i + 1 < len(secs) else END
        if nxt - t > 24: expanded.append((t + 22, 'war'))
expanded.sort()
tt = np.arange(N) / SR
gains = np.zeros((5, N))
for k in range(5):
    pts_t = [0.0]; pts_v = [PROFILE['intro'][k]]
    for t, s in expanded:
        pts_t += [max(t - 0.01, pts_t[-1] + 0.001), t + 1.8]; pts_v += [pts_v[-1], PROFILE[s][k]]
    pts_t.append(END); pts_v.append(pts_v[-1])
    gains[k] = np.interp(tt, pts_t, pts_v)
# final fade out over the last 3.5 s
fade = np.clip((END - tt) / 3.5, 0, 1); gains *= fade

# ---- music -------------------------------------------------------------------------------------
BPM = 96; beat = 60 / BPM; bar = 4 * beat
CHORDS = [  # Am9, Fmaj7, C(add9), G6 ; bass roots
    ([57, 60, 64, 71], 45), ([53, 57, 60, 64], 41), ([48, 55, 62, 64], 36), ([55, 59, 62, 64], 43)]
chord_len = 2 * bar
n_ch = int(np.ceil(END / chord_len)) + 1

pad = np.zeros((2, N)); bass = np.zeros(N); arp = np.zeros((2, N)); kick = np.zeros(N); hat = np.zeros(N)
for c in range(n_ch):
    notes, root = CHORDS[c % 4]
    t0 = c * chord_len; n = int((chord_len + 2.0) * SR); i = int(t0 * SR)
    if i >= N: break
    t = np.arange(n) / SR; e = env_adsr(n, 1.4, 1.0, 0.8, 2.2)
    for side, det in ((0, -0.0025), (1, 0.0025)):
        sig = np.zeros(n)
        for m in notes:
            f = midi(m) * (1 + det)
            for h in range(1, 7):
                sig += np.sin(2 * np.pi * f * h * t + h) / h ** 1.7
        sig *= e * (1 + 0.08 * np.sin(2 * np.pi * 0.2 * t))
        j = min(N, i + n); pad[side, i:j] += sig[: j - i] * 0.05
    # bass: one note per beat, soft
    for b in range(8):
        bt = t0 + b * beat; bi = int(bt * SR); bn = int(beat * 0.95 * SR)
        if bi >= N: break
        tb = np.arange(bn) / SR
        s = (np.sin(2 * np.pi * midi(root) * tb) + 0.25 * np.sin(2 * np.pi * midi(root) * 2 * tb)) * np.exp(-tb * 3.2) * np.clip(tb / 0.01, 0, 1)
        s = tail(s, 60)
        j = min(N, bi + bn); bass[bi:j] += s[: j - bi] * 0.28
    # arpeggio in 8ths
    seq = [notes[0] + 12, notes[1] + 12, notes[2] + 12, notes[3] + 12, notes[2] + 12, notes[1] + 12, notes[3] + 12, notes[2] + 24]
    for k8 in range(16):
        at = t0 + k8 * beat / 2; ai = int(at * SR); an = int(0.45 * SR)
        if ai >= N: break
        ta = np.arange(an) / SR; f = midi(seq[k8 % 8])
        s = (np.sin(2 * np.pi * f * ta) + 0.3 * np.sin(2 * np.pi * 2 * f * ta) + 0.1 * np.sin(2 * np.pi * 3 * f * ta)) * np.exp(-ta * 9) * np.clip(ta / 0.003, 0, 1)
        s = tail(s)
        pan = 0.35 if k8 % 2 else -0.35
        j = min(N, ai + an)
        arp[0, ai:j] += s[: j - ai] * 0.07 * np.sqrt(0.5 * (1 - pan)) * 1.41
        arp[1, ai:j] += s[: j - ai] * 0.07 * np.sqrt(0.5 * (1 + pan)) * 1.41
    # kick on every beat, hats on offbeats
    for b in range(8):
        ki = int((t0 + b * beat) * SR); kn = int(0.35 * SR)
        if ki >= N: break
        tk = np.arange(kn) / SR; ph = 2 * np.pi * np.cumsum(45 + 75 * np.exp(-tk * 28)) / SR
        s = tail(np.sin(ph) * np.exp(-tk * 9)); j = min(N, ki + kn); kick[ki:j] += s[: j - ki] * (0.45 if b % 2 == 0 else 0.3)
        hi = int((t0 + (b + 0.5) * beat) * SR); hn = int(0.05 * SR)
        if hi < N:
            hs = tail(np.diff(rng.standard_normal(hn + 1)) * np.exp(-np.arange(hn) / SR * 90) * np.clip(np.arange(hn) / (0.001 * SR), 0, 1), 5)
            j = min(N, hi + hn); hat[hi:j] += hs[: j - hi] * 0.03

music_L = pad[0] * gains[0] + bass * gains[1] + arp[0] * gains[2] + kick * gains[3] + hat * gains[4]
music_R = pad[1] * gains[0] + bass * gains[1] + arp[1] * gains[2] + kick * gains[3] + hat * gains[4] * 0.8

# ---- sound effects -----------------------------------------------------------------------------
def whoosh(dur=0.9):
    n = int(dur * SR); t = np.arange(n) / SR
    a = bandnoise(n, 500, 3500) * 0.7 + bandnoise(n, 150, 900) * 0.5
    e = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 2.2
    return a * e * 0.22
def click():
    n = int(0.06 * SR); t = np.arange(n) / SR
    return tail(np.sin(2 * np.pi * 1900 * t) * np.exp(-t * 90) + 0.6 * rng.standard_normal(n) * np.exp(-t * 400), 8) * 0.16
def tick():
    n = int(0.12 * SR); t = np.arange(n) / SR
    return tail(np.sin(2 * np.pi * 1250 * t) * np.exp(-t * 45)) * 0.2
def impact(soft=False):
    n = int(2.2 * SR); t = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(38 + 60 * np.exp(-t * 6)) / SR
    boom = np.sin(ph) * np.exp(-t * 2.2)
    burst = bandnoise(n, 60, 900) * np.exp(-t * 7)
    sub = np.sin(2 * np.pi * 55 * t) * np.exp(-t * 1.4) * 0.5
    return tail(boom * 0.8 + burst * 0.35 + sub, 80) * (0.28 if soft else 0.55)
def chime():
    n = int(3.0 * SR); out = np.zeros(n)
    for k, m in enumerate([76, 81, 83, 88]):
        i = int(k * 0.11 * SR); t = np.arange(n - i) / SR; f = midi(m)
        s = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t * d) for r, a, d in ((1, 1, 1.6), (2.76, 0.35, 3.5), (5.4, 0.15, 6)))
        out[i:] += s * 0.09
    return out
def rise(dur=4.0):
    n = int(dur * SR); t = np.arange(n) / SR
    return (bandnoise(n, 200, 6000) * (t / dur) ** 2.5 * np.clip((dur - t) / 0.15, 0, 1)) * 0.18

sfx_L = np.zeros(N); sfx_R = np.zeros(N); duck = np.ones(N)
def put(sig, t0, pan=0.0, g=1.0):
    i = int(t0 * SR); j = min(N, i + len(sig))
    if i >= N: return
    s = sig[: j - i] * g
    sfx_L[i:j] += s * np.sqrt(0.5 * (1 - pan)) * 1.41; sfx_R[i:j] += s * np.sqrt(0.5 * (1 + pan)) * 1.41
last_whoosh = -9
for c in cues:
    k, t0 = c['kind'], c['t']
    if k == 'whoosh':
        if t0 - last_whoosh < 0.6: continue
        last_whoosh = t0
        put(whoosh(), t0 - 0.15, pan=float(rng.uniform(-0.4, 0.4)), g=0.55 if c.get('soft') else 1.0)
    elif k == 'click': put(click(), t0)
    elif k == 'tick': put(tick(), t0)
    elif k == 'impact':
        put(impact(c.get('soft', False)), t0)
        i = int(t0 * SR); j = min(N, i + int(1.6 * SR))
        duck[i:j] = np.minimum(duck[i:j], 0.45 + 0.55 * np.linspace(0, 1, j - i))
    elif k == 'chime': put(chime(), t0)
    elif k == 'rise': put(rise(), t0 + 10.5)

mixL = music_L * duck + sfx_L; mixR = music_R * duck + sfx_R
peak = max(np.abs(mixL).max(), np.abs(mixR).max())
mixL /= peak / 0.89; mixR /= peak / 0.89
st = np.stack([mixL, mixR], 1)
pcm = (np.clip(st, -1, 1) * 32767).astype('<i2')
with wave.open(sys.argv[2], 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('wrote', sys.argv[2], f'{END:.1f}s')
