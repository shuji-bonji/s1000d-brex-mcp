/**
 * サーバを InMemoryTransport で叩き、ツール定義とハンドラの対応、各ツールの応答の形を確かめる。
 * テストデータは自作（券売機）。配布物は使わない。
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { delimiter, dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { buildServer } from './server.js';
import { tools } from './tools/definitions.js';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures');
const projectBrex = join(fixtures, 'DMC-KENBAIKI-A-00-00-00-00A-022A-D_001-00_JA-JP.XML');
const dm = join(fixtures, 'DMC-KENBAIKI-A-10-20-00-00A-040A-D_002-01_JA-JP.XML');

let client: Client;

/**
 * ツールを呼ぶ。引数の csdbDirs は廃止したので、テストの中で渡した csdbDirs は、その呼び出しの間だけ
 * S1000D_CSDB_DIR に置き換える（CSDB は起動時の設定だけで決まる。設定は呼び出しごとに読み直される）
 */
async function call(name: string, args: Record<string, unknown>) {
  const { csdbDirs, ...rest } = args;
  const saved = process.env.S1000D_CSDB_DIR;
  if (Array.isArray(csdbDirs)) process.env.S1000D_CSDB_DIR = (csdbDirs as string[]).join(delimiter);
  let res;
  try {
    res = await client.callTool({ name, arguments: rest });
  } finally {
    if (Array.isArray(csdbDirs)) {
      if (saved === undefined) delete process.env.S1000D_CSDB_DIR;
      else process.env.S1000D_CSDB_DIR = saved;
    }
  }
  const text =
    (res.content as { type: string; text: string }[]).find((c) => c.type === 'text')?.text ?? '{}';
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    data = { error: text }; // SDK の入力検証エラーは素の文字列で返る
  }
  return { isError: res.isError === true, data: data as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

beforeAll(async () => {
  delete process.env.S1000D_SPEC_DIR;
  delete process.env.S1000D_CSDB_DIR;
  // 開発機の ~/.config/s1000d-stack/config.json を読まないよう、存在しない場所に向ける
  process.env.S1000D_CONFIG = join(tmpdir(), 's1000d-no-such-config.json');
  // テストデータと一時フォルダーのファイルを、引数の path で読めるようにする（入力の置き場所）
  process.env.S1000D_INPUT_DIRS = [fixtures, tmpdir()].join(delimiter);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = buildServer();
  await server.connect(serverTransport);
  client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(clientTransport);
});

afterAll(async () => {
  await client.close();
});

describe('server', () => {
  it('instructions で「しないこと」を宣言している', () => {
    const text = client.getInstructions() ?? '';
    expect(text).toContain('does NOT');
    expect(text).toContain('XSD');
    expect(text).toContain('S1000D_SPEC_DIR');
  });

  it('定義したツールがすべて登録されている', async () => {
    const listed = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(listed).toEqual(tools.map((t) => t.name).sort());
  });

  it('未知の引数は拒否される', async () => {
    const r = await call('lookup_sns', { brex: projectBrex, systemCode: '10', bogus: 1 });
    expect(r.isError).toBe(true);
  });
});

describe('explain_brex', () => {
  it('ヘッダーとルールを返し、context と kind で絞れる', async () => {
    const all = await call('explain_brex', { brex: projectBrex });
    expect(all.isError).toBe(false);
    expect(all.data.brex.dmc).toBe('KENBAIKI-A-00-00-00-00A-022A-D');
    expect(all.data.brex.parentBrex).toBe('KBWORKS-A-00-00-00-00A-022A-D');
    expect(all.data.brex.counts).toMatchObject({
      structure: 7,
      notation: 3,
      nonContext: 1,
      snsSystems: 1,
    });
    expect(all.data.total).toBe(11);
    const r3 = all.data.rules.find((r: { ruleId: string }) => r.ruleId === 'KB-00003');
    expect(r3.summary).toContain('may be used; value must match one of 3 allowed values');
    expect(r3.values).toHaveLength(3);

    const descript = await call('explain_brex', {
      brex: projectBrex,
      kind: 'structure',
      context: 'descript',
    });
    expect(descript.data.total).toBe(6); // proced 文脈の 1 件が外れる
    const proced = await call('explain_brex', {
      brex: projectBrex,
      kind: 'structure',
      context: 'proced',
    });
    expect(proced.data.total).toBe(7);

    const paged = await call('explain_brex', { brex: projectBrex, limit: 4, offset: 4 });
    expect(paged.data.returned).toBe(4);
    expect(paged.data.nextOffset).toBe(8);

    // includeCommonInfo: false は、commonInfo の本文の代わりに文字数を返す（Grok Build の所見 F-13）
    expect(typeof all.data.brex.commonInfo).toBe('string');
    expect(all.data.brex).not.toHaveProperty('commonInfoLength');
    const slim = await call('explain_brex', {
      brex: projectBrex,
      limit: 1,
      includeCommonInfo: false,
    });
    expect(slim.data.brex).not.toHaveProperty('commonInfo');
    expect(slim.data.brex.commonInfoLength).toBe(all.data.brex.commonInfo.length);
    expect(slim.data.brex.counts).toEqual(all.data.brex.counts);

    const searched = await call('explain_brex', { brex: projectBrex, search: '同期' });
    expect(searched.data.total).toBe(1);
    expect(searched.data.rules[0].kind).toBe('nonContext');
  });

  it('BREX を省略し既定 BREX も無ければ、設定方法を示す not-found（isError ではない）', async () => {
    const r = await call('explain_brex', {});
    expect(r.isError).toBe(false);
    expect(r.data.error).toMatchObject({ code: 'not-found', path: '/brex' });
    expect(r.data.error.detail).toContain('S1000D_SPEC_DIR');
  });

  it('無い BREX のファイルは file-not-found、DMC が見つからなければ not-found', async () => {
    const file = await call('explain_brex', { brex: join(fixtures, 'no-such-brex.XML') });
    expect(file.data.error).toMatchObject({ code: 'file-not-found', path: '/brex' });
    const dmc = await call('explain_brex', {
      brex: 'NOSUCH-A-00-00-00-00A-022A-D',
      csdbDirs: [fixtures],
    });
    expect(dmc.data.error).toMatchObject({ code: 'not-found', path: '/brex' });
  });
});

describe('lookup_sns / lookup_value / list_notations', () => {
  it('DMC から SNS を引く', async () => {
    const r = await call('lookup_sns', {
      brex: projectBrex,
      dmc: 'KENBAIKI-A-10-20-00-00A-040A-D',
    });
    expect(r.data.found).toBe(true);
    expect(r.data.levels.map((l: { snsTitle: string }) => l.snsTitle)).toEqual([
      '発券部',
      '画面',
      '全般',
    ]);
    // assyCode "00" は定義に無いので exact は false
    expect(r.data.exact).toBe(false);
  });

  it('注記は 4 つのツールとも _notes（配列）で返し、_note は返さない（F-10）', async () => {
    const nowhere = join(tmpdir(), 's1000d-brex-mcp-no-such-csdb-notes');
    const calls: Array<[string, Record<string, unknown>]> = [
      ['explain_brex', { brex: projectBrex, limit: 1 }],
      ['lookup_sns', { brex: projectBrex, dmc: 'KENBAIKI-A-10-20-00-00A-040A-D' }],
      ['lookup_value', { brex: projectBrex, target: 'infoCode', value: '520' }],
      ['list_notations', { brex: projectBrex }],
    ];
    for (const [name, args] of calls) {
      const r = await call(name, args);
      expect(r.data, name).not.toHaveProperty('_note');
      expect(Array.isArray(r.data._notes), name).toBe(true);
    }
    // SNS が見つかったときは注記が無いので、空の配列
    const sns = await call('lookup_sns', {
      brex: projectBrex,
      dmc: 'KENBAIKI-A-10-20-00-00A-040A-D',
    });
    expect(sns.data._notes).toEqual([]);
    // 存在しないフォルダーの注記も、ツールの注記と同じ配列に入る（以前は _note と _notes が並んだ）
    const both = await call('list_notations', { brex: projectBrex, csdbDirs: [fixtures, nowhere] });
    expect(both.data).not.toHaveProperty('_note');
    const notes = both.data._notes.join(' ');
    expect(notes).toContain('flag 1 = allowed');
    expect(notes).toContain(nowhere);
  });

  it('連鎖の終端の BREX（自分自身を指す）では、親の BREX を見るよう案内しない（F-14）', async () => {
    // KENBAIKI の BREX を写し、brexDmRef を自分自身に向け、SNS と NOTATION の決まりを外す
    const dir = mkdtempSync(join(tmpdir(), 's1000d-brex-mcp-self-'));
    try {
      const xml = readFileSync(projectBrex, 'utf8')
        .replace(/(<brexDmRef>[\s\S]*?modelIdentCode=")KBWORKS(")/, '$1KENBAIKI$2')
        .replace(/<snsRules>[\s\S]*?<\/snsRules>/, '')
        .replace(/<notationRuleList>[\s\S]*?<\/notationRuleList>/g, '');
      const selfBrex = join(dir, 'DMC-KENBAIKI-A-00-00-00-00A-022A-D_001-00_JA-JP.XML');
      writeFileSync(selfBrex, xml);

      const notations = await call('list_notations', { brex: selfBrex });
      expect(notations.data.restricts).toBe(false);
      const n = notations.data._notes.join(' ');
      expect(n).toContain('ends the BREX chain');
      expect(n).not.toContain('Check the parent BREX');

      const value = await call('lookup_value', { brex: selfBrex, target: 'noSuchThing' });
      const v = value.data._notes.join(' ');
      expect(v).toContain('ends the BREX chain');
      expect(v).not.toContain('a parent BREX may have rules');

      const sns = await call('lookup_sns', { brex: selfBrex, systemCode: '10' });
      const s = sns.data._notes.join(' ');
      expect(s).toContain('ends the BREX chain');
      expect(s).not.toContain('defined in a parent BREX');

      // 親のある BREX（KENBAIKI → KBWORKS）では、これまでどおり親を案内する
      const parented = await call('lookup_value', { brex: projectBrex, target: 'noSuchThing' });
      expect(parented.data._notes.join(' ')).toContain('a parent BREX may have rules');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('値の意味と許可を返す', async () => {
    const ok = await call('lookup_value', { brex: projectBrex, target: 'infoCode', value: '520' });
    expect(ok.data.matches).toHaveLength(1);
    expect(ok.data.matches[0].valueCheck).toMatchObject({ allowed: true, meaning: ['手順'] });
    const ng = await call('lookup_value', { brex: projectBrex, target: '@infoCode', value: '999' });
    expect(ng.data.matches[0].valueCheck.allowed).toBe(false);
    const none = await call('lookup_value', { brex: projectBrex, target: 'noSuchThing' });
    expect(none.data.matches).toEqual([]);
    expect(none.data._notes.join(' ')).toContain('does not restrict');
  });

  it('NOTATION の基本セットと文脈別の差分', async () => {
    const r = await call('list_notations', { brex: projectBrex, context: 'proced' });
    expect(r.data.baseSet.map((b: { notation: string }) => b.notation)).toEqual(['png', 'cgm']);
    expect(r.data.perContext.proced[0]).toMatchObject({ notation: 'png', flag: '0' });
    expect(r.data.effectiveFor).toMatchObject({ mode: 'closed', allowed: ['CGM'], excluded: [] });
  });

  it('除外（flag 0）だけの BREX は open になり、除外したものを返す', async () => {
    const dir = mkdtempSync(join(tmpdir(), 's1000d-brex-mcp-notation-'));
    try {
      const file = join(dir, 'DMC-KENBAIKI-A-00-00-00-00A-022A-D_001-00_JA-JP.XML');
      writeFileSync(
        file,
        readFileSync(projectBrex, 'utf8').replaceAll(
          'allowedNotationFlag="1"',
          'allowedNotationFlag="0"',
        ),
      );
      const r = await call('list_notations', { brex: file, context: 'descript' });
      expect(r.data.baseSet).toEqual([]);
      expect(r.data.baseExcluded.map((b: { notation: string }) => b.notation)).toEqual([
        'png',
        'cgm',
      ]);
      expect(r.data.effectiveFor).toMatchObject({
        mode: 'open',
        allowed: null,
        excluded: ['PNG', 'CGM'],
      });
      expect(r.data._notes.join(' ')).toContain('not restricted by this BREX');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('check_against_brex', () => {
  it('連鎖をたどって各層の違反を返す', async () => {
    const r = await call('check_against_brex', { path: dm, csdbDirs: [fixtures] });
    expect(r.isError).toBe(false);
    expect(r.data.passed).toBe(false);
    expect(r.data.unresolvedBrex).toEqual([]);
    expect(r.data.layers.map((l: { brex: string }) => l.brex)).toEqual([
      'KENBAIKI-A-00-00-00-00A-022A-D',
      'KBWORKS-A-00-00-00-00A-022A-D',
    ]);
    const first = r.data.layers[0];
    expect(first.violationCount).toBe(2);
    expect(first.violations.map((v: { ruleId: string }) => v.ruleId).sort()).toEqual([
      'KB-00004',
      'KB-00005',
    ]);
    expect(first.manualChecks).toEqual([
      { ruleId: 'KB-00100', text: '月末に CSDB を同期する', severity: undefined },
    ]);
    expect(r.data._notes.join(' ')).toContain('XSD');
  });

  it('BREX を 1 つ指定して連鎖をたどらない', async () => {
    const r = await call('check_against_brex', { path: dm, brex: projectBrex, followChain: false });
    expect(r.data.layers).toHaveLength(1);
    expect(r.data.layers[0].violationCount).toBe(2);
  });

  it('BREX が見つからないときは unresolvedBrex と注記', async () => {
    const r = await call('check_against_brex', { path: dm });
    expect(r.data.passed).toBe(false);
    expect(r.data.unresolvedBrex).toEqual(['KENBAIKI-A-00-00-00-00A-022A-D']);
    expect(r.data._notes.join(' ')).toContain('S1000D_SPEC_DIR is not set');
  });

  it('PM も pmStatus の brexDmRef から連鎖をたどる（core 0.8.0 以降）', async () => {
    const pm = `<?xml version="1.0" encoding="UTF-8"?>
<pm xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:noNamespaceSchemaLocation="http://www.s1000d.org/S1000D_7/xml_schema_flat/pm.xsd">
  <identAndStatusSection>
    <pmAddress>
      <pmIdent>
        <pmCode modelIdentCode="KENBAIKI" pmIssuer="K0001" pmNumber="00001" pmVolume="00"/>
        <language languageIsoCode="ja" countryIsoCode="JP"/>
        <issueInfo issueNumber="001" inWork="00"/>
      </pmIdent>
      <pmAddressItems>
        <issueDate year="2026" month="10" day="29"/>
        <pmTitle>券売機</pmTitle>
      </pmAddressItems>
    </pmAddress>
    <pmStatus issueType="new">
      <security securityClassification="01"/>
      <responsiblePartnerCompany enterpriseCode="K0001"/>
      <applic><displayText><simplePara>All</simplePara></displayText></applic>
      <brexDmRef>
        <dmRef>
          <dmRefIdent>
            <dmCode modelIdentCode="KENBAIKI" systemDiffCode="A" systemCode="00" subSystemCode="0"
              subSubSystemCode="0" assyCode="00" disassyCode="00" disassyCodeVariant="A" infoCode="022"
              infoCodeVariant="A" itemLocationCode="D"/>
          </dmRefIdent>
        </dmRef>
      </brexDmRef>
      <qualityAssurance><unverified/></qualityAssurance>
    </pmStatus>
  </identAndStatusSection>
  <content><pmEntry/></content>
</pm>`;
    const r = await call('check_against_brex', { xml: pm, csdbDirs: [fixtures] });
    expect(r.isError).toBe(false);
    expect(r.data.target.pmc).toBe('KENBAIKI-K0001-00001-00');
    expect(r.data.target.dmc).toBeUndefined();
    expect(r.data.unresolvedBrex).toEqual([]);
    expect(r.data.layers.map((l: { brex: string }) => l.brex)).toEqual([
      'KENBAIKI-A-00-00-00-00A-022A-D',
      'KBWORKS-A-00-00-00-00A-022A-D',
    ]);
  });

  it('path も xml も無ければ input-error、無いファイルは file-not-found', async () => {
    const r = await call('check_against_brex', {});
    expect(r.isError).toBe(false);
    expect(r.data.error).toMatchObject({ code: 'input-error', path: '/path' });
    const missing = await call('check_against_brex', { path: join(fixtures, 'no-such.XML') });
    expect(missing.data.error).toMatchObject({ code: 'file-not-found', path: '/path' });
  });

  it('設定の CSDB（S1000D_CSDB_DIR）だけを探し、存在しないフォルダーは _notes で知らせる', async () => {
    const empty = mkdtempSync(join(tmpdir(), 's1000d-brex-mcp-empty-'));
    const nowhere = join(tmpdir(), 's1000d-brex-mcp-no-such-csdb');
    process.env.S1000D_CSDB_DIR = fixtures;
    try {
      // 設定のフォルダーだけなら、DM の brexDmRef の連鎖をたどれる
      const fromEnv = await call('check_against_brex', { path: dm });
      expect(fromEnv.data.unresolvedBrex).toEqual([]);
      // 引数で渡すと設定は使わないので、連鎖の BREX が見つからない
      const r = await call('check_against_brex', { path: dm, csdbDirs: [empty, nowhere] });
      expect(r.isError).toBe(false);
      expect(r.data.unresolvedBrex.length).toBeGreaterThan(0);
      const notes = r.data._notes.join(' ');
      expect(notes).toContain(nowhere);
      expect(notes).toContain('S1000D_CSDB_DIR / the config file');
      expect(notes).not.toContain(`Searched: ${fixtures}`);
    } finally {
      delete process.env.S1000D_CSDB_DIR;
      rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe('既定 BREX と S1000D の版（#34）', () => {
  const defaultCode = (sdc: string) =>
    `<dmCode modelIdentCode="S1000D" systemDiffCode="${sdc}" systemCode="04" subSystemCode="1" subSubSystemCode="0" assyCode="0301" disassyCode="00" disassyCodeVariant="A" infoCode="022" infoCodeVariant="A" itemLocationCode="D"/>`;
  /** 自作の「既定 BREX の形をした」最小の BREX。配布物の既定 BREX の内容は含まない */
  const defaultBrexLike = (
    sdc: string,
    schemaIssue: string,
  ) => `<?xml version="1.0" encoding="UTF-8"?>
<dmodule xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.s1000d.org/S1000D_${schemaIssue}/xml_schema_flat/brex.xsd">
  <identAndStatusSection>
    <dmAddress><dmIdent>${defaultCode(sdc)}<language languageIsoCode="en" countryIsoCode="US"/><issueInfo issueNumber="001" inWork="00"/></dmIdent>
      <dmAddressItems><issueDate year="2026" month="12" day="01"/><dmTitle><techName>Test ${schemaIssue}</techName><infoName>Business rules</infoName></dmTitle></dmAddressItems></dmAddress>
    <dmStatus issueType="new"><security securityClassification="01"/>
      <brexDmRef><dmRef><dmRefIdent>${defaultCode(sdc)}</dmRefIdent></dmRef></brexDmRef>
    </dmStatus>
  </identAndStatusSection>
  <content><brex><contextRules><structureObjectRuleGroup><structureObjectRule>
    <brDecisionRef brDecisionIdentNumber="TEST-${sdc}"/><objectPath allowedObjectFlag="2">//language/@countryIsoCode</objectPath><objectUse>country</objectUse>
  </structureObjectRule></structureObjectRuleGroup></contextRules></brex></content>
</dmodule>`;
  /** `schemaIssue` の版で、既定 BREX `sdc` を参照する最小の文書 */
  const docXml = (schemaIssue: string, sdc: string) => `<?xml version="1.0" encoding="UTF-8"?>
<dmodule xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.s1000d.org/S1000D_${schemaIssue}/xml_schema_flat/descript.xsd">
  <identAndStatusSection>
    <dmAddress><dmIdent><dmCode modelIdentCode="TEST" systemDiffCode="A" systemCode="10" subSystemCode="2" subSubSystemCode="0" assyCode="00" disassyCode="00" disassyCodeVariant="A" infoCode="040" infoCodeVariant="A" itemLocationCode="D"/><language languageIsoCode="en" countryIsoCode="US"/><issueInfo issueNumber="001" inWork="00"/></dmIdent>
      <dmAddressItems><issueDate year="2026" month="12" day="01"/><dmTitle><techName>T</techName></dmTitle></dmAddressItems></dmAddress>
    <dmStatus issueType="new"><security securityClassification="01"/>
      <brexDmRef><dmRef><dmRefIdent>${defaultCode(sdc)}</dmRefIdent></dmRef></brexDmRef>
    </dmStatus>
  </identAndStatusSection>
  <content><description><para>x</para></description></content>
</dmodule>`;
  const fileName = (sdc: string) => `DMC-S1000D-${sdc}-04-10-0301-00A-022A-D_001-00_EN-US.XML`;

  let both: string; // Issue 4.2（F）と Issue 7（J）の既定 BREX を並べて置いた配布物の形
  let only42: string; // Issue 4.2 の既定 BREX だけ
  beforeAll(() => {
    both = mkdtempSync(join(tmpdir(), 's1000d-brex-mcp-issues-'));
    only42 = mkdtempSync(join(tmpdir(), 's1000d-brex-mcp-only42-'));
    mkdirSync(join(both, 'issue-4.2'));
    mkdirSync(join(both, 'issue-7'));
    writeFileSync(join(both, 'issue-4.2', fileName('F')), defaultBrexLike('F', '4-2'));
    writeFileSync(join(both, 'issue-7', fileName('J')), defaultBrexLike('J', '7'));
    writeFileSync(join(only42, fileName('F')), defaultBrexLike('F', '4-2'));
  });
  afterAll(() => {
    rmSync(both, { recursive: true, force: true });
    rmSync(only42, { recursive: true, force: true });
    delete process.env.S1000D_SPEC_DIR;
    delete process.env.S1000D_DEFAULT_ISSUE;
  });
  const used = (r: { data: { brex: { dmc?: string } | string } }) =>
    typeof r.data.brex === 'string' ? r.data.brex : r.data.brex.dmc;

  it('brex を省くと、issue の版の既定 BREX を使う。省くと設定の版、設定も無ければ Issue 7', async () => {
    process.env.S1000D_SPEC_DIR = both;
    const builtIn = await call('lookup_sns', { systemCode: '10' });
    expect(used(builtIn)).toBe('S1000D-J-04-10-0301-00A-022A-D');
    expect(builtIn.data._notes.join(' ')).toContain('the S1000D default BREX of Issue 7');
    expect(builtIn.data._notes.join(' ')).toContain('Default BREX of Issue 4.2, 7 are present');
    const named = await call('lookup_sns', { systemCode: '10', issue: '4.2' });
    expect(used(named)).toBe('S1000D-F-04-10-0301-00A-022A-D');
    expect(named.data._notes.join(' ')).toContain('chosen by "issue"');
    process.env.S1000D_DEFAULT_ISSUE = '4.2';
    const configured = await call('lookup_sns', { systemCode: '10' });
    expect(used(configured)).toBe('S1000D-F-04-10-0301-00A-022A-D');
    expect(configured.data._notes.join(' ')).toContain('S1000D_DEFAULT_ISSUE');
    delete process.env.S1000D_DEFAULT_ISSUE;
    // 4 つのツールとも issue を受け取る
    for (const [name, args] of [
      ['explain_brex', {}],
      ['lookup_value', { target: 'countryIsoCode' }],
      ['list_notations', {}],
    ] as const) {
      const r = await call(name, { ...args, issue: '4.2' });
      expect(r.isError, name).toBe(false);
      expect(r.data._notes.join(' '), name).toContain('S1000D-F-04-10-0301-00A-022A-D');
    }
  });

  it('名指しした版の既定 BREX が無ければ not-found。別の版のものを代わりにしない', async () => {
    process.env.S1000D_SPEC_DIR = both;
    const r = await call('explain_brex', { issue: '6' });
    expect(r.isError).toBe(false);
    expect(r.data.error).toMatchObject({ code: 'not-found', path: '/issue' });
    expect(r.data.error.detail).toContain('Issue 4.2, 7 are present');
    const bad = await call('explain_brex', { issue: 'Issue 7' });
    expect(bad.isError || bad.data?.error?.code === 'input-error').toBe(true);
  });

  it('既定 BREX が 1 つの版だけなら、版を渡さなくてもそれを使い、設定の版と違うことを注記する', async () => {
    process.env.S1000D_SPEC_DIR = only42;
    const r = await call('lookup_sns', { systemCode: '10' });
    expect(used(r)).toBe('S1000D-F-04-10-0301-00A-022A-D');
    expect(r.data._notes.join(' ')).toContain('it is the only default BREX present');
    // brex を渡したときは、issue を見ない
    const given = await call('lookup_sns', { systemCode: '10', brex: projectBrex, issue: '7' });
    expect(used(given)).toBe('KENBAIKI-A-00-00-00-00A-022A-D');
  });

  it('check_against_brex は、文書と版の違う既定 BREX には照合せず、issueMismatch を返す', async () => {
    process.env.S1000D_SPEC_DIR = both;
    const mismatch = await call('check_against_brex', { xml: docXml('4-2', 'J') });
    expect(mismatch.isError).toBe(false);
    expect(mismatch.data.passed).toBe(false);
    expect(mismatch.data.layers).toEqual([]);
    expect(mismatch.data.defaultBrexReached).toBe(false);
    expect(mismatch.data.issueMismatch).toEqual({
      documentIssue: '4.2',
      brexIssue: '7',
      brex: 'S1000D-J-04-10-0301-00A-022A-D',
    });
    expect(mismatch.data._notes.join(' ')).toContain('The default BREX layer was NOT checked');
    // 文書の版の既定 BREX には、これまでどおり照合する
    const same = await call('check_against_brex', { xml: docXml('4-2', 'F') });
    expect(same.data.passed).toBe(true);
    expect(same.data.layers).toHaveLength(1);
    expect(same.data.defaultBrexReached).toBe(true);
    expect(same.data.issueMismatch).toBeUndefined();
    // "brex" で名指しした層は、版を比べずに照合する
    const onPurpose = await call('check_against_brex', {
      xml: docXml('4-2', 'F'),
      brex: 'S1000D-J-04-10-0301-00A-022A-D',
    });
    expect(onPurpose.data.layers).toHaveLength(2);
  });

  it('check_against_brex は、連鎖が既定 BREX に届かないことを defaultBrexReached と注記で知らせる', async () => {
    delete process.env.S1000D_SPEC_DIR;
    const r = await call('check_against_brex', { path: dm, csdbDirs: [fixtures] });
    expect(r.data.layers.length).toBeGreaterThan(0);
    expect(r.data.unresolvedBrex).toEqual([]);
    expect(r.data.defaultBrexReached).toBe(false);
    expect(r.data._notes.join(' ')).toContain('does not reach an S1000D default BREX');
  });
});

describe('brexDmRef が指す発行番号（#37）', () => {
  const brexCode = `<dmCode modelIdentCode="TESTPRJ" systemDiffCode="A" systemCode="00" subSystemCode="0" subSubSystemCode="0" assyCode="00" disassyCode="00" disassyCodeVariant="A" infoCode="022" infoCodeVariant="A" itemLocationCode="D"/>`;
  const BREX = 'TESTPRJ-A-00-00-00-00A-022A-D';
  const issueXml = (issue?: string) =>
    issue
      ? `<issueInfo issueNumber="${issue.split('-')[0]}" inWork="${issue.split('-')[1]}"/>`
      : '';
  /** 自作の最小の BREX（自分自身を参照する）。`forbidTitle` のときは dmTitle を禁じるので、どの文書も違反になる */
  const brexXml = (issue: string, forbidTitle: boolean) => `<?xml version="1.0" encoding="UTF-8"?>
<dmodule xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.s1000d.org/S1000D_7/xml_schema_flat/brex.xsd">
  <identAndStatusSection>
    <dmAddress><dmIdent>${brexCode}<language languageIsoCode="en" countryIsoCode="US"/>${issueXml(issue)}</dmIdent>
      <dmAddressItems><issueDate year="2026" month="12" day="02"/><dmTitle><techName>Test</techName><infoName>Business rules</infoName></dmTitle></dmAddressItems></dmAddress>
    <dmStatus issueType="new"><security securityClassification="01"/>
      <brexDmRef><dmRef><dmRefIdent>${brexCode}</dmRefIdent></dmRef></brexDmRef>
    </dmStatus>
  </identAndStatusSection>
  <content><brex><contextRules><structureObjectRuleGroup><structureObjectRule>
    <brDecisionRef brDecisionIdentNumber="TEST-00001"/><objectPath allowedObjectFlag="${forbidTitle ? '0' : '2'}">//dmTitle</objectPath><objectUse>title</objectUse>
  </structureObjectRule></structureObjectRuleGroup></contextRules></brex></content>
</dmodule>`;
  /** BREX を、発行番号 `brexIssue`（省くと発行番号なし）で参照する最小の文書 */
  const docXml = (brexIssue?: string) => `<?xml version="1.0" encoding="UTF-8"?>
<dmodule xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.s1000d.org/S1000D_7/xml_schema_flat/descript.xsd">
  <identAndStatusSection>
    <dmAddress><dmIdent><dmCode modelIdentCode="TESTPRJ" systemDiffCode="A" systemCode="10" subSystemCode="2" subSubSystemCode="0" assyCode="00" disassyCode="00" disassyCodeVariant="A" infoCode="040" infoCodeVariant="A" itemLocationCode="D"/><language languageIsoCode="en" countryIsoCode="US"/><issueInfo issueNumber="001" inWork="00"/></dmIdent>
      <dmAddressItems><issueDate year="2026" month="12" day="02"/><dmTitle><techName>T</techName></dmTitle></dmAddressItems></dmAddress>
    <dmStatus issueType="new"><security securityClassification="01"/>
      <brexDmRef><dmRef><dmRefIdent>${brexCode}${issueXml(brexIssue)}</dmRefIdent></dmRef></brexDmRef>
    </dmStatus>
  </identAndStatusSection>
  <content><description><para>x</para></description></content>
</dmodule>`;

  let csdb: string;
  beforeAll(() => {
    csdb = mkdtempSync(join(tmpdir(), 's1000d-brex-mcp-brexissue-'));
    // 001-00 は何も禁じない。002-00 は dmTitle を禁じる。002-01 は作業中の版
    writeFileSync(join(csdb, `DMC-${BREX}_001-00_EN-US.XML`), brexXml('001-00', false));
    writeFileSync(join(csdb, `DMC-${BREX}_002-00_EN-US.XML`), brexXml('002-00', true));
  });
  afterAll(() => rmSync(csdb, { recursive: true, force: true }));

  it('発行番号があれば、その版の BREX で照合し、もっと新しい版があることを知らせる', async () => {
    const r = await call('check_against_brex', { xml: docXml('001-00'), csdbDirs: [csdb] });
    expect(r.data.passed).toBe(true);
    expect(r.data.layers[0]).toMatchObject({
      brex: BREX,
      issue: '001-00',
      requestedIssue: '001-00',
      newerIssue: '002-00',
      violationCount: 0,
    });
    expect(r.data.layers[0].requestedIssueNotFound).toBeUndefined();
    const notes = r.data._notes.join(' ');
    expect(notes).toContain('A newer issue (002-00)');
    expect(notes).toContain('was NOT used');
  });

  it('発行番号が無ければ、いちばん新しい版で照合する（これまでと同じ）', async () => {
    const r = await call('check_against_brex', { xml: docXml(), csdbDirs: [csdb] });
    expect(r.data.passed).toBe(false);
    expect(r.data.layers[0]).toMatchObject({ brex: BREX, issue: '002-00', violationCount: 1 });
    expect(r.data.layers[0].requestedIssue).toBeUndefined();
    expect(r.data.layers[0].newerIssue).toBeUndefined();
    expect(r.data._notes.join(' ')).not.toContain('A newer issue');
  });

  it('指した版が無ければ、いちばん新しい版で照合し、そのことを知らせる', async () => {
    const r = await call('check_against_brex', { xml: docXml('007-00'), csdbDirs: [csdb] });
    expect(r.data.unresolvedBrex).toEqual([]);
    expect(r.data.layers[0]).toMatchObject({
      issue: '002-00',
      requestedIssue: '007-00',
      requestedIssueNotFound: true,
    });
    expect(r.data._notes.join(' ')).toContain('names issue 007-00');
  });

  it('作業中の版の BREX で照合したら、inWork を返す', async () => {
    const dir = mkdtempSync(join(tmpdir(), 's1000d-brex-mcp-inwork-'));
    try {
      writeFileSync(join(dir, `DMC-${BREX}_002-01_EN-US.XML`), brexXml('002-01', false));
      const r = await call('check_against_brex', { xml: docXml(), csdbDirs: [dir] });
      expect(r.data.layers[0]).toMatchObject({ issue: '002-01', inWork: true });
      expect(r.data._notes.join(' ')).toContain('in-work issue');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('説明する BREX の発行番号を brexIssue で選ぶ（#38）', () => {
    it('brexIssue を省くと、いちばん大きい発行番号を説明し、ほかの発行番号があることを知らせる', async () => {
      const r = await call('explain_brex', { brex: BREX, csdbDirs: [csdb] });
      expect(r.data.brex).toMatchObject({ dmc: BREX, issue: '002-00' });
      expect(r.data.rules[0].ruleId).toBe('TEST-00001');
      const notes = r.data._notes.join(' ');
      expect(notes).toContain('is present at issues 001-00, 002-00');
      expect(notes).toContain('issue 002-00 was used');
      expect(notes).toContain('layers[].issue');
    });

    it('brexIssue を渡すと、その発行番号の BREX を説明する（桁をそろえなくても同じ）', async () => {
      for (const brexIssue of ['001-00', '1-0']) {
        const r = await call('explain_brex', { brex: BREX, brexIssue, csdbDirs: [csdb] });
        expect(r.data.brex).toMatchObject({ dmc: BREX, issue: '001-00' });
        expect(r.data._notes.join(' ')).not.toContain('is present at issues');
      }
      // 001-00 は dmTitle を禁じない（allowedObjectFlag 2）、002-00 は禁じる（0）
      const flag = async (brexIssue: string) =>
        (await call('explain_brex', { brex: BREX, brexIssue, csdbDirs: [csdb] })).data.rules[0];
      expect(JSON.stringify(await flag('001-00'))).not.toEqual(
        JSON.stringify(await flag('002-00')),
      );
    });

    it('指した発行番号の BREX が無ければ not-found。別の発行番号で代用しない', async () => {
      const r = await call('explain_brex', { brex: BREX, brexIssue: '007-00', csdbDirs: [csdb] });
      expect(r.isError).toBe(false);
      expect(r.data.error).toMatchObject({ code: 'not-found', path: '/brexIssue' });
      expect(r.data.error.detail).toContain('Issues present: 001-00, 002-00');
      expect(r.data.rules).toBeUndefined();
    });

    it('lookup_value・lookup_sns・list_notations も brexIssue を受け取り、説明した発行番号を返す', async () => {
      const args = { brex: BREX, csdbDirs: [csdb] };
      for (const [name, extra] of [
        ['lookup_value', { target: 'dmTitle' }],
        ['lookup_sns', { systemCode: '10' }],
        ['list_notations', {}],
      ] as const) {
        const newest = await call(name, { ...args, ...extra });
        expect(newest.data.brexIssue).toBe('002-00');
        expect(newest.data._notes.join(' ')).toContain('is present at issues 001-00, 002-00');
        const older = await call(name, { ...args, ...extra, brexIssue: '001-00' });
        expect(older.data).toMatchObject({ brex: BREX, brexIssue: '001-00' });
        const missing = await call(name, { ...args, ...extra, brexIssue: '007-00' });
        expect(missing.data.error).toMatchObject({ code: 'not-found', path: '/brexIssue' });
      }
    });

    it('ファイルのパスで渡した BREX と brexIssue が食い違えば input-error。形の違う値は拒否される', async () => {
      const file = join(csdb, `DMC-${BREX}_002-00_EN-US.XML`);
      const same = await call('explain_brex', { brex: file, brexIssue: '002-00' });
      expect(same.data.brex.issue).toBe('002-00');
      const other = await call('explain_brex', { brex: file, brexIssue: '001-00' });
      expect(other.data.error).toMatchObject({ code: 'input-error', path: '/brexIssue' });
      // S1000D の版（"4.2"）は brexIssue ではない。スキーマの pattern で弾かれる
      const bad = await call('explain_brex', { brex: BREX, brexIssue: '4.2', csdbDirs: [csdb] });
      expect(bad.isError).toBe(true);
    });

    it('発行番号が 1 つだけの BREX では、注記を足さない', async () => {
      const r = await call('explain_brex', { brex: projectBrex });
      expect(r.data._notes.join(' ')).not.toContain('brexIssue');
      const l = await call('lookup_value', { brex: projectBrex, target: 'securityClassification' });
      expect(l.data.brexIssue).toBe('001-00');
    });

    it('check_against_brex の「もっと新しい版がある」の注記が、説明を引くときの brexIssue を示す', async () => {
      const r = await call('check_against_brex', { xml: docXml('001-00'), csdbDirs: [csdb] });
      const notes = r.data._notes.join(' ');
      expect(notes).toContain('"brexIssue": "001-00"');
      expect(notes).toContain('"brexIssue": "002-00"');
    });

    it('check_against_brex は、brex で名指しした BREX の発行番号を brexIssue で選べる', async () => {
      const base = { xml: docXml(), brex: BREX, followChain: false, csdbDirs: [csdb] };
      const newest = await call('check_against_brex', base);
      expect(newest.data.layers[0]).toMatchObject({ issue: '002-00', violationCount: 1 });
      expect(newest.data._notes.join(' ')).toContain('is present at issues 001-00, 002-00');
      const older = await call('check_against_brex', { ...base, brexIssue: '001-00' });
      expect(older.data.layers[0]).toMatchObject({ issue: '001-00', violationCount: 0 });
      const missing = await call('check_against_brex', { ...base, brexIssue: '007-00' });
      expect(missing.data.error).toMatchObject({ code: 'not-found', path: '/brexIssue' });
      const alone = await call('check_against_brex', {
        xml: docXml(),
        brexIssue: '001-00',
        csdbDirs: [csdb],
      });
      expect(alone.data.error).toMatchObject({ code: 'input-error', path: '/brexIssue' });
    });
  });
});

describe('DM・PM・comment 以外の文書と、brexDmRef の無い文書（#39）', () => {
  const X = 'http://www.s1000d.org/S1000D_7/xml_schema_flat/';
  const code = `<dmCode modelIdentCode="IMFTEST" systemDiffCode="A" systemCode="00" subSystemCode="0" subSubSystemCode="0" assyCode="00" disassyCode="00" disassyCodeVariant="A" infoCode="022" infoCodeVariant="A" itemLocationCode="D"/>`;
  const ref = `<brexDmRef><dmRef><dmRefIdent>${code}</dmRefIdent></dmRef></brexDmRef>`;
  /** 自作の BREX（自分自身を参照する）。icnmetadata.xsd の文脈で imfContent を禁じる */
  const brexXml = `<?xml version="1.0" encoding="UTF-8"?>
<dmodule xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="${X}brex.xsd">
  <identAndStatusSection>
    <dmAddress><dmIdent>${code}<language languageIsoCode="en" countryIsoCode="US"/><issueInfo issueNumber="001" inWork="00"/></dmIdent>
      <dmAddressItems><issueDate year="2026" month="12" day="03"/><dmTitle><techName>Test</techName><infoName>Business rules</infoName></dmTitle></dmAddressItems></dmAddress>
    <dmStatus issueType="new"><security securityClassification="01"/>${ref}</dmStatus>
  </identAndStatusSection>
  <content><brex><contextRules rulesContext="${X}icnmetadata.xsd"><structureObjectRuleGroup><structureObjectRule>
    <brDecisionRef brDecisionIdentNumber="IMF-001"/><objectPath allowedObjectFlag="0">//imfContent</objectPath><objectUse>imf only</objectUse>
  </structureObjectRule></structureObjectRuleGroup></contextRules></brex></content>
</dmodule>`;
  const imf = (withRef: boolean) => `<?xml version="1.0" encoding="UTF-8"?>
<icnMetadataFile xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="${X}icnmetadata.xsd">
  <imfIdentAndStatusSection><imfStatus><security securityClassification="01"/>${withRef ? ref : ''}</imfStatus></imfIdentAndStatusSection>
  <imfContent/>
</icnMetadataFile>`;
  const ddn = `<?xml version="1.0" encoding="UTF-8"?>
<ddn xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="${X}ddn.xsd">
  <identAndStatusSection><ddnStatus><security securityClassification="01"/></ddnStatus></identAndStatusSection>
</ddn>`;

  let csdb: string;
  beforeAll(() => {
    csdb = mkdtempSync(join(tmpdir(), 's1000d-brex-mcp-imf-'));
    writeFileSync(join(csdb, 'DMC-IMFTEST-A-00-00-00-00A-022A-D_001-00_EN-US.XML'), brexXml);
  });
  afterAll(() => rmSync(csdb, { recursive: true, force: true }));

  it('brexDmRef を持つ IMF は、imfStatus の brexDmRef から連鎖をたどって照合する', async () => {
    const r = await call('check_against_brex', { xml: imf(true), csdbDirs: [csdb] });
    expect(r.data.passed).toBe(false);
    expect(r.data.layers).toHaveLength(1);
    expect(r.data.layers[0]).toMatchObject({
      brex: 'IMFTEST-A-00-00-00-00A-022A-D',
      violationCount: 1,
    });
    expect(r.data.layers[0].violations[0].ruleId).toBe('IMF-001');
    expect(r.data.noBrexDmRef).toBeUndefined();
    expect(r.data._notes.join(' ')).not.toContain('No BREX layer was checked');
  });

  it('brexDmRef の無い IMF は照合せず、passed は false。省略が誤りでないことを知らせる', async () => {
    const r = await call('check_against_brex', { xml: imf(false), csdbDirs: [csdb] });
    expect(r.data).toMatchObject({ passed: false, layers: [], noBrexDmRef: 'optional' });
    const notes = r.data._notes.join(' ');
    expect(notes).toContain('No BREX layer was checked');
    expect(notes).toContain('lets an IMF omit brexDmRef');
    expect(notes).toContain('not because a violation was found');
    // BREX を名指しすれば照合する
    const named = await call('check_against_brex', {
      xml: imf(false),
      brex: 'IMFTEST-A-00-00-00-00A-022A-D',
      csdbDirs: [csdb],
    });
    expect(named.data.layers[0]).toMatchObject({ violationCount: 1 });
    expect(named.data._notes.join(' ')).not.toContain('No BREX layer was checked');
  });

  it('brexDmRef が必須の文書で無いときも、照合した層が無ければ passed は false', async () => {
    const r = await call('check_against_brex', { xml: ddn, csdbDirs: [csdb] });
    expect(r.data).toMatchObject({ passed: false, layers: [], noBrexDmRef: 'missing' });
    expect(r.data._notes.join(' ')).toContain(
      'No BREX layer was checked. The document has no brexDmRef.',
    );
  });
});

describe('target に、照合した文書の識別が入る（#41）', () => {
  const X = 'http://www.s1000d.org/S1000D_7/xml_schema_flat/';
  const issue = '<issueInfo issueNumber="003" inWork="01"/>';
  const doc = (root: string, xsd: string, section: string, address: string) =>
    `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="${X}${xsd}.xsd">
  <${section}>${address}</${section}>
</${root}>`;
  const imf = (code: string) =>
    doc(
      'icnMetadataFile',
      'icnmetadata',
      'imfIdentAndStatusSection',
      `<imfAddress><imfIdent>${code}${issue}</imfIdent></imfAddress><imfStatus/>`,
    );
  const DOCS: Record<string, string> = {
    dml: doc(
      'dml',
      'dml',
      'identAndStatusSection',
      `<dmlAddress><dmlIdent><dmlCode modelIdentCode="S1000DBIKE" senderIdent="B6865" dmlType="s" yearOfDataIssue="2026" seqNumber="00001"/>${issue}</dmlIdent></dmlAddress><dmlStatus/>`,
    ),
    ddn: doc(
      'ddn',
      'ddn',
      'identAndStatusSection',
      '<ddnAddress><ddnIdent><ddnCode modelIdentCode="S1000DBIKE" senderIdent="B6865" receiverIdent="U8025" yearOfDataIssue="2026" seqNumber="00001"/></ddnIdent></ddnAddress><ddnStatus/>',
    ),
    upf: doc(
      'dataUpdateFile',
      'update',
      'updateIdentAndStatusSection',
      `<updateAddress><updateIdent><updateCode objectIdentCode="UPF" modelIdentCode="S1000DLIGHTING" systemDiffCode="AAA" systemCode="D00" subSystemCode="0" subSubSystemCode="0" assyCode="00" disassyCode="00" disassyCodeVariant="AA" infoCode="00G" infoCodeVariant="A" itemLocationCode="D"/><language languageIsoCode="en" countryIsoCode="US"/>${issue}</updateIdent></updateAddress><updateStatus/>`,
    ),
    imf: imf('<imfCode imfIdentIcn="C0419-S1000D0360-001-01"/>'),
    scorm: doc(
      'scormContentPackage',
      'scormcontentpackage',
      'identAndStatusSection',
      `<scormContentPackageAddress><scormContentPackageIdent><scormContentPackageCode modelIdentCode="S1000DBIKE" scormContentPackageIssuer="06RT9" scormContentPackageNumber="00001" scormContentPackageVolume="00"/><language languageIsoCode="en" countryIsoCode="US"/>${issue}</scormContentPackageIdent></scormContentPackageAddress><scormContentPackageStatus/>`,
    ),
  };
  // 連鎖はたどれなくてよい（brexDmRef が無い）。target だけを見る
  const target = async (xml: string) =>
    (await call('check_against_brex', { xml, csdbDirs: [] })).data.target;

  it('DML・DDN・UPF・IMF・SCORM コンテンツパッケージのコードを、種類ごとの欄に文字列で返す', async () => {
    expect(await target(DOCS.dml!)).toEqual({
      dmlCode: 'S1000DBIKE-B6865-S-2026-00001',
      issue: '003-01',
      schema: 'dml',
      schemaLocation: `${X}dml.xsd`,
    });
    expect(await target(DOCS.upf!)).toMatchObject({
      updateCode: 'UPF-S1000DLIGHTING-AAA-D00-00-00-00AA-00GA-D',
      issue: '003-01',
    });
    expect(await target(DOCS.imf!)).toMatchObject({
      imfCode: 'C0419-S1000D0360-001-01',
      issue: '003-01',
    });
    expect(await target(DOCS.scorm!)).toMatchObject({
      scormContentPackageCode: 'S1000DBIKE-06RT9-00001-00',
      issue: '003-01',
    });
  });

  it('DDN は識別に issueInfo が無いので、issue を付けない', async () => {
    const t = await target(DOCS.ddn!);
    expect(t.ddnCode).toBe('S1000DBIKE-B6865-U8025-2026-00001');
    expect('issue' in t).toBe(false);
  });

  it('コードを読めない文書では、コードの欄を付けない', async () => {
    const t = await target(imf('<imfCode/>'));
    expect('imfCode' in t).toBe(false);
    expect(t).toMatchObject({ issue: '003-01', schema: 'icnmetadata' });
  });
});
