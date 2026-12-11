# Devoteam design system — applied to AI Clearance

Source of truth: the official Devoteam 2026 brand charter ("Building Agents of Change"),
as encoded in the Devoteam presentation template. This file translates it for the web UI and the Word dossier.

## Colours (exact hex)

| Role | Name | Hex | Use |
|---|---|---|---|
| Primary | Dark Grey | `#3C3C3A` | **All text** (never pure black) |
| Primary | White | `#FFFFFF` | Backgrounds |
| Primary | Red Poppy | `#F8485E` | THE accent: key figures, header bands, table headers, numbers, bullets, primary buttons, at most one highlighted word or phrase per text block. **Never for running text.** |
| Secondary | Poppy Light | `#FCA2AE` | Shapes / backgrounds only, never text |
| Secondary | Poppy Lighter | `#FDDADE` | Shapes / backgrounds only (pills, highlights). Poppy Lighter → Poppy Light → Red Poppy show progression |
| Secondary | Aqua | `#D7EBE7` | Shapes / backgrounds only |
| Secondary | Beige | `#EFEADC` | Shapes / backgrounds only |
| Secondary | Light Grey | `#EFEEEE` | Cards (tiles), table borders, dividers |
| Accent | Blue Lagoon `#4A8CCA`, Candy `#EC86A3`, Violet `#63238C`, Intense Fire `#FCC354`, Fresh Mint `#5AB891` | | **Charts and legends only.** In AI Clearance they are used only as the agents' identity colours (a legend: avatar dot / edge colour), and for verdict/status semantics (Fresh Mint = GO, Intense Fire = sous conditions, Red Poppy = NO-GO / bloquant). Never as text colour, never for icons, never as large fills. |

## Typography

Montserrat only (Google Fonts), fallback Arial / system-ui (Aptos is the Office fallback).
- **Light (300)**: big titles and body text.
- **Medium (500)**: headings, labels, table headers, buttons.
- **SemiBold (600)**: figures and emphasis (key numbers, chrono, verdict).
- Never bold a whole title; no text shadows. Titles in sentence case, stating the takeaway.
- French typography: non-breaking space before `: ; ! ?`, « guillemets ».

## Look and feel

- White surfaces, generous space, left-aligned text.
- Cards: **Light Grey tiles** (radius ≈ 8 px, no border, no shadow) **or white cards with a Red Poppy header band** (white uppercase Medium label on the band).
- Tables: **header row in Red Poppy** with white Medium text; rows white with Light Grey separators.
- Pills: Poppy Lighter fill, Dark Grey Medium text (status pills may use the semantic accent colours at low opacity).
- Stat tiles: Light Grey tile, value in SemiBold Red Poppy, label in Light Dark Grey.
- **Forbidden**: gradients, drop shadows, decorative circles behind content, accent bars or lines under titles, more than one highlight per text block.

## Logo

- Files: `public/brand/devoteam-logo.png` (dark wordmark, for light backgrounds), `public/brand/devoteam-logo-white.png` (white wordmark, for dark backgrounds).
- Never altered, recoloured, cropped, or used as the brandmark alone. In the app: once, in the header (lobby / war room) as "AI Clearance — by [logo]"; in the Word dossier: on the cover only (never in running headers/footers).
- Tagline: **"Building Agents of Change"**. Positioning line when describing Devoteam: "Forward-Deployed Tech Partner for AI Transformation". The old tagline "AI-driven tech consulting" must never appear.

## Icons

Brand icon library only (converted to SVG in `components/brand-icons.tsx`). Dark Grey by default, Red Poppy for emphasis, White on dark — never secondary or accent colours. Keep the ring; never put a filled circle or tile behind an icon. One size and one family per view. If no brand icon fits, use no icon (never mix another icon set).

## AI transparency

Every generated deliverable carries the label « Généré par IA — à valider par des experts humains » (EU AI Act spirit, art. 50).

## Icon assignments (ringed family in the War Room)

| Use | Icon (`BrandIcon name`) | Source in the brand library |
|---|---|---|
| Coordinator (Associé·e IA de confiance) | `orchestration` | Business Automation / Process Optimization |
| Juriste AI Act | `governance` | Data-Driven Intelligence / Data Governance |
| Expert·e RGPD | `dataProtection` | Ensure 360° Enterprise Resilience / Protect Your Data… |
| Expert·e Cyber | `trustCyber` | Strategic domains / Trust & Cybersecurity |
| Architecte Cloud | `sovereignCloud` | Distributed Cloud / Sovereign Cloud |
| Auditeur·rice | `audit` | Others / Audit |
| Organisation (bank) | `financialServices` | Industries / Financial Services |
| Mémoire de l'organisation | `dataHouse` | Data-Driven Intelligence / Data House in Order |
| Écarts / risques | `riskManagement` | Others / Risk management |
| Feuille de route | `process` | Others / Process |
| Budget | `finance` | Others / Finance |
| Validation humaine | `keyStakeholder` | Others / Key stakeholder |
| AI / hero | `ai` | Others / AI |
| Verdict GO / sous conditions / NO-GO (ringless status family, verdict banner only) | `statusOnTrack` / `statusAtRisk` / `statusCritical` | Project status |

Files: `components/brand-icons.tsx` (React, `<BrandIcon name size tone />`), `public/brand/icons/*.svg`,
`public/brand/icons/png/<name>-{grey,red,white}.png` (256 px, transparent — used by the Word dossier).
