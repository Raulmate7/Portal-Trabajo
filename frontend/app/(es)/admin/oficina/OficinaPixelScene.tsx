'use client';

import { useEffect, useRef } from 'react';
import type { AgentRecord } from './types';

interface OficinaPixelSceneProps {
  agents: AgentRecord[];
  selectedAgentKey: string | null;
  onSelectAgent: (agentKey: string) => void;
}

interface DeskSlot {
  x: number;
  y: number;
  zone: string;
  color: string;
}

const LOGICAL_W = 880;
const LOGICAL_H = 740;

const ZONE_BOXES = [
  { id: 'ingesta', title: 'SALA DE RASTREO E INGESTA', x: 24, y: 24, w: 404, h: 212, accent: '#10b981' },
  { id: 'editorial', title: 'REDACCIÓN SEO & JUEZ IA', x: 452, y: 24, w: 404, h: 212, accent: '#38bdf8' },
  { id: 'sre', title: 'CENTRO DE CONTROL SRE', x: 24, y: 256, w: 404, h: 220, accent: '#f59e0b' },
  { id: 'comms', title: 'CENTRALITA & DIFUSIÓN', x: 452, y: 256, w: 404, h: 220, accent: '#a78bfa' },
  { id: 'security', title: 'CIBERSEGURIDAD', x: 24, y: 496, w: 404, h: 220, accent: '#ef4444' },
  { id: 'legal', title: 'CUMPLIMIENTO LEGAL', x: 452, y: 496, w: 404, h: 220, accent: '#eab308' },
];

const AGENT_SLOTS: Record<string, DeskSlot> = {
  scout: { x: 100, y: 120, zone: 'ingesta', color: '#10b981' },
  enricher: { x: 225, y: 120, zone: 'ingesta', color: '#34d399' },
  freshness: { x: 350, y: 120, zone: 'ingesta', color: '#06b6d4' },
  seo_writer: { x: 540, y: 120, zone: 'editorial', color: '#38bdf8' },
  quality_gate: { x: 665, y: 120, zone: 'editorial', color: '#60a5fa' },
  blog_pruner: { x: 785, y: 120, zone: 'editorial', color: '#818cf8' },
  watchdog_maintainer: { x: 100, y: 365, zone: 'sre', color: '#f59e0b' },
  maint_inspector: { x: 225, y: 365, zone: 'sre', color: '#fb923c' },
  error_sentinel: { x: 350, y: 365, zone: 'sre', color: '#f43f5e' },
  messenger: { x: 655, y: 365, zone: 'comms', color: '#a78bfa' },
  sec_perimeter: { x: 100, y: 605, zone: 'security', color: '#ef4444' },
  sec_codeguard: { x: 225, y: 605, zone: 'security', color: '#f87171' },
  sec_threatwatch: { x: 350, y: 605, zone: 'security', color: '#fb7185' },
  legal_sources: { x: 540, y: 605, zone: 'legal', color: '#eab308' },
  legal_privacy: { x: 665, y: 605, zone: 'legal', color: '#facc15' },
  legal_content: { x: 785, y: 605, zone: 'legal', color: '#fbbf24' },
};

function drawPixelRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

export default function OficinaPixelScene({
  agents,
  selectedAgentKey,
  onSelectAgent,
}: OficinaPixelSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const agentsRef = useRef(agents);
  const selectedRef = useRef(selectedAgentKey);

  useEffect(() => {
    agentsRef.current = agents;
  }, [agents]);

  useEffect(() => {
    selectedRef.current = selectedAgentKey;
  }, [selectedAgentKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastDrawMs = -Infinity;
    const startMs = performance.now();
    const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionMq.matches;
    let isPaused = document.hidden;

    const paintCanvas = (nowMs: number) => {
      lastDrawMs = nowMs;
      const t = (nowMs - startMs) / 1000;
      const tick = reducedMotion ? 0 : Math.floor(t * 4);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (canvas.width !== LOGICAL_W * dpr || canvas.height !== LOGICAL_H * dpr) {
        canvas.width = LOGICAL_W * dpr;
        canvas.height = LOGICAL_H * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.imageSmoothingEnabled = false;

      // Fondo tipo suelo cuadrícula Pixel-Art
      drawPixelRect(ctx, 0, 0, LOGICAL_W, LOGICAL_H, '#0b1120');
      ctx.fillStyle = '#111a2e';
      for (let gx = 0; gx < LOGICAL_W; gx += 20) {
        for (let gy = 0; gy < LOGICAL_H; gy += 20) {
          if (((gx + gy) / 20) % 2 === 0) {
            ctx.fillRect(gx, gy, 20, 20);
          }
        }
      }

      // 6 Zonas temáticas de la oficina
      for (const z of ZONE_BOXES) {
        drawPixelRect(ctx, z.x, z.y, z.w, z.h, 'rgba(15, 23, 42, 0.85)');
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2;
        ctx.strokeRect(z.x, z.y, z.w, z.h);
        drawPixelRect(ctx, z.x, z.y, z.w, 26, '#1e293b');
        drawPixelRect(ctx, z.x + 8, z.y + 8, 8, 10, z.accent);
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 11px ui-monospace, monospace';
        ctx.fillText(z.title, z.x + 24, z.y + 17);
      }

      // Dibujar los 16 escritorios y avatares animados
      for (const agent of agentsRef.current) {
        const slot = AGENT_SLOTS[agent.agent_key];
        if (!slot) continue;

        const { x, y } = slot;
        const isSelected = selectedRef.current === agent.agent_key;
        const enabled = Boolean(agent.is_enabled);
        const effStatus = !enabled ? 'paused' : agent.status;

        // Resaltado si está seleccionado
        if (isSelected) {
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.strokeRect(x - 48, y - 54, 96, 106);
        }

        // Escritorio pixel-art
        drawPixelRect(ctx, x - 34, y + 6, 68, 22, '#475569');
        drawPixelRect(ctx, x - 32, y + 8, 64, 4, '#64748b');
        // Monitor
        drawPixelRect(ctx, x - 16, y - 10, 32, 18, '#0f172a');
        const screenGlow =
          effStatus === 'running'
            ? tick % 2 === 0
              ? '#10b981'
              : '#34d399'
            : effStatus === 'error'
            ? tick % 2 === 0
              ? '#ef4444'
              : '#7f1d1d'
            : effStatus === 'sleeping'
            ? '#312e81'
            : effStatus === 'paused'
            ? '#78350f'
            : '#1e3a8a';
        drawPixelRect(ctx, x - 13, y - 7, 26, 12, screenGlow);

        // Avatar pixel-art (cabeza + cuerpo + brazos animados)
        const bob = effStatus === 'running' ? (tick % 2 === 0 ? -1 : 1) : 0;
        const ay = y - 24 + bob;
        // Cuerpo / bata
        drawPixelRect(ctx, x - 10, ay + 12, 20, 14, slot.color);
        // Cabeza
        drawPixelRect(ctx, x - 9, ay - 6, 18, 16, '#fde68a');
        // Visera / pelo técnico
        drawPixelRect(ctx, x - 10, ay - 8, 20, 5, '#1e293b');
        // Ojos (cerrados en sleeping)
        if (effStatus === 'sleeping') {
          drawPixelRect(ctx, x - 6, ay, 4, 2, '#0f172a');
          drawPixelRect(ctx, x + 2, ay, 4, 2, '#0f172a');
        } else {
          drawPixelRect(ctx, x - 5, ay - 1, 3, 3, '#0f172a');
          drawPixelRect(ctx, x + 2, ay - 1, 3, 3, '#0f172a');
        }

        // Complementos según estado
        if (effStatus === 'idle') {
          // Taza de café humeante en la esquina derecha de la mesa
          drawPixelRect(ctx, x + 18, y + 1, 8, 7, '#f8fafc');
          if (tick % 2 === 0) {
            drawPixelRect(ctx, x + 21, y - 4, 2, 3, '#94a3b8');
          }
        } else if (effStatus === 'sleeping') {
          // Lámpara tenue + Zzz animado
          drawPixelRect(ctx, x - 28, y - 4, 6, 10, '#6366f1');
          ctx.fillStyle = '#c4b5fd';
          ctx.font = 'bold 11px ui-monospace, monospace';
          const zOff = (tick % 3) * 3;
          ctx.fillText('Zzz', x + 14, ay - 10 - zOff);
        } else if (effStatus === 'error' || effStatus === 'paused') {
          // Baliza ámbar/roja parpadeante sobre escritorio
          const beaconOn = tick % 2 === 0;
          const beaconColor = effStatus === 'error' ? (beaconOn ? '#ef4444' : '#7f1d1d') : beaconOn ? '#f59e0b' : '#78350f';
          drawPixelRect(ctx, x + 20, y - 4, 10, 10, beaconColor);
        }

        // Bocadillo activo con current_task si running
        if (effStatus === 'running') {
          const bubbleText = (agent.current_task || 'Procesando...').slice(0, 22);
          drawPixelRect(ctx, x - 44, ay - 30, 88, 17, '#f8fafc');
          ctx.fillStyle = '#0f172a';
          ctx.font = '10px ui-monospace, monospace';
          ctx.fillText(bubbleText, x - 40, ay - 18);
        }

        // Etiqueta nombre + nivel bajo el escritorio
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 11px ui-monospace, monospace';
        const shortKey = agent.agent_key
          .replace('maint_inspector', 'mantenimiento')
          .replace('watchdog_maintainer', 'watchdog')
          .replace('error_sentinel', 'centinela')
          .replace('sec_', '')
          .replace('legal_', '');
        const label = `${shortKey} · Nv${agent.level}`;
        const tw = ctx.measureText(label).width;
        ctx.fillText(label, x - tw / 2, y + 44);
      }

      ctx.restore();
    };

    const scheduleLoop = () => {
      if (reducedMotion || isPaused) return;
      rafId = requestAnimationFrame(renderFrame);
    };

    const renderFrame = (nowMs: number) => {
      if (isPaused) {
        rafId = 0;
        return;
      }
      if (nowMs - lastDrawMs >= 250) {
        paintCanvas(nowMs);
      }
      scheduleLoop();
    };

    const handleVisibilityChange = () => {
      isPaused = document.hidden;
      if (!isPaused) {
        paintCanvas(performance.now());
        scheduleLoop();
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const handleMotionChange = (ev: MediaQueryListEvent) => {
      reducedMotion = ev.matches;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      paintCanvas(performance.now());
      scheduleLoop();
    };

    paintCanvas(performance.now());
    scheduleLoop();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    motionMq.addEventListener('change', handleMotionChange);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      motionMq.removeEventListener('change', handleMotionChange);
    };
  }, [agents, selectedAgentKey]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = ((e.clientX - rect.left) / rect.width) * LOGICAL_W;
    const clickY = ((e.clientY - rect.top) / rect.height) * LOGICAL_H;

    let closestKey: string | null = null;
    let bestDist = 72;
    for (const [key, slot] of Object.entries(AGENT_SLOTS)) {
      const dist = Math.hypot(clickX - slot.x, clickY - slot.y);
      if (dist < bestDist) {
        bestDist = dist;
        closestKey = key;
      }
    }
    if (closestKey) {
      onSelectAgent(closestKey);
    }
  };

  return (
    <div
      role="region"
      aria-label="Vista interactiva de los 16 agentes autónomos de La Oficina"
      className="ledger-card overflow-hidden bg-[#0b1120] p-3 sm:p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-mono text-slate-300">
        <span>Planta Autónoma 24/7 — Toca un escritorio o selecciona un agente con teclado</span>
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 bg-emerald-400 inline-block" aria-hidden="true" /> Trabajando</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 bg-blue-500 inline-block" aria-hidden="true" /> En espera</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 bg-[#5ab9fc] inline-block" aria-hidden="true" /> Modo silencioso</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 bg-amber-400 inline-block" aria-hidden="true" /> Pausado/Alerta</span>
        </div>
      </div>

      {/* Controles accesibles por teclado y lector de pantalla equivalentes al mapa visual */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Seleccionar agente por teclado">
        {agents.map((ag) => {
          const isSelected = selectedAgentKey === ag.agent_key;
          return (
            <button
              key={ag.agent_key}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectAgent(ag.agent_key)}
              className={`min-h-[44px] px-3 rounded-[var(--r-sm)] font-mono text-[13px] border transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-blue-600 text-white border-blue-400'
                  : 'bg-slate-900 text-slate-200 border-slate-700 hover:border-slate-500'
              }`}
            >
              {ag.display_name}
            </button>
          );
        })}
      </div>

      <div className="w-full overflow-x-auto">
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          onClick={handleCanvasClick}
          className="w-full h-auto rounded-[var(--r-md)] border border-slate-700 cursor-pointer touch-manipulation"
          style={{ aspectRatio: `${LOGICAL_W} / ${LOGICAL_H}` }}
        />
      </div>
    </div>
  );
}
