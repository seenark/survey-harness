---
handle: reference/images
kind: reference
summary: Image library, image items, option images, logo and cover; limits and the image issue codes.
---

# Images

Images live in the Form's library: `{id:"img_x", fileId, width, height, alt?}`. Library changes are NOT edit_form ops; use add_image, or the admin uploads on the Form's settings page.

## Get an image in

- Have a public URL: add_image `{formId, url, alt?}` returns `imageId`. The server fetches the file and stores it; images are never hotlinked.
- Only a local file: add_image without url returns an upload link. Give it to the admin. Afterwards call get_form with include "images" to see the new id.
- PNG, JPEG, WebP only, at most 5 MB.

## Use it

- Image item: `{type:"image", id:"i_a", image:"img_x", alt:"...", caption?, size?, align?}`
- Option picture: `options:[{value:"a", label:"A", image:"img_x"}]` (single_choice, multi_choice, dropdown, ranking). The label stays.
- Logo and cover: set_form (reference/layout).

## Issue codes

unknown_image (id not in library), image_missing_alt (error; write a short description of what the picture shows), no_cover and no_logo (suggestions).

Alt text: describe the content, not "image of". Decorative still needs alt; keep it short.
