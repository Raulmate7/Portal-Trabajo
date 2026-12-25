import { permanentRedirect } from 'next/navigation';

/**
 * R3-M06-028: Ruta heredada consolidada hacia /trabajos/[sector]/empresas
 * (también redirigida con 301 en next.config.ts).
 */
export default async function EmpleadoresRedirectPage({
  params,
}: {
  params: Promise<{ sector: string }>;
}) {
  const { sector } = await params;
  const safeSector = String(sector || 'informatica-tecnologia').toLowerCase().replace(/[^a-z0-9-]/g, '');
  permanentRedirect(`/trabajos/${safeSector || 'informatica-tecnologia'}/empresas`);
}
