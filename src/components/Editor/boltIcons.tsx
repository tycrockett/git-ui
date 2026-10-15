import {
  Broadcast,
  BracketsCurly,
  Browser,
  Buildings,
  Clock,
  Cloud,
  Columns,
  Cube,
  Database,
  File,
  FlowArrow,
  Function as FunctionIcon,
  GearSix,
  Globe,
  Handshake,
  HardDrives,
  Hash,
  Lightning,
  LightningSlash,
  Queue,
  Scales,
  SignIn,
  Sparkle,
  Table,
  ToggleRight,
  UserCircle,
  type Icon,
} from "@phosphor-icons/react";
import type { OntologyType } from "../../services/ontology/types";

// The icon says what kind of software thing this is; the name says what it means in
// this project. One table so the canvas and the sidebar cannot disagree.
export const TYPE_ICONS: Record<OntologyType, Icon> = {
  domain: Globe,
  capability: Sparkle,
  workflow: FlowArrow,
  business_entity: Cube,
  business_rule: Scales,
  service: Buildings,
  function: FunctionIcon,
  api_endpoint: SignIn,
  event: Broadcast,
  queue: Queue,
  trigger: Lightning,
  scheduled_job: Clock,
  worker: GearSix,
  ui_surface: Browser,
  database: Database,
  db_table: Table,
  db_column: Columns,
  model: BracketsCurly,
  variable: Hash,
  cache: LightningSlash,
  file: File,
  external_vendor: Handshake,
  external_api: Cloud,
  config: ToggleRight,
  infrastructure: HardDrives,
  human_role: UserCircle,
};

const KIND_ALIASES: Record<string, OntologyType> = {
  table: "db_table",
  endpoint: "api_endpoint",
  component: "ui_surface",
  column: "db_column",
  job: "scheduled_job",
  vendor: "external_vendor",
};

export function kindIcon(kind?: string): Icon | undefined {
  const k = kind?.trim().toLowerCase();
  if (!k) return undefined;
  return TYPE_ICONS[k as OntologyType] ?? TYPE_ICONS[KIND_ALIASES[k]];
}
