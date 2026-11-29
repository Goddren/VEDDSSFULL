import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Building2 } from "lucide-react";

// ─────────────────────────────────────────────────────────────────────────────
// THE AGENT TOWER — the whole building on one page. Every floor is a crew
// of agents with a job, fed LIVE by GET /api/agent-tower (a read-only
// roll-up of the shadow ledger, guard events, the improvement loop, the
// engine states and the TradeLocker store). A floor with nothing to show
// says "no read yet" — numbers are never made up. Kill switch
// AGENT_TOWER=off renders the tower dark.
// ─────────────────────────────────────────────────────────────────────────────

type TowerChip = { label: string; value: string };
type TowerFloor = { status: "working" | "quiet" | "noread" | "off"; statusLine: string; chips: TowerChip[] };
type TowerReport = {
  ok: boolean;
  lightsOff: boolean;
  generatedAt: string;
  floors: { floor1: TowerFloor; floor2: TowerFloor; floor3: TowerFloor; floor4: TowerFloor; floor5: TowerFloor; propDesk: TowerFloor };
};

const FLOORS: Array<{
  key: keyof TowerReport["floors"]; tag: string; name: string; label: string; art: string; initials: string;
}> = [
  { key: "floor5", tag: "Floor 5 · Top floor", name: "THE PENTHOUSE", label: "Watches the whole tower. Nobody's numbers hide.", art: "/tower/floor5-overseer.png", initials: "PT" },
  { key: "floor4", tag: "Floor 4", name: "THE VAULT", label: "Every lesson on file. Nothing gets forgotten.", art: "/tower/floor4-librarian.png", initials: "VT" },
  { key: "floor3", tag: "Floor 3", name: "THE MANAGERS", label: "Once you're in, they ride the trade with you.", art: "/tower/floor3-manager.png", initials: "MG" },
  { key: "floor2", tag: "Floor 2", name: "THE DOOR", label: "Nothing sloppy gets through the door.", art: "/tower/floor2-gatekeeper.png", initials: "DR" },
  { key: "floor1", tag: "Floor 1 · Ground floor", name: "THE FLOOR", label: "Where the trades happen. Every engine clocks in here.", art: "/tower/floor1-traders.png", initials: "FL" },
  { key: "propDesk", tag: "Ground level · Side desk", name: "THE PROP DESK", label: "Challenges on watch. Funded is the goal.", art: "/tower/prop-desk.png", initials: "PD" },
];

function FloorArt({ src, initials, name }: { src: string; initials: string; name: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    return (
      <div className="flex h-36 w-28 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-zinc-700 to-zinc-900 text-2xl font-black tracking-widest text-amber-400 sm:h-44 sm:w-36" aria-label={name}>
        {initials}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      onError={() => setBroken(true)}
      className="h-36 w-28 shrink-0 rounded-lg object-cover sm:h-44 sm:w-36"
      loading="lazy"
    />
  );
}

function statusBadge(status: TowerFloor["status"]) {
  switch (status) {
    case "working": return <Badge className="bg-emerald-600 text-white">Working</Badge>;
    case "quiet": return <Badge className="bg-amber-500 text-white">Quiet</Badge>;
    case "off": return <Badge variant="secondary">Lights off</Badge>;
    default: return <Badge variant="outline">No read yet</Badge>;
  }
}

function FloorCard({ def, floor }: { def: (typeof FLOORS)[number]; floor: TowerFloor }) {
  const dark = floor.status === "off";
  return (
    <Card data-testid={`agent-tower-${def.key}`} className={dark ? "bg-zinc-950 text-zinc-400 border-zinc-800" : ""}>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-muted-foreground">{def.tag}</span>
          {statusBadge(floor.status)}
        </div>
        <CardTitle className="text-xl font-black tracking-tight">{def.name}</CardTitle>
        <p className="text-sm text-muted-foreground">{def.label}</p>
      </CardHeader>
      <CardContent>
        <div className="flex gap-4">
          <FloorArt src={def.art} initials={def.initials} name={def.name} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{floor.statusLine}</p>
            {floor.chips.length > 0 ? (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {floor.chips.map((c, i) => (
                  <div key={i} className="rounded-md bg-muted/60 px-3 py-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{c.label}</div>
                    <div className="truncate text-sm font-bold" title={c.value}>{c.value}</div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                {dark ? "The tower is dark right now." : "Nothing on the board yet — this crew has not reported in."}
              </p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function AgentTowerPage() {
  const { data, isLoading, isError } = useQuery<TowerReport>({
    queryKey: ["/api/agent-tower"],
    queryFn: async () => (await apiRequest("GET", "/api/agent-tower")).json(),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  return (
    <div className="container mx-auto max-w-4xl px-4 py-6" data-testid="agent-tower-page">
      <div className="mb-6 flex items-start gap-3">
        <Building2 className="mt-1 h-8 w-8 text-amber-500" />
        <div>
          <h1 className="text-3xl font-black tracking-tight">The Agent Tower</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Every agent in the building, on one page. Real numbers only — a floor with nothing to show says so, straight up.
          </p>
        </div>
      </div>

      {isLoading && (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Clocking in… the crew is on its way up.</CardContent></Card>
      )}
      {isError && (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No read yet — the tower did not answer. Give it a minute and refresh.</CardContent></Card>
      )}
      {data && (
        <div className="flex flex-col gap-4">
          {data.lightsOff && (
            <Card className="bg-zinc-950 text-zinc-300 border-zinc-800">
              <CardContent className="py-4 text-center text-sm font-semibold">Tower lights off — the building is dark right now.</CardContent>
            </Card>
          )}
          {FLOORS.map((def) => (
            <FloorCard key={def.key} def={def} floor={data.floors[def.key]} />
          ))}
          <p className="pb-4 text-center text-xs text-muted-foreground">
            Last roll-up {new Date(data.generatedAt).toLocaleString()} · Read-only — this page watches the building, it never touches a trade.
          </p>
        </div>
      )}
    </div>
  );
}
