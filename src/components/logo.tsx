import Link from "next/link";
import { cn } from "@/lib/utils";

/** A set of points: the track that is set, and the one that is not. */
export const Logo = ({ href = "/", className }: { href?: string; className?: string }) => (
  <Link href={href} className={cn("inline-flex items-center gap-2 text-xl font-bold [font-stretch:112%]", className)}>
    <svg viewBox="0 0 28 28" className="size-7" aria-hidden>
      <rect width="28" height="28" rx="5" fill="#f6ba0a" />
      <path d="M3 18h8l7-8h7" fill="none" stroke="#14233c" strokeWidth="4" />
      <path d="M15 18h10" stroke="#14233c" strokeOpacity=".35" strokeWidth="4" />
    </svg>
    FlowForge
  </Link>
);
