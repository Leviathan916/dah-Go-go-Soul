/** KataGo Runtime Installer 的核心类型（契约 v1）。 */

export type DeployState =
  | 'IDLE' | 'DETECTING' | 'CHECKING_COMPATIBILITY' | 'RESOLVING_DEPENDENCIES'
  | 'DOWNLOADING_ENGINE' | 'DOWNLOADING_MODEL' | 'DOWNLOADING_TSUMEGO_PACK' | 'VERIFYING' | 'INSTALLING'
  | 'CONFIGURING' | 'STARTING' | 'SELF_TESTING' | 'READY'
  | 'FAILED' | 'CANCELLED' | 'ROLLING_BACK';

export type OsKind = 'linux' | 'android' | 'windows' | 'macos';
export type ArchKind = 'arm64' | 'x64' | 'other';
export type BackendKind = 'cpu' | 'cuda' | 'opencl' | 'unknown';

export interface PlatformInfo {
  os: OsKind;
  arch: ArchKind;
  /** 进程实际运行形态：原生 / Linux 容器（proot）/ 其他 */
  runtime: 'native' | 'linux-container' | 'unknown';
  /** 内核是否为 Android（proot 容器也常见） */
  androidKernel: boolean;
  /** ABI 推断：gnu / bionic / msvc / unknown */
  abi: 'gnu' | 'bionic' | 'msvc' | 'unknown';
  backend: BackendKind;
  nodeVersion: string;
  totalMemMB: number;
  freeMemMB: number;
  freeDiskMB?: number;
  cpuCount: number;
  kernelRelease: string;
}

export interface ResourceSourceLocal {
  kind: 'local';
  path: string;
}
export interface ResourceSourceHttp {
  kind: 'http' | 'https';
  url: string;
  mirrors?: string[];
}
export type ResourceSource = ResourceSourceLocal | ResourceSourceHttp;

export interface Provenance {
  project: string;
  upstream: string;
  releasePage?: string;
  buildNotes?: string;
  /** 获取时间或版本标识（ISO 字符串） */
  acquiredAt?: string;
}

interface ResourceBase {
  schemaVersion: 1;
  id: string;
  version: string;
  filename: string;
  size: number;
  sha256: string;
  source: ResourceSource;
  license: string;
  provenance: Provenance;
}

export interface EngineManifest extends ResourceBase {
  kind: 'engine';
  platform: { os: OsKind; arch: ArchKind; abi?: string };
  backend: BackendKind;
  compatibility: 'verified' | 'unverified' | 'planned';
  /** 可选：匹配的模型最低/最高引擎版本 */
  minEngineVersion?: string;
}

export interface ModelManifest extends ResourceBase {
  kind: 'model';
  /** 模型网络元数据（可选，用于兼容性展示） */
  network?: { blocks?: number; width?: number; params?: string };
  compatibility: 'verified' | 'unverified' | 'planned';
  minEngineVersion?: string;
}

export interface TsumegoPackManifest extends ResourceBase {
  kind: 'tsumego-pack';
  problemCount: number;
  rankRange: [string, string];
  format: 'makago-sgf' | 'sgf-collection' | 'makago-zip';
  compatibility: 'verified' | 'unverified' | 'planned';
}

export interface TsumegoPackInstance {
  id: string;
  version: string;
  installDir: string;
  filePath: string;
  problemCount: number;
  rankRange: [string, string];
  format: TsumegoPackManifest['format'];
  sha256: string;
  installedAt: string;
}

export interface TsumegoPackInstallOptions {
  destDir: string;
  pack: TsumegoPackManifest;
  cacheDir?: string;
  offline?: boolean;
  allowUnverified?: boolean;
  signal?: AbortSignal;
  onProgress?: (event: ProgressEvent) => void;
}

export interface TsumegoPackInstallResult {
  instance: TsumegoPackInstance;
  reused: boolean;
  durationMs: number;
}

export interface EngineInstance {
  id: string;
  engineVersion: string;
  modelId: string;
  installDir: string;
  executable: string;
  modelPath: string;
  configPath: string;
  backend: BackendKind;
  installedAt: string;
  engineSha256: string;
  modelSha256: string;
}

export interface InstallOptions {
  destDir: string;
  engine: EngineManifest;
  model: ModelManifest;
  platform?: PlatformInfo;
  cacheDir?: string;
  offline?: boolean;
  allowUnverified?: boolean;
  threads?: { analysis?: number; search?: number };
  maxVisits?: number;
  /** 自检时是否额外做 GTP 握手（默认 true） */
  gtpSelfTest?: boolean;
  /** 注册表路径（默认 ~/.gosoul/engines.json；测试可注入） */
  registryPath?: string;
  signal?: AbortSignal;
  onProgress?: (event: ProgressEvent) => void;
  log?: (line: string) => void;
}

export interface ProgressEvent {
  state: DeployState;
  message: string;
  /** 0..100，只有能合理计算时给出 */
  percent?: number;
  detail?: unknown;
}

export interface SelfTestResult {
  ok: boolean;
  engineVersion?: string;
  gtpVersion?: string;
  candidates?: number;
  visits?: number;
  error?: string;
  durationMs: number;
}

export interface InstallResult {
  instance: EngineInstance;
  state: DeployState;
  reused: boolean;
  selfTest: SelfTestResult;
  records: string[];
  durationMs: number;
}

export interface InstallationRecord {
  schemaVersion: 1;
  installerVersion: string;
  installedAt: string;
  platform: PlatformInfo;
  engine: EngineManifest;
  model: ModelManifest;
  files: Array<{ path: string; size: number; sha256: string }>;
  config: Record<string, unknown>;
}

export type Manifest = EngineManifest | ModelManifest | TsumegoPackManifest;
