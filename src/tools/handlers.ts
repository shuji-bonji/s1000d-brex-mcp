/**
 * ツールの実装。definitions.ts の name と 1 対 1 で対応する。
 */
import {
  notationPolicy,
  checkAgainstBrexChain,
  checkAgainstBrexLayers,
  contextApplies,
  formatCommentCode,
  formatDdnCode,
  formatDmc,
  formatDmlCode,
  formatScormContentPackageCode,
  formatUpdateCode,
  sameDmc,
  formatPmc,
  isIssueString,
  lookupSns,
  matchesAnyObjectValue,
  parseDmc,
  parseSchemaLocation,
  type BrexCheckReport,
  type BrexDocument,
  type BrexStructureRule,
  type IssueInfo,
} from '@shuji-bonji/s1000d-core';
import { LIMITS, specDir, specDirHint } from '../config.js';
import {
  loadDataModuleXml,
  locateBrex,
  makeResolver,
  searchDirs,
} from '../services/brex-locator.js';
import {
  brexHeader,
  explainNonContextRule,
  explainNotationRule,
  explainStructureRule,
  type ExplainedRule,
} from '../services/explain.js';
import { ToolInputError } from '../errors.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = Record<string, any>;
export type ToolHandler = (args: Args) => Promise<unknown>;

const formatIssue = (i: { issueNumber: string; inWork: string }) => `${i.issueNumber}-${i.inWork}`;

/** 説明した BREX の発行番号（`brexIssue`）。BREX に発行情報が無ければ付けない（shuji-bonji/s1000d-stack#38） */
function usedBrexIssue(brex: BrexDocument): { brexIssue?: string } {
  return brex.issueInfo ? { brexIssue: formatIssue(brex.issueInfo) } : {};
}

/** 注記を `_notes`（配列）にする。ほかの 3 本の MCP と同じ形（F-10）。注記が無ければ空の配列 */
function notes(...texts: Array<string | undefined>): string[] {
  return texts.filter((t): t is string => typeof t === 'string' && t.length > 0);
}

/**
 * この BREX が連鎖の終端か。`brexDmRef` が無いか、自分自身を指すときは親の BREX が無い（F-14）。
 * 既定 BREX のほか、自分自身を指して連鎖を終える自作の BREX もこれに当たる。
 */
function endsChain(brex: BrexDocument): boolean {
  const parent = brex.brexDmRef?.dmCode;
  return parent === undefined || sameDmc(parent, brex.dmCode);
}

/** ツール引数 `issue`（`brex` を省いたとき、どの S1000D の版の既定 BREX を使うか）。省いたときは undefined */
function issueArg(v: unknown): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (!isIssueString(v))
    throw new ToolInputError(
      'input-error',
      '/issue',
      `issue must look like "7", "4.2" or "4.1.A", got ${JSON.stringify(v)}`,
    );
  return v;
}

/**
 * ツール引数 `brexIssue`（BREX のデータモジュール自身の発行番号。`"004-00"` の形）。省いたときは undefined。
 * S1000D の版を渡す `issue` とは別のもの（shuji-bonji/s1000d-stack#38）
 */
function brexIssueArg(v: unknown): IssueInfo | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const m = typeof v === 'string' ? /^([0-9]{1,3})-([0-9]{1,2})$/.exec(v.trim()) : null;
  if (!m)
    throw new ToolInputError(
      'input-error',
      '/brexIssue',
      `brexIssue must look like "004-00" (issueNumber-inWork of the BREX data module, as in layers[].issue of check_against_brex), got ${JSON.stringify(v)}. The S1000D issue ("7", "4.2") goes in "issue", not here.`,
    );
  return { issueNumber: m[1]!.padStart(3, '0'), inWork: m[2]!.padStart(2, '0') };
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}
function strArray(v: unknown): string[] | undefined {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined;
}
function int(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : def;
  return Math.min(max, Math.max(min, n));
}

/** スキーマ名（"descript"）を、contextApplies が受け取れる形にする */
function contextToLocation(context: string | undefined): string | undefined {
  if (!context) return undefined;
  const name =
    parseSchemaLocation(context).schemaName ?? context.toLowerCase().replace(/\.xsd$/, '');
  return `${name}.xsd`;
}

function ruleAppliesToContext(
  ruleContext: string | undefined,
  wanted: string | undefined,
): boolean {
  if (wanted === undefined) return true;
  return contextApplies(ruleContext, wanted);
}

async function explainBrex(args: Args) {
  const located = await locateBrex(str(args.brex), {
    extraDirs: strArray(args.csdbDirs),
    issue: issueArg(args.issue),
    brexIssue: brexIssueArg(args.brexIssue),
  });
  const brex = located.brex;
  const kind = str(args.kind) ?? 'all';
  const wanted = contextToLocation(str(args.context));
  const search = str(args.search)?.toLowerCase();
  const offset = int(args.offset, 0, 0, Number.MAX_SAFE_INTEGER);
  const limit = int(args.limit, LIMITS.defaultRuleLimit, 1, LIMITS.maxRuleLimit);

  const rules: ExplainedRule[] = [];
  if (kind === 'all' || kind === 'structure') {
    for (const c of brex.contextRules) {
      if (!ruleAppliesToContext(c.rulesContext, wanted)) continue;
      for (const r of c.structureRules) rules.push(explainStructureRule(r, brex));
    }
  }
  if (kind === 'all' || kind === 'notation') {
    for (const c of brex.contextRules) {
      if (!ruleAppliesToContext(c.rulesContext, wanted)) continue;
      for (const r of c.notationRules) rules.push(explainNotationRule(r, brex));
    }
  }
  if (kind === 'all' || kind === 'nonContext') {
    for (const r of brex.nonContextRules) rules.push(explainNonContextRule(r, brex));
  }
  const filtered = search
    ? rules.filter((r) =>
        [
          r.ruleId,
          r.objectPath,
          r.objectUse,
          r.summary,
          r.text,
          ...(r.values ?? []).map((v) => `${v.allowed} ${v.meaning}`),
        ]
          .filter(Boolean)
          .some((s) => String(s).toLowerCase().includes(search)),
      )
    : rules;
  const page = filtered.slice(offset, offset + limit);
  // includeCommonInfo: false のときは、commonInfo の本文を返さず、文字数だけを返す（ページを続けて読むときなど）
  const header = brexHeader(brex);
  const { commonInfo, ...headerWithoutCommonInfo } = header;
  return {
    brex:
      args.includeCommonInfo === false && commonInfo !== undefined
        ? { ...headerWithoutCommonInfo, commonInfoLength: commonInfo.length }
        : header,
    source: located.source,
    path: located.path,
    total: filtered.length,
    offset,
    returned: page.length,
    nextOffset: offset + page.length < filtered.length ? offset + page.length : null,
    rules: page,
    _notes: notes(
      ...located.notes,
      'allowedObjectFlag: 0 = must not be used, 1 = must be present, 2 = optional (value restricted when values are listed). Rules of kind "nonContext" cannot be checked automatically. Severity codes (brslNN) are project-defined and not interpreted here.',
    ),
  };
}

async function lookupSnsTool(args: Args) {
  const located = await locateBrex(str(args.brex), {
    extraDirs: strArray(args.csdbDirs),
    issue: issueArg(args.issue),
    brexIssue: brexIssueArg(args.brexIssue),
  });
  let codes: {
    systemCode: string;
    subSystemCode?: string;
    subSubSystemCode?: string;
    assyCode?: string;
  };
  const dmcText = str(args.dmc);
  if (dmcText) {
    const dmc = parseDmc(dmcText);
    if (!dmc.ok) throw new ToolInputError('input-error', '/dmc', dmc.error);
    codes = {
      systemCode: dmc.value.systemCode,
      subSystemCode: dmc.value.subSystemCode,
      subSubSystemCode: dmc.value.subSubSystemCode,
      assyCode: dmc.value.assyCode,
    };
  } else {
    const systemCode = str(args.systemCode);
    if (!systemCode)
      throw new ToolInputError('input-error', '/systemCode', 'Pass either "dmc" or "systemCode"');
    codes = {
      systemCode,
      subSystemCode: str(args.subSystemCode),
      subSubSystemCode: str(args.subSubSystemCode),
      assyCode: str(args.assyCode),
    };
  }
  const result = lookupSns(located.brex, codes);
  const hasSns = located.brex.snsRules.length > 0;
  return {
    brex: formatDmc(located.brex.dmCode),
    ...usedBrexIssue(located.brex),
    codes,
    found: result !== undefined,
    exact: result?.exact ?? false,
    levels: result?.levels ?? [],
    _notes: notes(
      ...located.notes,
      hasSns
        ? result
          ? undefined
          : 'This BREX defines SNS rules, but none matched the given codes.'
        : endsChain(located.brex)
          ? 'This BREX has no snsRules and ends the BREX chain (it has no parent BREX); the SNS may be defined in a separate business rules document.'
          : 'This BREX has no snsRules; the SNS may be defined in a parent BREX or in a separate business rules document.',
    ),
  };
}

function targetMatches(rule: BrexStructureRule, target: string): boolean {
  const t = target.trim();
  const p = rule.objectPath;
  if (p.includes(t)) return true;
  const attr = t.replace(/^@/, '');
  if (new RegExp(`@${attr}(?![A-Za-z0-9_])`).test(p)) return true;
  if (new RegExp(`(^|/)${attr}(?![A-Za-z0-9_])`).test(p)) return true;
  return false;
}

async function lookupValue(args: Args) {
  const located = await locateBrex(str(args.brex), {
    extraDirs: strArray(args.csdbDirs),
    issue: issueArg(args.issue),
    brexIssue: brexIssueArg(args.brexIssue),
  });
  const target = str(args.target);
  if (!target) throw new ToolInputError('input-error', '/target', '"target" is required');
  const value = str(args.value);
  const wanted = contextToLocation(str(args.context));
  const matches: unknown[] = [];
  for (const c of located.brex.contextRules) {
    if (!ruleAppliesToContext(c.rulesContext, wanted)) continue;
    for (const r of c.structureRules) {
      if (!targetMatches(r, target)) continue;
      const explained = explainStructureRule(r, located.brex);
      const constrained = r.objectValues.filter((v) => v.valueAllowed !== undefined);
      let valueCheck: unknown = undefined;
      if (value !== undefined) {
        const matched = r.objectValues.filter(
          (v) => v.valueAllowed !== undefined && matchesAnyObjectValue(value, [v]),
        );
        valueCheck = {
          value,
          allowed: constrained.length === 0 ? null : matched.length > 0,
          meaning: matched.map((v) => v.description).filter((d) => d.length > 0),
        };
      }
      matches.push({ ...explained, valueCheck });
    }
  }
  return {
    brex: formatDmc(located.brex.dmCode),
    ...usedBrexIssue(located.brex),
    target,
    value,
    matches,
    _notes: notes(
      ...located.notes,
      matches.length === 0
        ? endsChain(located.brex)
          ? 'No rule in this BREX mentions the target. That means the BREX does not restrict it here; the XML schema may still constrain it. This BREX ends the BREX chain (it has no parent BREX), so no parent BREX adds rules.'
          : 'No rule in this BREX mentions the target. That means the BREX does not restrict it here; the XML schema may still constrain it, and a parent BREX may have rules.'
        : '"allowed: null" means the rule lists no value restriction (only usage/meaning).',
    ),
  };
}

async function listNotations(args: Args) {
  const located = await locateBrex(str(args.brex), {
    extraDirs: strArray(args.csdbDirs),
    issue: issueArg(args.issue),
    brexIssue: brexIssueArg(args.brexIssue),
  });
  const brex = located.brex;
  // 連鎖の終端の BREX では、親の BREX を見るよう案内しない（F-14）
  const checkFurther = endsChain(brex)
    ? 'This BREX ends the BREX chain (it has no parent BREX); check the project business rules document.'
    : 'Check the parent BREX and the project business rules document.';
  const base: { notation: string; objectUse: string; ruleId?: string }[] = [];
  const baseExcluded: { notation: string; objectUse: string; ruleId?: string }[] = [];
  const perContext: Record<
    string,
    { notation: string; flag?: string; objectUse: string; ruleId?: string }[]
  > = {};
  for (const c of brex.contextRules) {
    for (const r of c.notationRules) {
      if (c.rulesContext === undefined) {
        const entry = { notation: r.notationName, objectUse: r.objectUse, ruleId: r.ruleId };
        if (r.allowedNotationFlag === '0') baseExcluded.push(entry);
        else base.push(entry);
      } else {
        const key = parseSchemaLocation(c.rulesContext).schemaName ?? c.rulesContext;
        (perContext[key] ??= []).push({
          notation: r.notationName,
          flag: r.allowedNotationFlag,
          objectUse: r.objectUse,
          ruleId: r.ruleId,
        });
      }
    }
  }
  const wanted = contextToLocation(str(args.context));
  // closed = 使ってよい集合が決まっている、open = 除外だけが決まっている（それ以外はこの BREX では制限しない）
  const policy = wanted ? notationPolicy(brex, wanted) : undefined;
  const restricts =
    base.length > 0 || baseExcluded.length > 0 || Object.keys(perContext).length > 0;
  return {
    brex: formatDmc(brex.dmCode),
    ...usedBrexIssue(brex),
    restricts,
    baseSet: base,
    baseExcluded,
    perContext,
    effectiveFor: wanted
      ? {
          context: str(args.context),
          mode: policy?.mode ?? 'unrestricted',
          allowed: policy?.mode === 'closed' ? [...policy.allowed] : null,
          excluded: policy?.mode === 'open' ? [...policy.excluded] : [],
        }
      : undefined,
    _notes: notes(
      ...located.notes,
      !restricts
        ? `This BREX has no notationRuleList, so it does not restrict illustration/multimedia formats. ${checkFurther}`
        : base.length === 0
          ? `This BREX has no base set (no notation with flag 1 outside a schema context). Notations it lists with flag 0 are excluded; other notations are not restricted by this BREX (S1000D Issue 7 Chap 4.10.2.2). ${checkFurther}`
          : 'flag 1 = allowed in that context (redefines the set for that schema), flag 0 = excluded in that context. effectiveFor.mode: "closed" = only "allowed" may be used, "open" = only "excluded" are forbidden, "unrestricted" = this BREX does not restrict notations.',
    ),
  };
}

/** 層ごとの、BREX の発行番号にかかわる注記（shuji-bonji/s1000d-stack#37） */
function layerIssueNotes(report: BrexCheckReport): string[] {
  const notes: string[] = [];
  for (const l of report.layers) {
    const s = l.selection;
    if (!s) continue;
    const brex = formatDmc(l.brex.dmCode);
    const used = s.used ? formatIssue(s.used) : '(unknown issue)';
    if (s.requestedNotFound && s.requested) {
      notes.push(
        `The brexDmRef names issue ${formatIssue(s.requested)} of ${brex}, but that issue was not found. Issue ${used} was used instead, so the result of this layer is against issue ${used}, not against the issue the document names. Tell the user which issue was named and which was used.`,
      );
    } else if (s.newerIssue) {
      notes.push(
        `${brex} was checked at issue ${used}${s.requested ? ', the issue named by the brexDmRef' : ''}. A newer issue (${formatIssue(s.newerIssue)}) of this BREX was also found and was NOT used. The result does not show that the document follows the rules of the newer issue. To check against the newer issue on purpose, pass this BREX as "brex" with "brexIssue": "${formatIssue(s.newerIssue)}". The objectUse of each violation in this layer is the text of issue ${used}; to read the rules of this layer with explain_brex / lookup_value / lookup_sns / list_notations, pass "brexIssue": "${used}" there, because without it those tools use the largest issue.`,
      );
    }
    if (s.inWork) {
      notes.push(
        `${brex} was checked at issue ${used}, which is an in-work issue (inWork is not "00"). Its rules are not released and can still change.`,
      );
    }
  }
  return notes;
}

function trimReport(report: BrexCheckReport, maxPerLayer: number, includeManual: boolean) {
  return {
    passed: report.passed,
    target: {
      dmc: report.target.dmCode ? formatDmc(report.target.dmCode) : undefined,
      pmc: report.target.pmCode ? formatPmc(report.target.pmCode) : undefined,
      commentCode: report.target.commentCode
        ? formatCommentCode(report.target.commentCode)
        : undefined,
      // DM・PM・comment 以外の文書の識別。文書に書かれたコードを文字列にして返す（#41）
      dmlCode: report.target.dmlCode ? formatDmlCode(report.target.dmlCode) : undefined,
      ddnCode: report.target.ddnCode ? formatDdnCode(report.target.ddnCode) : undefined,
      updateCode: report.target.updateCode ? formatUpdateCode(report.target.updateCode) : undefined,
      imfCode: report.target.imfCode,
      scormContentPackageCode: report.target.scormContentPackageCode
        ? formatScormContentPackageCode(report.target.scormContentPackageCode)
        : undefined,
      // 対象の発行番号（issueNumber-inWork）。DDN と comment の識別には issueInfo が無い
      issue: report.target.issueInfo ? formatIssue(report.target.issueInfo) : undefined,
      schema: report.target.schemaName,
      schemaLocation: report.target.schemaLocation,
    },
    unresolvedBrex: report.unresolved.map((u) => formatDmc(u.dmCode)),
    // 照合した層の中に S1000D の既定 BREX があるか。false のとき、既定 BREX の決まりには照合していない（#34）
    defaultBrexReached: report.defaultBrexReached,
    // 文書に brexDmRef が無かったときだけ付く。optional（IMF）と not-in-schema（Issue 4.0 系の DM 以外）は誤りではない（#39）
    ...(report.noBrexDmRef ? { noBrexDmRef: report.noBrexDmRef } : {}),
    // 連鎖の中の既定 BREX の版が文書の版と違い、その層に照合しなかったときだけ付く（#34）
    ...(report.issueMismatch
      ? {
          issueMismatch: {
            documentIssue: report.issueMismatch.documentIssue,
            brexIssue: report.issueMismatch.brexIssue,
            brex: formatDmc(report.issueMismatch.dmCode),
          },
        }
      : {}),
    layers: report.layers.map((l) => ({
      brex: formatDmc(l.brex.dmCode),
      // 照合に使った BREX の発行番号（`issueNumber`-`inWork`）と、brexDmRef が指した発行番号との関係（#37）
      ...(l.brex.issueInfo ? { issue: formatIssue(l.brex.issueInfo) } : {}),
      ...(l.selection?.requested ? { requestedIssue: formatIssue(l.selection.requested) } : {}),
      ...(l.selection?.requestedNotFound ? { requestedIssueNotFound: true } : {}),
      ...(l.selection?.newerIssue ? { newerIssue: formatIssue(l.selection.newerIssue) } : {}),
      ...(l.selection?.inWork ? { inWork: true } : {}),
      title: l.brex.title,
      evaluatedRules: l.evaluatedRules,
      violationCount: l.violations.length,
      violations: l.violations.slice(0, maxPerLayer),
      truncated: l.violations.length > maxPerLayer,
      skipped: l.skipped,
      manualChecks: includeManual
        ? l.manualChecks.map((m) => ({
            ruleId: m.ruleId,
            text: m.text,
            severity: m.brSeverityLevel,
          }))
        : undefined,
    })),
  };
}

async function checkAgainst(args: Args) {
  const xml = loadDataModuleXml(
    { path: str(args.path), xml: str(args.xml) },
    LIMITS.maxInlineXmlBytes,
  );
  const extraDirs = strArray(args.csdbDirs);
  const followChain = args.followChain !== false;
  const includeManual = args.includeManualChecks !== false;
  const maxPerLayer = int(args.maxViolationsPerLayer, LIMITS.maxViolationsPerLayer, 1, 5000);
  const brexSpec = str(args.brex);

  const brexIssue = brexIssueArg(args.brexIssue);
  if (brexIssue && !brexSpec)
    throw new ToolInputError(
      'input-error',
      '/brexIssue',
      '"brexIssue" selects the issue of the BREX given as "brex"; pass "brex" too. The BREX of the brexDmRef chain are chosen by the issue the brexDmRef names.',
    );
  let extra: BrexDocument[] = [];
  let extraNotes: string[] = [];
  if (brexSpec) {
    const located = await locateBrex(brexSpec, { extraDirs, brexIssue });
    extra = [located.brex];
    // 名指しした BREX が複数の発行番号で置かれていて、brexIssue を省いたときの注記（#38）
    extraNotes = located.notes;
  }

  let report: BrexCheckReport;
  if (followChain) {
    report = await checkAgainstBrexChain(xml, makeResolver({ extraDirs }), { extraLayers: extra });
  } else {
    if (extra.length === 0)
      throw new ToolInputError('input-error', '/brex', 'followChain=false requires "brex"');
    report = checkAgainstBrexLayers(xml, extra);
  }
  const notes: string[] = [
    'This check does not include XML schema (XSD) validation. Schema errors can hide or cause BREX violations.',
    'Severity codes (brslNN) are defined by the project; they are reported, not interpreted.',
  ];
  if (report.unresolved.length > 0) {
    notes.push(
      `Some BREX in the chain were not found (${report.unresolved.map((u) => formatDmc(u.dmCode)).join(', ')}). Searched: ${searchDirs({ extraDirs }).join(', ') || '(none)'}. ${specDir() ? '' : `S1000D_SPEC_DIR is not set, so the S1000D default BREX cannot be found. ${specDirHint()}`}`,
    );
  }
  if (report.issueMismatch) {
    const m = report.issueMismatch;
    notes.push(
      `The default BREX layer was NOT checked. The document follows S1000D Issue ${m.documentIssue}, but its BREX chain leads to the default BREX of Issue ${m.brexIssue} (${formatDmc(m.dmCode)}). A default BREX holds the rules of its own issue, so it is not used for a document of another issue; "passed" is false. The brexDmRef of the document, or of a BREX in its chain, names the default BREX of another issue. Tell the user; which BREX a document follows is the project's decision. To check against that BREX on purpose, pass it as "brex".`,
    );
  } else if (
    !report.defaultBrexReached &&
    report.unresolved.length === 0 &&
    report.layers.length > 0 &&
    followChain
  ) {
    notes.push(
      `The BREX chain of this document does not reach an S1000D default BREX (the last BREX refers to itself or to no BREX). The ${report.layers.length} layer(s) checked do not include the rules of the S1000D default BREX; "passed" covers only the layers checked.`,
    );
  }
  // 照合した層が 1 つも無いとき。passed は false だが、違反が見つかったのではない（#39）
  if (report.layers.length === 0 && report.unresolved.length === 0 && !report.issueMismatch) {
    const why =
      report.noBrexDmRef === 'optional'
        ? "The document is an ICN metadata file (IMF) with no brexDmRef. The XML schema lets an IMF omit brexDmRef, so its absence is not an error; which BREX such an IMF follows is the project's decision."
        : report.noBrexDmRef === 'not-in-schema'
          ? 'The document has no brexDmRef. In S1000D Issue 4.0, only data modules have a brexDmRef; the XML schema of this document type has no place for one, so its absence is not an error.'
          : 'The document has no brexDmRef.';
    notes.push(
      `No BREX layer was checked. ${why} "passed" is false because nothing was checked, not because a violation was found. To check the document against a BREX on purpose, pass that BREX as "brex".`,
    );
  }
  notes.push(...layerIssueNotes(report), ...extraNotes);
  return { ...trimReport(report, maxPerLayer, includeManual), _notes: notes };
}

export const toolHandlers: Record<string, ToolHandler> = {
  explain_brex: explainBrex,
  lookup_sns: lookupSnsTool,
  lookup_value: lookupValue,
  list_notations: listNotations,
  check_against_brex: checkAgainst,
};
