export {
  detectCommentaryIntent,
  intentLabel,
  type CommentaryIntent,
  type DetectIntentInput,
} from './intent';
export {
  buildSemanticBrief,
  type SemanticBrief,
} from './semantics';
export {
  getDepthProfile,
  type CommentaryDepth,
  type DepthProfile,
} from './depth';
export {
  validateNaturalStyle,
  type StyleValidationResult,
} from './style-guard';
export {
  buildNaturalCommentaryPrompt,
  renderNaturalFallback,
  type NaturalPromptOptions,
} from './natural-generator';
