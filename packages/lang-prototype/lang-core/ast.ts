import type { SourceSpan } from './diagnostics';

export type TypeExpr =
  | { kind: 'NamedType'; name: string; typeArgs?: TypeExpr[]; span: SourceSpan }
  | { kind: 'OptionalType'; inner: TypeExpr; span: SourceSpan };

export interface AppMetaDecl {
  kind: 'AppMetaDecl';
  fields: Record<string, string | string[]>;
  span: SourceSpan;
}

export interface UseDecl {
  kind: 'UseDecl';
  path: string; // e.g. "toolbox/storage", "std/math"
  alias: string; // last segment e.g. "storage"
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
  fields: RecordFieldDecl[];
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

export type TopLevelDecl = AppMetaDecl | UseDecl | RecordDecl | FnDecl;

export interface Program {
  kind: 'Program';
  file: string;
  declarations: TopLevelDecl[];
  span: SourceSpan;
}

export type Stmt =
  | { kind: 'LetStmt'; name: string; mutable: boolean; typeExpr?: TypeExpr; init: Expr; span: SourceSpan }
  | { kind: 'AssignStmt'; target: Expr; value: Expr; span: SourceSpan }
  | { kind: 'IfStmt'; condition: Expr; thenBlock: Block; elseBranch?: Block | Stmt; span: SourceSpan }
  | { kind: 'ForStmt'; binding: string; iterable: Expr; body: Block; span: SourceSpan }
  | { kind: 'WhileStmt'; condition: Expr; body: Block; span: SourceSpan }
  | { kind: 'ReturnStmt'; value?: Expr; span: SourceSpan }
  | { kind: 'ExprStmt'; expr: Expr; span: SourceSpan };

export interface MatchArm {
  pattern:
    | { kind: 'OkPattern'; binding: string }
    | { kind: 'ErrPattern'; binding: string }
    | { kind: 'SomePattern'; binding: string }
    | { kind: 'NonePattern' }
    | { kind: 'WildcardPattern'; binding?: string }
    | { kind: 'LiteralPattern'; value: string | number | boolean };
  body: Expr | Block;
  span: SourceSpan;
}

export type Expr =
  | { kind: 'IntLiteral'; value: number; span: SourceSpan }
  | { kind: 'FloatLiteral'; value: number; span: SourceSpan }
  | { kind: 'BoolLiteral'; value: boolean; span: SourceSpan }
  | { kind: 'TextLiteral'; value: string; span: SourceSpan }
  | { kind: 'TemplateExpr'; parts: Array<string | Expr>; span: SourceSpan }
  | { kind: 'Identifier'; name: string; span: SourceSpan }
  | { kind: 'ListExpr'; elements: Expr[]; span: SourceSpan }
  | { kind: 'RecordInitExpr'; typeName: string; fields: Array<{ name: string; value: Expr }>; span: SourceSpan }
  | { kind: 'UnaryExpr'; op: '!' | '-'; operand: Expr; span: SourceSpan }
  | { kind: 'BinaryExpr'; op: string; left: Expr; right: Expr; span: SourceSpan }
  | { kind: 'MemberExpr'; object: Expr; property: string; span: SourceSpan }
  | { kind: 'IndexExpr'; object: Expr; index: Expr; span: SourceSpan }
  | { kind: 'CallExpr'; callee: Expr; args: Expr[]; span: SourceSpan }
  | { kind: 'AwaitExpr'; expr: Expr; span: SourceSpan }
  | { kind: 'TryExpr'; expr: Expr; span: SourceSpan }
  | { kind: 'OkExpr'; value: Expr; span: SourceSpan }
  | { kind: 'ErrExpr'; value: Expr; span: SourceSpan }
  | { kind: 'SomeExpr'; value: Expr; span: SourceSpan }
  | { kind: 'NoneExpr'; span: SourceSpan }
  | { kind: 'IfExpr'; condition: Expr; thenBlock: Block; elseBlock: Block; span: SourceSpan }
  | { kind: 'MatchExpr'; subject: Expr; arms: MatchArm[]; span: SourceSpan }
  | { kind: 'LambdaExpr'; isAsync: boolean; params: FnParam[]; body: Block | Expr; span: SourceSpan };
