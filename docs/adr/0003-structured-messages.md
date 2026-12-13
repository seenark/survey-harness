# Activity, blockers and issues are stored as codes with parameters, not sentences

The admin UI is Thai, but the AI clients read English through MCP. So activity entries, Revision summaries, publish blockers and engine issues are stored and sent as a `code` plus structured parameters (for example `{ code: "question_added", questionId: "q_rating" }`). The web app turns each code into Thai. The MCP tools still return the English message beside the code, because English is what the AI reads best.

## Considered options

- **The server writes Thai sentences.** One language for everyone, but the AI then reads Thai tool results, and every past entry is frozen in whatever wording was current when it was written.
- **Store English sentences and translate them in the browser.** Translation by matching strings breaks as soon as a sentence changes.

## Consequences

- A Revision stores the list of operations it applied, so the history timeline can say what changed in the admin's language.
- Adding a new code means adding its Thai text in the web app; a code without one must still show something readable, so the web falls back to the English message.
