// HTML "cards" shown between app scenes (Devoteam charter: Montserrat, Dark Grey, Red Poppy accent).
const fs = require('fs');
const path = require('path');
const A = path.join(__dirname, 'assets');
const img = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(A, f)).toString('base64');

const base = (body, extra = '') => `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@300;400;500;600&display=swap">
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1920px;height:1080px;overflow:hidden;font-family:Montserrat,Arial,sans-serif;color:#3C3C3A;background:#fff}
.k{font-size:20px;letter-spacing:.22em;text-transform:uppercase;color:#F8485E;font-weight:500}
.fade{animation:f .7s ease both}.d1{animation-delay:.5s}.d2{animation-delay:1.1s}.d3{animation-delay:1.7s}.d4{animation-delay:2.3s}
@keyframes f{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
.foot{position:absolute;left:120px;right:120px;bottom:56px;display:flex;justify-content:space-between;font-size:16px;font-weight:300}
${extra}</style></head><body>${body}</body></html>`;

const foot = `<div class="foot"><span>AI Clearance · Devoteam</span><span>Building Agents of Change</span></div>`;

exports.title = () => base(`
<div style="position:absolute;left:120px;top:110px"><img src="${img('devoteam-logo.png')}" style="height:74px"></div>
<div style="position:absolute;left:120px;top:330px;right:120px">
  <div class="k fade">Anthropic Partner Basecamp · Specialist Swarm</div>
  <div class="fade d1" style="font-size:120px;font-weight:300;margin-top:26px;letter-spacing:-.01em">AI Clearance</div>
  <div class="fade d2" style="font-size:40px;font-weight:300;margin-top:26px;max-width:1400px;line-height:1.3">
    Un essaim d'agents Claude qui instruit le <b style="font-weight:500">go / no-go AI Act</b> d'un projet d'IA,<br>et remet au comité un dossier de décision prêt à signer.</div>
</div>${foot}`);

exports.problem = () => base(`
<div style="position:absolute;left:120px;top:150px;right:120px">
  <div class="k fade">Le problème</div>
  <div class="fade d1" style="font-size:64px;font-weight:300;margin-top:30px;line-height:1.25;max-width:1550px">
    Banque Hexagone <span style="font-size:36px">(fictive)</span> a <b style="font-weight:500;color:#F8485E">40 projets d'IA</b> en attente du comité.</div>
  <div style="display:flex;gap:28px;margin-top:80px">
    ${[['15 jours', 'par diagnostic AI Act, RGPD, DORA, cloud'], ['5 experts', 'juriste, DPO, RSSI, architecte, auditeur'], ['15 M€', 'ou 3 % du CA : amende AI Act pour un haut risque non conforme']]
      .map(([v, l], i) => `<div class="fade d${i + 2}" style="flex:1;background:#EFEEEE;border-radius:10px;padding:40px 44px">
      <div style="font-size:62px;color:#F8485E;font-weight:400">${v}</div><div style="font-size:24px;font-weight:300;margin-top:14px;line-height:1.35">${l}</div></div>`).join('')}
  </div>
</div>${foot}`);

exports.team = () => base(`
<div style="position:absolute;left:120px;top:120px;right:120px">
  <div class="k fade">La solution</div>
  <div class="fade d1" style="font-size:54px;font-weight:300;margin-top:26px">Une équipe d'agents qui reproduit le comité, en parallèle.</div>
  <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:22px;margin-top:60px">
  ${[['Coordinateur', 'Opus · orchestre, arbitre, rédige'], ['Juriste AI Act', 'Sonnet · qualification Annexe III'], ['Expert·e RGPD', 'Sonnet · AIPD, art. 22'], ['Expert·e Cyber', 'Sonnet · DORA, NIS2, injection'],
     ['Architecte Cloud', 'Sonnet · souveraineté, coûts'], ['Auditeur·rice', 'Opus · conteste le brouillon'], ['Associé·e senior', 'Opus · escalade si haut risque'], ['Messager', 'Haiku · fil Slack #comite-ia']]
    .map(([n, d], i) => `<div class="fade" style="animation-delay:${0.9 + i * 0.18}s;background:#EFEEEE;border-radius:10px;padding:30px 32px">
      <div style="font-size:28px;font-weight:500">${n}</div><div style="font-size:20px;font-weight:300;margin-top:10px">${d}</div></div>`).join('')}
  </div>
  <div class="fade" style="animation-delay:2.6s;font-size:24px;font-weight:300;margin-top:44px">
    Claude Managed Agents · Skills · Memory · serveur MCP <b style="font-weight:500">registre-ia</b> · vote à trois voix · boucle d'approfondissement</div>
</div>${foot}`);

exports.docs = () => base(`
<div style="position:absolute;left:100px;top:70px;right:100px">
  <div class="k fade">Le livrable · produit par un vrai run Claude</div>
  <div class="fade d1" style="font-size:44px;font-weight:300;margin-top:18px">Dossier Word de 17 pages, aux couleurs Devoteam</div>
  <div style="display:flex;gap:26px;margin-top:44px;align-items:flex-start">
    ${['doc-01.png', 'doc-02.png', 'doc-04.png', 'doc-16.png'].map((f, i) => `<img class="fade" src="${img(f)}" style="animation-delay:${0.9 + i * 0.35}s;width:410px;border:1px solid #EFEEEE;box-shadow:0 0 0 1px #EFEEEE">`).join('')}
  </div>
</div>${foot}`);

exports.deck = () => base(`
<div style="position:absolute;left:100px;top:70px;right:100px">
  <div class="k fade">Et le deck exécutif pour le comité</div>
  <div class="fade d1" style="font-size:44px;font-weight:300;margin-top:18px">5 slides générées depuis le même dossier</div>
  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:44px">
    ${['deck-1.png', 'deck-2.png', 'deck-3.png', 'deck-4.png', 'deck-5.png'].map((f, i) => `<img class="fade" src="${img(f)}" style="animation-delay:${0.9 + i * 0.3}s;width:100%;border:1px solid #EFEEEE">`).join('')}
  </div>
</div>${foot}`);

exports.outro = () => base(`
<div style="position:absolute;left:120px;top:150px;right:120px">
  <div class="k fade">Impact</div>
  <div class="fade d1" style="font-size:96px;font-weight:300;margin-top:24px">15 jours <span style="color:#F8485E">→</span> 10 minutes</div>
  <div class="fade d2" style="font-size:36px;font-weight:300;margin-top:28px;max-width:1500px;line-height:1.35">
    L'expert humain ne rédige plus : il <b style="font-weight:500">valide</b>. Et l'équipe se souvient d'un dossier à l'autre.</div>
  <div class="fade d3" style="display:flex;gap:22px;margin-top:70px">
    ${['Run live Direct : 6 min 30', 'Run live Managed Agents : 9 min 30', '≈ 2 à 3,5 $ par dossier'].map(t => `<div style="background:#EFEEEE;border-radius:10px;padding:26px 34px;font-size:26px">${t}</div>`).join('')}
  </div>
</div>
<div class="fade d4" style="position:absolute;right:120px;bottom:130px"><img src="${img('devoteam-logo.png')}" style="height:64px"></div>
${foot}`);
