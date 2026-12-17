"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const items = [["/workflows", "Workflow"], ["/runs", "Riwayat"], ["/secrets", "Kredensial"], ["/settings", "Pengaturan"]] as const;

export function AppNav() {
  const path = usePathname();
  return (
    <nav aria-label="Utama" className="order-last -mx-2 flex w-full justify-between sm:order-none sm:mx-0 sm:w-auto sm:gap-1">
      {items.map(([href, label]) => {
        const active = path.startsWith(href);
        return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("border-b-4 border-transparent px-2 py-3.5 text-[0.9375rem] font-medium sm:px-2.5 sm:text-base text-[#c3cfe0] hover:text-white", active && "border-brand text-white")}>{label}</Link>;
      })}
    </nav>
  );
}
