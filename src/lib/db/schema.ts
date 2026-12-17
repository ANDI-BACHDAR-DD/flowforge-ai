import { boolean, integer, jsonb, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { WorkflowDefinition } from "@/lib/workflow/definition";

// Typed mirror of supabase/migrations, which stays the source of truth for constraints and policies.

const flowforge = pgSchema("flowforge");

export const memberRole = flowforge.enum("member_role", ["OWNER", "MEMBER"]);
export const runTrigger = flowforge.enum("run_trigger", ["WEBHOOK", "CRON", "REPLAY", "MANUAL_TEST"]);
export const runStatus = flowforge.enum("run_status", ["PENDING", "RUNNING", "SUCCESS", "FAILED"]);
export const stepStatus = flowforge.enum("step_status", ["SUCCESS", "FAILED", "SKIPPED"]);
export type RunTrigger = (typeof runTrigger.enumValues)[number];
export type RunStatus = (typeof runStatus.enumValues)[number];
export type StepStatus = (typeof stepStatus.enumValues)[number];

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

const id = () => uuid("id").primaryKey().defaultRandom();
const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at("created_at").notNull().defaultNow();

export const profiles = flowforge.table("profiles", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull(),
  fullName: text("full_name").notNull(),
  createdAt: createdAt(),
});

export const workspaces = flowforge.table("workspaces", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  ownerId: uuid("owner_id").notNull(),
  isDemo: boolean("is_demo").notNull().default(false),
  demoResetAt: at("demo_reset_at"),
  createdAt: createdAt(),
});

export const members = flowforge.table("workspace_members", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  role: memberRole("role").notNull().default("MEMBER"),
  createdAt: createdAt(),
});

export const secrets = flowforge.table("secrets", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull(),
  keyName: text("key_name").notNull(),
  encryptedValue: text("encrypted_value").notNull(),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const workflows = flowforge.table("workflows", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  webhookToken: text("webhook_token").notNull(),
  cronExpression: text("cron_expression"),
  qstashScheduleId: text("qstash_schedule_id"),
  isActive: boolean("is_active").notNull().default(false),
  definition: jsonb("definition").$type<WorkflowDefinition>().notNull(),
  listeningUntil: at("listening_until"),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const runs = flowforge.table("execution_runs", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull(),
  workflowId: uuid("workflow_id").notNull(),
  triggerType: runTrigger("trigger_type").notNull(),
  triggerPayload: jsonb("trigger_payload").$type<Json>().notNull(),
  definition: jsonb("definition").$type<WorkflowDefinition>().notNull(),
  status: runStatus("status").notNull().default("PENDING"),
  replayOf: uuid("replay_of"),
  errorSummary: text("error_summary"),
  createdAt: createdAt(),
  startedAt: at("started_at"),
  completedAt: at("completed_at"),
  leaseUntil: at("lease_until"),
});

export const steps = flowforge.table("execution_steps", {
  id: id(),
  workspaceId: uuid("workspace_id").notNull(),
  runId: uuid("run_id").notNull(),
  nodeId: text("node_id").notNull(),
  nodeType: text("node_type").notNull(),
  nodeLabel: text("node_label").notNull(),
  status: stepStatus("status").notNull(),
  inputData: jsonb("input_data").$type<Json>(),
  outputData: jsonb("output_data").$type<Json>(),
  errorMessage: text("error_message"),
  durationMs: integer("duration_ms").notNull().default(0),
  executedAt: at("executed_at").notNull().defaultNow(),
});
