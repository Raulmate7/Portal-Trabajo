import type { Metadata, Viewport } from "next";
import BaseDocumentShell, {
  baseViewport,
  createBaseMetadata,
} from "@/components/BaseDocumentShell";

export const viewport: Viewport = baseViewport;
export const metadata: Metadata = createBaseMetadata("en");

export default function EnRootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <BaseDocumentShell locale="en">{children}</BaseDocumentShell>;
}
