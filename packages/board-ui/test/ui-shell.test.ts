import test from 'node:test';
import assert from 'node:assert/strict';
import { BackStack, UiSession, ViewStack, computeLayout, createHistorySentinel, UI_SESSION_KEY } from '../src/index';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    dump: map,
  };
}

test('T-NAV-2: BackStack 优先级 弹窗 > 浮层 > 子视图 > 面板', () => {
  const stack = new BackStack();
  const order: string[] = [];
  stack.push({ id: 'panel', layer: 'panel', close: () => { order.push('panel'); } });
  stack.push({ id: 'sub', layer: 'subview', close: () => { order.push('sub'); } });
  stack.push({ id: 'overlay', layer: 'overlay', close: () => { order.push('overlay'); } });
  stack.push({ id: 'popup', layer: 'popup', close: () => { order.push('popup'); } });
  assert.equal(stack.handle(), true);
  assert.deepEqual(order, ['popup']);
  assert.equal(stack.handle(), true);
  assert.deepEqual(order, ['popup', 'overlay']);
  assert.equal(stack.top()?.id, 'sub');
});

test('T-NAV-2: close 返回 false 时不消费、不出栈', () => {
  const stack = new BackStack();
  stack.push({ id: 'confirm', layer: 'popup', close: () => false });
  assert.equal(stack.handle(), false);
  assert.equal(stack.size, 1);
});

test('T-NAV-2: push 同 id 替换，dispose 幂等', () => {
  const stack = new BackStack();
  const dispose = stack.push({ id: 'panel', layer: 'panel', close: () => {} });
  stack.push({ id: 'panel', layer: 'panel', close: () => {} });
  assert.equal(stack.size, 1);
  dispose();
  assert.equal(stack.size, 0);
});

test('T-NAV-2: history 哨兵只在 armed 时 consume', () => {
  const calls: string[] = [];
  const win = { history: { pushState: () => calls.push('push'), back: () => calls.push('back') } };
  const sentinel = createHistorySentinel(win as unknown as Pick<Window, 'history'>);
  assert.equal(sentinel.consume(() => true), false);
  sentinel.push();
  assert.deepEqual(calls, ['push']);
  assert.equal(sentinel.consume(() => false), false);
  sentinel.push();
  assert.equal(sentinel.consume(() => true), true);
  assert.deepEqual(calls, ['push', 'push', 'back']);
});

test('T-NAV-1: UiSession 只持久化 UI 状态，损坏数据回退默认', () => {
  const storage = memoryStorage();
  storage.setItem(UI_SESSION_KEY, '{bad json');
  const session = new UiSession(storage);
  assert.equal(session.value.mode, 'review');
  assert.equal(session.value.tab, 'analysis');
  session.patch({ mode: 'research', consoleCollapsed: true, tab: 'settings' });
  session.addResearchNode('n1');
  session.addResearchNode('n1');
  const restored = new UiSession(storage);
  assert.equal(restored.value.mode, 'research');
  assert.equal(restored.value.consoleCollapsed, true);
  assert.deepEqual(restored.value.researchNodes, ['n1']);
});

test('T-NAV-1: UiSession 无 storage 时仍可用，reset 清理', () => {
  const session = new UiSession(null);
  session.patch({ mode: 'kifu' });
  assert.equal(session.value.mode, 'kifu');
  session.reset();
  assert.equal(session.value.mode, 'review');
});

test('T-MOB-1: 375/390/360 竖屏棋盘完整、无横向溢出', () => {
  for (const w of [360, 375, 390]) {
    for (const h of [740, 667, 844]) {
      const l = computeLayout({ panelW: w, panelH: h, mobileShape: true });
      assert.ok(l.boardSide > 0, `${w}x${h}`);
      assert.ok(l.boardSide <= w - 16, `${w}x${h} board fits`);
      assert.equal(l.columns, 1);
      assert.equal(l.consoleCollapsed, true);
    }
  }
});

test('T-MOB-2: 844x390 横屏左右分栏', () => {
  const l = computeLayout({ panelW: 844, panelH: 390, mobileShape: true, landscape: true });
  assert.equal(l.columns, 2);
  assert.ok(l.boardSide > 0 && l.boardSide <= 390 - 16);
  assert.ok(l.consoleWidth > 0);
});

test('T-DSK-1: 1280/1920 桌面双列，控制台宽 300–420', () => {
  for (const w of [1280, 1920]) {
    const l = computeLayout({ panelW: w, panelH: 800, mobileShape: false });
    assert.equal(l.columns, 2);
    assert.ok(l.consoleWidth >= 300 && l.consoleWidth <= 420);
    assert.ok(l.boardSide > 0);
  }
  const narrow = computeLayout({ panelW: 700, panelH: 800, mobileShape: false });
  assert.equal(narrow.columns, 1);
  assert.equal(narrow.consoleCollapsed, true);
});


test('T-NAV-1: ViewStack 工作台→设置→返回，根视图 back 返回 false', () => {
  const stack = new ViewStack();
  const seen: string[] = [];
  stack.subscribe((v) => seen.push(v));
  assert.equal(stack.current, 'workbench');
  assert.equal(stack.open('settings'), true);
  assert.equal(stack.current, 'settings');
  assert.equal(stack.open('settings'), false);
  assert.equal(stack.back(), true);
  assert.equal(stack.current, 'workbench');
  assert.equal(stack.back(), false);
  assert.deepEqual(seen, ['settings', 'workbench']);
});
