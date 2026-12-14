---
handle: workflow/images-and-uploads
kind: workflow
summary: Put images in a Form: URL via add_image, or upload link for local files; then use them.
---

# Images and uploads

Decide the source:

- Admin gave a public URL: `add_image {formId, url, alt}`. Keep the returned imageId.
- Admin has only a file (on their computer, in chat, attachment): `add_image {formId}` with no url returns an upload link. Tell the admin to open it, upload there, and say when done. Then `get_form {formId, include:["images"]}` and read the new id. You cannot send files yourself.

Then place it:

- Logo: `set_form {logo:{image}}`. Cover: `set_form {cover:{image, alt}}`.
- Picture in the page: add_item of an image item with alt.
- Picture on a choice: `update_item` with `patch:{options:[...]}` including each option's `image`. Send the full options list.

Rules: PNG, JPEG, WebP; at most 5 MB. Alt text required. If add_image refuses the URL (type, size, not an image), report the reason and ask for another.

Respondent file uploads are different: file_upload questions (reference/items). Set allowedTypes, maxSizeMb and maxFiles.
