import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Bot, Loader2, Check, X, AlertTriangle, CheckCircle2, Info, Sparkles, Save, Play } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { useToast } from '@/hooks/use-toast';
import type { StrategySpec } from '@/lib/strategy-spec';
import { analyzeStrategyHealth } from '@/lib/strategy-health';
import {
  applyCopilotAction, describeCopilotAction, LOGIC_PACKS, LOGIC_PACK_LABELS, LOGIC_PACK_BLURBS,
  type CopilotAction, type LogicPack, proofMonitor,
} from '@/lib/studio-copilot';

interface Suggestion { text: string; action?: CopilotAction }
interface LossCohort { label: string; n: number; wins: number; winRate: number; netPips: number; avgPips: number }
interface Diagnosis { headline: string; sampleNote: string; cohorts: LossCohort[]; hints: Suggestion[] }

/**
 * ABBA co-pilot — ABBA watches the draft and adds its two cents.
 * Layer (a): the deterministic health findings, echoed live.
 * Layer (b): "Ask ABBA" — an explicit tap sends the draft + findings
 * (and the real backtest trades, when a run exists for THIS draft)
 * through ABBA's AI plumbing; the server also returns the exact,
 * deterministic loss diagnosis. Suggestions are advice; the only way one
 * changes the draft is the user's own Apply tap, which runs the
 * server-vetted action against the local draft. ABBA never saves,
 * never deploys, never auto-edits. The panel disappears entirely when
 * STUDIO_COPILOT=off (server status route) — the Studio then behaves
 * exactly as it did before the Hub.
 */
export function AbbaCopilotPanel({ spec, onApplySpec, backtest, backtestStale, onSave, onRerun }: {
  spec: StrategySpec;
  onApplySpec: (s: StrategySpec) => void;
  /** Real backtest result for the current draft (stats + trades). */
  backtest?: any | null;
  /** A backtest exists but the draft changed since it ran. */
  backtestStale?: boolean;
  onSave?: () => void;
  onRerun?: () => void;
}) {
  const { toast } = useToast();
  const { data: status } = useQuery<{ enabled: boolean }>({
    queryKey: ['/api/strategy-studio/copilot'],
  });
  const findings = useMemo(() => analyzeStrategyHealth(spec), [spec]);
  const monitor = useMemo(
    () => proofMonitor(spec, backtest && !backtestStale ? backtest : null),
    [spec, backtest, backtestStale],
  );
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [applied, setApplied] = useState<Set<number>>(new Set());
  const [dismissed, setDismissed] = useState<Set<number>>(new Set());
  const [stale, setStale] = useState<Set<number>>(new Set());
  const [diagnosis, setDiagnosis] = useState<Diagnosis | null>(null);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [hintApplied, setHintApplied] = useState<Set<number>>(new Set());
  const [packApplied, setPackApplied] = useState<Set<LogicPack>>(new Set());

  if (!status || status.enabled === false) return null;

  const echo = [...findings.filter((f) => f.level === 'risk'),
    ...findings.filter((f) => f.level === 'strength'),
    ...findings.filter((f) => f.level === 'note')].slice(0, 4);

  const ask = async () => {
    setAsking(true);
    setAskError(null);
    setApplied(new Set());
    setDismissed(new Set());
    setStale(new Set());
    setHintApplied(new Set());
    setAiNote(null);
    try {
      const res = await apiRequest('POST', '/api/strategy-studio/copilot', {
        spec,
        findings: findings.map((f) => `${f.level.toUpperCase()}: ${f.title} — ${f.detail}`),
        backtest: backtest && !backtestStale
          ? { stats: backtest.stats, trades: backtest.trades }
          : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'ABBA could not review this draft.');
      setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
      setDiagnosis(data.diagnosis ?? null);
      setAiNote(data.aiNote ?? null);
      if (!data.suggestions?.length && !data.diagnosis) {
        setAskError('ABBA read the draft and had nothing to add beyond the health findings — that is a good sign for the draft\'s shape.');
      }
    } catch (e: any) {
      const raw = e?.message || 'ABBA could not review this draft.';
      let msg = raw;
      try { const j = JSON.parse(raw); msg = j.error || raw; } catch { /* keep raw */ }
      setAskError(String(msg).slice(0, 300));
    } finally {
      setAsking(false);
    }
  };

  const apply = (idx: number, action: CopilotAction) => {
    const next = applyCopilotAction(spec, action);
    if (!next) {
      setStale((s) => new Set(s).add(idx));
      toast({ title: 'That edit no longer applies', description: 'The draft changed since ABBA suggested it — ask again for fresh eyes.', variant: 'destructive' });
      return;
    }
    onApplySpec(next);
    setApplied((s) => new Set(s).add(idx));
    toast({ title: 'Applied to your draft', description: describeCopilotAction(action) + '. Nothing is saved until you tap Save Strategy.' });
  };

  const applyHint = (idx: number, action: CopilotAction) => {
    const next = applyCopilotAction(spec, action);
    if (!next) {
      toast({ title: 'That edit no longer applies', description: 'The draft changed since the diagnosis — re-run the backtest, then ask again.', variant: 'destructive' });
      return;
    }
    onApplySpec(next);
    setHintApplied((s) => new Set(s).add(idx));
    toast({ title: 'Applied to your draft', description: describeCopilotAction(action) + '. Save it, then re-run the backtest to prove the tweak.' });
  };

  const applyPack = (pack: LogicPack) => {
    const action: CopilotAction = { kind: 'add_logic_pack', pack };
    const next = applyCopilotAction(spec, action);
    if (!next) {
      toast({ title: 'Pack cannot apply here', description: 'It needs both entry sides as AND groups with room (max 6 conditions), and the gate must not already be in. Tweak the rules, then try again.', variant: 'destructive' });
      return;
    }
    onApplySpec(next);
    setPackApplied((s) => new Set(s).add(pack));
    toast({ title: 'Logic pack added to draft', description: LOGIC_PACK_LABELS[pack] + '. Nothing is saved until you tap Save Strategy — then re-run the backtest.' });
  };

  return (
    <Card className="border-violet-500/40">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Bot className="h-5 w-5 text-violet-400" /> ABBA Co-pilot
        </CardTitle>
        <CardDescription>
          ABBA is watching this draft{backtest && !backtestStale ? ' and its backtest' : ''}. Its notes are advice — nothing here changes, saves
          or deploys anything unless you tap Apply yourself.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {echo.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">What ABBA sees right now</div>
            {echo.map((f) => (
              <div key={f.id} className="flex items-center gap-2 text-sm">
                {f.level === 'risk' && <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                {f.level === 'strength' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />}
                {f.level === 'note' && <Info className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
                <span className="leading-snug">{f.title}</span>
              </div>
            ))}
          </div>
        )}

        <Button className="w-full min-h-[44px]" onClick={ask} disabled={asking}>
          {asking
            ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> ABBA is reading your draft…</>
            : <><Sparkles className="h-4 w-4 mr-2" /> {backtest && !backtestStale ? 'Ask ABBA — read my backtest losses' : 'Ask ABBA about this draft'}</>}
        </Button>

        {backtestStale && (
          <div className="border rounded-lg p-3 text-sm text-muted-foreground">
            The draft changed since the last backtest, so ABBA will not grade stale trades. Re-run the backtest and ABBA reads the fresh losses.
          </div>
        )}

        {aiNote && (
          <div className="border rounded-lg p-3 text-sm text-muted-foreground">{aiNote}</div>
        )}

        {diagnosis && (
          <div className="border border-violet-500/40 rounded-lg p-3 space-y-2">
            <div className="text-xs font-medium uppercase tracking-wide text-violet-400">ABBA backtest diagnosis — exact counts</div>
            <p className="text-sm leading-relaxed">{diagnosis.headline}</p>
            <p className="text-xs text-muted-foreground">{diagnosis.sampleNote}</p>
            {diagnosis.cohorts.length > 0 && (
              <div className="space-y-1">
                {diagnosis.cohorts.map((c) => (
                  <div key={c.label} className="flex flex-wrap gap-x-2 text-xs">
                    <span className="font-medium min-w-[150px]">{c.label}</span>
                    <span className="text-muted-foreground">n={c.n} · {c.winRate}% wins</span>
                    <span className={c.netPips >= 0 ? 'text-green-500' : 'text-red-500'}>
                      {c.netPips >= 0 ? '+' : ''}{c.netPips.toFixed(1)} pips
                    </span>
                  </div>
                ))}
              </div>
            )}
            {diagnosis.hints.map((h, idx) => (
              <div key={idx} className="border rounded-lg p-3 space-y-2 bg-card">
                <p className="text-sm leading-relaxed">{h.text}</p>
                {h.action && !hintApplied.has(idx) && (
                  <Button size="sm" className="min-h-[44px]" onClick={() => applyHint(idx, h.action!)}>
                    <Check className="h-4 w-4 mr-1" /> Apply: {describeCopilotAction(h.action)}
                  </Button>
                )}
                {hintApplied.has(idx) && <Badge className="py-1.5"><Check className="h-3 w-3 mr-1" /> Applied — save + re-run to prove it</Badge>}
              </div>
            ))}
          </div>
        )}

        {askError && (
          <div className="border rounded-lg p-3 text-sm text-muted-foreground">{askError}</div>
        )}

        {suggestions.map((s, idx) => {
          if (dismissed.has(idx)) return null;
          const isApplied = applied.has(idx);
          const isStale = stale.has(idx);
          return (
            <div key={idx} className="border rounded-lg p-3 space-y-2">
              <p className="text-sm leading-relaxed">{s.text}</p>
              <div className="flex flex-wrap items-center gap-2">
                {s.action && !isApplied && !isStale && (
                  <Button size="sm" className="min-h-[44px]" onClick={() => apply(idx, s.action!)}>
                    <Check className="h-4 w-4 mr-1" /> Apply: {describeCopilotAction(s.action)}
                  </Button>
                )}
                {isApplied && <Badge className="py-1.5"><Check className="h-3 w-3 mr-1" /> Applied to draft</Badge>}
                {isStale && <Badge variant="outline" className="py-1.5">No longer applies</Badge>}
                {!isApplied && (
                  <Button size="sm" variant="ghost" className="min-h-[44px]" onClick={() => setDismissed((d) => new Set(d).add(idx))}>
                    <X className="h-4 w-4 mr-1" /> Dismiss
                  </Button>
                )}
              </div>
            </div>
          );
        })}

        <div className="border rounded-lg p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-violet-400">Proof monitor</span>
            <Badge variant="outline" className="py-1">Grade {monitor.grade}</Badge>
            <Badge variant="outline" className="py-1">{monitor.trades} trades</Badge>
            <Badge variant="outline" className="py-1">{monitor.totalTradesUntilLive} trades until live bar</Badge>
            {monitor.etaDays != null && <Badge variant="outline" className="py-1">ETA ~{monitor.etaDays}d at backtest rate</Badge>}
          </div>
          <p className="text-xs text-muted-foreground">{monitor.gradeWhy}</p>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <div className="font-medium mb-1">Guards</div>
              {monitor.guards.map((g) => (
                <div key={g.label} className="flex items-center gap-1.5">
                  {g.present
                    ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    : <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                  <span>{g.label}{g.present ? '' : ' — missing'}</span>
                </div>
              ))}
            </div>
            <div>
              <div className="font-medium mb-1">Stamps / logic</div>
              {monitor.stamps.map((g) => (
                <div key={g.label} className="flex items-center gap-1.5">
                  {g.present
                    ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    : <Info className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
                  <span>{g.label}{g.present ? '' : ' — not in'}</span>
                </div>
              ))}
            </div>
          </div>
          <p className="text-xs">
            Screen: {monitor.screenRemaining} left · Forward: {monitor.forwardRemaining} fresh closes
            {monitor.avgR != null ? ` · avg ${monitor.avgR >= 0 ? '+' : ''}${monitor.avgR.toFixed(3)}R (bar +0.200R)` : ''}
            {monitor.winRate != null ? ` · wins ${monitor.winRate.toFixed(1)}% (bar 40%)` : ''}
          </p>
          <p className="text-xs text-muted-foreground">{monitor.nextBar}</p>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">New engine logic — add as a gate, then backtest it</div>
          <div className="flex flex-wrap gap-1.5">
            {LOGIC_PACKS.map((pack) => (
              <Button
                key={pack} size="sm" variant={packApplied.has(pack) ? 'secondary' : 'outline'}
                className="min-h-[44px]" title={LOGIC_PACK_BLURBS[pack]}
                onClick={() => applyPack(pack)}
              >
                {packApplied.has(pack) ? <Check className="h-3.5 w-3.5 mr-1" /> : null}
                {LOGIC_PACK_LABELS[pack].replace(/^Add /, '')}
              </Button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Packs add blocks + one gate per side to the draft only. Proxies are labelled — the re-run cohort change is the judge, not the name.
          </p>
        </div>

        {(onSave || onRerun) && (
          <div className="flex flex-wrap gap-2">
            {onSave && (
              <Button size="sm" className="min-h-[44px] flex-1" onClick={onSave}>
                <Save className="h-4 w-4 mr-1" /> Save strategy
              </Button>
            )}
            {onRerun && (
              <Button size="sm" variant="outline" className="min-h-[44px] flex-1" onClick={onRerun}>
                <Play className="h-4 w-4 mr-1" /> Re-run backtest
              </Button>
            )}
          </div>
        )}

        <p className="text-[11px] text-muted-foreground">
          Suggestions are a second pair of eyes, not a promise — the backtest and the Shadow (virtual) record are the proof. One tweak at a time, so the re-run shows what actually changed.
        </p>
      </CardContent>
    </Card>
  );
}
