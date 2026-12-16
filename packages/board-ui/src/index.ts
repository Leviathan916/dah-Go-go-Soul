export { renderBoardSvg, renderPvOverlay, type BoardViewState } from './render-board';
export { chartModel, renderChartSvg, xToIndex, chartSize, type ChartModel, type ChartMark, type ChartPoint } from './render-chart';
export { candidateViews, lossToColor, RANK_COLORS, type CandidateView, type Perspective } from './heat';
export {
  MODES, MODE_LABELS, MODE_BEHAVIOR, KifuGuessSession, gameGuessContext,
  type Mode, type ModeBehavior, type GuessContext, type GuessResult, type GuessStats,
} from './modes';
export {
  BoardView, ChartView, keyMoveListHtml, candidateListHtml, variationListHtml,
  type BoardCallbacks, type ReviewKeyMoveChip, type CandidateChip, type VariationChip,
} from './views';
export { GoWorkbench, liveViewModel, DEFAULT_LIVE_VIEW, type WorkbenchOptions, type LiveViewState } from './workbench';
export type {
  AnalysisReason, EngineLogView, EngineStateView, EngineStatusView, LiveOptionsView,
  WorkbenchGame, WorkbenchHost, WorkbenchSettings,
} from './contracts';
export {
  ENGINE_STATE_META, engineView, renderEngineHtml, type EngineAction, type EngineStateMeta, type EngineView,
} from './engine-panel';
export {
  RULES_OPTIONS, SETTINGS_PRESETS, applyPreset, createSettingsState, defaultKomiForRules, displayRulesLabel, formatKomi, isDirty, nextKomiOnRuleSwitch,
  parseKomi, renderSettingsHtml, resetDraft, rulesLabel, rulesSupported, setDraftKomi, setDraftRules,
  settingsViewModel, stepKomi, syncCurrent, validateSettings,
  type RulesOption, type SettingsPanelState, type SettingsPreset, type SettingsViewModel,
} from './settings-panel';
export { STYLES, injectStyles } from './styles';
export { CELL, MARGIN, boardPixels, escapeXml } from './geometry';

export * from './remote-game';

export * from './back-stack';
export * from './ui-session';
export * from './layout';
export * from './view-stack';
export * from './move-quality';
export * from './trunk';

export { assessTerritory, type TerritoryAssessment } from './territory';

export {
  checkEvaluation, pickEvaluation, shouldAcceptEvaluation,
  type EvalIdentity, type StoredEvaluation, type EvalValidity, type PickedEvaluation,
} from './evaluation-guard';
export {
  deriveAnalysisStatus,
  type AnalysisStatus, type AnalysisStatusInput, type AnalysisStatusView, type EngineState,
} from './analysis-status';
export {
  buildPvPreview, parseGtp,
  type BoardSize as PreviewBoardSize, type Color as PreviewColor, type Point as PreviewPoint,
  type PvPreview, type PvStep, type PvStepKind, type Simulate as PvSimulate, type Stone as PreviewStone,
} from './pv-preview';
export {
  TaskStore,
  type TaskStatus, type TaskProgress, type TaskError, type TaskState, type RunContext, type Runner,
} from './task-store';
