export * from './board-context';
export * from './language/index';
export * from './types';
export {
  extractAnalysisEvidence,
  EvidenceExtractionError,
  type EvidenceEngine,
  type ExtractEvidenceOptions,
} from './extractor';
export {
  classifyMoveIssue,
  computeEvidenceLoss,
  type CommentaryPhase,
  type EvidenceLoss,
  type MoveIssueInput,
  type MoveIssueResult,
} from './classifier';
export { analyzeStrategicContext, type StrategicAnalysis } from './strategic';
export { buildCommentaryTask, commentaryTaskToText } from './generator';
export {
  validateEvidence,
  validateCommentaryResult,
  validateTask,
  type EvidenceExpectation,
} from './validator';
export {
  CommentaryEngine,
  type BuildTaskOptions,
  type BuiltCommentaryTask,
} from './service';
