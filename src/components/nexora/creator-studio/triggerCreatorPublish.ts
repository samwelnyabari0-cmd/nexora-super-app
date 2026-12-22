export function triggerCreatorPublish(
  submitButton: HTMLButtonElement | null,
  form: HTMLFormElement | null,
) {
  if (submitButton && !submitButton.disabled) {
    submitButton.click();
    return;
  }
  form?.requestSubmit();
}
