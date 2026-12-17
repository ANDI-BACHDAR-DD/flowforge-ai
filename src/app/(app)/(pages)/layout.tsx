import type { ReactNode } from "react";

/** The centred column for ordinary pages. The editor sits outside it and uses the whole window. */
export default function PagesLayout({ children }: { children: ReactNode }) {
  return <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">{children}</main>;
}
