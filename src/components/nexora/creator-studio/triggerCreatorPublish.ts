export function triggerCreatorPublish(
  submitButton: HTMLButtonElement | null,
  form: HTMLFormElement | null,
) {
  if (!form) return;
  if (submitButton && !submitButton.disabled) {
    form.requestSubmit(submitButton);
    return;
  }
  form.requestSubmit();
}
