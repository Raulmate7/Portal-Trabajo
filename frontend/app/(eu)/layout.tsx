import type { Metadata, Viewport } from "next";
import BaseDocumentShell, {
  baseViewport,
  createBaseMetadata,
} from "@/components/BaseDocumentShell";

export const viewport: Viewport = baseViewport;
export const metadata: Metadata = createBaseMetadata("eu");

export default function EuRootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <BaseDocumentShell locale="eu">{children}</BaseDocumentShell>;
}
