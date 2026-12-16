export { TOOL_DEFINITIONS, type ToolDefinition } from './schemas';
export { validateArgs, type Schema } from './validate';
export {
  createGoCoachTools, parseMoveTokens, toolResultToText,
  type GoCoachTools, type CoachDeps, type CoachDefaults, type CommentaryServiceLike, type ToolContext, type ToolResult, type ReviewProgress,
} from './tools';
export {
  THRESHOLDS, QUALITY_RULES, SEVERITY_LABEL, classify, computeLoss, computeLosses, pickKeyMoves, keyMoveReasons, summarizeSides,
  type MoveLoss, type KeyMove, type MoveQuality, type MoveQualityEvidence, type EducationalImportance, type EvidenceCode, type Severity, type SideStats,
} from './review';
export { boardAscii, ownershipAscii, stonesIn, summarizeOwnership, type OwnershipSummary, type ZoneSummary } from './ascii';
export { apply, name, inject, using, Config, plugin } from './plugin';

export { EvidenceCollector, EVIDENCE_TYPES, type CoachingEvidence, type EvidenceType } from './evidence';
export {
  buildCoachReviewView,
  buildCoachUiPayload,
  isValidEvaluationReport,
  type CoachEvidenceItem,
  type CoachKeyMove,
  type CoachReviewView,
  type CoachUiPayload,
} from './report-evidence';
