/**
 * Car service centre post-repair survey (spec "Testing Decisions").
 *
 * Stand-ins for types the engine does not have yet: the "damaged part"
 * multi choice is a `single_choice` and the photo upload is a `text` question.
 * The rating is a `number` so Conditions compare numerically.
 */
export const carServiceForm: unknown = {
  schemaVersion: 1,
  title: "Post-repair survey",
  sections: [
    {
      id: "s_vehicle",
      title: "Your vehicle",
      questions: [
        {
          id: "q_fuel",
          type: "single_choice",
          title: "What does your car run on?",
          required: true,
          options: [
            { value: "ev", label: "Electric" },
            { value: "petrol", label: "Petrol" },
          ],
        },
        {
          id: "q_service",
          type: "single_choice",
          title: "Which service did you have?",
          required: true,
          options: [
            { value: "oil_change", label: "Oil change", show_if: "q_fuel == 'petrol'" },
            { value: "battery_check", label: "Battery check", show_if: "q_fuel == 'ev'" },
            { value: "tyre_rotation", label: "Tyre rotation" },
          ],
        },
        {
          id: "q_non_ev_tip",
          type: "text",
          title: "Anything about your engine we should know?",
          show_if: "!(q_fuel == 'ev')",
        },
      ],
    },
    {
      id: "s_feedback",
      title: "Feedback",
      questions: [
        {
          id: "q_rating",
          type: "number",
          title: "How satisfied are you (1-5)?",
          required: true,
          children: [
            {
              id: "q_complaint",
              type: "text",
              title: "What went wrong?",
              show_if: "q_rating <= 2",
              required_if: "q_rating <= 2",
              children: [
                {
                  id: "q_damaged_part",
                  type: "single_choice",
                  title: "Which part was damaged?",
                  options: [
                    { value: "engine", label: "Engine" },
                    { value: "body", label: "Body" },
                  ],
                  children: [
                    {
                      id: "q_photo_note",
                      type: "text",
                      title: "Describe the damage on the body",
                      show_if: "q_damaged_part == 'body'",
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: "q_comment",
          type: "text",
          title: "Any other comment?",
          show_if: "has(q_rating)",
        },
      ],
    },
  ],
};
