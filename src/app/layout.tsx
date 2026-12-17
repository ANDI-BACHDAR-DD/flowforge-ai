import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

const site = process.env.APP_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
const description = "Sambungkan webhook, AI, cabang logika, dan email menjadi satu alur kerja, lalu lihat jejak setiap eksekusinya.";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "FlowForge AI: otomasi alur kerja visual", template: "%s | FlowForge AI" },
  description,
  openGraph: { type: "website", locale: "id_ID", siteName: "FlowForge AI", description },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="id"><body>{children}</body></html>;
}
