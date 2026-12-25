import { getUdemyUrl } from "@/lib/affiliates";
import TrackedAffiliateLink from "@/components/TrackedAffiliateLink";

const CV_BUILDER_LINK =
  (process.env.NEXT_PUBLIC_CV_AFFILIATE_URL || "").trim() ||
  getUdemyUrl("https://www.udemy.com/courses/search/?q=curriculum+entrevista+it", "course_affiliate_cv", "course_affiliate_cv");

const getUdemyLink = (techKey: string | null) => {
  if (!techKey) {
    return getUdemyUrl("https://www.udemy.com/courses/search/?q=programacion", "course_affiliate_cta", "course_affiliate_cta");
  }

  // Mapear claves a términos de búsqueda más específicos y optimizados para Udemy
  const terms: Record<string, string> = {
    python: "python data science machine learning",
    react: "react nodejs fullstack",
    java: "java spring backend",
    data: "data analytics sql",
    devops: "devops kubernetes aws docker"
  };

  const searchQuery = terms[techKey] || techKey;
  return getUdemyUrl(`https://www.udemy.com/courses/search/?q=${encodeURIComponent(searchQuery)}`, "course_affiliate_cta", "course_affiliate_cta");
};

const COURSE_MAP: Record<string, { name: string; emoji: string; desc: string }> = {
  python:   { name: "Cursos de Data Science y Machine Learning", emoji: "🤖", desc: "Explora cursos online de Python y AI en Udemy a tu ritmo." },
  react:    { name: "Cursos de Desarrollo Fullstack (React y Node.js)", emoji: "⚛️", desc: "Encuentra formación práctica en React, TypeScript y Node.js en Udemy." },
  java:     { name: "Cursos de Desarrollo Backend (Java / Spring)", emoji: "☕", desc: "Refuerza tus habilidades en Spring Boot, APIs y microservicios con Udemy." },
  data:     { name: "Cursos de Data Analytics y SQL", emoji: "📊", desc: "Aprende SQL, Python y visualización de datos con proyectos reales en Udemy." },
  devops:   { name: "Cursos de Cloud & DevOps (AWS, Docker, K8s)", emoji: "☁️", desc: "Fórmate en contenedores, CI/CD e infraestructuras cloud en Udemy." },
};

const DEFAULT_COURSE = { 
  name: "Cursos recomendados de desarrollo software", 
  emoji: "🚀", 
  desc: "Actualiza tu stack técnico con cursos online prácticos en Udemy." 
};

export default function CourseAffiliate({ title }: { title: string }) {
  const titleLower = title.toLowerCase();

  const matchedKey = Object.keys(COURSE_MAP).find((key) =>
    titleLower.includes(key)
  );

  const course = matchedKey ? COURSE_MAP[matchedKey] : DEFAULT_COURSE;
  const bootcampLink = getUdemyLink(matchedKey || null);

  return (
    <div className="mt-8 space-y-3.5">
      {/* Recurso Formativo Editorial Nativo */}
      <div className="relative overflow-hidden p-5 sm:p-6 ledger-card">
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-[var(--status-amber)]" />

        <div className="relative z-10">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 mb-3 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] border border-[var(--border-subtle)] text-[var(--status-amber)] font-mono text-[13px] font-medium uppercase tracking-wider">
            [CURSO] · Patrocinado · Udemy
          </div>

          <h3 className="text-[var(--text-primary)] font-medium text-base sm:text-lg mb-1.5 tracking-tight">
            {course.name}
          </h3>

          <p className="text-[var(--text-secondary)] text-[14px] mb-4 max-w-xl leading-relaxed">
            {course.desc} Formación orientada a los requisitos técnicos más demandados para este perfil.
          </p>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[var(--border-subtle)]">
            <p className="font-mono text-[13px] text-[var(--text-muted)]">
              Enlace afiliado de Udemy · Sin coste adicional
            </p>
            <TrackedAffiliateLink
              href={bootcampLink}
              provider="udemy"
              trackingId={`course_affiliate_${matchedKey || 'default'}`}
              className="btn-secondary min-h-[44px] inline-flex justify-center items-center gap-1.5 text-[14px] font-medium px-4 shrink-0"
            >
              Ver programa formativo →
            </TrackedAffiliateLink>
          </div>
        </div>
      </div>

      {/* Recurso Secundario */}
      <div className="relative overflow-hidden ledger-card flex flex-col sm:flex-row sm:items-center justify-between p-4 pl-5 gap-3">
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-[var(--status-amber)]" />
        <div className="min-w-0">
          <span className="inline-block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--status-amber)] bg-[var(--status-amber-tint)] border border-[var(--border-subtle)] px-2 py-0.5 rounded-[var(--r-sm)] mb-1.5">
            [CURSO] · Patrocinado · Afiliado
          </span>
          <h4 className="text-[var(--text-primary)] font-medium text-[15px]">¿Quieres reforzar tu perfil técnico?</h4>
          <p className="text-[var(--text-secondary)] text-[13px]">Explora cursos de preparación técnica y entrevistas en Udemy.</p>
        </div>
        <TrackedAffiliateLink
          href={CV_BUILDER_LINK}
          provider="udemy"
          trackingId="course_affiliate_cv"
          className="btn-secondary min-h-[44px] inline-flex items-center justify-center px-4 text-[14px] font-medium whitespace-nowrap shrink-0"
        >
          Ver cursos →
        </TrackedAffiliateLink>
      </div>
    </div>
  );
}
