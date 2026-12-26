import {
  T_BOOL,
  T_FLOAT,
  T_INT,
  T_TEXT,
  T_VOID,
  tList,
  tMap,
  type ModuleExportEntry,
  type ModuleSignature,
  type OpaqueType,
  type RecordType,
  type Type,
} from '../lang-core/types';

function pubFn(
  params: Type[],
  ret: Type,
  opts: { isAsync?: boolean; minParams?: number; typeParams?: Array<{ name: string; bound?: string }> } = {},
): ModuleExportEntry {
  return {
    kind: 'fn',
    isPublic: true,
    type: {
      kind: 'fn',
      params,
      minParams: opts.minParams,
      ret,
      isAsync: opts.isAsync ?? false,
      typeParams: opts.typeParams,
    },
  };
}

const TP_T: Type = { kind: 'typeParam', name: 'T' };
const TP_A: Type = { kind: 'typeParam', name: 'A' };
const TP_B: Type = { kind: 'typeParam', name: 'B' };

export const T_UI_NODE: OpaqueType = {
  kind: 'opaque',
  name: 'UiNode',
};

export const T_SUBSCRIPTION: OpaqueType = {
  kind: 'opaque',
  name: 'Subscription',
  methods: {
    dispose: { kind: 'fn', params: [], ret: T_VOID, isAsync: false },
  },
};

export function tState(inner: Type): OpaqueType {
  return {
    kind: 'opaque',
    name: 'State',
    typeArgs: [inner],
    methods: {
      get: { kind: 'fn', params: [], ret: TP_T, isAsync: false },
      set: { kind: 'fn', params: [TP_T], ret: T_VOID, isAsync: false },
      update: {
        kind: 'fn',
        params: [{ kind: 'fn', params: [TP_T], ret: TP_T, isAsync: false }],
        ret: T_VOID,
        isAsync: false,
      },
      subscribe: {
        kind: 'fn',
        params: [{ kind: 'fn', params: [TP_T], ret: T_VOID, isAsync: false }],
        ret: T_SUBSCRIPTION,
        isAsync: false,
      },
    },
  };
}

export function tDerived(inner: Type): OpaqueType {
  return {
    kind: 'opaque',
    name: 'Derived',
    typeArgs: [inner],
    methods: {
      get: { kind: 'fn', params: [], ret: TP_T, isAsync: false },
      subscribe: {
        kind: 'fn',
        params: [{ kind: 'fn', params: [TP_T], ret: T_VOID, isAsync: false }],
        ret: T_SUBSCRIPTION,
        isAsync: false,
      },
    },
  };
}

export const T_SELECT_OPTION: RecordType = {
  kind: 'record',
  moduleId: 'std/ui',
  name: 'SelectOption',
  fields: { value: T_TEXT, label: T_TEXT },
  requiredFields: ['value', 'label'],
};

export const T_TAB_ITEM: RecordType = {
  kind: 'record',
  moduleId: 'std/ui',
  name: 'TabItem',
  fields: { id: T_TEXT, label: T_TEXT },
  requiredFields: ['id', 'label'],
};

export const T_CHART_BAR: RecordType = {
  kind: 'record',
  moduleId: 'std/ui',
  name: 'ChartBar',
  fields: { label: T_TEXT, value: T_FLOAT, display: T_TEXT },
  requiredFields: ['label', 'value', 'display'],
};

export const STD_UI_SIGNATURE: ModuleSignature = {
  path: 'std/ui',
  exports: {
    UiNode: { kind: 'record', isPublic: true, type: T_UI_NODE },
    State: { kind: 'record', isPublic: true, type: tState(TP_T) },
    Derived: { kind: 'record', isPublic: true, type: tDerived(TP_T) },
    Subscription: { kind: 'record', isPublic: true, type: T_SUBSCRIPTION },
    SelectOption: { kind: 'record', isPublic: true, type: T_SELECT_OPTION },
    TabItem: { kind: 'record', isPublic: true, type: T_TAB_ITEM },
    ChartBar: { kind: 'record', isPublic: true, type: T_CHART_BAR },

    // Reactive state & mounting
    state: pubFn([TP_T], tState(TP_T), { typeParams: [{ name: 'T' }] }),
    derived: pubFn(
      [tState(TP_A), { kind: 'fn', params: [TP_A], ret: TP_B, isAsync: false }],
      tDerived(TP_B),
      { typeParams: [{ name: 'A' }, { name: 'B' }] },
    ),
    mount: pubFn([T_UI_NODE], T_SUBSCRIPTION),
    mount_app: pubFn([{ kind: 'fn', params: [], ret: T_UI_NODE, isAsync: false }], T_SUBSCRIPTION),

    // Layout & containers
    column: pubFn([tList(T_UI_NODE)], T_UI_NODE),
    row: pubFn([tList(T_UI_NODE)], T_UI_NODE),
    grid: pubFn([T_INT, tList(T_UI_NODE)], T_UI_NODE),
    card: pubFn([tList(T_UI_NODE)], T_UI_NODE),
    section: pubFn([T_TEXT, tList(T_UI_NODE)], T_UI_NODE),
    divider: pubFn([], T_UI_NODE),
    spacer: pubFn([], T_UI_NODE),
    empty: pubFn([], T_UI_NODE),
    styled: pubFn([T_TEXT, tMap(T_TEXT, T_TEXT), T_UI_NODE], T_UI_NODE),

    // Typography & status
    heading: pubFn([T_TEXT], T_UI_NODE),
    subheading: pubFn([T_TEXT], T_UI_NODE),
    text: pubFn([T_TEXT], T_UI_NODE),
    muted: pubFn([T_TEXT], T_UI_NODE),
    badge: pubFn([T_TEXT, T_TEXT], T_UI_NODE, { minParams: 1 }),
    stat: pubFn([T_TEXT, T_TEXT, T_TEXT], T_UI_NODE, { minParams: 2 }),
    empty_state: pubFn([T_TEXT, T_TEXT], T_UI_NODE),
    loading_state: pubFn([T_TEXT], T_UI_NODE),
    error_banner: pubFn([T_TEXT, T_TEXT], T_UI_NODE, { minParams: 1 }),
    progress_bar: pubFn([T_FLOAT, T_TEXT], T_UI_NODE, { minParams: 1 }),
    bar_chart: pubFn([tList(T_CHART_BAR)], T_UI_NODE),

    // Interactive controls & forms
    button: pubFn(
      [T_TEXT, { kind: 'fn', params: [], ret: T_VOID, isAsync: false }],
      T_UI_NODE,
    ),
    button_variant: pubFn(
      [T_TEXT, T_TEXT, { kind: 'fn', params: [], ret: T_VOID, isAsync: false }],
      T_UI_NODE,
    ),
    button_disabled: pubFn(
      [T_TEXT, T_BOOL, { kind: 'fn', params: [], ret: T_VOID, isAsync: false }],
      T_UI_NODE,
    ),
    input: pubFn(
      [T_TEXT, T_TEXT, T_TEXT, { kind: 'fn', params: [T_TEXT], ret: T_VOID, isAsync: false }],
      T_UI_NODE,
    ),
    textarea: pubFn(
      [T_TEXT, T_TEXT, T_TEXT, { kind: 'fn', params: [T_TEXT], ret: T_VOID, isAsync: false }],
      T_UI_NODE,
    ),
    checkbox: pubFn(
      [T_TEXT, T_BOOL, { kind: 'fn', params: [T_BOOL], ret: T_VOID, isAsync: false }],
      T_UI_NODE,
    ),
    select: pubFn(
      [T_TEXT, T_TEXT, tList(T_SELECT_OPTION), { kind: 'fn', params: [T_TEXT], ret: T_VOID, isAsync: false }],
      T_UI_NODE,
    ),
    form: pubFn(
      [tList(T_UI_NODE), { kind: 'fn', params: [], ret: T_VOID, isAsync: false }],
      T_UI_NODE,
    ),
    tabs: pubFn(
      [T_TEXT, tList(T_TAB_ITEM), { kind: 'fn', params: [T_TEXT], ret: T_VOID, isAsync: false }],
      T_UI_NODE,
    ),

    // Data presentation, conditionals & dialogs
    table: pubFn([tList(T_TEXT), tList(tList(T_TEXT))], T_UI_NODE),
    list_view: pubFn([tList(T_UI_NODE)], T_UI_NODE),
    when: pubFn([T_BOOL, { kind: 'fn', params: [], ret: T_UI_NODE, isAsync: false }], T_UI_NODE),
    each: pubFn(
      [tList(TP_T), { kind: 'fn', params: [TP_T], ret: T_UI_NODE, isAsync: false }],
      T_UI_NODE,
      { typeParams: [{ name: 'T' }] },
    ),
    modal: pubFn(
      [T_BOOL, T_TEXT, T_UI_NODE, { kind: 'fn', params: [], ret: T_VOID, isAsync: false }],
      T_UI_NODE,
    ),
  },
};
