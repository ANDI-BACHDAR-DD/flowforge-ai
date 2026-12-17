import { Clock, Globe, Mail, Sparkles, Split, Webhook, type LucideIcon } from "lucide-react";
import type { SVGProps } from "react";
import { isTrigger, type NodeType } from "@/lib/workflow/definition";
import { HALF } from "./track";

export const icons: Record<NodeType, LucideIcon> = {
  WEBHOOK_TRIGGER: Webhook, CRON_TRIGGER: Clock, HTTP_REQUEST: Globe, AI_TRANSFORM: Sparkles, IF_ELSE: Split, SEND_EMAIL: Mail,
};

/** One meaning per colour, everywhere a run is drawn. */
export const colors = { idle: "#14233c", SUCCESS: "#15713f", FAILED: "#bd271e", SKIPPED: "#bcc8d6" };

/** A tick or a cross, so the result never depends on colour alone. */
export const StatusBadge = ({ status, above }: { status: "SUCCESS" | "FAILED"; above?: boolean }) => (
  <g transform={above ? "translate(0 -27)" : "translate(19 -19)"}>
    <circle r={9} fill="#ffffff" stroke={colors[status]} strokeWidth={2} />
    <path d={status === "SUCCESS" ? "M-4 0.5l3 3 5-6" : "M-3-3l6 6M3-3l-6 6"} fill="none" stroke={colors[status]} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
  </g>
);

/** Circle for triggers, diamond for a decision, square for an action. Drawn around 0,0. */
export function Plate({ type, ...props }: { type: NodeType } & SVGProps<SVGElement>) {
  const shape = props as SVGProps<SVGRectElement & SVGCircleElement>;
  if (isTrigger(type)) return <circle r={HALF} {...shape} />;
  if (type === "IF_ELSE") return <rect x={-18} y={-18} width={36} height={36} rx={3} transform="rotate(45)" {...shape} />;
  return <rect x={-HALF + 1} y={-HALF + 1} width={44} height={44} rx={6} {...shape} />;
}

/** A step on its own, for lists and headings. */
export function NodeIcon({ type, className }: { type: NodeType; className?: string }) {
  const Icon = icons[type];
  return (
    <svg viewBox="-26 -26 52 52" className={className} aria-hidden>
      <Plate type={type} fill="#14233c" />
      <Icon x={-11} y={-11} width={22} height={22} color="#ffffff" />
    </svg>
  );
}
