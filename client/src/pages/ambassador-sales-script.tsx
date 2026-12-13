import { useState } from 'react';
import { Link } from 'wouter';
import { useToast } from '@/hooks/use-toast';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/queryClient';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ListenButton } from '@/components/listen-button';
import {
  hooks, discoveryQuestions, painSolutions, demoPoints, pricingScripts,
  objections, closingScripts, followUps, SALES_SCRIPT_SECTIONS, SALES_FEATURE_SECTIONS,
} from '@shared/ambassador-sales-script';
import {
  ChevronDown, ChevronUp, Copy, Check, Phone, ArrowLeft,
  MessageSquare, Users, DollarSign, Target, Lightbulb,
  HelpCircle, X, CheckCircle, ChevronRight, ChevronLeft,
  Mic, ClipboardList, TrendingUp, Mail, Link2, Share2
} from 'lucide-react';

const STEPS = [
  { id: 0, label: 'Opening Hook', icon: Mic },
  { id: 1, label: 'Discovery', icon: HelpCircle },
  { id: 2, label: 'Pain → Solution', icon: Lightbulb },
  { id: 3, label: 'Platform Demo', icon: TrendingUp },
  { id: 4, label: 'Pricing', icon: DollarSign },
  { id: 5, label: 'Objections', icon: MessageSquare },
  { id: 6, label: 'Closing', icon: Target },
  { id: 7, label: 'Follow-Up', icon: Mail },
  { id: 8, label: 'Feature Finder', icon: Target },
];

function CopyButton({ text }: { text: string }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    toast({ title: 'Copied to clipboard!' });
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Button size="sm" variant="outline" className="h-7 text-xs gap-1 border-primary/30 hover:bg-primary/10" onClick={copy}>
      {copied ? <Check className="h-3 w-3 text-green-400" /> : <Copy className="h-3 w-3" />}
      {copied ? 'Copied' : 'Copy'}
    </Button>
  );
}

function ScriptBlock({ label, text, highlight }: { label?: string; text: string; highlight?: boolean }) {
  return (
    <div className={`rounded-lg p-4 border text-sm leading-relaxed ${highlight ? 'bg-primary/10 border-primary/30 text-foreground' : 'bg-muted/40 border-border text-muted-foreground'}`}>
      {label && <p className="text-xs font-semibold text-primary mb-2 uppercase tracking-wide">{label}</p>}
      <p className="whitespace-pre-line">{text}</p>
    </div>
  );
}

function ScriptCard({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="font-semibold text-sm">{title}</p>
        <CopyButton text={text} />
      </div>
      <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{text}</p>
    </div>
  );
}

function ObjectionCard({ objection, response }: { objection: string; response: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      <button
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted/30 transition-colors text-left"
        onClick={() => setOpen(!open)}
      >
        <div className="flex items-center gap-2">
          <X className="h-4 w-4 text-destructive flex-shrink-0" />
          <p className="font-medium text-sm">{objection}</p>
        </div>
        {open ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
      </button>
      {open && (
        <div className="px-4 pb-4 border-t border-border pt-3 space-y-2">
          <div className="flex items-center justify-between mb-1">
            <p className="text-xs font-semibold text-primary uppercase tracking-wide flex items-center gap-1">
              <CheckCircle className="h-3 w-3" /> Your Response
            </p>
            <CopyButton text={response} />
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{response}</p>
        </div>
      )}
    </div>
  );
}

export default function AmbassadorSalesScriptPage() {
  const [step, setStep] = useState(0);
  const [hookVariant, setHookVariant] = useState(0);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const { toast } = useToast();
  const [linkCopied, setLinkCopied] = useState(false);

  const { data: referralData } = useQuery<{ code: string; url: string; shortUrl: string }>({
    queryKey: ["/api/referral/my-link"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/referral/my-link");
      return res.json();
    },
  });

  const copyReferralLink = () => {
    if (!referralData?.url) return;
    navigator.clipboard.writeText(referralData.url);
    setLinkCopied(true);
    toast({ title: "Referral link copied!", description: "Ready to share with your prospect." });
    setTimeout(() => setLinkCopied(false), 2500);
  };

  const currentStep = STEPS[step];

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-4xl mx-auto px-4 py-8">

        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <Link href="/ambassador-training">
            <Button variant="ghost" size="sm" className="gap-2 text-muted-foreground">
              <ArrowLeft className="h-4 w-4" />
              Back to Training
            </Button>
          </Link>
        </div>

        <div className="mb-8">
          <div className="flex items-center gap-3 mb-2">
            <div className="h-10 w-10 rounded-xl bg-primary/10 flex items-center justify-center">
              <Phone className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h1 className="text-2xl font-bold">Ambassador Sales Script 🔥</h1>
              <p className="text-sm text-muted-foreground">Step-by-step guide — real talk scripts for putting people on to VEDD and securing the bag</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            <Badge variant="outline" className="text-xs border-primary/30 text-primary">Ambassador Tool</Badge>
            <Badge variant="outline" className="text-xs">9 Steps · Feature Finder</Badge>
            <Badge variant="outline" className="text-xs">Copy-Ready Scripts</Badge>
            <ListenButton text="Full ambassador sales script, in G's voice."
              audioUrl="/api/ambassador/sales-script/narration/full" requireRecordedVoice />
          </div>
          <p className="text-xs text-muted-foreground mt-2">Listen = the full script in G's voice. Each step below has its own Listen too.</p>
        </div>

        {/* Referral Link — always visible at top of call script */}
        <div className="mb-6 p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl">
          <div className="flex items-center gap-2 mb-2">
            <Link2 className="h-4 w-4 text-amber-400" />
            <p className="text-sm font-semibold text-amber-400">Your Referral Link — Send this at the end of every call</p>
          </div>
          <div className="flex gap-2">
            <Input
              value={referralData?.url || "Loading your referral link..."}
              readOnly
              className="font-mono text-xs bg-background/60"
            />
            <Button size="sm" className="shrink-0 gap-1.5 bg-amber-500 hover:bg-amber-400 text-black" onClick={copyReferralLink}>
              {linkCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {linkCopied ? "Copied!" : "Copy"}
            </Button>
            {referralData?.url && (
              <Button size="sm" variant="outline" className="shrink-0" onClick={() => {
                if (navigator.share) {
                  navigator.share({ title: "Try VEDD AI Free", url: referralData.url });
                } else { copyReferralLink(); }
              }}>
                <Share2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            Code: <span className="font-mono font-bold text-amber-400">{referralData?.code || "—"}</span>
            {" · "}Every signup through this link tracks back to you automatically.
          </p>
        </div>

        {/* Progress Stepper */}
        <div className="mb-8 overflow-x-auto pb-2">
          <div className="flex gap-1 min-w-max">
            {STEPS.map((s, i) => {
              const Icon = s.icon;
              const isActive = i === step;
              const isDone = i < step;
              return (
                <button
                  key={s.id}
                  onClick={() => setStep(i)}
                  className={`flex flex-col items-center gap-1 px-3 py-2 rounded-lg transition-all text-xs ${
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : isDone
                      ? 'bg-primary/20 text-primary hover:bg-primary/30'
                      : 'bg-muted/40 text-muted-foreground hover:bg-muted/60'
                  }`}
                >
                  <div className="flex items-center gap-1">
                    {isDone ? <Check className="h-3 w-3" /> : <Icon className="h-3 w-3" />}
                  </div>
                  <span className="font-medium whitespace-nowrap">{s.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* G's voice — this section */}
        {step < 8 && (
        <div className="mb-4 flex items-center gap-3">
          <ListenButton text={`${SALES_SCRIPT_SECTIONS[step].title} section, in G's voice.`}
            audioUrl={`/api/ambassador/sales-script/narration/${SALES_SCRIPT_SECTIONS[step].id}`}
            requireRecordedVoice />
          <span className="text-xs text-muted-foreground">
            Hear the {SALES_SCRIPT_SECTIONS[step].title} section in G's voice before you run it.
          </span>
        </div>
        )}

        {/* Step Content */}

        {/* Step 0: Opening Hook */}
        {step === 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Mic className="h-5 w-5 text-primary" />
                Opening Hook — 30-Second Pitch
              </CardTitle>
              <p className="text-sm text-muted-foreground">Pick the version that matches your vibe and your prospect. Deliver it with confidence — no cap, you're putting people on to something that actually hits.</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-2 flex-wrap">
                {hooks.map((h, i) => (
                  <button
                    key={i}
                    onClick={() => setHookVariant(i)}
                    className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-colors ${
                      hookVariant === i ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:border-primary/50'
                    }`}
                  >
                    {h.label}
                  </button>
                ))}
              </div>
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-5">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-xs font-semibold text-primary uppercase tracking-wide">{hooks[hookVariant].label} Script</p>
                  <CopyButton text={hooks[hookVariant].text} />
                </div>
                <p className="text-sm leading-relaxed text-foreground whitespace-pre-line">{hooks[hookVariant].text}</p>
              </div>
              <div className="rounded-lg bg-muted/30 border border-border p-3">
                <p className="text-xs font-semibold text-muted-foreground mb-1">Pro Tips</p>
                <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
                  <li>Keep it to 25–30 seconds — say what you gotta say and stop talking</li>
                  <li>Match their energy — talk to people the way they talk, not like a sales robot</li>
                  <li>The question at the end is the move — it shifts the convo to them</li>
                  <li>If they say "no time right now" — ask for a better time, not a yes/no</li>
                  <li>Be authentic — you're putting someone on to something real, not running a scam</li>
                  <li>The DM style works different than the phone style — know your platform</li>
                </ul>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Step 1: Discovery */}
        {step === 1 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <HelpCircle className="h-5 w-5 text-primary" />
                Discovery Questions
              </CardTitle>
              <p className="text-sm text-muted-foreground">Ask these to find out where they're really at. Keep it conversational — you're not interrogating them, you're vibing and listening. Their answers tell you exactly what angle to come from.</p>
            </CardHeader>
            <CardContent className="space-y-4">
              {discoveryQuestions.map((dq, i) => (
                <div key={i} className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="h-6 w-6 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <span className="text-xs font-bold text-primary">{i + 1}</span>
                    </div>
                    <div className="flex-1 space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="font-medium text-sm">{dq.q}</p>
                        <CopyButton text={dq.q} />
                      </div>
                      <p className="text-xs text-muted-foreground italic bg-muted/30 rounded px-2 py-1">{dq.tip}</p>
                      <Textarea
                        placeholder="Notes from their answer..."
                        className="text-xs h-16 resize-none"
                        value={notes[i] || ''}
                        onChange={e => setNotes(prev => ({ ...prev, [i]: e.target.value }))}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Step 2: Pain → Solution */}
        {step === 2 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Lightbulb className="h-5 w-5 text-primary" />
                Pain Points → VEDD Solutions
              </CardTitle>
              <p className="text-sm text-muted-foreground">Connect what they told you in discovery to the VEDD feature that fixes it. Use their exact words back at them — when you speak their language, the solution feels like it was made for them specifically.</p>
            </CardHeader>
            <CardContent className="space-y-4">
              {painSolutions.map((ps, i) => (
                <div key={i} className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="flex items-center gap-2 px-4 py-2.5 bg-destructive/5 border-b border-border">
                    <X className="h-4 w-4 text-destructive" />
                    <p className="font-semibold text-sm text-destructive">{ps.pain}</p>
                  </div>
                  <div className="px-4 py-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle className="h-4 w-4 text-green-500" />
                        <p className="text-xs font-semibold text-green-500 uppercase tracking-wide">VEDD Solution</p>
                      </div>
                      <CopyButton text={ps.solution} />
                    </div>
                    <p className="text-sm text-muted-foreground leading-relaxed">{ps.solution}</p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Step 3: Platform Demo */}
        {step === 3 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-primary" />
                Platform Demo Talking Points
              </CardTitle>
              <p className="text-sm text-muted-foreground">Walk through these on a screen share or describe them verbally. Keep it focused — don't show everything, show what matters to them.</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg bg-primary/5 border border-primary/20 p-3 text-xs text-primary">
                <strong>🔥 Real Talk:</strong> Ask "What do you want to see first?" — let them guide the demo to what they care about most. Don't show everything at once. Show what matters to them based on what they said in discovery. Less is more.
              </div>
              {demoPoints.map((dp, i) => (
                <div key={i} className="rounded-xl border border-border bg-card p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="h-5 w-5 rounded-full bg-primary/10 flex items-center justify-center">
                        <span className="text-[10px] font-bold text-primary">{i + 1}</span>
                      </div>
                      <p className="font-semibold text-sm">{dp.step}</p>
                    </div>
                    <CopyButton text={dp.detail} />
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed">{dp.detail}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Step 4: Pricing */}
        {step === 4 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <DollarSign className="h-5 w-5 text-primary" />
                Pricing Walkthrough Scripts
              </CardTitle>
              <p className="text-sm text-muted-foreground">Always build the value first, then drop the price. Never lead with the number. When they already see what they're getting, the price hits completely different.</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <ScriptBlock
                label="Value Anchor (say this before any price)"
                text={`"Real talk — most serious traders are running 4 to 7 different tools just to get what VEDD gives you in one platform. TradingView for charts, a signal provider for the calls, an EA builder for automation, a news terminal for sentiment, a copy trade service for execution — that's $300 to $500 a month easy, and you're still switching between apps. VEDD does all of that in one spot. That's not just more efficient — that's just smarter."`}
                highlight
              />
              {pricingScripts.map((ps, i) => (
                <div key={i} className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-semibold text-sm">{ps.plan}</p>
                      <p className="text-xs text-primary font-medium">{ps.price}</p>
                    </div>
                    <CopyButton text={ps.script} />
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{ps.script}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Step 5: Objections */}
        {step === 5 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageSquare className="h-5 w-5 text-primary" />
                Objection Handling
              </CardTitle>
              <p className="text-sm text-muted-foreground">Click any objection to see how to flip it. Real talk — an objection is a question in disguise. They're not saying no, they're saying "help me understand why this is worth it." That's your cue to pull up.</p>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="rounded-lg bg-primary/5 border border-primary/20 p-3 text-xs text-primary">
                <strong>💯 The Rule:</strong> Always acknowledge first — "That's valid", "I hear you", "Facts, I get that" — THEN respond. Never argue, never get defensive. An objection means they're interested. They just need the right answer to feel good about moving forward.
              </div>
              {objections.map((obj, i) => (
                <ObjectionCard key={i} objection={obj.objection} response={obj.response} />
              ))}
            </CardContent>
          </Card>
        )}

        {/* Step 6: Closing */}
        {step === 6 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Target className="h-5 w-5 text-primary" />
                Closing Scripts
              </CardTitle>
              <p className="text-sm text-muted-foreground">Use the technique that fits the conversation. Always ask for the sale — if you don't ask, the answer is always no.</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg bg-primary/5 border border-primary/20 p-3 text-xs text-primary">
                <strong>Before You Close:</strong> Confirm they have no remaining questions. A close attempted too early will feel pushy — make sure they've had their objections addressed first.
              </div>
              {closingScripts.map((cs, i) => (
                <ScriptCard key={i} title={cs.title} text={cs.text} />
              ))}
              <div className="rounded-lg bg-muted/30 border border-border p-3">
                <p className="text-xs font-semibold text-muted-foreground mb-1">After They Say Yes</p>
                <p className="text-xs text-muted-foreground">Send them the signup link immediately. Stay on the call while they sign up if possible. Celebrate with them. Add them to your ambassador network for ongoing support.</p>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Step 7: Follow-Up */}
        {step === 7 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Mail className="h-5 w-5 text-primary" />
                Follow-Up Templates
              </CardTitle>
              <p className="text-sm text-muted-foreground">80% of sales happen after 5+ follow-ups. Be consistent, be valuable, be brief.</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg bg-primary/5 border border-primary/20 p-3 text-xs text-primary">
                <strong>Follow-Up Schedule:</strong> Same day → Day 3 → Day 7 → Day 14 → Day 30. After that, move to monthly touch points.
              </div>
              {followUps.map((fu, i) => (
                <div key={i} className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-sm">{fu.title}</p>
                    <CopyButton text={fu.text} />
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line font-mono text-xs bg-muted/30 rounded-lg p-3">{fu.text}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Step 8: Feature Finder — find their interest, scale them in it */}
        {step === 8 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Target className="h-5 w-5 text-primary" />
                Feature Finder — Find Their Interest, Scale Them In It
              </CardTitle>
              <p className="text-sm text-muted-foreground">Don't pitch everything. Ask the discovery question, find the ONE feature they lean into, then run that section: pain, proof, scale ladder Free to Premium, close. Listen to each section in G's voice before you run it.</p>
            </CardHeader>
            <CardContent className="space-y-4">
              {SALES_FEATURE_SECTIONS.map((f) => (
                <div key={f.id} className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-sm">{f.title}</p>
                    <ListenButton text={`${f.title} section, in G's voice.`}
                      audioUrl={`/api/ambassador/sales-script/narration/${f.id}`} requireRecordedVoice />
                  </div>
                  {([
                    ['Discovery opener', f.discovery], ['The pain', f.pain],
                    ['Feature proof', f.proof], ['Scale ladder', f.ladder],
                    ['The close', f.close], ['Objection handle', f.objection],
                  ] as const).map(([label, text]) => (
                    <div key={label} className="rounded-lg bg-muted/40 border border-border p-3">
                      <div className="flex items-center justify-between mb-1">
                        <p className="text-xs font-semibold text-primary uppercase tracking-wide">{label}</p>
                        <CopyButton text={text} />
                      </div>
                      <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{text}</p>
                    </div>
                  ))}
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Navigation */}
        <div className="flex items-center justify-between mt-6">
          <Button
            variant="outline"
            onClick={() => setStep(Math.max(0, step - 1))}
            disabled={step === 0}
            className="gap-2"
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </Button>
          <p className="text-xs text-muted-foreground">Step {step + 1} of {STEPS.length}</p>
          <Button
            onClick={() => setStep(Math.min(STEPS.length - 1, step + 1))}
            disabled={step === STEPS.length - 1}
            className="gap-2"
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

      </div>
    </div>
  );
}
