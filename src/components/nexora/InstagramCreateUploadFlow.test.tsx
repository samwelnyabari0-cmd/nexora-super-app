import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { InstagramCreateUploadFlow } from "./InstagramCreateUploadFlow";

function renderFlow() {
  const onModeChange = vi.fn();
  const onCollaboratorsChange = vi.fn();
  const onAudienceChange = vi.fn();
  const onBoostAfterPublishChange = vi.fn();
  const onPartnershipLabelChange = vi.fn();
  const onChannelChange = vi.fn();
  const onProductTagsChange = vi.fn();
  function Harness() {
    const [mode, setMode] = useState<"post" | "story" | "reel">("post");
    const [productTags, setProductTags] = useState<Array<{ name: string; price: string; currency: "KES" | "USD"; url: string }>>([]);
    return (
      <InstagramCreateUploadFlow
        media="blob:media"
        mediaType="image/jpeg"
        caption="A Nexora post"
        onCaptionChange={vi.fn()}
        mode={mode}
        onModeChange={(next) => { onModeChange(next); setMode(next); }}
        onFilterChange={vi.fn()}
        onRatioChange={vi.fn()}
        onFiles={vi.fn()}
        onAppendFiles={vi.fn()}
        onPublish={vi.fn()}
        onSaveDraft={vi.fn()}
        onBack={vi.fn()}
        onLive={vi.fn()}
        userId="creator-1"
        selectedCollaboratorIds={[]}
        onCollaboratorsChange={onCollaboratorsChange}
        audience="public"
        onAudienceChange={onAudienceChange}
        boostAfterPublish={false}
        onBoostAfterPublishChange={onBoostAfterPublishChange}
        partnershipLabelEnabled={false}
        onPartnershipLabelChange={onPartnershipLabelChange}
        productTags={productTags}
        onProductTagsChange={(products) => { onProductTagsChange(products); setProductTags(products); }}
        channels={[{ id: "channel-1", name: "Samwel Updates" }]}
        selectedChannelId=""
        onChannelChange={onChannelChange}
      />
    );
  }
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
  return { onModeChange, onCollaboratorsChange, onAudienceChange, onBoostAfterPublishChange, onPartnershipLabelChange, onChannelChange, onProductTagsChange };
}

describe("InstagramCreateUploadFlow sharing", () => {
  it("offers a real Share to Story path from the post share step", () => {
    const { onModeChange } = renderFlow();
    fireEvent.click(screen.getByRole("button", { name: /Share to your story/i }));
    expect(onModeChange).toHaveBeenCalledWith("story");
    expect(screen.getByRole("button", { name: /Your story/i })).toBeTruthy();
  });

  it("shows the collaborator invite picker in the share step", () => {
    renderFlow();
    expect(screen.getByText("Invite collaborators")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Search collaborators" })).toBeTruthy();
  });

  it("does not present unconnected Threads or Facebook publishing as an active toggle", () => {
    renderFlow();
    expect(screen.getByText(/Threads & Facebook sharing requires an account connection/i)).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /Threads & Facebook/i })).toBeNull();
  });

  it("exposes a boost-after-publish choice through the share step", () => {
    const { onBoostAfterPublishChange } = renderFlow();
    fireEvent.click(screen.getByRole("checkbox", { name: /Boost this post after publishing/i }));
    expect(onBoostAfterPublishChange).toHaveBeenCalledWith(true);
  });

  it("exposes a persistent paid-partnership disclosure choice", () => {
    const { onPartnershipLabelChange } = renderFlow();
    fireEvent.click(screen.getByRole("checkbox", { name: /Paid partnership label/i }));
    expect(onPartnershipLabelChange).toHaveBeenCalledWith(true);
  });

  it("lets creators attach structured product details to a post", () => {
    const { onProductTagsChange } = renderFlow();
    fireEvent.click(screen.getByRole("button", { name: /Add product details/i }));
    fireEvent.change(screen.getByRole("textbox", { name: "Product name" }), { target: { value: "Aurora Hoodie" } });
    expect(onProductTagsChange).toHaveBeenCalledWith([{ name: "Aurora Hoodie", price: "", currency: "KES", url: "" }]);
    expect(screen.getByRole("textbox", { name: "Product name" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Product price" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Product URL" })).toBeTruthy();
  });

  it("lets creators add more than one product to a post", () => {
    renderFlow();
    fireEvent.click(screen.getByRole("button", { name: /Add product details/i }));
    fireEvent.change(screen.getByRole("textbox", { name: "Product name" }), { target: { value: "Aurora Hoodie" } });
    fireEvent.click(screen.getByRole("button", { name: /Add another product/i }));
    expect(screen.getAllByRole("textbox", { name: "Product name" })).toHaveLength(2);
  });

  it("lets creators tag their existing broadcast channel", () => {
    const { onChannelChange } = renderFlow();
    fireEvent.change(screen.getByRole("combobox", { name: "Tag a channel" }), { target: { value: "channel-1" } });
    expect(onChannelChange).toHaveBeenCalledWith("channel-1");
  });

});
