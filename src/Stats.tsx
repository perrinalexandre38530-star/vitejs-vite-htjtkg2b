import React, { useMemo, useState } from "react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar, Legend, PieChart, Pie, Cell } from "recharts";

/**
 * DARTS COUNTER — STATS MODULE
 * ------------------------------------------------------------
 * ✅ Plug & play React page for your app
 * ✅ Pure TypeScript types + computation utilities
 * ✅ Works with local in-memory demo data or your real match history
 * ✅ Clean Tailwind UI, ready for shadcn/ui integration later
 * ✅ Charts with Recharts (already used in your project stack)
 *
 * How to use quickly:
 * 1) Install deps:  npm i recharts
 * 2) Drop this file anywhere (e.g. src/pages/Stats.tsx) and route to it
 * 3) Replace DEMO_DATA with your persisted matches (or connect via props)
 * 4) If you already store matches differently, adapt with the `adaptFromYourShape()` function stub below
 */

// -----------------------------
// Types — minimal, flexible, extendable
// -----------------------------

export type PlayerID = string;

export type Dart = {
  /** Raw segment score (1..20 or 25/50). For miss, use 0. */
  base: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 25 | 50;
  /** 1=S, 2=D, 3=T. For bull (25/50), multiplier is 1 by convention. */
  mult: 1 | 2 | 3;
  /** Computed score for this dart (base*mult except 25/50) */
  score: number;
};

export type Visit = {
  darts: Dart[]; // length 1..3 (3 darts per visit), use shorter if leg ended mid-visit
  visitScore: number; // sum of darts.score for convenience
  remainingBefore: number; // X01 remaining *before* this visit (helps stats like first 9)
  remainingAfter: number;  // remaining after applying visitScore (can be <0 in bust rules if you track it)
  isCheckoutVisit?: boolean; // true if leg finished during this visit
  checkoutValue?: number; // value scored to finish (last-dart score)
};

export type Leg = {
  id: string;
  startingScore: number; // 301/501/701
  firstPlayerId: PlayerID;
  winnerId?: PlayerID; // defined when leg finished
  visitsByPlayer: Record<PlayerID, Visit[]>; // order preserved
  /** Optional: record of 100+/140+/180 etc if you already compute it live */
};

export type Match = {
  id: string;
  dateISO: string; // new Date().toISOString()
  gameType: "X01" | "Training" | "Other";
  players: PlayerID[]; // order fixed for charts/filters
  legs: Leg[];
  meta?: Record<string, any>;
};

// -----------------------------
// Derived types for stats outputs
// -----------------------------

export type PerLegStats = {
  legId: string;
  playerId: PlayerID;
  dartsThrown: number;
  totalScored: number;
  avgPerDart: number;
  avgPer3: number; // 3-dart average (PP3D)
  first9AvgPer3: number | null; // null if < 9 darts
  hundreds: number; // 100–139 visits count
  oneForties: number; // 140–179
  oneEighties: number; // 180s
  highestCheckout: number; // from this leg for this player
  checkoutHit: boolean; // did this player finish this leg
};

export type PerMatchAggregates = {
  matchId: string;
  dateISO: string;
  playerId: PlayerID;
  legsPlayed: number;
  legsWon: number;
  dartsThrown: number;
  totalScored: number;
  avgPer3: number;
  first9AvgPer3: number | null; // null if never reached 9 darts
  hundreds: number;
  oneForties: number;
  oneEighties: number;
  highestCheckout: number; // across legs in match
};

export type OverallStats = {
  playerId: PlayerID;
  matchesPlayed: number;
  legsPlayed: number;
  legsWon: number;
  dartsThrown: number;
  totalScored: number;
  avgPer3: number;
  first9AvgPer3: number | null;
  hundreds: number;
  oneForties: number;
  oneEighties: number;
  highestCheckout: number;
};

// -----------------------------
// Helpers
// -----------------------------

function sum(ns: number[]) { return ns.reduce((a, b) => a + b, 0); }
function mean(ns: number[]) { return ns.length ? sum(ns) / ns.length : 0; }
function round2(n: number) { return Math.round(n * 100) / 100; }

function countPowerVisits(visits: Visit[]) {
  let hundreds = 0, oneForties = 0, oneEighties = 0;
  for (const v of visits) {
    const s = v.visitScore;
    if (s >= 180) oneEighties++;
    else if (s >= 140) oneForties++;
    else if (s >= 100) hundreds++;
  }
  return { hundreds, oneForties, oneEighties };
}

function first9AvgPer3(visits: Visit[]): number | null {
  // Flatten darts and take first 9 darts; compute per-3 average from their sum
  const darts: number[] = [];
  for (const v of visits) {
    for (const d of v.darts) darts.push(d.score);
    if (darts.length >= 9) break;
  }
  if (darts.length < 9) return null;
  const total = darts.slice(0, 9).reduce((a, b) => a + b, 0);
  return total / 3; // average per 3 darts
}

function perLegForPlayer(leg: Leg, playerId: PlayerID): PerLegStats {
  const visits = leg.visitsByPlayer[playerId] || [];
  const visitScores = visits.map(v => v.visitScore);
  const dartsThrown = visits.reduce((acc, v) => acc + v.darts.length, 0);
  const totalScored = sum(visitScores);
  const avgPerDart = dartsThrown ? totalScored / dartsThrown : 0;
  const avgPer3 = avgPerDart * 3;
  const f9 = first9AvgPer3(visits);
  const power = countPowerVisits(visits);

  // Highest checkout for this player in this leg (if marked)
  const highestCheckout = Math.max(0, ...visits.map(v => v.isCheckoutVisit ? (v.checkoutValue ?? 0) : 0));

  return {
    legId: leg.id,
    playerId,
    dartsThrown,
    totalScored,
    avgPerDart: round2(avgPerDart),
    avgPer3: round2(avgPer3),
    first9AvgPer3: f9 === null ? null : round2(f9),
    hundreds: power.hundreds,
    oneForties: power.oneForties,
    oneEighties: power.oneEighties,
    highestCheckout,
    checkoutHit: leg.winnerId === playerId,
  };
}

function perMatchAggregates(match: Match, playerId: PlayerID): PerMatchAggregates {
  const legs = match.legs;
  const legStats = legs.map(l => perLegForPlayer(l, playerId));

  const legsPlayed = legStats.length;
  const legsWon = legStats.filter(s => s.checkoutHit).length;
  const dartsThrown = sum(legStats.map(s => s.dartsThrown));
  const totalScored = sum(legStats.map(s => s.totalScored));

  const avgPer3 = dartsThrown ? (totalScored / dartsThrown) * 3 : 0;
  const f9s = legStats.map(s => s.first9AvgPer3).filter((x): x is number => x !== null);
  const first9AvgPer3Value = f9s.length ? mean(f9s) : null;

  const hundreds = sum(legStats.map(s => s.hundreds));
  const oneForties = sum(legStats.map(s => s.oneForties));
  const oneEighties = sum(legStats.map(s => s.oneEighties));
  const highestCheckout = Math.max(0, ...legStats.map(s => s.highestCheckout));

  return {
    matchId: match.id,
    dateISO: match.dateISO,
    playerId,
    legsPlayed,
    legsWon,
    dartsThrown,
    totalScored,
    avgPer3: round2(avgPer3),
    first9AvgPer3: first9AvgPer3Value === null ? null : round2(first9AvgPer3Value),
    hundreds,
    oneForties,
    oneEighties,
    highestCheckout,
  };
}

export function computeOverallStats(matches: Match[], playerId: PlayerID): OverallStats {
  const perMatch = matches.map(m => perMatchAggregates(m, playerId));

  const matchesPlayed = perMatch.length;
  const legsPlayed = sum(perMatch.map(m => m.legsPlayed));
  const legsWon = sum(perMatch.map(m => m.legsWon));
  const dartsThrown = sum(perMatch.map(m => m.dartsThrown));
  const totalScored = sum(perMatch.map(m => m.totalScored));
  const avgPer3 = dartsThrown ? (totalScored / dartsThrown) * 3 : 0;

  const f9s = perMatch.map(m => m.first9AvgPer3).filter((x): x is number => x !== null);
  const first9AvgPer3Value = f9s.length ? mean(f9s) : null;

  const hundreds = sum(perMatch.map(m => m.hundreds));
  const oneForties = sum(perMatch.map(m => m.oneForties));
  const oneEighties = sum(perMatch.map(m => m.oneEighties));
  const highestCheckout = Math.max(0, ...perMatch.map(m => m.highestCheckout));

  return {
    playerId,
    matchesPlayed,
    legsPlayed,
    legsWon,
    dartsThrown,
    totalScored,
    avgPer3: round2(avgPer3),
    first9AvgPer3: first9AvgPer3Value === null ? null : round2(first9AvgPer3Value),
    hundreds,
    oneForties,
    oneEighties,
    highestCheckout,
  };
}

// -----------------------------
// Adapter stub — map from your existing shape if different
// -----------------------------

/**
 * Example adapter. Replace the body with a mapping from YOUR stored game format
 * to the Match type defined above. Use it to plug real data into the page.
 */
export function adaptFromYourShape(yourData: any): Match[] {
  // TODO: map your structure → Match[]
  // Return [] as a safe default.
  return [];
}

// -----------------------------
// Demo data (so the page renders immediately)
// -----------------------------

const DEMO_PLAYER_A = "p1";
const DEMO_PLAYER_B = "p2";

function dart(base: Dart["base"], mult: Dart["mult" ] = 1): Dart {
  const score = base === 25 || base === 50 ? base : Number(base) * mult;
  return { base, mult, score } as Dart;
}

function visit(darts: Dart[], remainingBefore: number, isCheckoutVisit?: boolean): Visit {
  const visitScore = darts.reduce((a,b) => a + b.score, 0);
  const remainingAfter = Math.max(0, remainingBefore - visitScore);
  const checkoutValue = isCheckoutVisit ? darts[darts.length - 1]?.score ?? 0 : undefined;
  return { darts, visitScore, remainingBefore, remainingAfter, isCheckoutVisit, checkoutValue };
}

const DEMO_MATCHES: Match[] = [
  {
    id: "m1",
    dateISO: new Date(Date.now() - 1000*60*60*24*7).toISOString(), // 1 week ago
    gameType: "X01",
    players: [DEMO_PLAYER_A, DEMO_PLAYER_B],
    legs: [
      {
        id: "m1l1",
        startingScore: 501,
        firstPlayerId: DEMO_PLAYER_A,
        winnerId: DEMO_PLAYER_A,
        visitsByPlayer: {
          [DEMO_PLAYER_A]: [
            visit([dart(20,3), dart(20,3), dart(20,3)], 501), // 180
            visit([dart(20,3), dart(20,3), dart(20,1)], 321), // 140
            visit([dart(17,3), dart(18,3), dart(16,3)], 181), // 153
            visit([dart(20,1), dart(15,1)], 28, true), // 35 (bust in real life, but demo finishes)
          ],
          [DEMO_PLAYER_B]: [
            visit([dart(20,3), dart(19,3), dart(12,3)], 501), // 171
            visit([dart(20,3), dart(19,1), dart(12,3)], 330), // 129
            visit([dart(18,3), dart(18,3), dart(18,3)], 201), // 162
            visit([dart(1,1)], 39), // 1
          ],
        },
      },
      {
        id: "m1l2",
        startingScore: 501,
        firstPlayerId: DEMO_PLAYER_B,
        winnerId: DEMO_PLAYER_B,
        visitsByPlayer: {
          [DEMO_PLAYER_A]: [
            visit([dart(20,3), dart(19,3), dart(12,3)], 501), // 171
            visit([dart(20,3), dart(20,3), dart(5,1)], 330), // 145
            visit([dart(18,3), dart(18,3), dart(18,3)], 185), // 162
            visit([dart(5,1), dart(1,1)], 23),
          ],
          [DEMO_PLAYER_B]: [
            visit([dart(20,3), dart(20,3), dart(20,3)], 501), // 180
            visit([dart(20,3), dart(20,3), dart(19,3)], 321), // 177
            visit([dart(10,1), dart(8,1)], 144, true), // 18 (finish)
          ],
        },
      },
    ],
  },
  {
    id: "m2",
    dateISO: new Date(Date.now() - 1000*60*60*24*2).toISOString(), // 2 days ago
    gameType: "X01",
    players: [DEMO_PLAYER_A],
    legs: [
      {
        id: "m2l1",
        startingScore: 501,
        firstPlayerId: DEMO_PLAYER_A,
        winnerId: DEMO_PLAYER_A,
        visitsByPlayer: {
          [DEMO_PLAYER_A]: [
            visit([dart(20,3), dart(20,3), dart(20,1)], 501), // 140
            visit([dart(19,3), dart(19,3), dart(19,3)], 361), // 171
            visit([dart(12,3), dart(13,3), dart(12,3)], 190), // 111
            visit([dart(10,1), dart(15,2)], 79, true), // 40 (D15 assumed 30 in demo; purely illustrative)
          ],
        },
      },
    ],
  },
];

// -----------------------------
// UI Components — Filters, Cards, Charts
// -----------------------------

type FilterState = {
  playerId: PlayerID | "ALL";
  gameType: "ALL" | "X01" | "Training" | "Other";
  period: "ALL" | "7D" | "30D" | "90D";
};

const DEFAULT_FILTERS: FilterState = {
  playerId: "ALL",
  gameType: "ALL",
  period: "ALL",
};

function applyFilters(matches: Match[], f: FilterState): Match[] {
  const now = Date.now();
  const windowMs = f.period === "7D" ? 7*86400e3 : f.period === "30D" ? 30*86400e3 : f.period === "90D" ? 90*86400e3 : null;
  return matches.filter(m => {
    if (f.gameType !== "ALL" && m.gameType !== f.gameType) return false;
    if (windowMs) {
      const t = new Date(m.dateISO).getTime();
      if (now - t > windowMs) return false;
    }
    if (f.playerId !== "ALL" && !m.players.includes(f.playerId)) return false;
    return true;
  });
}

function PlayerPicker({ players, value, onChange }: { players: PlayerID[]; value: PlayerID|"ALL"; onChange: (v: PlayerID|"ALL")=>void }) {
  return (
    <select className="select select-bordered bg-transparent border-zinc-700 rounded-xl px-3 py-2" value={value} onChange={e=>onChange(e.target.value as any)}>
      <option value="ALL">Tous les joueurs</option>
      {players.map(p => (<option key={p} value={p}>{p}</option>))}
    </select>
  );
}

function GameTypePicker({ value, onChange }: { value: FilterState["gameType"]; onChange: (v: FilterState["gameType"])=>void }) {
  return (
    <select className="select select-bordered bg-transparent border-zinc-700 rounded-xl px-3 py-2" value={value} onChange={e=>onChange(e.target.value as any)}>
      {(["ALL","X01","Training","Other"] as const).map(gt => (<option key={gt} value={gt}>{gt}</option>))}
    </select>
  );
}

function PeriodPicker({ value, onChange }: { value: FilterState["period"]; onChange: (v: FilterState["period"])=>void }) {
  return (
    <select className="select select-bordered bg-transparent border-zinc-700 rounded-xl px-3 py-2" value={value} onChange={e=>onChange(e.target.value as any)}>
      <option value="ALL">Tout</option>
      <option value="7D">7 jours</option>
      <option value="30D">30 jours</option>
      <option value="90D">90 jours</option>
    </select>
  );
}

function StatCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="rounded-2xl border border-zinc-800 p-4 bg-zinc-900/40 shadow-sm">
      <div className="text-zinc-400 text-sm">{label}</div>
      <div className="text-2xl font-semibold">{value}</div>
      {sub && <div className="text-xs text-zinc-500 mt-1">{sub}</div>}
    </div>
  );
}

// -----------------------------
// Charts data builders
// -----------------------------

function buildAvgTimeline(matches: Match[], playerId: PlayerID): { date: string; avg: number }[] {
  // Sort by date asc
  const ms = [...matches].sort((a,b)=> new Date(a.dateISO).getTime() - new Date(b.dateISO).getTime());
  return ms.map(m => ({ date: new Date(m.dateISO).toLocaleDateString(), avg: perMatchAggregates(m, playerId).avgPer3 }));
}

function buildPowerScores(matches: Match[], playerId: PlayerID) {
  const agg = matches.reduce((acc, m) => {
    const a = perMatchAggregates(m, playerId);
    acc.hundreds += a.hundreds;
    acc.oneForties += a.oneForties;
    acc.oneEighties += a.oneEighties;
    return acc;
  }, { hundreds: 0, oneForties: 0, oneEighties: 0 });
  return [
    { name: "100+", value: agg.hundreds },
    { name: "140+", value: agg.oneForties },
    { name: "180", value: agg.oneEighties },
  ];
}

// -----------------------------
// Page Component
// -----------------------------

export default function StatsPage({ matches: incomingMatches }: { matches?: Match[] }) {
  // If consumer passes matches, use them; otherwise demo
  const matches = incomingMatches && incomingMatches.length ? incomingMatches : DEMO_MATCHES;

  // Players universe
  const allPlayers = Array.from(new Set(matches.flatMap(m => m.players)));

  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const filtered = useMemo(() => applyFilters(matches, filters), [matches, filters]);

  // Choose focus player (for charts). If filter is ALL, default to first known player.
  const focusPlayer: PlayerID | null = filters.playerId === "ALL" ? (allPlayers[0] ?? null) : filters.playerId;

  // Aggregates for header cards (if focus player exists)
  const overall = useMemo(() => focusPlayer ? computeOverallStats(filtered, focusPlayer) : null, [filtered, focusPlayer]);

  // Chart data
  const timeline = useMemo(() => focusPlayer ? buildAvgTimeline(filtered, focusPlayer) : [], [filtered, focusPlayer]);
  const power = useMemo(() => focusPlayer ? buildPowerScores(filtered, focusPlayer) : [], [filtered, focusPlayer]);

  return (
    <div className="p-4 sm:p-6 md:p-8 text-zinc-100">
      <header className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Statistiques</h1>
          <p className="text-zinc-400">Analyse des performances par joueur, période et type de jeu.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PlayerPicker players={allPlayers} value={filters.playerId} onChange={v=>setFilters(f=>({...f, playerId: v}))} />
          <GameTypePicker value={filters.gameType} onChange={v=>setFilters(f=>({...f, gameType: v}))} />
          <PeriodPicker value={filters.period} onChange={v=>setFilters(f=>({...f, period: v}))} />
        </div>
      </header>

      {overall && (
        <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-8">
          <StatCard label="PP3D (moy.)" value={`${overall.avgPer3.toFixed(1)}`} sub="Moyenne par 3 fléchettes" />
          <StatCard label="First 9" value={overall.first9AvgPer3 ? overall.first9AvgPer3.toFixed(1) : "—"} sub="Moyenne sur 9 premières" />
          <StatCard label="Legs (G/P)" value={`${overall.legsWon}/${overall.legsPlayed}`} sub="Gagnés / Joués" />
          <StatCard label="Darts" value={overall.dartsThrown} sub="Total fléchettes" />
          <StatCard label="180s" value={overall.oneEighties} />
          <StatCard label="Hi Checkout" value={overall.highestCheckout} />
        </section>
      )}

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <div className="rounded-2xl border border-zinc-800 p-4 bg-zinc-900/40">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-lg font-semibold">Évolution PP3D</h2>
            <span className="text-xs text-zinc-500">par match</span>
          </div>
          <div className="w-full h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={timeline} margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" />
                <YAxis domain={[0, 'auto']} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="avg" name="PP3D" dot />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-800 p-4 bg-zinc-900/40">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-lg font-semibold">Puissance de score</h2>
            <span className="text-xs text-zinc-500">100+ / 140+ / 180</span>
          </div>
          <div className="w-full h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={power}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Legend />
                <Bar dataKey="value" name="Comptes" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Optional: checkout pie (requires attempts/hits data). Placeholder example using existing counts. */}
      <section className="rounded-2xl border border-zinc-800 p-4 bg-zinc-900/40">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-lg font-semibold">Répartition des 100+/140+/180</h2>
          <span className="text-xs text-zinc-500">Part dans les gros scores</span>
        </div>
        <div className="w-full h-72">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={power} dataKey="value" nameKey="name" outerRadius={100} label>
                {power.map((_, idx) => (
                  <Cell key={idx} />
                ))}
              </Pie>
              <Tooltip />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Developer notes */}
      <section className="mt-8 text-sm text-zinc-500">
        <h3 className="text-zinc-300 font-semibold mb-2">Intégration avec votre moteur de jeu</h3>
        <ul className="list-disc ml-5 space-y-1">
          <li>Si vos objets de partie ne correspondent pas aux types ci-dessus, implémentez <code>adaptFromYourShape()</code> pour convertir vers <code>Match[]</code>.</li>
          <li>Pour des stats de checkout précises (taux de doubles), marquez les visites de fin avec <code>isCheckoutVisit</code> et <code>checkoutValue</code>.</li>
          <li>Pour le First 9, le module prend les 9 premières fléchettes du joueur sur le leg (toutes visites confondues).</li>
          <li>Vous pouvez étendre les types (ex: <code>mode</code>, <code>tournamentId</code>) et filtrer via <code>FilterState</code>.</li>
        </ul>
      </section>
    </div>
  );
}
