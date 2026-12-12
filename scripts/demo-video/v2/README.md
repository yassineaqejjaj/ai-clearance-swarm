# Vidéo de démo « WOW » (v2)

Caméra animée (zooms sur la zone à suivre), pointeur avec clic, projecteur, commentaires en lower-third,
scènes animées (intro, actes, livrables en 3D, outro) et bande-son **synthétisée** (aucun échantillon, aucun droit)
calée sur les événements : souffle à chaque mouvement de caméra, clic, impact au basculement du verdict, carillon.

```bash
npm run build && npx next start -p 3300          # autre terminal (moteur replay, sans clé)
NODE_PATH=$(npm root -g) node scripts/demo-video/v2/director.cjs   # ≈ 4 min 30 : enregistre raw/*.webm + cues.json
scripts/demo-video/v2/assemble.sh                # soundtrack.wav + AI-Clearance-demo-v2.mp4
```

- `fx.js` : couche d'effets injectée dans la page (`window.__fx` : focus, spot, cursor, ripple, caption, badge).
- `director.cjs` : plans déclenchés par les événements de la War Room (fan-out, MCP, contre-expertise, bascule + escalade, vote, voix, approfondissement, mémoire).
- `scenes.cjs` : scènes plein écran animées en CSS.
- `synth.py` : musique (Am–F–C–G, 96 BPM, intensité par section) + effets, numpy uniquement.
