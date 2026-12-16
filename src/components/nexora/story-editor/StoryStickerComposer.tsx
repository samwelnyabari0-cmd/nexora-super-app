import { useState } from "react";
import { Button } from "@/components/ui/button";
import { validateStoryStickerDraft, type StoryStickerDraft } from "@/lib/story-interactions";
import type { StoryInteractiveStickerDraft } from "@/lib/story-editor";

type Props = {
  stickers: StoryInteractiveStickerDraft[];
  onChange: (stickers: StoryInteractiveStickerDraft[]) => void;
};

export function StoryStickerComposer({ stickers, onChange }: Props) {
  const [type, setType] = useState<StoryStickerDraft["type"]>("poll");
  const [prompt, setPrompt] = useState("");
  const [optionsText, setOptionsText] = useState("Yes\nNo");
  const [correctOptionIndex, setCorrectOptionIndex] = useState(0);
  const options = type === "question" ? [] : optionsText.split("\n").map((option) => option.trim()).filter(Boolean);
  const draft: StoryStickerDraft = {
    type,
    prompt,
    options,
    correctOptionIndex: type === "quiz" ? correctOptionIndex : null,
  };
  const error = validateStoryStickerDraft(draft);

  const add = () => {
    if (error) return;
    onChange([...stickers, { ...draft, id: crypto.randomUUID() }]);
    setPrompt("");
    setOptionsText("Yes\nNo");
    setCorrectOptionIndex(0);
  };

  return <section className="space-y-3 rounded-2xl border p-3">
    <div><h3 className="text-sm font-semibold">Interactive stickers</h3><p className="text-xs text-muted-foreground">Add a poll, question or quiz for viewers to participate in.</p></div>
    <label className="block space-y-1 text-xs font-medium">Sticker type<select value={type} onChange={(event) => setType(event.target.value as StoryStickerDraft["type"])} className="w-full rounded-xl border bg-background p-2 text-sm"><option value="poll">Poll</option><option value="question">Question</option><option value="quiz">Quiz</option></select></label>
    <input value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={240} placeholder={type === "question" ? "Ask your audience…" : "Write your question…"} className="w-full rounded-xl border bg-background px-3 py-2 text-sm" />
    {type !== "question" && <label className="block space-y-1 text-xs font-medium">Options (one per line)<textarea value={optionsText} onChange={(event) => setOptionsText(event.target.value)} rows={3} maxLength={340} className="w-full rounded-xl border bg-background p-2 text-sm" /></label>}
    {type === "quiz" && <label className="block space-y-1 text-xs font-medium">Correct answer<select value={correctOptionIndex} onChange={(event) => setCorrectOptionIndex(Number(event.target.value))} className="w-full rounded-xl border bg-background p-2 text-sm">{options.map((option, index) => <option key={index} value={index}>{option}</option>)}</select></label>}
    {error && <p className="text-xs text-destructive">{error}</p>}
    <Button type="button" variant="secondary" disabled={!!error || stickers.length >= 5} onClick={add}>Add sticker</Button>
    {stickers.length > 0 && <div className="space-y-2">{stickers.map((sticker) => <div key={sticker.id} className="flex items-center justify-between gap-2 rounded-xl bg-muted/50 p-2"><div className="min-w-0"><p className="truncate text-sm font-medium">{sticker.prompt}</p><p className="text-xs capitalize text-muted-foreground">{sticker.type}</p></div><Button type="button" size="sm" variant="ghost" onClick={() => onChange(stickers.filter((item) => item.id !== sticker.id))}>Remove</Button></div>)}</div>}
  </section>;
}
