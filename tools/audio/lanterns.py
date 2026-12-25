"""檐下灯 • Lanterns. Regenerate with python -B tools/audio/lanterns.py (NumPy, FFmpeg/libmp3lame)."""
from pathlib import Path
import re
import subprocess
import tempfile

import numpy as np

SR, BEAT = 44100, 60/84
TAU = 2*np.pi
OUT = Path(__file__).resolve().parents[2] / "src/audio/lanterns.mp3"
rng = np.random.default_rng(11805)
U = rng.uniform

# D gong pentatonic. 1,2,3,5,6 = D2,E2,F#2,A2,B2; d.. = D3; D.. = D4; f = F#.
# Eight eighths per bar. Left hand, bowed dyad, zheng, xiao. Dots breathe; dashes hold.
MIDI = dict(zip("12356defabDEFABH", (38,40,42,45,47,50,52,54,57,59,62,64,66,69,71,74)))
SCORE = """
1.5.d..a da ..F-A-BA ........
6.f.b.f. df F--E.D-b ........
2.d.fb.. fb D---.bDE ........
5.e.a..e ea E-a-.... ....b-DE
3.a.f..a fa .......a F--AB-A-
6.f..Df. df ......bD F-ED---.
2.d.b..d fb .....a.. b-D-E--F
5.e.a.E. ea ....a-bE E--.....
1.5.df.a da ........ F--A.B-A
6.f.b.D. df ......Fa F-E-D---
2.d..fb. fb .b...... .DE-A--B
1.a.d..a fa .....FED A---....
2.6.ef.b fb E--bD-E- ........
5..e.a.. ea A--FE-a- ........
1.5.d.fa df D---.... ........
5..a..e. da ..bDE... ......FA
2.d.fb.. fb ....D... B---A-BH
5.a.d.f. fa .....F.. A--F--.E
6.f.b..f df ...D.... F-A-B--A
3..a.f.. fa .....Fab F-E-....
2.d.f..b fb D-B-H--B ........
1.a..f.a fa A---.FEF ........
2.6.e..f fb E-D-b-D- ........
5.e.a... ea E--a.... .....bDE
1.5.da.. da .....D.. F--AB-AF
6.f.b..f df ......bD E-D---..
2.d.f.b. fb ...E.... b-D-A-B-
5.a.d..a fa .....FED A--F....
2.d.b.f. fb b-D-E--D ........
5..e.a.e ea a---.bDE ........
1.5..fa. df F-E-D--- ........
1...a... da .....abD ........
""".strip().splitlines()
N = round(len(SCORE) * 4 * BEAT * SR)


def clock(beat):
    # Slight rubato, uneven eighths. Both are periodic at the seam.
    return BEAT*beat + .046*np.sin(TAU*beat/16) + .022*np.sin(TAU*beat/4) + .018*np.sin(np.pi*beat)**2


def ramp(x):
    x = np.clip(x, 0, 1)
    return x*x*(3 - 2*x)


def colour(n, lo, hi):
    f = np.fft.rfftfreq(n, 1/SR)
    shape = ramp((f-lo)/(.8*lo)) * ramp((hi-f)/(.55*hi))
    y = np.fft.irfft(shape*np.fft.rfft(rng.normal(size=n)), n)
    return y / np.std(y)


def put(bus, time, y, pan):
    i = round(time*SR) % N
    n = min(N-i, len(y))
    stereo = y[:, None] * np.sqrt([1-pan, 1+pan])
    bus[i:i+n] += stereo[:n]
    bus[:len(y)-n] += stereo[n:]  # let even the last pluck ring into bar 1


def hz(key):
    return 440 * 2**((MIDI[key] - 69)/12)


def pluck(key, hold, lead, press=False):
    """Stiff string, variable pick position, two polarizations and a short wood resonance."""
    f = hz(key)*U(.9991, 1.0009)
    tau = (.66 if lead else .49)*(260/f)**.38
    length = min(4.8, hold + (.95 if lead else .73), 5*tau)
    t = np.arange(round(length*SR))/SR
    bend = .004*np.exp(-t/.045)
    if press:
        bend += .009*ramp((t-.1)/.14)*ramp((.59-t)/.24)
        bend += .003*ramp((t-.3)/.36)*np.sin(TAU*5.1*t)
    ph = TAU*f*np.cumsum(1+bend)/SR
    pos = U(.12, .19) if lead else U(.18, .25)
    y = .17*np.sin(ph*1.0022+.5)*np.exp(-.8*t/tau)
    for h in range(1, min(18, int(7000/f))+1):
        level = np.sin(np.pi*pos*h)/np.sin(np.pi*pos)/h**1.56
        level *= U(.87, 1.12)/(1+(f*h/3200)**2)
        loss = (1 + .19*(h-1)**1.4)/tau
        phase = ph*h*np.sqrt(1+4e-5*(h*h-1))
        y += level*np.sin(phase+U(-.85,.85))*np.exp(-t*loss)
    s = t[:5292]
    body = sum(np.sin(TAU*r*s + U(0,TAU)) for r in (191, 327, 525, 973))
    y[:len(s)] += .058*body*np.exp(-s/.032) + .102*colour(len(s), 950, 6250)*np.exp(-s/.009)
    return y*ramp(t/U(.002,.0045))*ramp((length-t)/.23)


def bow(bus, start, end, key, amount):
    # Three quiet players per part, independently bowed and seated.
    t = np.arange(round((end-start+1.04)*SR))/SR
    for k in (-1, 0, 1):
        wobble = np.sin(TAU*U(4.3,5.2)*t + .23*np.sin(t*3) + U(0,TAU))
        f = hz(key)*(1+k*.003 + .0024*wobble + .0009*np.sin(4*t+U(0,TAU)))
        phase = TAU*np.cumsum(f)/SR
        y = sum(a*np.sin(h*phase+U(0,TAU)) for h,a in enumerate((1,.52,.31,.17,.09,.06,.034,.021),1))
        y += .023*colour(len(t), 520, 4200)
        swell = ramp(t/U(.69,.99))*ramp((t[-1]-t)/.93)*(.91+.09*np.sin(t*3+U(0,TAU)))
        put(bus, start-.4+U(-.064,.064), amount*y*swell, .66*k+U(-.16,.16))


def flute(bus, start, phrase):
    # Continuous airstream. Slurred finger changes, a late vibrato and a soft breath.
    end = clock((start+len(phrase))/2)
    begin = clock(start/2)+.022
    t = np.arange(round((end-begin+.16)*SR))/SR
    pitch = MIDI[phrase[0]] - .16*np.exp(-t/.042)
    env = ramp(t/.09)*ramp((t[-1]-t)/.31)
    last = phrase[0]
    for offset, key in enumerate(phrase[1:], 1):
        if key == "-":
            continue
        dt = clock((start+offset)/2)-begin+U(.003,.045)
        pitch += (MIDI[key]-MIDI[last])*ramp((t-dt+.022)/U(.032,.059))
        env *= 1 - .18*np.exp(-((t-dt)/.038)**2)
        last = key
    vib = np.sin(TAU*U(4.52,5.1)*t+.38*np.sin(t*3.03))
    pitch += .047*ramp((t-.27)/.42)*vib + .013*np.sin(9*t) - .23*ramp((t-t[-1]+.22)/.22)
    phase = TAU*440*np.cumsum(2**((pitch-69)/12))/SR
    env *= (.90 + .08*np.sin(3*t+.5) + .024*vib) * 2**((67-pitch)/24)
    y = np.sin(phase)+.25*env*np.sin(2*phase+.27)+.115*np.sin(3*phase+.8)+.042*np.sin(4*phase)
    air = .051*colour(len(t),710,4700) + .022*colour(len(t),3100,8200)
    put(bus, begin, .37*env*(y+air*(1+.5*np.cos(phase))), .14)


def render():
    dry = np.zeros((N,2), np.float32)
    send = np.zeros_like(dry)
    for bar, row in enumerate(SCORE):
        left, strings, right, _ = row.split()
        beat = 4*bar
        rise = .94 + .09*np.sin(TAU*(bar-3)/32) + .08*np.sin(TAU*(bar+1)/8)
        for hand, part in enumerate((left, right)):
            for m in re.finditer("[A-Za-z0-9]-*", part):
                key = m[0][0]
                start = clock(beat+m.start()/2)+U(-.012,.014)
                hold = len(m[0])*BEAT/2 + (.37 if hand else .22)
                y = pluck(key, hold, hand, hand and len(m[0])>1)
                level = (.57 if hand else .44 if not m.start() else .282)*U(.89,1.11)
                pan = (-.28 if hand else .24 if m.start() else -.02)+U(-.076,.076)
                put(dry, start, rise*level*y, pan)
        for k in strings:
            bow(send, clock(beat), clock(beat+4), k, .087*rise)
    for m in re.finditer("[A-Za-z-]+", "".join(row.split()[3] for row in SCORE)):
        flute(send, m.start(), m[0])
    return dry+send, (.48*dry+send).mean(axis=1)


def room(send):
    """A new synthetic room impulse for each side, circularly convolved."""
    n = round(2.25*SR)
    t = np.arange(n)/SR
    result = []
    for channel in (0, 1):
        ir = colour(n,130,5600)*np.exp(-t/.285)*ramp((t-.016)/.06)
        ir += .18*colour(n,110,1250)*np.exp(-t/.39)*ramp((t-.026)/.14)
        ir *= ramp((2.25-t)/.12)
        ir /= max(1e-8,np.sqrt(np.sum(ir*ir)))
        for seconds, gain in ((.024,.17),(.041,.11),(.073,.08),(.107,.045)):
            ir[round((seconds+.003*channel)*SR)] += gain
        result.append(np.fft.irfft(np.fft.rfft(send)*np.fft.rfft(ir,N),N))
    return np.stack(result,1)


def pcm(path, audio):
    import wave
    q=np.round(np.clip(audio,-.999969,.999969)*32768).astype("<i2")
    with wave.open(str(path),"wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(q.tobytes())


def measure(path):
    p=subprocess.run(["ffmpeg","-hide_banner","-nostats","-i",str(path),"-af","ebur128=peak=true","-f","null","-"],capture_output=True,text=True,check=True)
    text=p.stderr.rsplit("Summary:",1)[-1]
    return dict(lufs=float(re.search(r"I: +(-?[0-9.]+) LUFS",text)[1]),
                peak=float(re.search(r"Peak: +(-?[0-9.]+) dBFS",text)[1]),
                lra=float(re.search(r"LRA: +([0-9.]+) LU",text)[1]))


def main():
    import argparse, json, shutil
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--keep-temp",action="store_true")
    args=ap.parse_args()
    work=Path(tempfile.mkdtemp(prefix="lanterns-audio-"))
    print("Rendering original 32-bar score",flush=True)
    dry, send=render()
    audio=dry+.28*room(send)
    f=np.fft.rfftfreq(N,1/SR)
    eq=(1-np.exp(-(f/48)**4))/(1+(f/9400)**6)
    eq*=1-.10*np.exp(-.5*((f-3200)/950)**2)
    audio=np.fft.irfft(np.fft.rfft(audio,axis=0)*eq[:,None],N,axis=0)
    audio*=.64/max(1e-8,np.max(np.abs(audio)))
    wav=work/"lanterns.wav"
    pcm(wav,audio)
    m=measure(wav); audio*=10**((-19-m["lufs"])/20)
    pcm(wav,audio)
    source=measure(wav)
    OUT.parent.mkdir(parents=True,exist_ok=True)
    subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-y","-i",str(wav),"-map_metadata","-1","-c:a","libmp3lame","-q:a","1","-ar","44100","-ac","2","-write_xing","1","-metadata","title=Lanterns - original tavern score",str(OUT)],check=True)
    decoded=work/"decoded.f32"
    subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-y","-i",str(OUT),"-f","f32le","-acodec","pcm_f32le",str(decoded)],check=True)
    d=np.fromfile(decoded,dtype="<f4").reshape(-1,2)
    def seam(x):
        jump=np.max(np.abs(x[0]-x[-1]))
        ref=np.percentile(np.abs(np.diff(x[-SR:],axis=0)),99)
        return {"jump_dbfs":round(float(20*np.log10(max(jump,1e-12))),2),"local_step_p99_dbfs":round(float(20*np.log10(max(ref,1e-12))),2)}
    report={"duration_s":N/SR,"rate":SR,"channels":2,"bytes":OUT.stat().st_size,"source":source,"mp3":measure(OUT),"decoded_frames":len(d),"expected_frames":N,"wav_seam":seam(audio),"mp3_seam":seam(d),"mono_correlation":float(np.corrcoef(d.T)[0,1])}
    assert len(d)==N, report
    assert abs(report["mp3"]["lufs"]+19)<.4, report
    assert report["mp3"]["peak"] < -1.3, report
    assert np.max(np.abs(d[0]-d[-1])) < .025, report
    print(json.dumps(report,indent=2),flush=True)
    if args.keep_temp: print("Temporary diagnostics at",work)
    else: shutil.rmtree(work)


if __name__=="__main__":
    main()