import type { Metadata } from "next";
import { Pixelify_Sans } from "next/font/google";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Providers } from "./providers";
import { DeviceShell } from "@/components/DeviceShell";
import { DitherDefs } from "@/components/desk/Objects";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";

const pixel = Pixelify_Sans({ subsets: ["latin"], variable: "--font-pixel" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_NAME, template: `%s · ${SITE_NAME}` },
  description: "An AI agent that turns one sentence into a ready-to-sign swap, bridge or futures order across 20+ chains.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} ${pixel.variable}`}>
      <body>
        <DitherDefs />
        <Providers>
          <DeviceShell>{children}</DeviceShell>
        </Providers>
      </body>
    </html>
  );
}
