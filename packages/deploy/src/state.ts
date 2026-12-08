import type { DeployState } from './types';

export const DEPLOY_STATES: readonly DeployState[] = [
  'IDLE', 'DETECTING', 'CHECKING_COMPATIBILITY', 'RESOLVING_DEPENDENCIES',
  'DOWNLOADING_ENGINE', 'DOWNLOADING_MODEL', 'DOWNLOADING_TSUMEGO_PACK', 'VERIFYING', 'INSTALLING',
  'CONFIGURING', 'STARTING', 'SELF_TESTING', 'READY', 'FAILED', 'CANCELLED', 'ROLLING_BACK',
];

const TRANSITIONS: Record<DeployState, readonly DeployState[]> = {
  IDLE: ['DETECTING', 'DOWNLOADING_TSUMEGO_PACK', 'CANCELLED'],
  DETECTING: ['CHECKING_COMPATIBILITY', 'FAILED', 'CANCELLED'],
  CHECKING_COMPATIBILITY: ['RESOLVING_DEPENDENCIES', 'FAILED', 'CANCELLED'],
  RESOLVING_DEPENDENCIES: ['DOWNLOADING_ENGINE', 'FAILED', 'CANCELLED'],
  DOWNLOADING_ENGINE: ['DOWNLOADING_MODEL', 'VERIFYING', 'FAILED', 'CANCELLED', 'ROLLING_BACK'],
  DOWNLOADING_MODEL: ['VERIFYING', 'FAILED', 'CANCELLED', 'ROLLING_BACK'],
  DOWNLOADING_TSUMEGO_PACK: ['VERIFYING', 'INSTALLING', 'FAILED', 'CANCELLED', 'ROLLING_BACK'],
  VERIFYING: ['INSTALLING', 'FAILED', 'CANCELLED', 'ROLLING_BACK'],
  INSTALLING: ['CONFIGURING', 'FAILED', 'CANCELLED', 'ROLLING_BACK'],
  CONFIGURING: ['STARTING', 'FAILED', 'CANCELLED', 'ROLLING_BACK'],
  STARTING: ['SELF_TESTING', 'FAILED', 'CANCELLED', 'ROLLING_BACK'],
  SELF_TESTING: ['READY', 'FAILED', 'CANCELLED', 'ROLLING_BACK'],
  READY: [],
  FAILED: ['ROLLING_BACK', 'IDLE'],
  CANCELLED: ['ROLLING_BACK', 'IDLE'],
  ROLLING_BACK: ['FAILED', 'CANCELLED'],
};

export class DeployStateMachine {
  private current: DeployState = 'IDLE';
  private readonly history: DeployState[] = ['IDLE'];

  get state(): DeployState { return this.current; }
  get trail(): readonly DeployState[] { return this.history; }

  can(next: DeployState): boolean {
    return TRANSITIONS[this.current].includes(next);
  }

  transition(next: DeployState): void {
    if (!this.can(next)) throw new Error(`非法状态转换：${this.current} → ${next}`);
    this.current = next;
    this.history.push(next);
  }
}
