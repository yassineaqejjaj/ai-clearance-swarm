#!/bin/bash
# Synthesises the soundtrack from cues.json and muxes it with the recorded video into the final MP4.
set -euo pipefail
cd "$(dirname "$0")"
V=$(ls raw/*.webm | head -1)
python3 synth.py cues.json soundtrack.wav
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$V")
FO=$(python3 -c "print(max(0, $D - 1.2))")
ffmpeg -loglevel error -y -i "$V" -i soundtrack.wav \
  -filter_complex "[0:v]fade=t=in:st=0:d=0.6,fade=t=out:st=$FO:d=1.2,format=yuv420p[v];[1:a]adelay=200|200,loudnorm=I=-16:TP=-1.5:LRA=9,afade=t=out:st=$FO:d=1.2[a]" \
  -map "[v]" -map "[a]" -c:v libx264 -preset slow -crf 20 -c:a aac -b:a 192k -ar 48000 -shortest -movflags +faststart AI-Clearance-demo-v2.mp4
ffprobe -v error -show_entries format=duration,size -of default=nw=1 AI-Clearance-demo-v2.mp4
