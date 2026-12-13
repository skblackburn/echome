import { useState, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, useLocation } from "wouter";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Loader2, Pencil, Trash2, Save, Check, X, ImageOff, Upload } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Persona, PhotoMemory } from "@shared/schema";

export default function PhotoMemoryDetail() {
  const params = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [imgFailed, setImgFailed] = useState(false);
  const [imgVersion, setImgVersion] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const id = parseInt(params.id || "0");

  const { data: photoMemory, isLoading } = useQuery<PhotoMemory>({
    queryKey: [`/api/photo-memories/${id}`],
    enabled: !!id,
  });

  const { data: personas = [] } = useQuery<Persona[]>({
    queryKey: ["/api/personas"],
  });

  const saveMutation = useMutation({
    mutationFn: async ({ userResponses, status }: { userResponses: Array<{ question: string; answer: string }>; status?: string }) => {
      const body: Record<string, unknown> = { userResponses };
      if (status) body.status = status;
      const res = await apiRequest("PUT", `/api/photo-memories/${id}`, body);
      return res.json() as Promise<PhotoMemory>;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/photo-memories/${id}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/photo-memories"] });
      setEditing(false);
      toast({ title: "Saved" });
    },
    onError: (err: Error) => {
      toast({ title: "Save failed", description: err.message, variant: "destructive" });
    },
  });

  const replaceMutation = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append("photo", file);
      const res = await fetch(`/api/photo-memories/${id}/photo`, { method: "PUT", body: fd, credentials: "include" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Upload failed");
      return res.json() as Promise<PhotoMemory>;
    },
    onSuccess: () => {
      setImgFailed(false);
      setImgVersion(v => v + 1);
      queryClient.invalidateQueries({ queryKey: [`/api/photo-memories/${id}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/photo-memories"] });
      toast({ title: "Photo replaced" });
    },
    onError: (e: Error) => toast({ title: "Couldn't replace photo", description: e.message, variant: "destructive" }),
  });

  const titleMutation = useMutation({
    mutationFn: async (title: string) => {
      const res = await apiRequest("PUT", `/api/photo-memories/${id}`, { title });
      return res.json() as Promise<PhotoMemory>;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/photo-memories/${id}`] });
      queryClient.invalidateQueries({ queryKey: [`/api/personas/${photoMemory?.personaId}/folder`] });
      queryClient.invalidateQueries({ queryKey: ["/api/personas", photoMemory?.personaId, "folder"] });
      setEditingTitle(false);
      toast({ title: "Title saved" });
    },
    onError: (err: Error) => {
      toast({ title: "Couldn't save title", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", `/api/photo-memories/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/photo-memories"] });
      queryClient.invalidateQueries({ queryKey: ["/api/photo-memories/limits"] });
      // Navigate back to the folder for this persona
      const pId = photoMemory?.personaId;
      navigate(pId ? `/persona/${pId}/folder` : "/dashboard");
    },
  });

  // Back destination — go to the persona's folder, or dashboard if not yet loaded
  const folderBackTo = photoMemory ? `/persona/${photoMemory.personaId}/folder` : "/dashboard";

  if (isLoading) {
    return (
      <Layout backTo="/dashboard" backLabel="Home" title="Photo Memory">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6">
          <div className="animate-pulse space-y-4">
            <div className="h-64 bg-muted rounded-lg" />
            <div className="h-4 bg-muted rounded w-1/3" />
          </div>
        </div>
      </Layout>
    );
  }

  if (!photoMemory) {
    return (
      <Layout backTo="/dashboard" backLabel="Home" title="Photo Memory">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12 text-center">
          <p className="text-muted-foreground">Photo memory not found</p>
        </div>
      </Layout>
    );
  }

  const persona = personas.find(p => p.id === photoMemory.personaId);
  const questions = (photoMemory.aiPrompts as string[]) || [];
  const responses = (photoMemory.userResponses as Array<{ question: string; answer: string }>) || [];

  const startEditing = () => {
    const initialAnswers: Record<number, string> = {};
    questions.forEach((q, i) => {
      const existing = responses.find(r => r.question === q);
      initialAnswers[i] = existing?.answer || "";
    });
    setAnswers(initialAnswers);
    setEditing(true);
  };

  const handleSave = () => {
    const userResponses = questions.map((q, i) => ({
      question: q,
      answer: answers[i] || "",
    })).filter(r => r.answer.trim());

    saveMutation.mutate({
      userResponses,
      status: photoMemory.status === "draft" ? "complete" : undefined,
    });
  };

  return (
    <Layout backTo={folderBackTo} backLabel="Folder" title={persona?.name || "Photo Memory"}>
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        {/* Photo */}
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          data-testid="input-replace-photo"
          onChange={e => { const f = e.target.files?.[0]; if (f) replaceMutation.mutate(f); e.target.value = ""; }}
        />
        {imgFailed ? (
          <div className="rounded-lg border border-dashed border-border bg-muted/40 px-6 py-10 text-center space-y-3">
            <ImageOff className="h-8 w-8 mx-auto text-muted-foreground" />
            <div>
              <p className="text-base font-semibold text-foreground">This photo isn't available</p>
              <p className="text-sm text-muted-foreground mt-1">Your description is safe. Add the photo again to see it here.</p>
            </div>
            <Button onClick={() => fileRef.current?.click()} disabled={replaceMutation.isPending} data-testid="button-replace-photo">
              {replaceMutation.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
              Add photo again
            </Button>
          </div>
        ) : (
          <div className="rounded-lg overflow-hidden border border-border">
            <img
              src={`/api/photo-memories/photo/${photoMemory.id}?v=${imgVersion}`}
              alt="Photo memory"
              onError={() => setImgFailed(true)}
              className="w-full max-h-96 object-contain bg-muted"
            />
          </div>
        )}

        {/* Title */}
        <div className="min-h-[2.5rem] flex items-center gap-2">
          {editingTitle ? (
            <>
              <Input
                autoFocus
                data-testid="input-photo-title"
                value={titleDraft}
                maxLength={120}
                onChange={e => setTitleDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") titleMutation.mutate(titleDraft);
                  if (e.key === "Escape") setEditingTitle(false);
                }}
                placeholder="Give this photo a title"
                className="text-base font-semibold"
              />
              <Button size="icon" className="h-9 w-9 flex-shrink-0" onClick={() => titleMutation.mutate(titleDraft)} disabled={titleMutation.isPending} aria-label="Save title" data-testid="button-save-title">
                {titleMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              </Button>
              <Button size="icon" variant="outline" className="h-9 w-9 flex-shrink-0" onClick={() => setEditingTitle(false)} aria-label="Cancel" data-testid="button-cancel-title">
                <X className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <>
              <h1 className="font-display text-xl font-semibold text-foreground truncate" data-testid="text-photo-title">
                {photoMemory.title || "Untitled photo"}
              </h1>
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 text-muted-foreground flex-shrink-0"
                onClick={() => { setTitleDraft(photoMemory.title || ""); setEditingTitle(true); }}
                data-testid="button-edit-title"
              >
                <Pencil className="h-3.5 w-3.5" />
                {photoMemory.title ? "Rename" : "Add title"}
              </Button>
            </>
          )}
        </div>

        {/* Meta */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Badge variant={photoMemory.status === "complete" ? "default" : "secondary"}>
              {photoMemory.status === "complete" ? "Complete" : "Draft"}
            </Badge>
            <span className="text-sm text-muted-foreground">
              {new Date(photoMemory.createdAt!).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}
            </span>
            {persona && <span className="text-sm text-muted-foreground">for {persona.name}</span>}
          </div>
          <div className="flex gap-2">
            {!editing && (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={startEditing}>
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-destructive hover:text-destructive"
              onClick={() => {
                if (confirm("Delete this photo memory?")) deleteMutation.mutate();
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </Button>
          </div>
        </div>

        {/* Q&A */}
        <Card className="p-6 space-y-5">
          {editing ? (
            <>
              {questions.map((question, i) => (
                <div key={i} className="space-y-2">
                  <label className="text-sm font-medium text-foreground">{question}</label>
                  <Textarea
                    value={answers[i] || ""}
                    onChange={(e) => setAnswers(prev => ({ ...prev, [i]: e.target.value }))}
                    placeholder="Write your answer..."
                    rows={3}
                  />
                </div>
              ))}
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
                <Button className="flex-1 gap-2" onClick={handleSave} disabled={saveMutation.isPending}>
                  {saveMutation.isPending ? (
                    <><Loader2 className="h-4 w-4 animate-spin" /> Saving...</>
                  ) : (
                    <><Save className="h-4 w-4" /> Save</>
                  )}
                </Button>
              </div>
            </>
          ) : responses.length > 0 ? (
            responses.map((r, i) => (
              <div key={i} className="space-y-1">
                <p className="text-sm font-medium text-foreground">{r.question}</p>
                <p className="text-sm text-muted-foreground whitespace-pre-wrap">{r.answer}</p>
              </div>
            ))
          ) : (
            <div className="text-center space-y-3 py-4">
              <p className="text-sm text-muted-foreground">No responses yet</p>
              <Button onClick={startEditing} className="gap-2">
                <Pencil className="h-4 w-4" />
                Answer Questions
              </Button>
            </div>
          )}
        </Card>
      </div>
    </Layout>
  );
}
