import type { Metadata } from "next";
import "./globals.css";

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
      <body>{children}</body>
    </html>
  );
}
