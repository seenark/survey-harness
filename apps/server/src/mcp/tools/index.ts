import type { ToolModule } from "../context";
import { authoringTools } from "./authoring";

/** Later phases append testing, lifecycle, feedback and branding modules here. */
export const toolModules: readonly ToolModule[] = [authoringTools];
