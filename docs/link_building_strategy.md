# Estrategia de Link Building y Autoridad Orgánica — Portal Trabajo IT

Este documento define la estrategia ética y sostenible de adquisición de menciones y enlaces (backlinks) para `portalempleoit.com`, orientada a fortalecer la autoridad de dominio con datos verificados, herramientas embebibles y cumplimiento estricto de las políticas contra spam de enlaces de Google.

---

## 1. Activos Linkbait Reales del Portal

Antes de cualquier campaña de outreach, el enlace de destino debe apuntar siempre a URLs canónicas activas y útiles:

| Activo | URL Canónica | Valor Diferencial |
| :--- | :--- | :--- |
| Calculadora y Bandas Salariales | `https://portalempleoit.com/salarios` | Percentiles P25 / P50 / P75 calculados en EUR anuales reales. |
| Informe Anual del Mercado IT | `https://portalempleoit.com/informe-mercado-it` | Resumen ejecutivo, demanda por stack y evolución de teletrabajo. |
| Artículo Pilar de Mercado | `https://portalempleoit.com/blog/mercado-laboral-it-espana-2026` | Análisis editorial citable por periodistas y blogs técnicos. |
| Widget Embebible Gratuito | `https://portalempleoit.com/herramientas/widget-empleo` | Badge SVG / iframe con vacantes en vivo por tecnología y ciudad. |
| Dataset Abierto (`CC-BY-4.0`) | `https://portalempleoit.com/llms-full.txt` | Tabla estructurada abierta para investigadores, periodistas y motores IA. |

> **Atribución y licencia (`CC-BY-4.0`):** Cualquier reutilización de tablas o percentiles del informe o de `/llms-full.txt` está permitida de forma gratuita citando explícitamente a `Portal Trabajo IT (https://portalempleoit.com)` con enlace atribuible.

---

## 2. Política Anti-Link-Scheme (Cumplimiento Google Search)

Para proteger el dominio frente a penalizaciones manuales o algorítmicas:

- **Prohibidos los intercambios recíprocos forzados** (*"te pongo un enlace si me pones un enlace"*). Los recursos gratuitos (widget, dataset, calculadora) se ofrecen sin obligación de enlace de vuelta.
- **Sin compra de enlaces ni granjas de reseñas.** Cualquier colaboración comercial o patrocinio que incluya enlace debe usar obligatoriamente `rel="sponsored"` (o `rel="nofollow"`).
- **Textos ancla naturales:** Priorizar marca (`Portal Trabajo IT`) o descripción editorial natural (`informe salarial IT en España`), nunca *exact-match* repetitivo artificial.

---

## 3. Canales de Difusión y Convención UTM

Usa siempre UTMs consistentes para medir atribución real en analítica sin contaminar URLs canónicas:

- Prensa y medios tech: `?utm_source=outreach&utm_medium=pr&utm_campaign=informe_salarios`
- Bootcamps, universidades y asociaciones: `?utm_source=outreach&utm_medium=bootcamp&utm_campaign=recursos_carrera`
- Comunidades de desarrollo: `?utm_source=community&utm_medium=referral&utm_campaign=salarios`

### A. Prensa y Medios Tecnológicos
- Compilar cifras reales con `backend/generate_market_report.py` (cero PII, solo agregados estadísticos).
- Compartir el [Informe de Mercado IT](https://portalempleoit.com/informe-mercado-it?utm_source=outreach&utm_medium=pr&utm_campaign=informe_salarios) y el [Dataset abierto CC-BY-4.0](https://portalempleoit.com/llms-full.txt) con redactores de tecnología, economía laboral y RR.HH.

### B. Bootcamps, Universidades y Escuelas Técnicas
- Ofrecer de forma gratuita y **sin contraprestación obligatoria** la [Calculadora de Salarios IT](https://portalempleoit.com/salarios?utm_source=outreach&utm_medium=bootcamp&utm_campaign=recursos_carrera) y el [Widget de Empleo](https://portalempleoit.com/herramientas/widget-empleo?utm_source=outreach&utm_medium=bootcamp&utm_campaign=widget_it) para que sus departamentos de salidas profesionales los valoren editorialmente.

### C. Comunidades de Programación
- Participar aportando datos reales verificables (sin spam ni enlaces masivos) en comunidades hispanohablantes de desarrollo cuando se soliciten referencias salariales o información de contratación remota (`/trabajo-remoto`).

---

## 4. Plantillas de Pitch (Email Outreach)

### A. Periodistas y Medios
> **Asunto**: Datos reales de salarios IT en España (P25–P75) — Licencia abierta CC-BY-4.0
>
> Hola [Nombre],
>
> Acabamos de publicar la actualización del [Informe de Mercado IT](https://portalempleoit.com/informe-mercado-it?utm_source=outreach&utm_medium=pr&utm_campaign=informe_salarios) con datos agregados de ofertas activas en España normalizadas en EUR brutos anuales.
>
> También dispones de la tabla estructurada en abierto bajo licencia **CC-BY-4.0** en https://portalempleoit.com/llms-full.txt para consulta o verificación rápida.
>
> Si te resulta útil para algún artículo, puedes citar los datos libremente mencionando la fuente. Quedo a tu disposición si necesitas algún corte agregado adicional.
>
> Un saludo,  
> [Nombre] — Portal Trabajo IT

### B. Bootcamps y Carreras Universitarias
> **Asunto**: Recurso gratuito de salarios y vacantes IT para alumnado de [Centro]
>
> Hola [Nombre],
>
> Desde Portal Trabajo IT mantenemos dos recursos públicos gratuitos pensados para perfiles junior y alumnado en transición al sector tech:
>
> - Calculadora de rangos salariales reales: https://portalempleoit.com/salarios?utm_source=outreach&utm_medium=bootcamp&utm_campaign=recursos_carrera
> - Widget embebible de vacantes actualizadas: https://portalempleoit.com/herramientas/widget-empleo?utm_source=outreach&utm_medium=bootcamp&utm_campaign=widget_it
>
> No requiere registro ni ninguna contraprestación: si consideráis que aporta valor editorial en vuestra guía de orientación laboral, podéis compartirlo libremente con vuestros alumnos.
>
> Un saludo cordial,  
> [Nombre] — Portal Trabajo IT
