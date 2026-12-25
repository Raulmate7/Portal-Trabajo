import type { Metadata, Viewport } from "next";
import BaseDocumentShell, {
  baseViewport,
  createBaseMetadata,
} from "@/components/BaseDocumentShell";

export const viewport: Viewport = baseViewport;
export const metadata: Metadata = createBaseMetadata("ca");

export default function CaRootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <BaseDocumentShell locale="ca">{children}</BaseDocumentShell>;
}
