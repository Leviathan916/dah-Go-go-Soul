/** v1 JSON Schema（只覆盖边界校验；由 go-coach-bridge 的 validateArgs 执行） */
import type { Schema } from '@dsh-go/go-coach-bridge';

const ANY: Schema = {};

export const ANALYSIS_REQUEST_SCHEMA: Schema = {
  type: 'object',
  properties: {
    schemaVersion: { type: 'integer', enum: [1] },
    requestId: { type: 'string', minLength: 1 },
    position: {
      type: 'object',
      properties: {
        size: { type: 'object', properties: { w: { type: 'integer' }, h: { type: 'integer' } }, required: ['w', 'h'], additionalProperties: false },
        komi: { type: 'number' },
        rules: { type: 'string' },
        initialStones: { type: 'array', items: ANY },
        initialPlayer: { type: 'string', enum: ['B', 'W'] },
        moves: { type: 'array', items: ANY },
        nodeIds: { type: 'array', items: { type: 'string' } },
      },
      required: ['size', 'komi', 'rules', 'initialStones', 'initialPlayer', 'moves', 'nodeIds'],
      additionalProperties: false,
    },
    maxVisits: { type: 'integer', minimum: 1 },
    topN: { type: 'integer', minimum: 1 },
    includeOwnership: { type: 'boolean' },
    pvLength: { type: 'integer', minimum: 1 },
    lane: { type: 'string' },
  },
  required: ['schemaVersion', 'requestId', 'position'],
  additionalProperties: false,
};

export const ANALYSIS_RESULT_SCHEMA: Schema = {
  type: 'object',
  properties: {
    schemaVersion: { type: 'integer', enum: [1] },
    requestId: { type: 'string', minLength: 1 },
    gameRevision: { type: 'integer', minimum: 0 },
    analysisRevision: { type: 'integer', minimum: 0 },
    evaluation: {
      type: 'object',
      properties: {
        turn: { type: 'integer', minimum: 0 },
        toPlay: { type: 'string', enum: ['B', 'W'] },
        visits: { type: 'integer', minimum: 0 },
        winrate: { type: 'number', minimum: 0, maximum: 1 },
        scoreLead: { type: 'number' },
        candidates: { type: 'array', items: ANY },
        isFinal: { type: 'boolean' },
        size: { type: 'object' },
        metadata: {
          type: 'object',
          properties: {
            perspective: { type: 'string', enum: ['BLACK'] },
            scoreUnit: { type: 'string', enum: ['points'] },
            winrateUnit: { type: 'string', enum: ['fraction'] },
            rules: { type: 'string' },
            komi: { type: 'number' },
            isFinal: { type: 'boolean' },
            visits: { type: 'integer' },
            analyzedAt: { type: 'number' },
          },
          required: ['perspective', 'scoreUnit', 'winrateUnit', 'rules', 'komi', 'isFinal', 'visits', 'analyzedAt'],
          additionalProperties: true,
        },
      },
      required: ['turn', 'toPlay', 'visits', 'winrate', 'scoreLead', 'candidates', 'isFinal', 'size', 'metadata'],
      additionalProperties: false,
    },
    engineVersion: { type: 'string' },
    modelId: { type: 'string' },
  },
  required: ['schemaVersion', 'requestId', 'gameRevision', 'analysisRevision', 'evaluation'],
  additionalProperties: false,
};

export const ENGINE_STATUS_SCHEMA: Schema = {
  type: 'object',
  properties: {
    schemaVersion: { type: 'integer', enum: [1] },
    state: { type: 'string', enum: ['stopped', 'starting', 'ready', 'restarting', 'stopping', 'failed'] },
    pid: { type: 'integer', minimum: 1 },
    error: { type: 'string' },
    queue: {
      type: 'object',
      properties: { pending: { type: 'integer', minimum: 0 }, inFlight: { type: 'integer', minimum: 0 }, delayed: { type: 'integer', minimum: 0 } },
      required: ['pending', 'inFlight', 'delayed'],
      additionalProperties: false,
    },
    model: { type: 'string' },
    backend: { type: 'string' },
    version: { type: 'string' },
    recentLogs: { type: 'array', items: ANY },
  },
  required: ['schemaVersion', 'state', 'queue'],
  additionalProperties: false,
};

export const GAME_RECORD_SCHEMA: Schema = {
  type: 'object',
  properties: {
    schemaVersion: { type: 'integer', enum: [1] },
    info: { type: 'object' },
    sourceInfo: { type: 'object' },
    sgf: { type: 'string', minLength: 1 },
    rootNodeId: { type: 'string', minLength: 1 },
  },
  required: ['schemaVersion', 'info', 'sourceInfo', 'sgf', 'rootNodeId'],
  additionalProperties: false,
};
