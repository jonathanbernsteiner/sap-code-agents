import type { Metadata } from "next";
import "./globals.css";
import { PRODUCT_DESCRIPTION } from "../lib/config";

export const metadata: Metadata = {
  title: "SAP Code Agents",
  description: PRODUCT_DESCRIPTION,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body style={{ backgroundColor: "#F6F4F1" }}>{children}</body>
    </html>
  );
}
