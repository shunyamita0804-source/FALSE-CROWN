/**
 * プログラム（src/**.ts）の中に書かれた、画面に出る日本語を集める。en.mjs の「code」の所が使う。
 * `第${n}ゲーム` のような文は「第{1}ゲーム」にする。訳は src/locales/en/lines/code.json に置き、
 * 画面へ出す直前の網（src/i18n/data.ts の shownText・watchText）が引く。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const JP = /[\u3040-\u30ff\u4e00-\u9fff]/;
/** 日本語の時だけ・開発の時だけ・いまの日程に出ない競技のファイル */
const SKIP = new RegExp(`^src/(${[
  'dev/', 'i18n/', 'audio/', 'npc/(speech|lineCtx|heroAlt|lines)\\.ts',
  'matches/(ark_council\\w*|ark_deduction(?!_layout)\\w*|ark_meeting|ark_communication|ark_current|cc|cc_map|cq\\w*|ct|fh\\w*|wp\\w*|quest\\w*|mk|ob|hs|contraband|signal|insight|m0[1-9]|m10|m11)\\.ts',
  'ui/games/(arkcouncil\\w*|arkdeduction\\w*|arkhall|arklines|ark|cc|cchall|cq\\w*|ct\\w*|fh\\w*|wp\\w*|quest\\w*|mk\\w*|ob\\w*|hs\\w*|contraband|signal|insight|m\\d\\d)\\.ts',
  'ui/(arkdialogue|arkcomms|arklegacyguide|cqarrival|ccarrival|fharrival|wparrival|\\w*voiced)\\.ts',
].join('|')})`);

function* files(dir) {
  for (const f of readdirSync(dir).sort()) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (f.endsWith('.ts') && !f.endsWith('.d.ts')) yield p;
  }
}

/** { file, line, ja } の一覧。読む道具（@babel/parser。ほかの道具の部品として入っている）が無ければ null */
export async function codeTexts(root) {
  if (!existsSync(join(root, 'node_modules/@babel/parser'))) return null;
  const { parse } = (await import('@babel/parser')).default;
  const out = [];
  for (const path of files(join(root, 'src'))) {
    const file = relative(root, path);
    if (SKIP.test(file)) continue;
    const src = readFileSync(path, 'utf8');
    if (!JP.test(src)) continue;
    const { program } = parse(src, { sourceType: 'module', plugins: ['typescript'] });
    const push = (node, parts) => {
      let n = 0;
      const ja = parts.map((x) => (typeof x === 'string' ? x : `{${++n}}`)).join('').trim();
      if (JP.test(ja.replace(/\{\d+\}/g, ''))) out.push({ file, line: node.loc.start.line, ja });
    };
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(visit);
      if (/^(ImportDeclaration|ThrowStatement|TS\w*(Type|Annotation|Declaration)|RegExpLiteral)$/.test(node.type ?? '')) return;
      if (node.type === 'CallExpression' && /^(console|warn|dev)/.test(src.slice(node.callee.start, node.callee.end))) return;
      if (node.type === 'StringLiteral') return push(node, [node.value]);
      if (node.type === 'TemplateLiteral') {
        push(node, node.quasis.flatMap((q, i) => (i < node.expressions.length ? [q.value.cooked, node.expressions[i]] : [q.value.cooked])));
        return node.expressions.forEach(visit);
      }
      for (const k of Object.keys(node)) if (k !== 'loc' && !/Comments$/.test(k) && node[k] && typeof node[k] === 'object') visit(node[k]);
    };
    visit(program.body);
  }
  return out;
}
