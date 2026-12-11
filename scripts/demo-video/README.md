# Vidéo de démonstration

Enregistre la démo (≈ 3 min 20, 1920×1080, sous-titres FR) avec le moteur **replay** : aucune clé API, résultat identique à chaque fois.

```bash
npm run build && npx next start -p 3300   # dans un autre terminal
NODE_PATH=$(npm root -g) node scripts/demo-video/record.cjs
ffmpeg -i scripts/demo-video/video/*.webm -c:v libx264 -crf 22 -pix_fmt yuv420p -movflags +faststart AI-Clearance-demo.mp4
```

`assets/` contient les pages du dossier Word et du deck produits par un **vrai run live** (moteur direct, CreditSense) ;
les fichiers complets sont dans `docs/samples/`.
