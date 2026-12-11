/**
 * 起動時に設定した場所（S1000D_CSDB_DIR・S1000D_INPUT_DIRS）と、誤りの文にファイルの中身を入れないことを確かめる。
 * 一時フォルダーに CSDB（C）・入力の置き場所（A）・外（OUT）を作り、環境変数を切り替えてツールを呼ぶ。
 */
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { buildServer } from './server.js';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures');

let client: Client;
let root: string;
let A: string;
let C: string;
let OUT: string;

async function call(name: string, args: Record<string, unknown>) {
  const res = await client.callTool({ name, arguments: args });
  const text =
    (res.content as { type: string; text: string }[]).find((c) => c.type === 'text')?.text ?? '{}';
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    data = { error: text };
  }
  return { isError: res.isError === true, text, data: data as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const SECRET = 'PROBE_SECRET_7f3a';

beforeAll(async () => {
  delete process.env.S1000D_SPEC_DIR;
  delete process.env.S1000D_CSDB_DIR;
  delete process.env.S1000D_INPUT_DIRS;
  delete process.env.S1000D_ALLOWED_DIRS;
  process.env.S1000D_CONFIG = join(tmpdir(), 's1000d-no-config.json');
  root = realpathSync(mkdtempSync(join(tmpdir(), 's1000d-locations-')));
  A = mkdtempSync(join(root, 'a-'));
  C = mkdtempSync(join(root, 'csdb-'));
  OUT = mkdtempSync(join(root, 'out-'));
  writeFileSync(join(OUT, 'secret.txt'), `${SECRET}=value <x attr\n& ${SECRET}_TAIL\n`);
  const server = buildServer();
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  client = new Client({ name: 'locations-test', version: '0.0.0' });
  await client.connect(ct);
});
afterEach(() => {
  delete process.env.S1000D_CSDB_DIR;
  delete process.env.S1000D_INPUT_DIRS;
  delete process.env.S1000D_ALLOWED_DIRS;
});
afterAll(async () => {
  await client.close();
  rmSync(root, { recursive: true, force: true });
});

/** CSDB を C、入力の置き場所を A にする */
const configure = () => {
  process.env.S1000D_CSDB_DIR = C;
  process.env.S1000D_INPUT_DIRS = A;
};

/** 場所の検査で断った応答の形 */
function expectRefused(
  r: Awaited<ReturnType<typeof call>>,
  code: string,
  argument: string,
  given?: string,
) {
  expect(r.isError).toBe(false);
  expect(r.data.error.code).toBe(code);
  expect(r.data.error.path).toBe(`/${argument}`);
  if (given !== undefined) expect(r.data.error.detail).toContain(given);
  expect(r.text).not.toContain(SECRET);
}

/** fixtures のファイルを、指定したフォルダーに写す */
const copyDm = (name: string, dir: string, from = join(fixtures, name)) => {
  const p = join(dir, name);
  copyFileSync(from, p);
  return p;
};

const DM = 'DMC-KENBAIKI-A-10-20-00-00A-040A-D_002-01_JA-JP.XML';
const BREX = 'DMC-KENBAIKI-A-00-00-00-00A-022A-D_001-00_JA-JP.XML';
const BREX_DMC = 'DMC-KENBAIKI-A-00-00-00-00A-022A-D';

describe('起動時に設定した場所（brex）', () => {
  it('何も設定しないときは、BREX のファイル・path を locations-not-set で断る', async () => {
    const brex = copyDm(BREX, OUT);
    expectRefused(await call('explain_brex', { brex }), 'locations-not-set', 'brex');
    const dm = copyDm(DM, OUT);
    expectRefused(
      await call('check_against_brex', { path: dm, brex: BREX_DMC }),
      'locations-not-set',
      'path',
    );
  });

  it('外の BREX ファイル・外の path を断る', async () => {
    configure();
    const brex = copyDm(BREX, OUT);
    expectRefused(await call('explain_brex', { brex }), 'outside-locations', 'brex', brex);
    const dm = copyDm(DM, OUT);
    expectRefused(
      await call('check_against_brex', { path: dm, brex: copyDm(BREX, A) }),
      'outside-locations',
      'path',
      dm,
    );
  });

  it('中のファイルは使い、相対パスは置き場所を基準に解く。DMC は CSDB から探す', async () => {
    configure();
    mkdirSync(join(A, 'brex'), { recursive: true });
    copyDm(BREX, join(A, 'brex'));
    const r = await call('explain_brex', { brex: `brex/${BREX}`, limit: 1 });
    expect(r.data.error).toBeUndefined();
    copyDm(BREX, C);
    const byDmc = await call('explain_brex', { brex: BREX_DMC, limit: 1 });
    expect(byDmc.data.error).toBeUndefined();
    copyDm(DM, A);
    const checked = await call('check_against_brex', { path: DM });
    expect(checked.data.error).toBeUndefined();
    expect(checked.data.layers.length).toBeGreaterThan(0);
  });

  it('相対パスが 2 か所で見つかれば ambiguous-path', async () => {
    configure();
    copyDm(BREX, A);
    copyDm(BREX, C);
    const r = await call('explain_brex', { brex: BREX });
    expectRefused(r, 'ambiguous-path', 'brex');
    expect(r.data.error.candidates).toHaveLength(2);
  });

  it('廃止した csdbDirs は argument-removed', async () => {
    configure();
    expectRefused(
      await call('explain_brex', { brex: BREX_DMC, csdbDirs: [OUT] }),
      'argument-removed',
      'csdbDirs',
    );
  });

  it('instructions は、未設定なら IMPORTANT — NOT CONFIGURED で始まる', async () => {
    expect(client.getInstructions()).toMatch(/^IMPORTANT — NOT CONFIGURED/);
  });
});

describe('XML でないファイルの中身を応答に入れない', () => {
  it('explain_brex・check_against_brex', async () => {
    process.env.S1000D_INPUT_DIRS = OUT;
    const p = join(OUT, 'secret.txt');
    expect((await call('explain_brex', { brex: p })).text).not.toContain(SECRET);
    expect((await call('check_against_brex', { path: p, brex: BREX_DMC })).text).not.toContain(
      SECRET,
    );
  });
});
