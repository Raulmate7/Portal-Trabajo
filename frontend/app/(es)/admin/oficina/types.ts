export interface AgentRecord {
  agent_key: string;
  display_name: string;
  role_title: string;
  motor_type: 'deterministic' | 'hybrid_llm' | 'calibrated_judge';
  status: 'idle' | 'running' | 'error' | 'paused' | 'sleeping';
  is_enabled: number | boolean;
  schedule_spec: string | null;
  current_task: string | null;
  last_run_at: string | null;
  last_success_at: string | null;
  last_error_message: string | null;
  consecutive_failures: number;
  total_runs: number;
  total_xp: number;
  level: number;
  desk_zone: string;
  sprite_key: string;
}

export interface AgentRunRecord {
  id: number;
  agent_key: string;
  trigger_type: string;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  status: string;
  items_processed: number;
  items_succeeded: number;
  items_failed: number;
  llm_provider: string | null;
  llm_model: string | null;
  tokens_in: number;
  tokens_out: number;
  xp_gained: number;
  error_trace?: string | null;
  metrics: Record<string, any> | null;
}

export interface AgentEventRecord {
  id: number;
  agent_key: string;
  severity: 'info' | 'warn' | 'error' | 'critical_p0';
  event_type: string;
  title: string;
  details: Record<string, any> | null;
  requires_human_review: number | boolean;
  review_status: 'not_needed' | 'pending' | 'approved' | 'rejected';
  telegram_delivery: string;
  created_at: string;
}

export interface QuarantineJobRecord {
  id: string;
  title: string;
  company: string;
  location: string | null;
  salary: string | null;
  url_source: string | null;
  moderation_status: string;
  moderation_notes: string | null;
  created_at: string;
}

export interface LlmBudgetRecord {
  scope_key: string;
  max_requests: number;
  used_requests: number;
  max_tokens: number;
  used_tokens: number;
}

export interface OficinaPayload {
  timestamp: string;
  dbLatencyMs: number;
  activeJobsCount: number;
  lastRollupAt?: string | null;
  lastRollupStatus?: string | null;
  systemHealth: {
    web?: { local_ok?: boolean; deep_status?: string; db_latency_ms?: number };
    public_ok?: boolean;
    redis_ok?: boolean;
    disk?: { used_pct?: number; free_gb?: number };
    backups?: { local_age_ok?: boolean; r2_26h_ok?: boolean };
  } | null;
  agents: AgentRecord[];
  recentRuns: AgentRunRecord[];
  events: AgentEventRecord[];
  quarantineJobs: QuarantineJobRecord[];
  llmBudgets: LlmBudgetRecord[];
  blogSummary: {
    total_posts?: number;
    total_views?: number;
    total_cta_clicks?: number;
    total_gsc_impressions?: number;
    total_gsc_clicks?: number;
    topPosts?: Array<{
      slug: string;
      title: string;
      post_type: string;
      quality_score: number | null;
      views_count: number;
      gsc_impressions_28d: number;
      gsc_clicks_28d: number;
      gsc_position_28d: number | null;
      is_protected: number | boolean;
    }>;
  };
}
