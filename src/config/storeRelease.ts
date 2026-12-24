/**
 * App Store へ出す前に、ここを埋める・切り替える（手順は docs/app_store.md）。
 * どれも製品版（npm run ios）の見え方だけに効く。開発版（GitHub Pages）は今までどおり全部出る。
 */
import { CHANNEL } from '../app/entitlement';
import { LANGS } from '../i18n/i18n';

/** プライバシーポリシーとサポートのページ。空の間は、設定に入口を出さない。プライバシーポリシーはアプリの中にも入口が要る（審査の指針 5.1.1(i)） */
export const STORE_LINKS = { privacy: '', support: '' };

/** 英語がそろったか。そろうまで、製品版では言語の切り替えを出さない（英語にすると日本語が混ざって見えるため） */
export const EN_READY = false;

/** 設定に並べる言語。1 つだけの時は、切り替えの行ごと出さない */
export const shownLangs = (channel = CHANNEL): typeof LANGS => (channel === 'dev' || EN_READY ? LANGS : LANGS.filter((l) => l.id === 'ja'));
