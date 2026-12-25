import type { Metadata, Viewport } from "next";
import BaseDocumentShell, {
  baseViewport,
  createBaseMetadata,
} from "@/components/BaseDocumentShell";

export const viewport: Viewport = baseViewport;
export const metadata: Metadata = createBaseMetadata("es");

export default function EsRootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <BaseDocumentShell locale="es">{children}</BaseDocumentShell>;
}
