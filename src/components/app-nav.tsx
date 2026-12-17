"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const items = [["/workflows", "Workflow"], ["/secrets", "Kredensial"], ["/settings", "Pengaturan"]] as const;

export function AppNav() {
  const path = usePathname();
  return (
    <nav aria-label="Utama" className="order-last -mx-3 flex w-full gap-1 sm:order-none sm:mx-0 sm:w-auto">
      {items.map(([href, label]) => {
        const active = path.startsWith(href);
        return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("border-b-4 border-transparent px-3 py-3.5 font-medium text-[#c3cfe0] hover:text-white", active && "border-brand text-white")}>{label}</Link>;
      })}
    </nav>
  );
}
