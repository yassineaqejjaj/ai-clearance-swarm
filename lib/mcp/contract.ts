/**
 * Contract for the synthetic "registre-ia" system (stretch goal S5).
 * One source of truth for the tool surface, used by:
 *  - app/api/mcp/route.ts — a real MCP server (Streamable HTTP, JSON-RPC 2.0) for Managed Agents / any MCP client;
 *  - lib/engines/direct.ts — the same tools offered as client tools to the specialists (no public URL needed).
 * Implementation (data + handlers): lib/mcp/registry.ts exports `callRegistryTool`.
 * All data is FICTITIOUS.
 */

export const MCP_SERVER_NAME = "registre-ia";

export interface RegistryToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, { type: "string"; description: string; enum?: string[] }>;
    required: string[];
    additionalProperties: false;
  };
}

export const REGISTRY_TOOLS: RegistryToolDefinition[] = [
  {
    name: "rechercher_precedents",
    description:
      "Recherche dans l'historique des décisions du comité IA de l'organisation (et des précédents anonymisés du cabinet) les dossiers comparables : verdict, qualification AI Act, conditions imposées.",
    input_schema: {
      type: "object",
      properties: {
        organisation: { type: "string", description: "Nom de l'organisation, ex. « Banque Hexagone »." },
        requete: { type: "string", description: "Mots-clés : cas d'usage, technologie, qualification (ex. « scoring crédit »)." },
      },
      required: ["organisation", "requete"],
      additionalProperties: false,
    },
  },
  {
    name: "registre_fournisseurs",
    description:
      "Consulte le registre d'informations DORA de l'organisation : statut contractuel d'un prestataire TIC (région d'hébergement, clauses art. 30, stratégie de sortie, criticité).",
    input_schema: {
      type: "object",
      properties: {
        organisation: { type: "string", description: "Nom de l'organisation." },
        fournisseur: { type: "string", description: "Nom ou catégorie du prestataire (ex. « fournisseur LLM »)." },
      },
      required: ["organisation", "fournisseur"],
      additionalProperties: false,
    },
  },
  {
    name: "inventaire_ia",
    description:
      "Liste les systèmes d'IA déjà recensés par l'organisation (inventaire AI Act) avec leur qualification, leur statut et leur responsable.",
    input_schema: {
      type: "object",
      properties: {
        organisation: { type: "string", description: "Nom de l'organisation." },
        filtre: { type: "string", description: "Filtre facultatif (domaine, qualification, mot-clé). Chaîne vide pour tout lister." },
      },
      required: ["organisation", "filtre"],
      additionalProperties: false,
    },
  },
];

export type RegistryToolName = "rechercher_precedents" | "registre_fournisseurs" | "inventaire_ia";

export interface RegistryToolResult {
  /** Text returned to the model (French, compact, factual). */
  text: string;
  /** One-line summary for the War Room (mcp.call event). */
  summary: string;
  isError: boolean;
}
