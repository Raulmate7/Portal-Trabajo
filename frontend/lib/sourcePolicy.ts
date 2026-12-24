export interface SourcePolicyJob {
  source_key?: string | null;
  description_snippet?: string | null;
  description_snippet_es?: string | null;
  url_source?: string | null;
}

export interface JobSourcePolicy {
  key: string;
  enabled?: boolean;
  allowJobPostingSchema: boolean;
  allowThirdPartyFeeds: boolean;
  allowIndexingApi: boolean;
  requireRelNofollow: boolean;
  requireSourceMention?: boolean;
  nameShort?: string;
  maxSnippetChars: number;
}

const SOURCE_POLICIES: Record<string, JobSourcePolicy> = {
  himalayas: {
    key: 'himalayas',
    allowJobPostingSchema: false,
    allowThirdPartyFeeds: false,
    allowIndexingApi: false,
    requireRelNofollow: true,
    requireSourceMention: true,
    nameShort: 'Himalayas',
    maxSnippetChars: 280,
  },
  remoteok: {
    key: 'remoteok',
    allowJobPostingSchema: true,
    allowThirdPartyFeeds: true,
    allowIndexingApi: true,
    requireRelNofollow: false, // Link follow contractual RemoteOK
    requireSourceMention: true,
    nameShort: 'Remote OK',
    maxSnippetChars: 280,
  },
  remotive: {
    key: 'remotive',
    allowJobPostingSchema: false,
    allowThirdPartyFeeds: false,
    allowIndexingApi: false,
    requireRelNofollow: true,
    requireSourceMention: true,
    nameShort: 'Remotive',
    maxSnippetChars: 280,
  },
  wwr: {
    key: 'wwr',
    allowJobPostingSchema: true,
    allowThirdPartyFeeds: true,
    allowIndexingApi: true,
    requireRelNofollow: true,
    maxSnippetChars: 280,
  },
  workingnomads: {
    key: 'workingnomads',
    enabled: false,
    allowJobPostingSchema: false,
    allowThirdPartyFeeds: false,
    allowIndexingApi: false,
    requireRelNofollow: true,
    maxSnippetChars: 280,
  },
  pythonorg: {
    key: 'pythonorg',
    allowJobPostingSchema: true,
    allowThirdPartyFeeds: true,
    allowIndexingApi: true,
    requireRelNofollow: true,
    maxSnippetChars: 280,
  },
  jobfluent: {
    key: 'jobfluent',
    allowJobPostingSchema: true,
    allowThirdPartyFeeds: true,
    allowIndexingApi: true,
    requireRelNofollow: true,
    maxSnippetChars: 280,
  },
  stratos: {
    key: 'stratos',
    allowJobPostingSchema: true,
    allowThirdPartyFeeds: true,
    allowIndexingApi: true,
    requireRelNofollow: true,
    maxSnippetChars: 240,
  },
  tecnoempleo: {
    key: 'tecnoempleo',
    allowJobPostingSchema: true,
    allowThirdPartyFeeds: true,
    allowIndexingApi: true,
    requireRelNofollow: true,
    maxSnippetChars: 240,
  },
  infoempleo: {
    key: 'infoempleo',
    allowJobPostingSchema: true,
    allowThirdPartyFeeds: true,
    allowIndexingApi: true,
    requireRelNofollow: true,
    maxSnippetChars: 240,
  },
  ats_boards: {
    key: 'ats_boards',
    allowJobPostingSchema: true,
    allowThirdPartyFeeds: true,
    allowIndexingApi: true,
    requireRelNofollow: true,
    maxSnippetChars: 240,
  },
};

const DEFAULT_POLICY: JobSourcePolicy = {
  key: 'direct',
  allowJobPostingSchema: true,
  allowThirdPartyFeeds: true,
  allowIndexingApi: true,
  requireRelNofollow: true,
  maxSnippetChars: 280,
};

export function extractJobSource(descriptionSnippet: string | null | undefined): string {
  if (!descriptionSnippet) return 'Internet';
  const match = descriptionSnippet.match(/^\[Fuente:\s*(.+?)\]/i);
  return match ? match[1].trim() : 'Internet';
}

export function getJobSourceKey(job: SourcePolicyJob | null | undefined): string {
  if (!job) return 'direct';
  if (job.source_key && SOURCE_POLICIES[job.source_key.toLowerCase()]) {
    return job.source_key.toLowerCase();
  }
  const srcLabel = extractJobSource(job.description_snippet || job.description_snippet_es).toLowerCase();
  if (srcLabel === 'himalayas' || /himalayas\.app/i.test(job.url_source || '')) return 'himalayas';
  if (srcLabel === 'remoteok' || srcLabel === 'remote ok' || /remoteok\.com/i.test(job.url_source || '')) return 'remoteok';
  if (srcLabel === 'remotive' || /remotive\.com/i.test(job.url_source || '')) return 'remotive';
  if (srcLabel.includes('weworkremotely') || /weworkremotely\.com/i.test(job.url_source || '')) return 'wwr';
  if (srcLabel.includes('workingnomads') || /workingnomads\.com/i.test(job.url_source || '')) return 'workingnomads';
  if (srcLabel.includes('python') || /python\.org/i.test(job.url_source || '')) return 'pythonorg';
  if (srcLabel.includes('jobfluent') || /jobfluent\.com/i.test(job.url_source || '')) return 'jobfluent';
  if (srcLabel.includes('stratos') || /stratos-ad\.com/i.test(job.url_source || '')) return 'stratos';
  if (srcLabel.includes('tecnoempleo') || /tecnoempleo\.com/i.test(job.url_source || '')) return 'tecnoempleo';
  if (srcLabel.includes('infoempleo') || /infoempleo\.com/i.test(job.url_source || '')) return 'infoempleo';
  if (
    srcLabel === 'company careers' ||
    srcLabel === 'ats boards' ||
    srcLabel.includes('ats_boards') ||
    /(?:boards-api\.greenhouse\.io|api\.lever\.co|api\.ashbyhq\.com)/i.test(job.url_source || '')
  ) {
    return 'ats_boards';
  }
  return job.source_key ? job.source_key.toLowerCase() : 'direct';
}

export function getJobSourcePolicy(job: SourcePolicyJob | null | undefined): JobSourcePolicy {
  const key = getJobSourceKey(job);
  return SOURCE_POLICIES[key] || DEFAULT_POLICY;
}

export function isHimalayasJob(job: SourcePolicyJob | null | undefined): boolean {
  if (!job) return false;
  return getJobSourceKey(job) === 'himalayas';
}

export function shouldEmitJobPostingSchema(
  job: SourcePolicyJob | null | undefined,
  opts: { isExpired: boolean; hoursSinceExpired: number }
): boolean {
  if (!job || !getJobSourcePolicy(job).allowJobPostingSchema) return false;
  return !opts.isExpired || opts.hoursSinceExpired <= 48;
}
