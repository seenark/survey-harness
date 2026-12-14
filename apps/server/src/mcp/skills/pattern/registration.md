---
handle: pattern/registration
kind: pattern
summary: Registration or sign-up: identity, contact, validated fields, consent, optional attendee details.
---

# Registration

Sections: s_person, s_contact, s_details, s_consent.

- Name: text `q_name` required. Two columns: a row of first and last (reference/layout).
- Email: `email q_email` required.
- Mobile: text `q_mobile` with a rule from pattern/thai-formats.
- Postcode: text with matches rule.
- Category: single_choice `q_type` ("student","staff","other") with pattern/other-specify.
- Date of birth: datetime mode "date" with `maxDate`.
- Extras: multi_choice for sessions with `maxSelections`.
- Docs: file_upload for a required document only when `q_type == 'student'`.
- Consent: `{"type":"consent","id":"q_pdpa","title":"Data protection","label":"I agree to the data processing terms","required":true}`; link terms in the description (https only).
- Prefill from a link: `prefill_from_url: true` on email.

Do not collect more than needed. Ask the admin which data they need and why.
Tests: each category true/false, an invalid mobile in `expect.invalid`, consent missing.
