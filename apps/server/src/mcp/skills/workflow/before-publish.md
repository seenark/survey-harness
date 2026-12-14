---
handle: workflow/before-publish
kind: workflow
summary: Get a Form ready: clear errors, cover every Condition, ask once about suggestions, request_publish.
---

# Before publish

1. check_form. Fix every error. Warnings: read each, fix or explain.
2. Cover every Condition with tests. run manage_tests; read `uncoveredConditions`. For each, add a Test case that makes it true and one that makes it false, expecting the right visible, hidden and required lists. Repeat until none remain.
3. If a test fails, do not edit the test to match. Compare to the admin's words.
4. Suggestions (no_cover, no_logo, long_form_not_paged): ask the admin ONCE in a single message listing the open ones, and offer to do them. Do not nag later. Do what they accept; skip the rest.
   - no_cover, no_logo: workflow/images-and-uploads.
   - long_form_not_paged: set_form layout "paged".
5. request_publish. It returns pending state and a confirm-on-page sentence. Tell the admin to open the page and confirm there. Publishing is never done by you. If it returns blockers, fix them and call again.

Then say plainly what changed since the last time they saw the Form.
