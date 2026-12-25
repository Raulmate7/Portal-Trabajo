// Estructura de Pillar Pages y Clusters de Contenido del Blog
// Cada pillar page es un artículo "paraguas" que enlaza a los artículos satélite del mismo tema.
import { isNewsPost } from './blog-helpers';

export interface BlogCluster {
  id: string;
  pillarSlug: string;        // slug del artículo pilar principal
  pillarTitle: string;       // título visible del pilar
  topic: string;             // tema general del cluster
  emoji: string;
  description: string;
  hubHref: string;
  hubLabel: string;
  slugs: string[];           // slugs de los artículos satélite de este cluster
}

export const BLOG_CLUSTERS: BlogCluster[] = [
  {
    id: 'carrera-it',
    pillarSlug: 'negociar-salario-oferta-empleo-tech',
    pillarTitle: 'Guía completa para tu carrera en IT',
    topic: 'Carrera y Empleo IT',
    emoji: '🚀',
    description: 'Todo lo que necesitas saber para encontrar trabajo, negociar tu salario y crecer profesionalmente en el sector tecnológico en España.',
    hubHref: '/trabajos/informatica-tecnologia',
    hubLabel: 'Explorar vacantes IT',
    slugs: [
      'negociar-salario-oferta-empleo-tech',
      'portfolio-programador-github-2026',
      'trabajo-freelance-programador-espana',
      'cv-programador-espana-2026',
      'linkedin-programador-optimizar-perfil',
      'entrevista-conductual-comportamiento-tech',
    ]
  },
  {
    id: 'formacion-cloud',
    pillarSlug: 'certificaciones-cloud-aws-azure-gcp',
    pillarTitle: 'Certificaciones y Formación Cloud',
    topic: 'Formación y Certificaciones',
    emoji: '🎓',
    description: 'Las mejores certificaciones de AWS, Azure y GCP, cursos recomendados y cómo planificar tu carrera en cloud.',
    hubHref: '/certificaciones',
    hubLabel: 'Guías de certificaciones',
    slugs: [
      'certificaciones-cloud-aws-azure-gcp',
      'salario-devops-cloud-espana-2026',
      'bootcamp-programacion-espana-merece-pena',
      'aprender-programar-online-gratis',
    ]
  },
  {
    id: 'mercado-laboral',
    pillarSlug: 'mercado-laboral-it-espana-2026',
    pillarTitle: 'Mercado Laboral IT en España',
    topic: 'Análisis de Mercado',
    emoji: '📊',
    description: 'Análisis del estado del empleo tecnológico en España: salarios, teletrabajo, tecnologías más demandadas y perspectivas de futuro.',
    hubHref: '/salarios',
    hubLabel: 'Calculadora salarial IT',
    slugs: [
      'mercado-laboral-it-espana-2026',
      'salario-programador-espana-2026',
      'teletrabajo-programadores-espana',
      'ciudades-empleo-tech-espana',
    ]
  },
];

export function classifyPostCluster(slug: string, title = '', explicitClusterId?: string | null): BlogCluster {
  if (explicitClusterId) {
    const byId = BLOG_CLUSTERS.find((c) => c.id === explicitClusterId);
    if (byId) return byId;
  }
  const bySlug = BLOG_CLUSTERS.find((c) => c.slugs.includes(slug));
  if (bySlug) return bySlug;

  const text = `${slug} ${title}`.toLowerCase();
  if (/\b(aws|azure|gcp|cloud|kubernetes|docker|devops|terraform|certific|bootcamp|aprender|curso)\b/i.test(text)) {
    return BLOG_CLUSTERS[1];
  }
  if (/\b(salari|sueldo|mercado|tendenci|remoto|ciudad|madrid|barcelona|estadistic|informe)\b/i.test(text)) {
    return BLOG_CLUSTERS[2];
  }
  return BLOG_CLUSTERS[0];
}

/**
 * Dado el slug de un artículo, devuelve el cluster al que pertenece.
 */
export function getClusterBySlug(slug: string, title = '', explicitClusterId?: string | null): BlogCluster | undefined {
  return classifyPostCluster(slug, title, explicitClusterId);
}

/**
 * Combina artículos estáticos y dinámicos del mismo cluster (sin huérfanos en blog_posts).
 */
export function getRelatedPostsForCluster<T extends { slug: string; title: string; excerpt?: string; clusterId?: string | null }>(
  currentSlug: string,
  allPosts: T[],
  maxItems = 3,
  explicitClusterId?: string | null
): Array<T & { cluster: BlogCluster }> {
  const currentPost = allPosts.find((p) => p.slug === currentSlug);
  const cluster = classifyPostCluster(currentSlug, currentPost?.title || '', explicitClusterId ?? currentPost?.clusterId);
  return allPosts
    .filter((p) => p.slug !== currentSlug && !isNewsPost(p))
    .filter((p) => classifyPostCluster(p.slug, p.title, p.clusterId).id === cluster.id)
    .slice(0, maxItems)
    .map((p) => ({ ...p, cluster }));
}

/**
 * Dado el slug de un artículo, devuelve los slugs de los artículos relacionados del mismo cluster
 * (excluyendo el propio artículo), limitado a maxItems.
 */
export function getRelatedClusterSlugs(slug: string, maxItems = 3): string[] {
  const cluster = getClusterBySlug(slug);
  if (!cluster) return [];
  return cluster.slugs.filter(s => s !== slug).slice(0, maxItems);
}
