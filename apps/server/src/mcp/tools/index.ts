import type { ToolModule } from "../context";
import { authoringTools } from "./authoring";
import { lifecycleTools } from "./lifecycle";
import { feedbackTools } from "./feedback";
import { testingTools } from "./testing";

/** Later phases append testing, lifecycle, feedback and branding modules here. */
export const toolModules: readonly ToolModule[] = [
  authoringTools,
  lifecycleTools,
  feedbackTools,
  testingTools,
];
