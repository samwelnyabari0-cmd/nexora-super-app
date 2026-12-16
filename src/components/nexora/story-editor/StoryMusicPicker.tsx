import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  listCreatorMusicTracks,
  uploadCreatorMusicTrack,
  removeCreatorMusicTrack,
  setCreatorMusicVisibility,
  reportCreatorMusicTrack,
  type CreatorMusicTrack,
  type CreatorMusicVisibility,
} from "@/lib/story-music";
import type { StoryMusicSelection } from "@/lib/story-editor";

type Props = {
  userId: string;
  selectedTrackId?: string | null;
  onSelect: (track: StoryMusicSelection | null) => void;
};

export function StoryMusicPicker({ userId, selectedTrackId, onSelect }: Props) {
  const [tracks, setTracks] = useState<CreatorMusicTrack[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [artistName, setArtistName] = useState("");
  const [visibility, setVisibility] = useState<CreatorMusicVisibility>("private");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(true);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      setTracks(await listCreatorMusicTracks());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load your music library.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh, userId]);

  const chooseTrack = (track: CreatorMusicTrack) => {
    onSelect({
      trackId: track.id,
      title: track.title,
      artist: track.artist_name,
      startMs: 0,
      durationMs: Math.min(60000, Math.max(1000, track.duration_ms ?? 60000)),
      volume: 0.8,
      source: "creator",
    });
  };

  const upload = async () => {
    if (!file) { toast.error("Choose an audio file first."); return; }
    if (!rightsConfirmed) { toast.error("Confirm that you own or have permission to use this music."); return; }
    setLoading(true);
    try {
      const track = await uploadCreatorMusicTrack({
        userId,
        file,
        title: title || file.name.replace(/\\.[^.]+$/, ""),
        artistName,
        visibility,
        rightsConfirmed,
      });
      toast.success(visibility === "public" ? "Track published to the Nexora music library." : "Track saved privately.");
      setFile(null);
      setTitle("");
      setArtistName("");
      setRightsConfirmed(false);
      await refresh();
      chooseTrack(track);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not upload this track.");
    } finally {
      setLoading(false);
    }
  };

  return <section className="space-y-3 rounded-2xl border p-3">
    <div>
      <h3 className="text-sm font-semibold">Music Studio</h3>
      <p className="text-xs text-muted-foreground">Use a track from your library or upload your own music.</p>
    </div>
    {selectedTrackId && <Button type="button" size="sm" variant="outline" onClick={() => onSelect(null)}>Remove music from Story</Button>}
    <div className="space-y-2">
      <p className="text-xs font-semibold">Your music library</p>
      {refreshing ? <p className="text-xs text-muted-foreground">Loading tracks…</p> : tracks.length === 0 ? <p className="text-xs text-muted-foreground">No tracks yet. Upload your first track below.</p> : tracks.map((track) => <div key={track.id} className="space-y-2 rounded-xl bg-muted/40 p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0"><p className="truncate text-sm font-medium">{track.title}</p><p className="truncate text-xs text-muted-foreground">{track.artist_name || "Unknown artist"} · {track.visibility}</p></div>
          <Button type="button" size="sm" variant={selectedTrackId === track.id ? "default" : "secondary"} onClick={() => chooseTrack(track)}>{selectedTrackId === track.id ? "Selected" : "Use track"}</Button>
        </div>
        {track.playbackUrl && <audio controls preload="none" src={track.playbackUrl} className="h-9 w-full" />}
        <div className="flex justify-end gap-2">
          {track.owner_id === userId && <Button type="button" size="sm" variant="ghost" onClick={async () => { try { await setCreatorMusicVisibility(track.id, track.visibility === "public" ? "private" : "public", track.rights_confirmed); await refresh(); toast.success(track.visibility === "public" ? "Track made private." : "Track published."); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not change track visibility."); } }}>{track.visibility === "public" ? "Make private" : "Publish"}</Button>}
          {track.owner_id === userId
            ? <Button type="button" size="sm" variant="ghost" onClick={async () => { try { await removeCreatorMusicTrack(track); setTracks((current) => current.filter((item) => item.id !== track.id)); if (selectedTrackId === track.id) onSelect(null); toast.success("Track removed."); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not remove this track."); } }}>Remove</Button>
            : <Button type="button" size="sm" variant="ghost" onClick={async () => { try { await reportCreatorMusicTrack(track.id, userId, "I believe this track may be shared without permission."); toast.success("Report submitted."); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not submit report."); } }}>Report track</Button>}
        </div>
      </div>)}
    </div>
    <div className="space-y-2 border-t pt-3">
      <p className="text-xs font-semibold">Upload music from your phone</p>
      <input type="file" accept="audio/*" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="block w-full text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-muted file:px-3 file:py-2" />
      {file && <p className="truncate text-xs text-muted-foreground">{file.name}</p>}
      <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder="Track title" className="w-full rounded-xl border bg-background px-3 py-2 text-sm" />
      <input value={artistName} onChange={(event) => setArtistName(event.target.value)} maxLength={120} placeholder="Artist / creator name" className="w-full rounded-xl border bg-background px-3 py-2 text-sm" />
      <label className="flex items-center justify-between gap-3 text-xs">Track visibility<select value={visibility} onChange={(event) => setVisibility(event.target.value as CreatorMusicVisibility)} className="rounded-lg border bg-background p-2"><option value="private">Private — only me</option><option value="public">Public — discoverable by everyone</option></select></label>
      <label className="flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.target.checked)} className="mt-0.5" /><span>I own this recording or have permission to upload and share it. I understand that reported tracks may be removed.</span></label>
      <Button type="button" className="w-full" disabled={!file || !rightsConfirmed || loading} onClick={() => void upload()}>{loading ? "Uploading track…" : visibility === "public" ? "Upload and publish track" : "Save to my music library"}</Button>
    </div>
  </section>;
}
