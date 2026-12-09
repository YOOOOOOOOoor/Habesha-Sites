import type { PreviewDevice } from "./cafe/previewScale";
import { listCafePresentationTemplates } from "./registry";
import { createTemplatePreviewContent } from "./templatePreview";

export interface TemplatePreviewState {
  templateId: string;
  device: PreviewDevice;
  routePath: string;
}

export type TemplatePreviewAction =
  | { type: "open"; templateId: string }
  | { type: "close" }
  | { type: "set-device"; device: PreviewDevice }
  | { type: "navigate"; path: string };

export function templatePreviewReducer(state: TemplatePreviewState | null, action: TemplatePreviewAction): TemplatePreviewState | null {
  if (action.type === "close") return null;
  if (action.type === "open") {
    const template = listCafePresentationTemplates().find((entry) => entry.id === action.templateId);
    if (!template) return state;
    const content = createTemplatePreviewContent(template);
    return { templateId: template.id, device: "desktop", routePath: `/site/${content.slug}` };
  }
  if (!state) return state;
  if (action.type === "set-device") return { ...state, device: action.device };
  return { ...state, routePath: action.path };
}
