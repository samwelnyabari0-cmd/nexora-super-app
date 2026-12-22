import { describe, expect, it, vi } from "vitest";
import { triggerCreatorPublish } from "./triggerCreatorPublish";

describe("triggerCreatorPublish", () => {
  it("clicks the real enabled submit button so the form submit handler runs", () => {
    const click = vi.fn();
    const form = { requestSubmit: vi.fn() } as unknown as HTMLFormElement;
    triggerCreatorPublish({ disabled: false, click } as unknown as HTMLButtonElement, form);
    expect(click).toHaveBeenCalledOnce();
    expect(form.requestSubmit).not.toHaveBeenCalled();
  });

  it("falls back to form requestSubmit when the submit button is unavailable", () => {
    const requestSubmit = vi.fn();
    triggerCreatorPublish(null, { requestSubmit } as unknown as HTMLFormElement);
    expect(requestSubmit).toHaveBeenCalledOnce();
  });

  it("does not click a disabled submit button and falls back to form submission", () => {
    const click = vi.fn();
    const requestSubmit = vi.fn();
    triggerCreatorPublish({ disabled: true, click } as unknown as HTMLButtonElement, { requestSubmit } as unknown as HTMLFormElement);
    expect(click).not.toHaveBeenCalled();
    expect(requestSubmit).toHaveBeenCalledOnce();
  });
});
