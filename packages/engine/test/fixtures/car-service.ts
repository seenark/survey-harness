/**
 * Car service centre post-repair survey (spec "Testing Decisions").
 *
 * A low rating (1..5) opens a complaint; the complaint lists what went wrong
 * (multi choice) and asks for photos when a part was damaged.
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
          type: "rating",
          title: "How satisfied are you (1-5)?",
          required: true,
          children: [
            {
              id: "q_complaint",
              type: "text",
              title: "Tell us more",
              show_if: "q_rating <= 2",
              required_if: "q_rating <= 2",
              children: [
                {
                  id: "q_problems",
                  type: "multi_choice",
                  title: "What went wrong?",
                  options: [
                    { value: "damaged_part", label: "A part was damaged" },
                    { value: "late", label: "Took too long" },
                    { value: "rude_staff", label: "Staff were rude" },
                  ],
                  children: [
                    {
                      id: "q_photos",
                      type: "file_upload",
                      title: "Photos of the damage",
                      show_if: "'damaged_part' in q_problems",
                      allowedTypes: ["image/jpeg", "image/png"],
                      maxSizeMb: 10,
                      maxFiles: 3,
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
