import { publicImageUrl, type Form, type FormImage } from "@coforms/engine";

/** The Form's library entry for an image id. */
export function formImage(form: Form, imageId: string): FormImage | undefined {
  return form.images?.find((i) => i.id === imageId);
}

/** Public URL of an image in the Form's library, or undefined when the library lacks it. */
export function formImageUrl(form: Form, imageId: string): string | undefined {
  const fileId = formImage(form, imageId)?.fileId;
  return fileId ? publicImageUrl(fileId) : undefined;
}
