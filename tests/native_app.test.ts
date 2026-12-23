/** iOS のアプリの土台（src/native、ios/）。端末の機能は偽物で確かめる。実際の書き込みは .github/workflows/ios-check.yml がシミュレーターで見る */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asOk } from '../src/native/mediaFetch';
import { IDLE_MS, installKeepAwake } from '../src/native/keepAwake';
import { openNativeStore, type SaveStoreBridge } from '../src/native/store';

function fakeDisk(files: Record<string, string> = {}) {
  let broken = false;
  const bridge: SaveStoreBridge = {
    load: async () => ({ entries: { ...files } }),
    set: async ({ key, value }) => { if (broken) throw new Error('disk full'); files[key] = value; },
    remove: async ({ key }) => { delete files[key]; },
  };
  return { files, bridge, setBroken: (v: boolean) => { broken = v; } };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('端末の保存先', () => {
  it('前に書いた物を読み、書いた物・消した物がファイルに届く', async () => {
    const d = fakeDisk({ 'fc.meta': 'A', 'fc.save.main': 'B' });
    const s = await openNativeStore(d.bridge);
    expect(s.getItem('fc.meta')).toBe('A');
    expect(s.getItem('無い名前')).toBeNull();
    s.setItem('fc.meta', 'C');
    s.removeItem('fc.save.main');
    expect([s.getItem('fc.meta'), s.getItem('fc.save.main')]).toEqual(['C', null]);
    await settle();
    expect(d.files).toEqual({ 'fc.meta': 'C' });
  });

  it('書けなかった後の書き込みは失敗を返し、その次から書き直せる', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const d = fakeDisk();
    const s = await openNativeStore(d.bridge);
    d.setBroken(true);
    s.setItem('a', '1');
    await settle();
    expect(() => s.setItem('b', '2')).toThrow();
    d.setBroken(false);
    s.setItem('b', '2');
    await settle();
    expect(d.files).toEqual({ b: '2' });
  });

  it('save.ts は、先に置かれた端末の保存先を使う', async () => {
    const d = fakeDisk();
    (globalThis as { __fcStorage?: unknown }).__fcStorage = await openNativeStore(d.bridge);
    vi.resetModules();
    const save = await import('../src/save/save');
    const m = save.loadMeta();
    m.endings.push('E_TEST');
    save.saveMeta(m);
    await settle();
    expect(JSON.parse(d.files['fc.meta']).endings).toEqual(['E_TEST']);
    save.wipeAllData();
    await settle();
    expect(JSON.parse(d.files['fc.meta']).endings).toEqual([]);
  });
});
afterEach(() => { delete (globalThis as { __fcStorage?: unknown }).__fcStorage; vi.restoreAllMocks(); vi.useRealTimers(); });

describe('音のファイルの応答', () => {
  it('状態番号の無い応答は 200 に包み直し、ほかはそのまま返す', async () => {
    const raw = { ok: false, status: 0, type: 'basic', headers: new Headers({ 'Content-Type': 'audio/mpeg' }), arrayBuffer: async () => new Uint8Array([1, 2]).buffer } as unknown as Response;
    const fixed = await asOk(raw);
    expect([fixed.ok, (await fixed.arrayBuffer()).byteLength]).toEqual([true, 2]);
    const missing = new Response('', { status: 404 });
    expect(await asOk(missing)).toBe(missing);
  });
});

describe('自動ロック', () => {
  it('触っている間は止め、しばらく触らなければ戻す', () => {
    vi.useFakeTimers();
    let touch = (): void => undefined;
    const calls: boolean[] = [];
    installKeepAwake((on) => calls.push(on), { addEventListener: ((_: string, f: () => void) => { touch = f; }) as never });
    vi.advanceTimersByTime(IDLE_MS - 1);
    touch();
    vi.advanceTimersByTime(IDLE_MS - 1);
    expect(calls).toEqual([true]);
    vi.advanceTimersByTime(1);
    touch();
    expect(calls).toEqual([true, false, true]);
  });
});

describe('iOS の設定', () => {
  it('横向きだけ・iPhone だけ・アイコンはゲームの物と同じ', () => {
    const plist = readFileSync('ios/App/App/Info.plist', 'utf8');
    expect(plist).not.toContain('OrientationPortrait');
    expect(readFileSync('ios/App/App.xcodeproj/project.pbxproj', 'utf8')).not.toMatch(/TARGETED_DEVICE_FAMILY = "1,2"/);
    expect(readFileSync('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png').equals(readFileSync('public/assets/ui/logo/app_icon.png'))).toBe(true);
  });
});
