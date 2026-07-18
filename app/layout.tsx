import type { Metadata } from "next";
import "./globals.css";
import AppShell from "../components/AppShell";

export const metadata: Metadata = {
  title: "SAP Code Agents",
  description:
    "Evidence-tiered analysis of custom ABAP codebases for S/4HANA migration pre-studies",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body style={{ backgroundColor: "#F6F4F1" }}>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
