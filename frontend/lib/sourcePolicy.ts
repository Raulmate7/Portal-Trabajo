export interface SourcePolicyJob {
  description_snippet?: string | null;
  description_snippet_es?: string | null;
  url_source?: string | null;
}

export function extractJobSource(descriptionSnippet: string | null | undefined): string {
  if (!descriptionSnippet) return 'Internet';
  const match = descriptionSnippet.match(/^\[Fuente:\s*(.+?)\]/i);
  return match ? match[1].trim() : 'Internet';
}

export function isHimalayasJob(job: SourcePolicyJob | null | undefined): boolean {
  if (!job) return false;
  const source = extractJobSource(job.description_snippet || job.description_snippet_es);
  if (source.toLowerCase() === 'himalayas') return true;

  const rawUrl = (job.url_source || '').trim();
  if (!rawUrl) return false;

  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === 'himalayas.app' || host.endsWith('.himalayas.app');
  } catch {
    return /himalayas\.app/i.test(rawUrl);
  }
}

export function shouldEmitJobPostingSchema(
  job: SourcePolicyJob | null | undefined,
  opts: { isExpired: boolean; hoursSinceExpired: number }
): boolean {
  if (!job || isHimalayasJob(job)) return false;
  return !opts.isExpired || opts.hoursSinceExpired <= 48;
}
