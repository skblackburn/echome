import { useState } from "react";
import { useParams, Link, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  MessageCircle, BookOpen, Mic, Brain, ChevronRight,
  Gift, Users, ScrollText, Sparkles, Heart, Pencil, FileText,
  AlertTriangle, Trash2, GitFork, Shield, FolderOpen
} from "lucide-react";
import type { Persona, Trait, Memory, Media } from "@shared/schema";
import { cn } from "@/lib/utils";
import { folderRichness, countAnsweredSections } from "@/lib/richness";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const API_BASE = "__PORT_5000__".startsWith("__") ? "" : "__PORT_5000__";

interface PersonaSummary { persona: Persona; traits: Trait[]; memories: Memory[]; media: Media[]; }
interface Milestone { id: number; recipientName: string; occasion: string; title: string; scheduledDate: string; status: string; }

function StatCard({ icon: Icon, label, count, color }: { icon: React.ElementType; label: string; count: number; color: string; }) {
  return (
    <div className="flex items-center gap-3 p-4 rounded-xl bg-muted/50 border border-border">
      <div className={`p-2 rounded-lg ${color}`}><Icon className="h-4 w-4" /></div>
      <div>
        <div className="text-xl font-semibold font-display text-foreground">{count}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </div>
    </div>
  );
}

function AnniversaryBanner({ persona }: { persona: Persona }) {
  const today = new Date();
  const todayMMDD = `${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const firstName = persona.name.split(" ")[0];

  // Check birthday
  const isBirthday = persona.birthYear && persona.birthYear.length === 4
    ? false // we only have year, not full date — skip
    : false;

  // Check remembrance date
  let isRemembrance = false;
  let remembranceLabel = "";
  if (persona.remembranceDate) {
    const remMMDD = persona.remembranceDate.slice(5); // MM-DD from YYYY-MM-DD
    isRemembrance = remMMDD === todayMMDD;
    if (isRemembrance) {
      const remYear = parseInt(persona.remembranceDate.slice(0, 4));
      const years = today.getFullYear() - remYear;
      remembranceLabel = years > 0 ? `${years} year${years !== 1 ? "s" : ""} ago today` : "Today";
    }
  }

  if (!isRemembrance) return null;

  return (
    <div className="rounded-2xl border border-rose-300/50 bg-rose-50 dark:bg-rose-950/20 p-5 flex items-start gap-4">
      <div className="p-2.5 rounded-xl bg-rose-100 dark:bg-rose-900/30 flex-shrink-0">
        <Heart className="h-5 w-5 text-rose-500" />
      </div>
      <div className="flex-1">
        <div className="text-sm font-semibold text-rose-700 dark:text-rose-400">
          Remembering {firstName} — {remembranceLabel}
        </div>
        <p className="text-xs text-rose-600/80 dark:text-rose-400/70 mt-0.5">
          Today is a meaningful day. {firstName} is here if you want to talk.
        </p>
        <Link href={`/persona/${persona.id}/chat`}>
          <button className="mt-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline">
            Start a conversation →
          </button>
        </Link>
      </div>
    </div>
  );
}

// Persona photo with an initials fallback if the image is missing or fails to load.
function HeroAvatar({ name, src }: { name: string; src?: string }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return (
      <img src={src} alt={name} onError={() => setFailed(true)}
        className="w-20 h-20 rounded-full object-cover ring-2 ring-primary/25 flex-shrink-0" />
    );
  }
  return (
    <div className="w-20 h-20 rounded-full bg-primary/15 ring-2 ring-primary/20 flex items-center justify-center flex-shrink-0">
      <span className="font-display font-semibold text-2xl text-primary">{name.slice(0, 2).toUpperCase()}</span>
    </div>
  );
}

// ── Personality & Values card ────────────────────────────────────────────────
// Friendly labels for the answers saved by the Echo intake. Wording is neutral so
// it reads correctly whether the Echo is about the user or someone else.
const TRAIT_LABELS: Record<string, string> = {
  description: "Description",
  unique: "What makes them unique",
  loved: "What they love",
  extra: "Other notes",
  value: "Core values",
  love_language: "How love is shown",
  comfort_style: "How comfort is given",
  decision_making: "How decisions are made",
  grounding: "What keeps them grounded",
  childhood: "Childhood",
  favorite_place: "Where home feels most like home",
  sensory: "Sensory memories",
  humor: "Humor & joy",
  hard_times: "Hard times",
  defining_moment: "Defining moments",
  interview_childhood: "Childhood & early life",
  interview_relationships: "Relationships & love",
  interview_turning_points: "Turning points",
  interview_wisdom: "Wisdom & lessons",
  interview_legacy: "Legacy & meaning",
};
const TRAIT_ORDER = Object.keys(TRAIT_LABELS);
// Short, list-like answers shown as chips; everything else is shown as readable text.
const CHIP_CATEGORIES = new Set(["value"]);

function traitLabel(category: string) {
  if (TRAIT_LABELS[category]) return TRAIT_LABELS[category];
  const spaced = category.replace(/[_-]+/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function TraitsCard({ traits, personaId }: { traits: Trait[]; personaId: number }) {
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const INITIAL_TEXT_ENTRIES = 3;

  const grouped: Record<string, string[]> = {};
  traits.forEach(t => {
    const text = (t.content || "").trim();
    if (!text) return;
    (grouped[t.category] ||= []).push(text);
  });
  const categories = Object.keys(grouped).sort((x, y) => {
    const ix = TRAIT_ORDER.indexOf(x), iy = TRAIT_ORDER.indexOf(y);
    return (ix === -1 ? 999 : ix) - (iy === -1 ? 999 : iy);
  });

  const chipCats = categories.filter(c => CHIP_CATEGORIES.has(c));
  const textCats = categories.filter(c => !CHIP_CATEGORIES.has(c));
  const visibleText = showAll ? textCats : textCats.slice(0, INITIAL_TEXT_ENTRIES);

  const toggle = (cat: string) =>
    setExpanded(prev => {
      const next = new Set(prev);
      next.has(cat) ? next.delete(cat) : next.add(cat);
      return next;
    });

  return (
    <Card className="paper-surface" data-testid="card-personality-values">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold text-foreground">Personality &amp; Values</CardTitle>
      </CardHeader>
      <CardContent className="pt-0 space-y-5 min-w-0">
        {chipCats.map(cat => {
          const chips = Array.from(new Set(grouped[cat].flatMap(v => v.split(",").map(x => x.trim()).filter(Boolean))));
          return (
            <div key={cat}>
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{traitLabel(cat)}</div>
              <div className="flex flex-wrap gap-1.5">
                {chips.map(c => (
                  <Badge key={c} variant="secondary" className="text-xs max-w-full whitespace-normal break-words">{c}</Badge>
                ))}
              </div>
            </div>
          );
        })}

        {visibleText.map(cat => {
          const body = grouped[cat].join("\n\n");
          const isLong = body.length > 180;
          const isOpen = expanded.has(cat);
          return (
            <div key={cat} className="min-w-0">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">{traitLabel(cat)}</div>
              <p
                className={cn(
                  "text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap break-words",
                  isLong && !isOpen && "line-clamp-3"
                )}
              >
                {body}
              </p>
              {isLong && (
                <button
                  type="button"
                  onClick={() => toggle(cat)}
                  className="mt-1 text-xs font-medium text-primary hover:underline"
                  data-testid={`button-toggle-${cat}`}
                >
                  {isOpen ? "Show less" : "Read more"}
                </button>
              )}
            </div>
          );
        })}

        <div className="flex items-center justify-between pt-1 border-t border-border">
          {textCats.length > INITIAL_TEXT_ENTRIES ? (
            <button
              type="button"
              onClick={() => setShowAll(v => !v)}
              className="text-xs font-medium text-primary hover:underline pt-3"
              data-testid="button-show-all-traits"
            >
              {showAll ? "Show fewer" : `Show all ${textCats.length} answers`}
            </button>
          ) : <span />}
          <Link href={`/persona/${personaId}/create`}>
            <span className="text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer pt-3 inline-block">
              Edit answers
            </span>
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

export default function PersonaDashboard() {
  const { id } = useParams<{ id: string }>();
  const personaId = parseInt(id);
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Delete echo state
  const [deleteStep, setDeleteStep] = useState<0 | 1 | 2>(0);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [forking, setForking] = useState(false);

  const handleDeleteEcho = async () => {
    setDeleting(true);
    try {
      await apiRequest("DELETE", `/api/personas/${personaId}`);
      toast({ title: "Echo deleted", description: "The Echo and all its data have been permanently deleted." });
      setDeleteStep(0);
      setDeleteConfirmText("");
      queryClient.invalidateQueries({ queryKey: ["/api/personas"] });
      navigate("/dashboard");
    } catch (err) {
      toast({ title: "Error", description: "Failed to delete Echo.", variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  const { data, isLoading } = useQuery<PersonaSummary>({
    queryKey: ["/api/personas", personaId, "summary"],
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/api/personas/${personaId}/summary`);
      if (!res.ok) throw new Error("Not found");
      return res.json();
    },
  });

  const { data: milestones = [] } = useQuery<Milestone[]>({
    queryKey: ["/api/personas", personaId, "milestones"],
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/api/personas/${personaId}/milestones`);
      return res.json();
    },
  });

  if (isLoading) {
    return (
      <Layout backTo="/dashboard" backLabel="Home">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-4">
          <Skeleton className="h-24 rounded-xl" /><Skeleton className="h-40 rounded-xl" />
        </div>
      </Layout>
    );
  }

  if (!data) {
    return (
      <Layout backTo="/dashboard" backLabel="Home">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
          <p className="text-muted-foreground">Echo not found.</p>
        </div>
      </Layout>
    );
  }

  const { persona, traits, memories, media } = data;
  const firstName = persona.name.split(" ")[0];
  const isInherited = !!(persona as any)._isInherited;
  const isShared = (persona as any).isShared;
  const heirAccess = (persona as any)._heirAccess;
  const isReadOnly = isInherited && heirAccess === "read_only";

  const handleFork = async () => {
    if (!confirm("This will create your own private version of this Echo. It will start with everything that's here now, but you'll be the only one who sees your future contributions and conversations. You can still access the shared Echo too.")) return;
    setForking(true);
    try {
      const res = await apiRequest("POST", `/api/personas/${personaId}/fork`);
      const forked = await res.json();
      toast({ title: "Private copy created", description: `Your copy of ${firstName}'s Echo is ready.` });
      queryClient.invalidateQueries({ queryKey: ["/api/personas"] });
      navigate(`/persona/${forked.id}`);
    } catch (err) {
      toast({ title: "Couldn't fork", description: String(err), variant: "destructive" });
    } finally {
      setForking(false);
    }
  };
  const audioCount = media.filter(m => m.type === "audio").length;
  const docCount = memories.filter(m => m.type === "document").length;
  const storyCount = memories.filter(m => m.type !== "document").length;
  const totalFolderItems = memories.length; // total memories including docs
  const echoUnlocked = totalFolderItems >= 2; // Echo visible after 2 memories
  const isSelfPersona = persona.relationship === "myself" || (persona as any).selfMode === true;
  const sectionsAnswered = countAnsweredSections(traits);

  const today = new Date().toISOString().split("T")[0];
  const dueMilestones = milestones.filter(m => m.status === "scheduled" && m.scheduledDate <= today);
  const upcomingMilestones = milestones.filter(m => m.status === "scheduled" && m.scheduledDate > today);

  // Folder richness — shared with the home page so both always show the same number
  const { score, label: scoreLabel, tone } = folderRichness({ persona, traits, memories, media });
  const scoreColor = tone === "high" ? "text-emerald-600 dark:text-emerald-400" : tone === "mid" ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground";

  return (
    <Layout backTo="/dashboard" backLabel="Home" title={persona.name}>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-5">

        {/* Shared Echo banner */}
        {isInherited && (
          <div className="rounded-2xl border border-purple-300/50 bg-purple-50 dark:bg-purple-950/20 p-5 flex items-start gap-4">
            <div className="p-2.5 rounded-xl bg-purple-100 dark:bg-purple-900/30 flex-shrink-0">
              <Heart className="h-5 w-5 text-purple-500" />
            </div>
            <div className="flex-1">
              <div className="text-sm font-semibold text-purple-700 dark:text-purple-400 flex items-center gap-2">
                Shared family Echo
                <Badge variant="outline" className="text-xs border-purple-300 text-purple-600 dark:text-purple-400 gap-1">
                  <Shield className="h-3 w-3" />
                  {heirAccess === "full" ? "Full access" : "View & chat only"}
                </Badge>
              </div>
              <p className="text-xs text-purple-600/80 dark:text-purple-400/70 mt-0.5">
                This Echo was shared with you. {isReadOnly ? "You can chat and view memories." : "You can chat, view, and contribute memories."}
              </p>
              <div className="flex gap-2 mt-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 text-xs border-purple-300 text-purple-700 dark:text-purple-400 hover:bg-purple-100 dark:hover:bg-purple-900/30"
                  disabled={forking}
                  onClick={handleFork}
                >
                  <GitFork className="h-3.5 w-3.5" />
                  {forking ? "Creating copy..." : "Fork a private copy"}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Anniversary banner */}
        <AnniversaryBanner persona={persona} />

        {/* Due milestones banner */}
        {dueMilestones.length > 0 && (
          <Link href={`/persona/${personaId}/milestones`}>
            <div className="rounded-2xl border-2 border-amber-400/50 bg-amber-50 dark:bg-amber-950/20 p-4 flex items-center gap-4 cursor-pointer hover:border-amber-400/70 transition-colors">
              <div className="p-2.5 rounded-xl bg-amber-100 dark:bg-amber-900/30 flex-shrink-0">
                <Gift className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="flex-1">
                <div className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                  {dueMilestones.length === 1 ? "A milestone message is waiting" : `${dueMilestones.length} milestone messages are waiting`}
                </div>
                <p className="text-xs text-amber-600/80 dark:text-amber-400/70 mt-0.5">
                  For {dueMilestones.map(m => m.recipientName).join(", ")} — tap to open
                </p>
              </div>
              <ChevronRight className="h-5 w-5 text-amber-500 flex-shrink-0" />
            </div>
          </Link>
        )}

        {/* Hero */}
        <div className="flex items-start gap-5">
          <HeroAvatar
            name={persona.name}
            src={(persona as any).avatarUrl || (persona.photo ? `${API_BASE}/uploads/${persona.photo}` : "")}
          />
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-0.5 flex-wrap">
              <h1 className="font-display text-xl font-semibold text-foreground">{persona.name}</h1>
              {!isInherited && (
                <Link href={`/persona/${personaId}/edit`}>
                  <button className="p-1 rounded-md text-muted-foreground/50 hover:text-muted-foreground transition-colors" title="Edit profile">
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </Link>
              )}
              <Badge variant="outline" className="capitalize border-primary/30 text-primary text-xs">{persona.relationship}</Badge>
              {persona.pronouns && <Badge variant="outline" className="text-xs text-muted-foreground">{persona.pronouns}</Badge>}
            </div>
            {persona.birthYear && <p className="text-sm text-muted-foreground">b. {persona.birthYear}{persona.birthPlace ? ` · ${persona.birthPlace}` : ""}</p>}
            {persona.bio && <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed line-clamp-2">{persona.bio}</p>}
          </div>
        </div>

        {/* Echo health */}
        <div className="rounded-xl border border-border bg-card p-4 paper-surface">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium text-foreground">Folder richness</span>
            </div>
            <div className="flex items-center gap-2">
              <span className={cn("text-sm font-semibold", scoreColor)}>{score}%</span>
              <span className="text-xs text-muted-foreground">— {scoreLabel}</span>
            </div>
          </div>
          <div className="w-full bg-muted rounded-full h-2">
            <div className={cn("h-2 rounded-full transition-all", tone === "high" ? "bg-emerald-500" : tone === "mid" ? "bg-amber-500" : "bg-muted-foreground/40")}
              style={{ width: `${score}%` }} />
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard icon={BookOpen} label="Memories" count={storyCount} color="bg-primary/10 text-primary" />
          <StatCard icon={Brain} label="Traits" count={traits.length} color="bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" />
          <StatCard icon={Mic} label="Recordings" count={audioCount} color="bg-rose-100 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400" />
          <StatCard icon={ScrollText} label="Documents" count={docCount} color="bg-sky-100 text-sky-600 dark:bg-sky-900/30 dark:text-sky-400" />
        </div>

        {/* PRIMARY — Two clear actions, no duplicates */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">

          {/* Folder — the main destination */}
          <Link href={`/persona/${personaId}/folder`}>
            <Card className="cursor-pointer transition-all hover:-translate-y-0.5 border-2 border-primary/30 hover:border-primary/60 h-full">
              <CardContent className="p-5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-md bg-primary/10"><FolderOpen className="h-5 w-5 text-primary" /></div>
                  <div>
                    <div className="font-semibold text-foreground">{firstName}'s Folder</div>
                    <div className="text-sm text-muted-foreground">
                      {storyCount + docCount} item{(storyCount + docCount) !== 1 ? "s" : ""} · letters, stories, photos
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 text-muted-foreground" />
              </CardContent>
            </Card>
          </Link>

          {/* Echo — speak or create/resume */}
          {echoUnlocked ? (
            <Link href={`/persona/${personaId}/chat`}>
              <Card className="echo-glow echo-glow-hover cursor-pointer transition-all hover:-translate-y-0.5 bg-primary text-primary-foreground border-0 h-full">
                <CardContent className="p-5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-md bg-white/15"><MessageCircle className="h-5 w-5" /></div>
                    <div>
                      <div className="font-semibold">Speak with {firstName}</div>
                      <div className="text-sm opacity-75">AI Echo conversation</div>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 opacity-60" />
                </CardContent>
              </Card>
            </Link>
          ) : (
            <Link href={`/persona/${personaId}/create`}>
              <Card className="cursor-pointer transition-all hover:-translate-y-0.5 border-2 border-dashed border-primary/40 hover:border-primary/70 h-full">
                <CardContent className="p-5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-md bg-primary/10"><Sparkles className="h-5 w-5 text-primary" /></div>
                    <div>
                      <div className="font-semibold text-foreground">
                        {traits && traits.length > 0 ? "Resume Echo Creation" : "Create an Echo"}
                        {" "}<span className="text-xs font-normal text-muted-foreground">(optional)</span>
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {traits && traits.length > 0
                          ? `${traits.length} answer${traits.length === 1 ? "" : "s"} saved · pick up where you left off`
                          : "Guided intake · takes about 10 minutes"}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-primary/60" />
                </CardContent>
              </Card>
            </Link>
          )}
        </div>

        {/* Guided questions — always reachable once the Echo card becomes "Speak with" */}
        {echoUnlocked && !isInherited && (
          <Link href={`/persona/${personaId}/create`} className="block">
            <Card className="cursor-pointer transition-all hover:-translate-y-0.5 border border-primary/30 hover:border-primary/60" data-testid="card-guided-questions">
              <CardContent className="p-5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 rounded-md bg-primary/10 flex-shrink-0"><Brain className="h-5 w-5 text-primary" /></div>
                  <div className="min-w-0">
                    <div className="font-semibold text-foreground">
                      {sectionsAnswered === 0
                        ? (isSelfPersona ? "Answer questions about you" : `Answer questions about ${firstName}`)
                        : sectionsAnswered < 4
                          ? "Continue the questions"
                          : (isSelfPersona ? "Review or edit your answers" : `Review or edit ${firstName}'s answers`)}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      {sectionsAnswered === 0
                        ? "Guided questions · about 10 minutes"
                        : `${sectionsAnswered} of 4 sections answered`}
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 text-muted-foreground flex-shrink-0" />
              </CardContent>
            </Card>
          </Link>
        )}

        {/* SECONDARY — Supporting features, clearly labelled */}
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide px-1">More</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">

            {/* Milestone Messages */}
            {!isInherited && (
              <Link href={`/persona/${personaId}/milestones`}>
                <div className="flex items-center gap-3 p-3.5 rounded-xl border border-border bg-card hover:border-amber-400/40 hover:bg-amber-50/50 dark:hover:bg-amber-950/10 transition-all cursor-pointer group">
                  <Gift className="h-4 w-4 text-muted-foreground group-hover:text-amber-600 dark:group-hover:text-amber-400 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-foreground">Milestone Messages</div>
                    <div className="text-xs text-muted-foreground">
                      {upcomingMilestones.length > 0 ? `${upcomingMilestones.length} upcoming` : "Future messages"}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                </div>
              </Link>
            )}

            {/* Family Sharing */}
            {!isInherited && (
              <Link href={`/persona/${personaId}/family`}>
                <div className="flex items-center gap-3 p-3.5 rounded-xl border border-border bg-card hover:border-primary/40 hover:bg-muted/30 transition-all cursor-pointer group">
                  <Users className="h-4 w-4 text-muted-foreground group-hover:text-primary flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-foreground">Family Sharing</div>
                    <div className="text-xs text-muted-foreground">Invite family</div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                </div>
              </Link>
            )}

            {/* Conversation Journal — only after Echo unlocked */}
            {echoUnlocked && (
              <Link href={`/persona/${personaId}/journal`}>
                <div className="flex items-center gap-3 p-3.5 rounded-xl border border-border bg-card hover:border-primary/40 hover:bg-muted/30 transition-all cursor-pointer group">
                  <ScrollText className="h-4 w-4 text-muted-foreground group-hover:text-primary flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-foreground">Conversation Journal</div>
                    <div className="text-xs text-muted-foreground">Past Echo conversations</div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                </div>
              </Link>
            )}

          </div>
        </div>

        {/* Personality & Values */}
        {traits.length > 0 && <TraitsCard traits={traits} personaId={personaId} />}

        {/* ── Settings link (replaces Danger Zone — delete moved to Settings) ── */}
        {!isInherited && (
          <div className="pt-2 border-t border-border">
            <Link href={`/persona/${personaId}/edit`}>
              <button className="text-xs text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1.5">
                <Pencil className="h-3 w-3" />
                Edit profile · Settings · Delete Echo
              </button>
            </Link>
          </div>
        )}

        {/* Delete Echo — Step 1: Warning */}
        <Dialog open={deleteStep === 1} onOpenChange={(open) => { if (!open) setDeleteStep(0); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle className="h-5 w-5" />
                Delete this Echo?
              </DialogTitle>
              <DialogDescription>
                Are you sure you want to delete {persona.name}? All uploaded documents, conversations, and writing style data for this Echo will be permanently deleted. This cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button variant="outline" onClick={() => setDeleteStep(0)}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={() => setDeleteStep(2)}>
                I understand, continue
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Delete Echo — Step 2: Type name to confirm */}
        <Dialog open={deleteStep === 2} onOpenChange={(open) => { if (!open) { setDeleteStep(0); setDeleteConfirmText(""); } }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="text-destructive">Confirm permanent deletion</DialogTitle>
              <DialogDescription>
                Type <span className="font-mono font-bold text-foreground">{persona.name}</span> below to confirm you want to permanently delete this Echo and all its data.
              </DialogDescription>
            </DialogHeader>
            <div className="py-2">
              <Input
                placeholder={`Type "${persona.name}" to confirm`}
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                className="font-mono"
                autoFocus
              />
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button variant="outline" onClick={() => { setDeleteStep(0); setDeleteConfirmText(""); }} disabled={deleting}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={deleteConfirmText !== persona.name || deleting}
                onClick={handleDeleteEcho}
              >
                {deleting ? "Deleting..." : "Delete Echo"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
