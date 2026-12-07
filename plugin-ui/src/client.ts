/**
 * GoSoul UI 入口（最小壳）。
 *
 * 由 Claude 实现真正的界面。约束见 docs/ui-api.md 与 UI_HANDOFF.md：
 * - 只通过 /api/gosoul/rpc 访问宿主，不直接持有棋局/引擎；
 * - 不注册全屏遮罩/侧栏全局样式；入口使用紧凑控件；
 * - 可随时禁用，且禁用后宿主工具必须照常工作。
 */
declare global {
  interface Window {
    __ModuleLoader__: { load(mod: { id: string; factory: (require: (id: string) => unknown) => unknown }): void };
  }
}

if (typeof window !== 'undefined' && window.__ModuleLoader__) {
  window.__ModuleLoader__.load({
    id: 'dsh-go-katago-ui',
    factory() {
      return {
        inject: ['slots'],
        apply(): void {
          // Claude: 在这里注册侧栏入口/面板。当前为空壳，保证不干扰宿主。
        },
      };
    },
  });
}

export {};
