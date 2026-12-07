/**
 * GoSoul UI S0 探针 v2：只通过 ctx.slots.inject 等待父 Slot，再挂入口图标。
 *
 * v1 在 apply 时直接 register，父 Slot 尚未声明导致失败；v2 只验证
 * sidebar.footer.action / shell.overlay 两个入口，不再注册 factory。
 * 不挂工作台、不改棋局；是否装载到 profile 需单独决定。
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
        stage: `s0v2:${stage}`,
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

      function ProbeButton(props: { where: string }) {
        const [clicks, setClicks] = React.useState(0);
        React.useEffect(() => { diag('render', { where: props.where, clicks }); }, [props.where, clicks]);
        return h('button', {
          type: 'button',
          title: `棋魂 S0v2 · ${props.where}`,
          'aria-label': `棋魂 S0v2 ${props.where}`,
          onClick: () => {
            diag('click', { where: props.where, clicks: clicks + 1 });
            setClicks((n) => n + 1);
          },
          style: {
            width: 30, height: 30, minWidth: 30, minHeight: 30, borderRadius: '50%',
            border: '1px solid rgba(232,196,121,.75)', background: '#0d1b2a', color: '#e8c479',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            padding: 0, cursor: 'pointer', fontSize: 12, lineHeight: 1,
          },
        }, h('span', { 'aria-hidden': true }, '魂'));
      }

      function OverlayProbe() {
        React.useEffect(() => { diag('render', { where: 'shell.overlay' }); }, []);
        return h('div', {
          style: { position: 'fixed', right: 12, bottom: 84, zIndex: 2147483000, pointerEvents: 'auto' },
        }, h(ProbeButton, { where: 'shell.overlay' }));
      }

      function mountFooter(ctx: any): void {
        diag('wait-footer');
        ctx.slots.inject('sidebar.footer.action', () => {
          try {
            const dispose = ctx.slots.register(
              { name: 'sidebar.footer.action', id: 'gosoul-s0', order: 50 },
              () => h(ProbeButton, { where: 'sidebar.footer.action' }),
            );
            diag('register-ok', { key: 'sidebar.footer.action' });
            return dispose;
          } catch (error) {
            diag('register-fail', { key: 'sidebar.footer.action', error: error instanceof Error ? error.message : String(error) });
            return () => {};
          }
        });
      }

      function mountOverlay(ctx: any): void {
        diag('wait-overlay');
        ctx.slots.inject('shell.overlay', () => {
          try {
            const dispose = ctx.slots.register({ name: 'shell.overlay', id: 'gosoul-s0', order: 50 }, OverlayProbe);
            diag('register-ok', { key: 'shell.overlay' });
            return dispose;
          } catch (error) {
            diag('register-fail', { key: 'shell.overlay', error: error instanceof Error ? error.message : String(error) });
            return () => {};
          }
        });
      }

      return {
        inject: ['slots'],
        apply(ctx: any): void {
          diag('apply', { hasSlots: !!ctx?.slots });
          try {
            mountFooter(ctx);
            mountOverlay(ctx);
            diag('done');
          } catch (error) {
            diag('apply-fail', { error: error instanceof Error ? error.message : String(error) });
          }
        },
      };
    },
  });
}

export {};
