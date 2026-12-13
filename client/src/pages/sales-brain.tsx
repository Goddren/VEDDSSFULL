import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/queryClient';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Brain, Copy, MessageSquare, Mic, Megaphone, ShieldCheck } from 'lucide-react';

/* Sales Brain (Dec 13, 2026) — trains how to sell and gets better:
   section scores from real outcomes, warm-trigger DM queue, voice
   agents learning from objections, lead-touch post pack.
   Compliance on the wall: warm triggers only — no automated cold DMs,
   no automated commenting on other posts, opt-out stops instantly. */

const TRIGGERS = [
  ['own_post_keyword', 'Commented VEDD on our post'],
  ['inbound_dm', 'DM’d us asking'],
  ['story_reply', 'Story reply / poll'],
  ['engaged_follower', 'Engaged follower'],
  ['ambassador_intro', 'Ambassador intro'],
] as const;
const OUTCOMES = ['sent', 'replied', 'objection', 'signup', 'paid', 'no', 'opt_out', 'no_reply'] as const;

function CopyBtn({ text, label = 'Copy' }: { text: string; label?: string }) {
  const { toast } = useToast();
  return (
    <Button size="sm" variant="outline" onClick={async () => {
      await navigator.clipboard.writeText(text).catch(() => {});
      toast({ title: 'Copied — paste and send by hand' });
    }}><Copy className="h-3 w-3 mr-1" />{label}</Button>
  );
}

export default function SalesBrainPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [trigger, setTrigger] = useState<string>('own_post_keyword');
  const [interestText, setInterestText] = useState('');
  const [sectionId, setSectionId] = useState('ai-trading');
  const [gender, setGender] = useState('male');
  const [opener, setOpener] = useState('A');

  const overview = useQuery<any>({ queryKey: ['/api/sales-brain/overview'] });
  const leads = useQuery<any>({ queryKey: ['/api/sales-brain/leads'] });
  const post = useQuery<any>({ queryKey: ['/api/sales-brain/lead-touch-post'] });
  const voice = useQuery<any>({ queryKey: [`/api/sales-brain/voice-script?sectionId=${sectionId}&gender=${gender}`] });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['/api/sales-brain/overview'] });
    qc.invalidateQueries({ queryKey: ['/api/sales-brain/leads'] });
  };
  const addLead = useMutation({
    mutationFn: () => apiRequest('POST', '/api/sales-brain/leads', { name, handle, trigger, interestText }).then((r) => r.json()),
    onSuccess: (d: any) => { toast({ title: `Lead queued — ${d.section?.label ?? ''} (score ${d.lead?.score ?? ''})` }); setName(''); setHandle(''); setInterestText(''); invalidate(); },
    onError: (e: any) => toast({ title: e?.message || 'Could not add lead', variant: 'destructive' }),
  });
  const logTouch = useMutation({
    mutationFn: (v: { leadId: number; outcome: string }) =>
      apiRequest('POST', `/api/sales-brain/leads/${v.leadId}/touch`, { outcome: v.outcome }).then((r) => r.json()),
    onSuccess: (d: any) => { toast({ title: d.decision?.reason || 'Touch logged' }); invalidate(); },
  });
  const logVoice = useMutation({
    mutationFn: (outcome: string) =>
      apiRequest('POST', '/api/sales-brain/voice-sessions', { sectionId, presenterGender: gender, openerVariant: opener, outcome }).then((r) => r.json()),
    onSuccess: () => { toast({ title: 'Voice outcome logged — brain updated' }); invalidate(); },
  });
  const decide = useMutation({
    mutationFn: (v: { id: string; approve: boolean }) =>
      apiRequest('POST', `/api/sales-brain/suggestions/${v.id}/decide`, { approve: v.approve }).then((r) => r.json()),
    onSuccess: () => { toast({ title: 'Decision recorded' }); invalidate(); },
    onError: () => toast({ title: 'Script changes need admin approval', variant: 'destructive' }),
  });

  const o = overview.data;
  if (o && o.enabled === false) return <div className="p-6">Sales Brain is turned off right now.</div>;

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 pb-24">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold"><Brain className="h-6 w-6 text-red-500" /> Sales Brain</h1>
        <p className="text-sm text-muted-foreground">Learns which words convert, from real outcomes. Discovery first — find their interest, pitch that feature, scale them up.</p>
        <p className="mt-2 flex items-start gap-1 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green-500" />
          Warm triggers only. No automated cold DMs, no automated commenting on other posts — that protects the accounts. Opt-out stops instantly. Cap {o?.dailyCap ?? 20}/day · sent today {o?.sentToday ?? 0}.
        </p>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">What’s working / what’s not</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {(o?.scores ?? []).map((s: any) => (
            <div key={s.sectionId} className="flex items-center justify-between gap-2 text-sm">
              <span>{o.sections?.find((x: any) => x.id === s.sectionId)?.label ?? s.sectionId}</span>
              <span className="text-muted-foreground">{s.touches} touches · {Math.round(s.replyRate * 100)}% reply · {s.signups} signups</span>
              <Badge variant={s.verdict === 'winning' ? 'default' : s.verdict === 'not_working' ? 'destructive' : 'secondary'}>
                {s.verdict.replace(/_/g, ' ')}
              </Badge>
            </div>
          ))}
          {(o?.coachNotes ?? []).map((n: string, i: number) => <p key={i} className="text-sm">🧠 {n}</p>)}
          {(o?.suggestions ?? []).filter((s: any) => s.status === 'pending_approval').map((s: any) => (
            <div key={s.id} className="rounded-lg border p-3 text-sm">
              <p><strong>Finding:</strong> {s.finding}</p>
              <p className="mt-1"><strong>Suggested tweak (needs approval — live scripts never auto-rewrite):</strong> {s.suggestion}</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={() => decide.mutate({ id: s.id, approve: true })}>Approve</Button>
                <Button size="sm" variant="outline" onClick={() => decide.mutate({ id: s.id, approve: false })}>Reject</Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Megaphone className="h-4 w-4" /> Lead-touch post — raise the touches</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {(post.data?.post?.slides ?? []).map((s: any, i: number) => (
              <div key={i} className="rounded-xl bg-[#fffaf0] p-4 text-black">
                <p className="text-[10px] font-bold tracking-wide text-red-600">{s.kicker}</p>
                <p className="mt-1 text-lg font-extrabold leading-tight">{s.heading}</p>
                <p className="mt-1 text-sm text-gray-700">{s.body}</p>
                <p className="mt-2 text-[10px] text-gray-500">Not financial advice. Trading involves risk. · {i + 1}/5</p>
              </div>
            ))}
          </div>
          <p className="whitespace-pre-wrap text-sm">{post.data?.post?.caption}</p>
          <div className="flex flex-wrap gap-2">
            <CopyBtn text={post.data?.post?.caption ?? ''} label="Copy caption" />
            <CopyBtn text={post.data?.post?.dmScript ?? ''} label="Copy keyword DM" />
            <CopyBtn text={post.data?.post?.commentReply ?? ''} label="Copy comment reply" />
          </div>
          <p className="text-xs text-muted-foreground">Post it, then every “VEDD” comment on YOUR post goes in the queue below as a warm lead — comment-to-DM, the safe way.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><MessageSquare className="h-4 w-4" /> DM queue — warm triggers only</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <Input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <Input placeholder="@handle" value={handle} onChange={(e) => setHandle(e.target.value)} />
            <select className="rounded-md border bg-background px-2 py-2 text-sm" value={trigger} onChange={(e) => setTrigger(e.target.value)}>
              {TRIGGERS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
            <Input placeholder="What they said (finds their interest)" value={interestText} onChange={(e) => setInterestText(e.target.value)} />
          </div>
          <Button onClick={() => addLead.mutate()} disabled={addLead.isPending}>Queue warm lead</Button>
          {(leads.data?.leads ?? []).map((lead: any) => (
            <div key={lead.id} className="rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <strong>{lead.name || lead.handle || 'Lead'}</strong>
                <Badge variant="secondary">{lead.interest_section}</Badge>
                <Badge variant="outline">score {lead.score}</Badge>
                <Badge variant="outline">{lead.status}</Badge>
                {(lead.dueFollowUps ?? []).map((d: number) => <Badge key={d}>day {d} touch due</Badge>)}
              </div>
              <p className="mt-2 whitespace-pre-wrap">{lead.draft}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                <CopyBtn text={lead.draft} label="Copy DM" />
                {OUTCOMES.map((outcome) => (
                  <Button key={outcome} size="sm" variant="ghost" onClick={() => logTouch.mutate({ leadId: lead.id, outcome })}>{outcome.replace('_', ' ')}</Button>
                ))}
              </div>
            </div>
          ))}
          {!leads.data?.leads?.length && <p className="text-sm text-muted-foreground">Queue empty — post the Comment-VEDD carousel and warm leads land here.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Mic className="h-4 w-4" /> Voice agents — learning from every call</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <select className="rounded-md border bg-background px-2 py-2 text-sm" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
              {(o?.sections ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            <select className="rounded-md border bg-background px-2 py-2 text-sm" value={gender} onChange={(e) => setGender(e.target.value)}>
              <option value="male">Male presenter — G voice</option>
              <option value="female">Female presenter — Rachel voice</option>
            </select>
            <select className="rounded-md border bg-background px-2 py-2 text-sm" value={opener} onChange={(e) => setOpener(e.target.value)}>
              <option value="A">Opener A</option>
              <option value="B">Opener B (discovery first)</option>
            </select>
          </div>
          <p className="text-sm"><strong>Voice:</strong> {voice.data?.voiceName ?? '…'} · <strong>Discovery:</strong> {voice.data?.section?.discovery}</p>
          <p className="whitespace-pre-wrap rounded-lg border p-3 text-sm">{voice.data?.openers?.[opener]}</p>
          <p className="text-sm text-muted-foreground"><strong>Scale path:</strong> {voice.data?.section?.scalePath} · {voice.data?.section?.lesson}</p>
          <div className="flex flex-wrap gap-1">
            <CopyBtn text={voice.data?.openers?.[opener] ?? ''} label="Copy script" />
            {OUTCOMES.map((outcome) => (
              <Button key={outcome} size="sm" variant="ghost" onClick={() => logVoice.mutate(outcome)}>log {outcome.replace('_', ' ')}</Button>
            ))}
          </div>
          {(o?.openers ?? []).map((op: any) => (
            <p key={op.variant} className="text-sm">Opener {op.variant}: {op.n} calls · {Math.round(op.replyRate * 100)}% reply · {Math.round(op.conversionRate * 100)}% convert</p>
          ))}
          <p className="text-xs text-muted-foreground">{voice.data?.telephony}</p>
        </CardContent>
      </Card>
    </div>
  );
}
