/**
 * GoSoul UI S0 探针：一次构建，在候选 Slots 挂最小图标，写 boot log。
 *
 * 只做入口验证：不挂工作台、不改棋局、不发 RPC 业务请求。
 * 真正的 UI 在 S0 定论后按里程碑实现。
 */
declare global {
  interface Window {
    __ModuleLoader__: { load(mod: { id: string; factory: (require: (id: string) => unknown) => unknown }): void };
  }
}

const DIAG = '/api/go-katago/diag';

function diag(stage: string, detail: unknown = ''): void {
  try {
    void fetch(DIAG, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        stage: `s0:${stage}`,
        detail: typeof detail === 'string' ? detail : JSON.stringify(detail),
        ua: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 100) : '',
      }),
    }).catch(() => { /* 诊断失败不影响探针 */ });
  } catch { /* 忽略 */ }
}

if (typeof window !== 'undefined' && window.__ModuleLoader__) {
  window.__ModuleLoader__.load({
    id: 'dsh-gosoul-ui',
    factory(require) {
      const React = require('react') as typeof import('react');
      const h = React.createElement;

      function ProbeButton(props: { where: string; size?: number }) {
        const [clicks, setClicks] = React.useState(0);
        React.useEffect(() => {
          diag('render', { where: props.where, clicks });
        }, [props.where, clicks]);
        return h('button', {
          type: 'button',
          title: `棋魂 S0 探针 · ${props.where}`,
          'aria-label': `棋魂 S0 探针 ${props.where}`,
          onClick: () => {
            diag('click', { where: props.where, clicks: clicks + 1 });
            setClicks((n) => n + 1);
          },
          style: {
            width: props.size ?? 30,
            height: props.size ?? 30,
            minWidth: 30,
            minHeight: 30,
            borderRadius: '50%',
            border: '1px solid rgba(232,196,121,.75)',
            background: '#0d1b2a',
            color: '#e8c479',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 0,
            cursor: 'pointer',
            fontSize: 12,
            lineHeight: 1,
          },
        }, h('span', { 'aria-hidden': true }, '魂'));
      }

      function OverlayProbe() {
        React.useEffect(() => { diag('render', { where: 'shell.overlay' }); }, []);
        return h('div', {
          style: { position: 'fixed', right: 12, bottom: 84, zIndex: 2147483000, pointerEvents: 'auto' },
        }, h(ProbeButton, { where: 'shell.overlay' }));
      }

      function registerProbe(ctx: any, key: string, component: unknown, log: (stage: string, detail?: unknown) => void): void {
        try {
          const dispose = ctx.slots.register({ name: key, id: 'gosoul-s0', order: 50 }, component);
          log('register-ok', { key });
          if (typeof dispose === 'function') {
            // 探针常驻；仅记录 disposer 存在
            log('disposer', { key });
          }
        } catch (error) {
          log('register-fail', { key, error: error instanceof Error ? error.message : String(error) });
        }
      }

      return {
        inject: ['slots'],
        apply(ctx: any): void {
          diag('apply', { hasSlots: !!ctx?.slots, keys: ctx?.slots ? Object.keys(ctx.slots) : [] });
          const log = (stage: string, detail?: unknown): void => diag(stage, detail ?? '');
          try {
            log('before-register');
            registerProbe(ctx, 'sidebar.footer.action', () => h(ProbeButton, { where: 'sidebar.footer.action' }), log);
            registerProbe(ctx, 'sidebar.panellist', () => h(ProbeButton, { where: 'sidebar.panellist' }), log);
            registerProbe(ctx, 'shell.overlay', OverlayProbe, log);
            try {
              if (typeof ctx.slots.registerFactory === 'function') {
                const dispose = ctx.slots.registerFactory({ name: 'sidebar.panel.icon', id: 'gosoul-s0' }, () => h(ProbeButton, { where: 'sidebar.panel.icon' }));
                log('register-ok', { key: 'sidebar.panel.icon', factory: true });
                if (typeof dispose === 'function') log('disposer', { key: 'sidebar.panel.icon' });
              } else {
                log('register-skip', { key: 'sidebar.panel.icon', reason: 'no registerFactory' });
              }
            } catch (error) {
              log('register-fail', { key: 'sidebar.panel.icon', error: error instanceof Error ? error.message : String(error) });
            }
            log('done');
          } catch (error) {
            log('apply-fail', { error: error instanceof Error ? error.message : String(error) });
          }
        },
      };
    },
  });
}

export {};
