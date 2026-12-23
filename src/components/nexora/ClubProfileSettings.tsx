import { useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { useNexoraConfirm } from "@/components/nexora/NexoraConfirmProvider";
import { toast } from "sonner";
import { ImagePlus, Save, Trash2 } from "lucide-react";

type Props = {
  clubId: string;
  name: string;
  kind: "football" | "gaming" | "tech";
  city: string;
  venue: string;
  blurb: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  canEdit: boolean;
  onSaved: () => Promise<void> | void;
  onDeleted: () => Promise<void> | void;
};

const inputClass = "w-full rounded-xl border bg-background px-3 py-2.5 text-sm";

export function ClubProfileSettings({ clubId, name, kind, city, venue, blurb, avatarUrl, coverUrl, canEdit, onSaved, onDeleted }: Props) {
  const confirm = useNexoraConfirm();
  const { user } = useSession();
  const fileRef = useRef<HTMLInputElement>(null);
  const coverFileRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState({ name, kind, city, venue, blurb });
  const [imageUrl, setImageUrl] = useState(avatarUrl ?? "");
  const [coverImageUrl, setCoverImageUrl] = useState(coverUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [uploading, setUploading] = useState(false);

  const uploadAvatar = async (file?: File) => {
    if (!file || !user || !canEdit) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Choose a JPG, PNG or WebP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("The squad image must be 5 MB or smaller.");
      return;
    }
    setUploading(true);
    const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${clubId}/${user.id}-${Date.now()}.${extension}`;
    const { error: uploadError } = await supabase.storage.from("club-avatars").upload(path, file, { upsert: true, contentType: file.type });
    setUploading(false);
    if (uploadError) {
      toast.error(uploadError.message || "Unable to upload the squad image.");
      return;
    }
    const { data } = supabase.storage.from("club-avatars").getPublicUrl(path);
    setImageUrl(data.publicUrl);
    toast.success("Squad image uploaded. Save changes to publish it.");
  };

  const uploadCover = async (file?: File) => {
    if (!file || !user || !canEdit) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      toast.error("Choose a JPG, PNG or WebP cover image up to 5 MB."); return;
    }
    setUploading(true);
    const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${clubId}/cover-${user.id}-${Date.now()}.${extension}`;
    const { error: uploadError } = await supabase.storage.from("club-avatars").upload(path, file, { upsert: true, contentType: file.type });
    setUploading(false);
    if (uploadError) { toast.error(uploadError.message || "Unable to upload the cover image."); return; }
    const { data } = supabase.storage.from("club-avatars").getPublicUrl(path);
    setCoverImageUrl(data.publicUrl);
    toast.success("Cover image uploaded. Save changes to publish it.");
  };

  const save = async () => {
    if (!canEdit || saving) return;
    setSaving(true);
    const { error } = await (supabase.rpc("update_club_profile" as never, {
      p_club_id: clubId,
      p_name: draft.name,
      p_kind: draft.kind,
      p_city: draft.city,
      p_venue: draft.venue,
      p_blurb: draft.blurb,
      p_avatar_url: imageUrl || null,
      p_cover_url: coverImageUrl || null,
    } as never) as any);
    setSaving(false);
    if (error) {
      toast.error(error.message || "Unable to save squad settings.");
      return;
    }
    toast.success("Squad profile updated.");
    await onSaved();
  };

  const deleteClub = async () => {
    if (!canEdit || deleting) return;
    const confirmed = await confirm({ title: `Delete “${name}” permanently?`, description: "This removes the Squad, its members, channel messages, events and invitations. This action cannot be undone.", confirmLabel: "Delete Squad" });
    if (!confirmed) return;
    setDeleting(true);
    // Remove the image while the creator still has permission to manage this squad's storage path.
    if (imageUrl) {
      const marker = "/storage/v1/object/public/club-avatars/";
      const index = imageUrl.indexOf(marker);
      if (index >= 0) {
        const objectPath = decodeURIComponent(imageUrl.slice(index + marker.length).split("?")[0]);
        await supabase.storage.from("club-avatars").remove([objectPath]);
      }
    }
    const { error } = await (supabase.rpc("delete_club" as never, { p_club_id: clubId } as never) as any);
    setDeleting(false);
    if (error) {
      toast.error(error.message || "Unable to delete this squad.");
      return;
    }
    toast.success("Squad deleted.");
    await onDeleted();
  };

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl border bg-card p-4">
        <div><h3 className="font-semibold">Squad profile</h3><p className="text-xs text-muted-foreground">Update the squad name, category, description, location and profile image.</p></div>
        <div className="flex items-center gap-3">
          {imageUrl ? <img src={imageUrl} alt={draft.name + " profile"} className="h-16 w-16 rounded-2xl border object-cover" /> : <div className="grid h-16 w-16 place-items-center rounded-2xl border bg-muted text-muted-foreground"><ImagePlus className="h-6 w-6" /></div>}
          <div className="min-w-0 flex-1">
            <Button type="button" variant="outline" size="sm" disabled={!canEdit || uploading} onClick={() => fileRef.current?.click()}><ImagePlus className="mr-2 h-4 w-4" />{uploading ? "Uploading..." : "Change profile image"}</Button>
            <p className="mt-1 text-[11px] text-muted-foreground">JPG, PNG or WebP · maximum 5 MB</p>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => void uploadAvatar(event.target.files?.[0])} />
          </div>
        </div>
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Squad name</span><input className={inputClass} maxLength={60} minLength={3} value={draft.name} disabled={!canEdit} onChange={(event) => setDraft((v) => ({ ...v, name: event.target.value }))} /></label>
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Category</span><select className={inputClass} value={draft.kind} disabled={!canEdit} onChange={(event) => setDraft((v) => ({ ...v, kind: event.target.value as Props["kind"] }))}><option value="football">Football</option><option value="gaming">Gaming</option><option value="tech">Tech</option></select></label>
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">City</span><input className={inputClass} maxLength={80} value={draft.city} disabled={!canEdit} onChange={(event) => setDraft((v) => ({ ...v, city: event.target.value }))} /></label>
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Venue</span><input className={inputClass} maxLength={120} value={draft.venue} disabled={!canEdit} onChange={(event) => setDraft((v) => ({ ...v, venue: event.target.value }))} /></label>
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Squad bio / description</span><textarea className={inputClass} rows={4} maxLength={240} value={draft.blurb} disabled={!canEdit} onChange={(event) => setDraft((v) => ({ ...v, blurb: event.target.value }))} /></label>
        <div className="space-y-2 rounded-xl border p-3">
        <div><p className="text-sm font-semibold">Squad cover photo</p><p className="text-xs text-muted-foreground">A wide banner shown at the top of the Squad profile.</p></div>
        {coverImageUrl ? <img src={coverImageUrl} alt={draft.name + " cover"} className="h-32 w-full rounded-xl object-cover" /> : <div className="grid h-24 place-items-center rounded-xl bg-gradient-to-r from-cyan-500/20 via-primary/20 to-violet-500/20 text-xs text-muted-foreground">No cover photo yet</div>}
        <Button type="button" variant="outline" size="sm" disabled={!canEdit || uploading} onClick={() => coverFileRef.current?.click()}><ImagePlus className="mr-2 h-4 w-4" />Change cover photo</Button>
        <input ref={coverFileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => void uploadCover(event.target.files?.[0])} />
      </div>
      {canEdit ? <Button type="button" disabled={saving || uploading || draft.name.trim().length < 3} onClick={() => void save()}><Save className="mr-2 h-4 w-4" />{saving ? "Saving..." : "Save squad profile"}</Button> : <p className="text-xs text-muted-foreground">Only the squad creator can edit the profile.</p>}
      </section>
      {canEdit && <section className="space-y-2 rounded-2xl border border-destructive/40 p-4">
        <h3 className="font-semibold text-destructive">Delete squad</h3>
        <p className="text-xs text-muted-foreground">Permanently delete this squad and its associated community content. This action cannot be undone.</p>
        <Button type="button" variant="destructive" disabled={deleting || saving || uploading} onClick={() => void deleteClub()}><Trash2 className="mr-2 h-4 w-4" />{deleting ? "Deleting..." : "Delete squad permanently"}</Button>
      </section>}
    </div>
  );
}
