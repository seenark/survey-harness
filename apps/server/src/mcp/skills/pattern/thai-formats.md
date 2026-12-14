---
handle: pattern/thai-formats
kind: pattern
summary: Validation rules for Thai postcode, mobile, national ID, plus other fixed formats.
---

# Thai formats

Use text, not number (leading zeros). Message in the Form's language.

- Postcode: `matches(q_zip, '^[0-9]{5}$')`
- Mobile: `matches(q_mobile, '^0[689][0-9]{8}$')`
- Landline Bangkok: `matches(q_tel, '^02[0-9]{7}$')`
- National ID length: `size(q_nid) == 13` and digits `matches(q_nid, '^[0-9]{13}$')`. The checksum digit cannot be checked in a rule; say so if asked.
- Tax ID (13 digits): same as national ID.
- Year (Buddhist or Gregorian): number with min and max, say which in the title.

```json
{
  "type": "set_validations",
  "questionId": "q_mobile",
  "validations": [
    {
      "rule": "matches(q_mobile, '^0[689][0-9]{8}$')",
      "message": "กรุณากรอกเบอร์มือถือ 10 หลัก เช่น 0812345678"
    }
  ]
}
```

- Use the phone type for display, plus the rule for strictness; phone alone does not enforce Thai formats.
- A rule passes on an empty answer. Add `required: true` if mandatory.
- Patterns are RE2; no lookahead.
