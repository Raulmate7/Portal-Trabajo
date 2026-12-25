import { redactSensitiveValues } from './securityLogger';

export type FindingDomain = 'security' | 'legal';
export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type FindingComplexity = 'low' | 'medium' | 'high';
export type FindingStatus = 'open' | 'resolved' | 'accepted_risk' | 'false_positive';
export type FindingActionType = 'resolve' | 'accept_risk' | 'false_positive' | 'reopen';

export interface SecurityLegalFinding {
  id: number;
  fingerprint: string;
  agent_key: string;
  domain: FindingDomain;
  check_id: string;
  target: string;
  severity: FindingSeverity;
  complexity: FindingComplexity;
  status: FindingStatus;
  title: string;
  details: Record<string, any> | null;
  remediation: string | null;
  occurrences: number;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  resolution_note: string | null;
}

export interface ValidatedFindingAction {
  action: FindingActionType;
  id: number;
  note: string | null;
}

const VALID_ACTIONS = new Set<FindingActionType>(['resolve', 'accept_risk', 'false_positive', 'reopen']);

export const SEVERITY_ORDER: Record<FindingSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

export function validateFindingActionInput(
  body: unknown
): { ok: true; data: ValidatedFindingAction } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Cuerpo de petición inválido' };
  }
  const raw = body as Record<string, unknown>;
  const action = typeof raw.action === 'string' ? (raw.action.trim() as FindingActionType) : ('' as FindingActionType);
  if (!VALID_ACTIONS.has(action)) {
    return { ok: false, error: 'Acción no permitida' };
  }

  const numId = typeof raw.id === 'number' ? raw.id : Number(raw.id);
  if (!Number.isInteger(numId) || numId <= 0) {
    return { ok: false, error: 'ID de hallazgo inválido' };
  }

  const noteRaw = typeof raw.note === 'string' ? raw.note.trim() : '';
  if (noteRaw.length > 500) {
    return { ok: false, error: 'La nota no puede superar los 500 caracteres' };
  }
  if ((action === 'accept_risk' || action === 'false_positive') && noteRaw.length < 5) {
    return { ok: false, error: 'Debes indicar una nota justificativa de al menos 5 caracteres' };
  }

  return {
    ok: true,
    data: {
      action,
      id: numId,
      note: noteRaw ? noteRaw : null,
    },
  };
}

export function buildComplexMarkdown(rows: SecurityLegalFinding[], generatedAtIso?: string): string {
  const complexOpen = rows
    .filter((r) => r.status === 'open' && (r.complexity === 'medium' || r.complexity === 'high'))
    .slice()
    .sort((a, b) => {
      if (a.domain !== b.domain) return a.domain.localeCompare(b.domain);
      const sevDiff = (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9);
      if (sevDiff !== 0) return sevDiff;
      return String(b.last_seen_at).localeCompare(String(a.last_seen_at));
    });

  const nowIso = generatedAtIso || new Date().toISOString();
  const lines: string[] = [
    '# Hallazgos Complejos Pendientes — Seguridad y Cumplimiento Legal',
    '',
    `Generado automáticamente: \`${nowIso}\``,
    `Total pendientes (complejidad media/alta): **${complexOpen.length}**`,
    '',
    '> Este informe excluye PII, secretos completos e IPs sin truncar. ' +
      'Puedes copiar el bloque *Prompt sugerido* de cada hallazgo en tu modelo de pago para implementar la solución.',
    '',
  ];

  if (complexOpen.length === 0) {
    lines.push('No hay hallazgos abiertos de complejidad media o alta en este momento.');
    return lines.join('\n') + '\n';
  }

  let currentDomain: string | null = null;
  for (const row of complexOpen) {
    if (row.domain !== currentDomain) {
      currentDomain = row.domain;
      lines.push(`## Dominio: ${row.domain === 'security' ? 'Ciberseguridad' : 'Cumplimiento Legal'}`);
      lines.push('');
    }
    const rem = redactSensitiveValues(
      row.remediation || 'Revisar detalle técnico y aplicar remediación en código.'
    ).replace(/[\r\n`]+/g, ' ');
    const safeTitle = redactSensitiveValues(row.title).replace(/[\r\n`]+/g, ' ');
    const safeTarget = redactSensitiveValues(row.target).replace(/[\r\n`]+/g, ' ');
    const safeAgent = String(row.agent_key || '').replace(/[\r\n`]+/g, ' ');
    const safeCheck = String(row.check_id || '').replace(/[\r\n`]+/g, ' ');
    const evidence = row.details
      ? redactSensitiveValues(JSON.stringify(row.details, null, 2)).slice(0, 1600)
      : '{}';

    lines.push(
      `### [#${row.id}] [${row.severity.toUpperCase()} | Complejidad ${row.complexity}] ${safeTitle}`,
      '',
      `- **Agente / Check:** \`${safeAgent}\` / \`${safeCheck}\``,
      `- **Target:** \`${safeTarget}\``,
      `- **Ocurrencias:** ${row.occurrences} · **Última detección:** ${row.last_seen_at}`,
      `- **Remediación sugerida:** ${rem}`,
      '',
      '**Evidencia técnica (saneada):**',
      '```json',
      evidence,
      '```',
      '',
      '**Prompt sugerido para tu IA:**',
      '```text',
      `En el repositorio portalempleoit.com (Next.js 15 + Python + MySQL 8 en ecosierraserver), ` +
        `el agente \`${safeAgent}\` detectó el hallazgo #${row.id} (${row.domain}/${safeCheck}, severidad ${row.severity}) ` +
        `sobre \`${safeTarget}\`: ${safeTitle}. ` +
        `Remediación base: ${rem}. ` +
        `Analiza los archivos afectados, respeta AGENTS.md (sin PII a terceros, esquema aditivo) y propón el parche completo con tests.`,
      '```',
      ''
    );
  }

  return lines.join('\n') + '\n';
}
