import type { Schema } from './validate';

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Schema;
}

/**
 * 供 LLM 调用的工具定义（JSON Schema）。
 * 约定：所有胜率/目差一律是「黑方视角」（目差 >0 = 黑领先）；坐标为 GTP 写法（A-T 无 I，1 在棋盘底部）。
 */
export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'get_current_board_state',
    description:
      '读取棋盘当前状态：手数、轮到谁、最后一手、提子数、棋手/贴目/规则、当前节点注释、分支情况，' +
      '以及围绕最后一手（或指定中心）的局部棋形 ASCII 与坐标列表。讲解任何局面前先调用它，不要凭记忆描述棋形。' +
      '返回的 evidence[] 中 board 条目是棋形判断的唯一依据；讲解时引用它和 ascii 字段。' +
      'rulesInfo 给出 SGF 原始规则名与结构化映射（supported 为 false 时不要假装规则与 KataGo 一致，更不要静默当成中国规则）。',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['local', 'full'], description: 'local=局部窗口（默认），full=整盘' },
        center: { type: 'string', description: '局部窗口中心，GTP 坐标如 "Q16"；缺省为最后一手' },
        radius: { type: 'integer', minimum: 2, maximum: 9, description: '局部窗口半径，默认 5' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'analyze_position',
    description:
      '用 KataGo 分析当前局面，或分析“假如先走了 moves 里这些着法”的假设局面。返回黑方视角的胜率与目差、' +
      '前 N 个候选点（含胜率、目差、访问数、先验、相对最佳的损失、变化图 PV），以及可选的领地归属摘要。' +
      'maxVisits 越大越准越慢；快速浏览用 100–300，认真判断用 800–3000。' +
      '返回的 evidence[]（winrate/score/candidate/pv/ownership）是讲解时唯一可引用的数字与变化来源；' +
      '不要引用未出现在 evidence 里的具体数字或着手。',
    inputSchema: {
      type: 'object',
      properties: {
        moves: {
          type: 'array', items: { type: 'string' }, maxItems: 40,
          description: '假设着法，GTP 坐标或 "pass"，从当前轮到的一方开始交替；也可显式写 "B:D4" / "W:Q16"。缺省则分析当前局面。',
        },
        maxVisits: { type: 'integer', minimum: 1, maximum: 100000, description: '搜索访问数上限，默认 200' },
        topN: { type: 'integer', minimum: 1, maximum: 10, description: '返回候选点数，默认 5' },
        pvLength: { type: 'integer', minimum: 1, maximum: 30, description: '每个候选的变化图长度，默认 8' },
        includeOwnership: { type: 'boolean', description: '是否返回领地归属摘要与 ASCII 领地图，默认 true' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'batch_review_game',
    description:
      '对当前主线整盘复盘（两阶段）：先用低访问数扫描全盘，按目差/胜率/候选点/先手权/领地翻转多信号找出关键手；' +
      '再对这些关键手用高访问数重算并重新排序，给出推荐着法与变化图。返回结构化复盘摘要（双方失误统计、关键手列表、胜率曲线采样）。' +
      '每个关键手带 evidence[]（sourceTurn 为该手手数）和 shallow（浅层对照）；严重程度、损失与变化图一律以深度结果和 evidence 为准。' +
      '耗时较长，调用前可告知用户。',
    inputSchema: {
      type: 'object',
      properties: {
        quickVisits: { type: 'integer', minimum: 5, maximum: 2000, description: '阶段一每手访问数，默认 50' },
        deepVisits: { type: 'integer', minimum: 20, maximum: 50000, description: '阶段二关键手访问数，默认 600' },
        keyMoves: { type: 'integer', minimum: 1, maximum: 30, description: '关键手数量，默认 8' },
        side: { type: 'string', enum: ['both', 'B', 'W'], description: '只看哪一方的失误，默认 both' },
        fromMove: { type: 'integer', minimum: 1, description: '起始手数（含），默认 1' },
        toMove: { type: 'integer', minimum: 1, description: '结束手数（含），默认末手' },
        includeDecided: { type: 'boolean', description: '是否包含胜负已定之后的失误，默认 false' },
        annotate: { type: 'boolean', description: '是否把结论写入对应棋谱节点的注释，默认 false' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'apply_variation_branch',
    description:
      '把讨论中的变化图写入棋谱树作为新分支，用户可在棋盘上点击查看。着法必须合法（否则整体不写入并指出第几手非法）。' +
      '与已有分支前缀相同的部分会复用。起点用 fromNodeId 或 fromMoveNumber 指定，缺省为当前节点。' +
      '返回的 evidence[] 中 pv 条目记录写入的变化，讲解时引用它。',
    inputSchema: {
      type: 'object',
      properties: {
        moves: {
          type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 60,
          description: '变化图着法，GTP 坐标或 "pass"，从起点处轮到的一方开始交替；可显式写 "B:D4"。',
        },
        fromNodeId: { type: 'string', description: '起点节点 id（来自 get_current_board_state / 复盘结果的 nodeId）' },
        fromMoveNumber: { type: 'integer', minimum: 0, description: '起点为当前主线第 N 手之后（0=开局）；与 fromNodeId 二选一' },
        comment: { type: 'string', maxLength: 2000, description: '写在分支第一手上的注释，建议简述这个变化图的要点' },
        name: { type: 'string', maxLength: 80, description: '分支名称' },
        select: { type: 'boolean', description: '写入后是否跳转到变化图末尾，默认 true' },
      },
      required: ['moves'],
      additionalProperties: false,
    },
  },
  {
    name: 'review_evaluation_report',
    description:
      '只消费已生成的 EvaluationReport 生成结构化教练视图（CoachReviewView）、证据链与人类可读复盘讲解。' +
      '不重新运行引擎，也不重算损目/六档/吻合度/棋力；所有数字必须追溯到 report 字段。',
    inputSchema: {
      type: 'object',
      properties: {
        report: { type: 'object', description: 'EvaluationReport 对象' },
        maxKeyMoves: { type: 'integer', minimum: 1, maximum: 20, description: '最多返回关键手数量，默认 5' },
      },
      required: ['report'],
      additionalProperties: false,
    },
  },
  {
    name: 'explain_move_with_evidence',
    description:
      '对指定节点/当前手调用 Commentary Engine：先用本局真实 EvalCache 取证，输出 CommentaryTask（事实/推论分离），' +
      '若宿主配置了 LLM，再返回经证据校验的 CommentaryResult；无 LLM 时只返回确定性 task。' +
      '不重新跑整盘，不编造胜率、目差、推荐点或 PV。',
    inputSchema: {
      type: 'object',
      properties: {
        nodeId: { type: 'string', description: '目标节点 id；缺省当前节点' },
        docEpoch: { type: 'integer', minimum: 0, description: '宿主快照世代；建议传当前值' },
        fillMissing: { type: 'boolean', description: '缺少 before/after 时是否允许按需补算，默认 false' },
        minVisits: { type: 'integer', minimum: 1, maximum: 100000, description: '证据最低访问数，默认 10' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'explain_game_commentary',
    description:
      '消费已生成的 EvaluationReport，对其中关键手逐手生成 CommentaryTask/Result 概览。' +
      '不会自动重算整盘；单点失败不影响其他手。无 LLM 时返回确定性 facts/PV。',
    inputSchema: {
      type: 'object',
      properties: {
        report: { type: 'object', description: 'EvaluationReport 对象' },
        docEpoch: { type: 'integer', minimum: 0, description: '宿主快照世代' },
        maxKeyMoves: { type: 'integer', minimum: 1, maximum: 20, description: '最多讲解关键手数量，默认 8' },
      },
      required: ['report'],
      additionalProperties: false,
    },
  },
];
