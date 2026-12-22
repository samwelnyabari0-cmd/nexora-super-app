import { describe, expect, it, vi } from "vitest";
import { triggerCreatorPublish } from "./triggerCreatorPublish";

describe("triggerCreatorPublish", () => {
  it("submits the actual form with the enabled submit button", () => {
    const requestSubmit = vi.fn();
    const button = { disabled: false } as HTMLButtonElement;
    const form = { requestSubmit } as unknown as HTMLFormElement;
    triggerCreatorPublish(button, form);
    expect(requestSubmit).toHaveBeenCalledOnce();
    expect(requestSubmit).toHaveBeenCalledWith(button);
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
