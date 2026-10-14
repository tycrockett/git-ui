// npx esbuild src/services/whiteboard/names.check.ts --bundle --platform=node --format=esm --outfile=/tmp/wbnames.mjs && node /tmp/wbnames.mjs
import assert from "node:assert/strict";
import { NAME_PATTERNS, mergeCandidates, rankCandidates } from "./names";
import type { OntologyType } from "../ontology/types";

const names = (kind: OntologyType, line: string) =>
  (NAME_PATTERNS[kind] ?? []).flatMap((p) => [...line.matchAll(new RegExp(p.source, (p.flags || "") + "g"))].map((m) => m[1]));

const cases: Array<[OntologyType, string, string]> = [
  ["db_table", "CREATE TABLE IF NOT EXISTS public.users (", "users"],
  ["db_table", "create table `orders` (", "orders"],
  ["db_table", 'export const invoices = pgTable("invoices", {', "invoices"],
  ["db_table", '    __tablename__ = "members"', "members"],
  ["db_table", "model Payout {", "Payout"],
  ["db_table", "  await knex.schema.createTable('ledger', (t) => {", "ledger"],
  ["database", "CREATE DATABASE benefits;", "benefits"],
  ["trigger", "CREATE OR REPLACE TRIGGER touch_updated_at", "touch_updated_at"],
  ["api_endpoint", 'router.post("/transactions/:id", handler)', "/transactions/:id"],
  ["api_endpoint", "@app.get('/health')", "/health"],
  ["function", "export async function loadCandidates(dir) {", "loadCandidates"],
  ["function", "export const flushBoard = (id) => {", "flushBoard"],
  ["function", "def compute_quote(self):", "compute_quote"],
  ["function", "func (s *Server) Handle(w http.ResponseWriter) {", "Handle"],
  ["function", "pub async fn spawn_worker() {", "spawn_worker"],
  ["service", "export class BillingService {", "BillingService"],
  ["worker", "export class PayoutWorker extends Base {", "PayoutWorker"],
  ["worker", "const w = new Worker('emails', processor)", "emails"],
  ["model", "export interface BoardMeta {", "BoardMeta"],
  ["model", "class Member(db.Model):", "Member"],
  ["ui_surface", "export function WhiteboardTab({ tab }) {", "WhiteboardTab"],
  ["ui_surface", "const PrStatusBox = (props) => {", "PrStatusBox"],
  ["event", "bus.emit('invoice.paid', payload)", "invoice.paid"],
  ["queue", "const q = new Queue('payouts')", "payouts"],
  ["scheduled_job", 'cron.schedule("0 3 * * *", run)', "0 3 * * *"],
  ["config", "const url = process.env.DATABASE_URL;", "DATABASE_URL"],
  ["config", "STRIPE_KEY=sk_test", "STRIPE_KEY"],
  ["config", "os.environ.get('SENTRY_DSN')", "SENTRY_DSN"],
  ["variable", "export const MAX_REVISIONS = 20;", "MAX_REVISIONS"],
  ["external_api", 'fetch("https://api.stripe.com/v1/charges")', "api.stripe.com"],
  ["external_vendor", '    "@excalidraw/excalidraw": "^0.18.1",', "@excalidraw/excalidraw"],
];
for (const [kind, line, want] of cases) assert.ok(names(kind, line).includes(want), `${kind}: ${line} -> ${names(kind, line)}`);

assert.deepEqual(names("function", "const x = foo(bar);"), []);
assert.deepEqual(names("ui_surface", "export function helper() {"), []);
assert.deepEqual(names("variable", "export const flushBoard = 1"), []);

const merged = mergeCandidates([{ name: "users", source: "ontology" }], [{ name: "users", source: "code" }, { name: "orders", source: "code" }]);
assert.deepEqual(merged.map((c) => c.source), ["ontology", "code"]);
assert.equal(rankCandidates([{ name: "orders", source: "code" }, { name: "user_roles", source: "code" }, { name: "users", source: "code" }], "use")[0].name, "user_roles");

console.log("names.check ok");
