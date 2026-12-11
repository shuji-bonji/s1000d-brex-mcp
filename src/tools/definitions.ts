/**
 * ツール定義（入力スキーマ）。実装は handlers.ts。
 * すべてのツールは additionalProperties: false を持ち、未知の引数は SDK の入力検証で弾かれる。
 */
import type { JsonSchemaType, Tool } from '@modelcontextprotocol/server';

export type ToolDefinition = Omit<Tool, 'inputSchema'> & { inputSchema: JsonSchemaType };

const brexParam = {
  type: 'string',
  description:
    'Which BREX to use: a file path to a BREX data module (.xml; absolute, or relative to an input folder S1000D_INPUT_DIRS or the CSDB; it must be inside one of them), or a DMC (e.g. "KENBAIKI-A-00-00-00-00A-022A-D", "DMC-" prefix optional) searched in the CSDB (S1000D_CSDB_DIR) and S1000D_SPEC_DIR. Omit to use the S1000D default BREX found under S1000D_SPEC_DIR (of the issue given by "issue", where the tool has it).',
} as const;

const issueParam = {
  type: 'string',
  pattern: '^[0-9]+(\\.[0-9]+)*(\\.[A-Z])?$',
  description:
    'Only used when "brex" is omitted: the S1000D issue whose default BREX to use, e.g. "7", "4.2" or "4.1" (a patch such as "4.1.A" selects the default BREX of the issue it patches). When omitted too: the default issue the user set (S1000D_DEFAULT_ISSUE, or "defaultIssue" in ~/.config/s1000d-stack/config.json), else "7"; if the default BREX of only one issue is present, that one is used. A default BREX holds the rules of its own issue and its DMC differs by issue, so pass the issue of the data module in question when distributions of several issues are present. _notes says which default BREX was used when it was chosen by issue.',
} as const;

const brexIssueParam = {
  type: 'string',
  pattern: '^[0-9]{1,3}-[0-9]{1,2}$',
  description:
    'The issue of the BREX data module itself to use, as issueNumber-inWork, e.g. "004-00" (the form of layers[].issue in a check_against_brex result). Not the S1000D issue: that is "issue". Use it when a BREX is present at several issues: check_against_brex checks against the issue the brexDmRef names, so pass layers[].issue here to read the rules of the issue that was checked. When omitted, the largest issue is used, and _notes lists the issues present if there are several. If the named issue is not found the result is a not-found error (another issue is not used in its place). Applies to "brex" given as a DMC and to the default BREX; with a file path it must match the issue of that file.',
} as const;

const csdbDirsParam = {
  type: 'array',
  items: { type: 'string' },
  deprecated: true,
  description:
    'REMOVED in 0.15.0 — do not pass. The CSDB is set by the user at startup (S1000D_CSDB_DIR or "csdbDirs" in the config file); passing this argument returns the error "argument-removed".',
} as const;

export const tools: ToolDefinition[] = [
  {
    name: 'explain_brex',
    description:
      'List the rules of a BREX data module in readable form: for each rule, the target (XPath), whether it is forbidden / required / optional, the allowed values with their meanings, severity, and the schema context it applies to. Also returns the BREX header (DMC, issue of the BREX, parent BREX, commonInfo, counts). When the same BREX is present at several issues, the largest is explained unless "brexIssue" names one. Use "kind" and "context" to narrow, "offset"/"limit" to page. The header carries the whole commonInfo text whatever "limit" is; pass includeCommonInfo: false to get its length instead.',
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        brex: brexParam,
        issue: issueParam,
        brexIssue: brexIssueParam,
        csdbDirs: csdbDirsParam,
        kind: {
          type: 'string',
          enum: ['all', 'structure', 'notation', 'nonContext'],
          description: 'Rule kind to list (default: all).',
          default: 'all',
        },
        context: {
          type: 'string',
          description:
            'Only rules that apply to this schema (file name such as "descript", "proced", "pm") plus the common rules. Omit for all contexts.',
        },
        search: {
          type: 'string',
          description:
            'Case-insensitive text to find in objectPath, objectUse, rule id or value meanings.',
        },
        offset: {
          type: 'number',
          description: 'Index of the first rule to return (default 0).',
          default: 0,
        },
        limit: {
          type: 'number',
          description: 'Maximum rules to return (default 50, max 500).',
          default: 50,
        },
        includeCommonInfo: {
          type: 'boolean',
          description:
            'Return the commonInfo text of the BREX in the header (default true). Pass false to get "commonInfoLength" (number of characters) instead, for example when reading further pages of the same BREX.',
          default: true,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'lookup_sns',
    description:
      'Explain what a Standard Numbering System (SNS) code means in a BREX: pass a DMC (the system / subsystem / sub-subsystem / assembly codes are taken from it) or the codes directly. Returns the matched hierarchy with titles; "exact: false" means only a prefix matched.',
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        brex: brexParam,
        issue: issueParam,
        brexIssue: brexIssueParam,
        csdbDirs: csdbDirsParam,
        dmc: { type: 'string', description: 'A DMC whose SNS part should be looked up.' },
        systemCode: {
          type: 'string',
          description: 'System code (2-3 characters), when not passing dmc.',
        },
        subSystemCode: { type: 'string', description: 'Subsystem code (1 character).' },
        subSubSystemCode: { type: 'string', description: 'Sub-subsystem code (1 character).' },
        assyCode: { type: 'string', description: 'Assembly code (2 or 4 characters).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'lookup_value',
    description:
      'Explain what a value of an element or attribute means in a BREX, or list the allowed values. Pass "target" as an attribute name (e.g. "securityClassification"), an element name, or an XPath fragment; optionally "value" to check one value. Returns the matching rules with allowed values and their meanings, and whether the value is allowed.',
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        brex: brexParam,
        issue: issueParam,
        brexIssue: brexIssueParam,
        csdbDirs: csdbDirsParam,
        target: {
          type: 'string',
          description:
            'Attribute name ("infoCode", "@infoCode"), element name ("language"), or XPath fragment to match against objectPath.',
        },
        value: {
          type: 'string',
          description: 'The value to check against the allowed values (optional).',
        },
        context: {
          type: 'string',
          description:
            'Schema file name (e.g. "descript") to pick context-specific rules in addition to common ones.',
        },
      },
      required: ['target'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_notations',
    description:
      'List the illustration / multimedia notations (file formats) a BREX allows: the base set (common to all schemas) and the per-schema additions and exclusions. Pass "context" to get the effective rule for one schema: mode "closed" (only the listed notations may be used), "open" (only the excluded ones are forbidden; a BREX with exclusions only) or "unrestricted". Returns an empty base set when the BREX has no notation rules (then the BREX does not restrict notations).',
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        brex: brexParam,
        issue: issueParam,
        brexIssue: brexIssueParam,
        csdbDirs: csdbDirsParam,
        context: {
          type: 'string',
          description: 'Schema file name (e.g. "ipd", "proced") to compute the effective set for.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'check_against_brex',
    description:
      'Check a data module against BREX rules and report violations with location (XPath + line), actual value, rule id, objectUse text and severity. Also accepts a publication module (pm), a comment, a DML, a DDN, a data update file (UPF), an ICN metadata file (IMF) or a SCORM content package: the brexDmRef in the status part of each is followed. When the document has no brexDmRef and no "brex" is given, no layer is checked: "passed" is false, "layers" is empty and _notes says so ("noBrexDmRef" tells whether the absence is allowed: an IMF may omit it). By default follows the document\'s brexDmRef chain (project BREX → … → the BREX that ends the chain by referring to itself: usually the S1000D default BREX found under S1000D_SPEC_DIR) and checks each layer separately; pass "brex" to check against one specific BREX instead or in addition. "target" tells which document was checked: its code as a string in the field for its kind (dmc, pmc, commentCode, dmlCode, ddnCode, updateCode, imfCode or scormContentPackageCode) and "issue" (issueNumber-inWork; a DDN and a comment have none). A code that cannot be read from the document is left out. Does NOT validate against the XML schema (XSD): run schema validation separately. nonContextRules cannot be checked automatically and are returned as manualChecks.',
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description:
            'File path of the data module to check: absolute, or relative to an input folder (S1000D_INPUT_DIRS) or the CSDB. It must be inside one of them.',
        },
        xml: {
          type: 'string',
          description: 'The data module as an XML string (alternative to path; max 5 MB).',
        },
        brex: {
          type: 'string',
          description:
            'A specific BREX (file path or DMC; a file path follows the same rule as "path") to check against. With followChain=false it is the only layer; otherwise it is added to the chain. A DMC selects the largest issue of that BREX unless "brexIssue" is given.',
        },
        brexIssue: {
          type: 'string',
          pattern: '^[0-9]{1,3}-[0-9]{1,2}$',
          description:
            'Only with "brex": the issue of that BREX data module to check against, as issueNumber-inWork, e.g. "005-00". Not the S1000D issue. If that issue is not found the result is a not-found error. It does not change which issue is used for the BREX of the brexDmRef chain (those follow the issue the brexDmRef names).',
        },
        followChain: {
          type: 'boolean',
          description: 'Follow the brexDmRef chain of the data module (default true).',
          default: true,
        },
        csdbDirs: csdbDirsParam,
        includeManualChecks: {
          type: 'boolean',
          description: 'Include nonContextRules as manualChecks in each layer (default true).',
          default: true,
        },
        maxViolationsPerLayer: {
          type: 'number',
          description:
            'Cap on violations returned per layer (default 200). The total count is always reported.',
          default: 200,
        },
      },
      additionalProperties: false,
    },
  },
];
