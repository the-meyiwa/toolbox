import type { SourceSpan } from './diagnostics';

export type TypeExpr =
  | { kind: 'NamedType'; moduleAlias?: string; name: string; typeArgs?: TypeExpr[]; span: SourceSpan }
  | { kind: 'OptionalType'; inner: TypeExpr; span: SourceSpan }
  | { kind: 'FnTypeExpr'; params: TypeExpr[]; ret: TypeExpr; isAsync: boolean; span: SourceSpan };

export interface TypeParamDecl {
  name: string;
  bound?: string; // e.g. `T: Comparable`
  span: SourceSpan;
}

export interface MetaBlockDecl {
  kind: 'MetaBlockDecl';
  header: 'app' | 'project';
  fields: Record<string, string | string[] | Record<string, string>>;
  span: SourceSpan;
}

export interface UseDecl {
  kind: 'UseDecl';
  path: string; // e.g. "std/text", "toolbox/storage", "./math"
  alias: string; // default last segment or `as <alias>`
  span: SourceSpan;
}

export interface RecordFieldDecl {
  name: string;
  typeExpr: TypeExpr;
  defaultValue?: Expr;
  span: SourceSpan;
}

export interface RecordDecl {
  kind: 'RecordDecl';
  name: string;
  isPublic: boolean;
  typeParams: TypeParamDecl[];
  fields: RecordFieldDecl[];
  span: SourceSpan;
}

export interface ChoiceVariantDecl {
  name: string;
  fields: Array<{ name: string; typeExpr: TypeExpr; span: SourceSpan }>;
  span: SourceSpan;
}

export interface ChoiceDecl {
  kind: 'ChoiceDecl';
  name: string;
  isPublic: boolean;
  typeParams: TypeParamDecl[];
  variants: ChoiceVariantDecl[];
  span: SourceSpan;
}

export interface TraitMethodSig {
  name: string;
  isAsync: boolean;
  params: FnParam[];
  returnType?: TypeExpr;
  span: SourceSpan;
}

export interface TraitDecl {
  kind: 'TraitDecl';
  name: string;
  isPublic: boolean;
  methods: TraitMethodSig[];
  span: SourceSpan;
}

export interface ImplementDecl {
  kind: 'ImplementDecl';
  traitName: string;
  targetType: string;
  methods: FnDecl[];
  span: SourceSpan;
}

export interface FnParam {
  name: string;
  typeExpr?: TypeExpr;
  span: SourceSpan;
}

export interface FnDecl {
  kind: 'FnDecl';
  name: string;
  isPublic: boolean;
  isAsync: boolean;
  isWorker: boolean;
  typeParams: TypeParamDecl[];
  params: FnParam[];
  returnType?: TypeExpr;
  body: Block;
  span: SourceSpan;
}

export interface Block {
  kind: 'Block';
  statements: Stmt[];
  span: SourceSpan;
}

export type TopLevelDecl =
  | MetaBlockDecl
  | UseDecl
  | RecordDecl
  | ChoiceDecl
  | TraitDecl
  | ImplementDecl
  | FnDecl;

export interface Program {
  kind: 'Program';
  file: string;
  declarations: TopLevelDecl[];
  span: SourceSpan;
}

export type Stmt =
  | { kind: 'LetStmt'; name: string; mutable: boolean; typeExpr?: TypeExpr; init: Expr; span: SourceSpan }
  | { kind: 'AssignStmt'; target: Expr; value: Expr; span: SourceSpan }
  | { kind: 'DeferStmt'; body: Expr | Block; span: SourceSpan }
  | { kind: 'IfStmt'; condition: Expr; thenBlock: Block; elseBranch?: Block | Stmt; span: SourceSpan }
  | { kind: 'ForStmt'; binding: string; iterable: Expr; body: Block; span: SourceSpan }
  | { kind: 'WhileStmt'; condition: Expr; body: Block; span: SourceSpan }
  | { kind: 'ReturnStmt'; value?: Expr; span: SourceSpan }
  | { kind: 'ExprStmt'; expr: Expr; span: SourceSpan };

export type MatchPattern =
  | { kind: 'OkPattern'; binding: string }
  | { kind: 'ErrPattern'; binding: string }
  | { kind: 'SomePattern'; binding: string }
  | { kind: 'NonePattern' }
  | { kind: 'VariantPattern'; variant: string; bindings: string[] }
  | { kind: 'LiteralPattern'; value: string | number | boolean }
  | { kind: 'WildcardPattern'; binding?: string };

export interface MatchArm {
  pattern: MatchPattern;
  body: Expr | Block;
  span: SourceSpan;
}

export type Expr =
  | { kind: 'IntLiteral'; value: number; span: SourceSpan }
  | { kind: 'FloatLiteral'; value: number; span: SourceSpan }
  | { kind: 'BoolLiteral'; value: boolean; span: SourceSpan }
  | { kind: 'TextLiteral'; value: string; span: SourceSpan }
  | { kind: 'UnitLiteral'; span: SourceSpan }
  | { kind: 'TemplateExpr'; parts: Array<{ kind: 'text'; value: string; span: SourceSpan } | { kind: 'expr'; expr: Expr; span: SourceSpan }>; span: SourceSpan }
  | { kind: 'Identifier'; name: string; span: SourceSpan }
  | { kind: 'ListExpr'; elements: Expr[]; span: SourceSpan }
  | { kind: 'MapExpr'; entries: Array<{ key: Expr; value: Expr; span: SourceSpan }>; span: SourceSpan }
  | { kind: 'RecordInitExpr'; moduleAlias?: string; typeName: string; fields: Array<{ name: string; value: Expr; span: SourceSpan }>; span: SourceSpan }
  | { kind: 'WithExpr'; base: Expr; updates: Array<{ name: string; value: Expr; span: SourceSpan }>; span: SourceSpan }
  | { kind: 'UnaryExpr'; op: '!' | '-'; operand: Expr; span: SourceSpan }
  | { kind: 'BinaryExpr'; op: string; left: Expr; right: Expr; span: SourceSpan }
  | { kind: 'MemberExpr'; object: Expr; property: string; span: SourceSpan }
  | { kind: 'IndexExpr'; object: Expr; index: Expr; span: SourceSpan }
  | { kind: 'CallExpr'; callee: Expr; typeArgs?: TypeExpr[]; args: Expr[]; span: SourceSpan }
  | { kind: 'AwaitExpr'; expr: Expr; span: SourceSpan }
  | { kind: 'TryExpr'; expr: Expr; span: SourceSpan }
  | { kind: 'OkExpr'; value?: Expr; span: SourceSpan }
  | { kind: 'ErrExpr'; value: Expr; span: SourceSpan }
  | { kind: 'SomeExpr'; value: Expr; span: SourceSpan }
  | { kind: 'NoneExpr'; span: SourceSpan }
  | { kind: 'IfExpr'; condition: Expr; thenBlock: Block; elseBlock: Block; span: SourceSpan }
  | { kind: 'MatchExpr'; subject: Expr; arms: MatchArm[]; span: SourceSpan }
  | { kind: 'LambdaExpr'; isAsync: boolean; params: FnParam[]; body: Block | Expr; span: SourceSpan };
