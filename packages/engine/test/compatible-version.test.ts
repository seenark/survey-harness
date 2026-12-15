import { describe, expect, test } from "bun:test";
import { isCompatibleVersion, parseForm, type Form } from "../src/index";
import { carServiceForm } from "./fixtures/car-service";

const load = (json: unknown): Form => {
  const r = parseForm(json);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};

const base = (): Record<string, any> => ({
  schemaVersion: 1,
  title: "Survey",
  language: "th",
  layout: "scroll",
  theme: {
    brandColor: "#0f766e",
    textColor: "#1c1c1e",
    roundness: "medium",
    background: "#ffffff",
  },
  logo: { image: "img_logo", size: "small", align: "start" },
  cover: { image: "img_cover", alt: "Cover", height: "short" },
  welcome: { title: "Welcome", body: "Hello", buttonLabel: "Start" },
  ending: { title: "Thanks", body: "Bye" },
  images: [
    { id: "img_logo", fileId: "file_logo_1", width: 10, height: 10, alt: "Logo" },
    { id: "img_cover", fileId: "file_cover_1", width: 20, height: 10 },
    { id: "img_opt", fileId: "file_opt_01", width: 20, height: 10 },
  ],
  sections: [
    {
      id: "s_one",
      title: "One",
      items: [
        {
          type: "text",
          id: "q_name",
          title: "Name",
          description: "Your name",
          placeholder: "Jane",
          required: true,
          validations: [{ rule: "size(q_name) > 2", message: "Too short" }],
        },
        {
          type: "single_choice",
          id: "q_pick",
          title: "Pick",
          options: [
            { value: "a", label: "A", image: "img_opt" },
            { value: "b", label: "B" },
          ],
        },
        { type: "number", id: "q_num", title: "Num", min: 1, max: 10, decimals: 2 },
        { type: "datetime", id: "q_when", title: "When", mode: "date", minDate: "2020-01-01" },
        { type: "rating", id: "q_rate", title: "Rate", scale: 5 },
        {
          type: "multi_choice",
          id: "q_many",
          title: "Many",
          options: [
            { value: "x", label: "X" },
            { value: "y", label: "Y" },
          ],
          minSelections: 1,
          maxSelections: 2,
        },
        {
          type: "matrix",
          id: "q_grid",
          title: "Grid",
          rows: [{ value: "r1", label: "R1" }],
          columns: [{ value: "c1", label: "C1" }],
        },
        { type: "consent", id: "q_ok", title: "OK", label: "I agree" },
        {
          type: "file_upload",
          id: "q_file",
          title: "File",
          allowedTypes: ["image/png"],
          maxSizeMb: 5,
          maxFiles: 2,
        },
        { type: "email", id: "q_mail", title: "Mail", prefill_from_member: "email" },
        {
          type: "text",
          id: "q_cond",
          title: "Cond",
          show_if: "q_pick == 'a'",
          required_if: "q_num > 3",
        },
        {
          type: "group",
          id: "g_one",
          title: "Group",
          body: "Group body",
          align: "center",
          items: [{ type: "text", id: "q_in_group", title: "In group" }],
        },
        { type: "text_block", id: "t_one", body: "Text", style: "note", align: "end" },
        {
          type: "image",
          id: "i_one",
          image: "img_cover",
          alt: "Pic",
          caption: "Cap",
          size: "full",
          align: "center",
        },
        {
          type: "row",
          id: "r_one",
          widths: "equal",
          valign: "top",
          columns: [
            [{ type: "text", id: "q_left", title: "Left" }],
            [{ type: "text", id: "q_right", title: "Right" }],
          ],
        },
      ],
    },
    { id: "s_two", title: "Two", items: [{ type: "text", id: "q_last", title: "Last" }] },
  ],
});

/** Applies `edit` to a fresh copy of the base document and returns the loaded result. */
const edited = (edit: (d: Record<string, any>) => void): Form => {
  const d = base();
  edit(d);
  return load(d);
};
const item = (d: Record<string, any>, id: string): any => {
  const find = (items: any[]): any => {
    for (const it of items) {
      if (it.id === id) return it;
      const nested = find(it.items ?? it.columns?.flat() ?? it.children ?? []);
      if (nested) return nested;
    }
  };
  for (const s of d.sections) {
    const hit = find(s.items);
    if (hit) return hit;
  }
  throw new Error(`no item ${id}`);
};

const original = load(base());

describe("isCompatibleVersion", () => {
  test("identical documents are compatible", () => {
    expect(isCompatibleVersion(original, load(base()))).toBe(true);
  });

  const presentation: Record<string, (d: Record<string, any>) => void> = {
    "form title": (d) => (d.title = "Other"),
    "section title": (d) => (d.sections[0].title = "Other"),
    "question title": (d) => (item(d, "q_name").title = "Full name"),
    description: (d) => (item(d, "q_name").description = "Changed"),
    "description removed": (d) => delete item(d, "q_name").description,
    placeholder: (d) => (item(d, "q_name").placeholder = "John"),
    "validation message": (d) => (item(d, "q_name").validations[0].message = "Longer please"),
    "option label": (d) => (item(d, "q_pick").options[0].label = "Alpha"),
    "option image": (d) => delete item(d, "q_pick").options[0].image,
    "matrix row label": (d) => (item(d, "q_grid").rows[0].label = "Row"),
    "matrix column label": (d) => (item(d, "q_grid").columns[0].label = "Col"),
    "consent label": (d) => (item(d, "q_ok").label = "I accept"),
    "group title": (d) => (item(d, "g_one").title = "Other"),
    "group body": (d) => (item(d, "g_one").body = "Other"),
    "group align": (d) => (item(d, "g_one").align = "start"),
    "text block body": (d) => (item(d, "t_one").body = "Other"),
    "text block style": (d) => (item(d, "t_one").style = "warning"),
    "text block align": (d) => (item(d, "t_one").align = "start"),
    "image alt": (d) => (item(d, "i_one").alt = "Other"),
    "image caption": (d) => (item(d, "i_one").caption = "Other"),
    "image size": (d) => (item(d, "i_one").size = "small"),
    "image align": (d) => (item(d, "i_one").align = "end"),
    "image shown": (d) => (item(d, "i_one").image = "img_logo"),
    "row widths": (d) => (item(d, "r_one").widths = "1:2"),
    "row valign": (d) => (item(d, "r_one").valign = "center"),
    welcome: (d) => (d.welcome = { title: "Hi" }),
    "welcome removed": (d) => delete d.welcome,
    ending: (d) => (d.ending = { title: "Done" }),
    theme: (d) => (d.theme.brandColor = "#ff0000"),
    logo: (d) => (d.logo = { image: "img_cover" }),
    cover: (d) => delete d.cover,
    "image library": (d) =>
      (d.images = [...d.images, { id: "img_new", fileId: "file_new_01", width: 1, height: 1 }]),
  };
  for (const [name, edit] of Object.entries(presentation)) {
    test(`presentation change alone stays compatible: ${name}`, () => {
      expect(isCompatibleVersion(original, edited(edit))).toBe(true);
      expect(isCompatibleVersion(edited(edit), original)).toBe(true);
    });
  }

  const answerAffecting: Record<string, (d: Record<string, any>) => void> = {
    "item added": (d) => d.sections[1].items.push({ type: "text", id: "q_new", title: "New" }),
    "item removed": (d) => d.sections[1].items.pop(),
    "section added": (d) => d.sections.push({ id: "s_three", title: "Three", items: [] }),
    "item reordered in section": (d) => d.sections[0].items.reverse(),
    "section reordered": (d) => d.sections.reverse(),
    "item id renamed": (d) => (item(d, "q_last").id = "q_final"),
    "item type changed": (d) => {
      const q = item(d, "q_last");
      q.type = "long_text";
    },
    "option reordered": (d) => item(d, "q_pick").options.reverse(),
    "option added": (d) => item(d, "q_pick").options.push({ value: "c", label: "C" }),
    "option removed": (d) => item(d, "q_pick").options.pop(),
    "option value changed": (d) => (item(d, "q_pick").options[0].value = "aa"),
    "option show_if added": (d) => (item(d, "q_pick").options[1].show_if = "q_num > 1"),
    "matrix row value changed": (d) => (item(d, "q_grid").rows[0].value = "r2"),
    "matrix column value changed": (d) => (item(d, "q_grid").columns[0].value = "c2"),
    "show_if changed": (d) => (item(d, "q_cond").show_if = "q_pick == 'b'"),
    "show_if added": (d) => (item(d, "q_last").show_if = "q_pick == 'b'"),
    "show_if removed": (d) => delete item(d, "q_cond").show_if,
    "required_if changed": (d) => (item(d, "q_cond").required_if = "q_num > 4"),
    "required changed": (d) => (item(d, "q_name").required = false),
    "required removed": (d) => delete item(d, "q_name").required,
    "validation expression changed": (d) =>
      (item(d, "q_name").validations[0].rule = "size(q_name) > 3"),
    "validation added": (d) =>
      item(d, "q_name").validations.push({ rule: "size(q_name) < 9", message: "Long" }),
    "validation removed": (d) => (item(d, "q_name").validations = []),
    "number min": (d) => (item(d, "q_num").min = 2),
    "number max": (d) => (item(d, "q_num").max = 11),
    "number decimals": (d) => (item(d, "q_num").decimals = 0),
    "datetime mode": (d) => (item(d, "q_when").mode = "time"),
    "datetime min date": (d) => (item(d, "q_when").minDate = "2021-01-01"),
    "datetime max date": (d) => (item(d, "q_when").maxDate = "2030-01-01"),
    "rating scale": (d) => (item(d, "q_rate").scale = 7),
    "min selections": (d) => (item(d, "q_many").minSelections = 0),
    "max selections": (d) => (item(d, "q_many").maxSelections = 1),
    "file max size": (d) => (item(d, "q_file").maxSizeMb = 6),
    "file max files": (d) => (item(d, "q_file").maxFiles = 3),
    "file allowed types": (d) => item(d, "q_file").allowedTypes.push(".pdf"),
    prefill_from_url: (d) => (item(d, "q_name").prefill_from_url = true),
    "prefill_from_member changed": (d) => (item(d, "q_mail").prefill_from_member = "name"),
    "prefill_from_member removed": (d) => delete item(d, "q_mail").prefill_from_member,
    "item moved into a group": (d) => {
      const [moved] = d.sections[1].items.splice(0, 1);
      item(d, "g_one").items.push(moved);
    },
    "item moved out of a group": (d) => {
      const [moved] = item(d, "g_one").items.splice(0, 1);
      d.sections[1].items.push(moved);
    },
    "item moved into a row cell": (d) => {
      const [moved] = d.sections[1].items.splice(0, 1);
      item(d, "r_one").columns[0].push(moved);
    },
    "item moved out of a row cell": (d) => {
      const [moved] = item(d, "r_one").columns[1].splice(0, 1);
      d.sections[1].items.push(moved);
    },
    "item moved to another section": (d) => {
      const [moved] = d.sections[1].items.splice(0, 1);
      d.sections[0].items.push(moved);
    },
    "row cell reordered": (d) => item(d, "r_one").columns.reverse(),
    "group items reordered": (d) =>
      item(d, "g_one").items.push({ type: "text", id: "q_extra", title: "E" }),
    "form language": (d) => (d.language = "en"),
    "form layout": (d) => (d.layout = "paged"),
    "text block id": (d) => (item(d, "t_one").id = "t_two"),
    "text block show_if": (d) => (item(d, "t_one").show_if = "q_num > 1"),
  };
  for (const [name, edit] of Object.entries(answerAffecting)) {
    test(`answer-affecting change alone is not compatible: ${name}`, () => {
      expect(isCompatibleVersion(original, edited(edit))).toBe(false);
      expect(isCompatibleVersion(edited(edit), original)).toBe(false);
    });
  }

  test("the car service centre fixture with every label and title rewritten is compatible", () => {
    const rewrite = (node: unknown): unknown => {
      if (Array.isArray(node)) return node.map(rewrite);
      if (typeof node !== "object" || node === null) return node;
      return Object.fromEntries(
        Object.entries(node).map(([k, v]) => [
          k,
          ["title", "label", "description", "placeholder", "message"].includes(k) &&
          typeof v === "string"
            ? `${v} (reworded)`
            : rewrite(v),
        ]),
      );
    };
    const reworded = rewrite(carServiceForm);
    expect(JSON.stringify(reworded)).not.toBe(JSON.stringify(carServiceForm));
    expect(isCompatibleVersion(load(carServiceForm), load(reworded))).toBe(true);
  });
});
