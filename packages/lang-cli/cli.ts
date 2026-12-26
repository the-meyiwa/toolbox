import type { RegistryProvider } from '../lang-registry/provider';
import {
  cmdBuild,
  cmdCheck,
  cmdClean,
  cmdFmt,
  cmdInit,
  cmdNew,
  cmdRun,
  cmdTest,
  type CliCommandResult,
  type CliIo,
  type ProjectTemplate,
} from './commands';
import {
  cmdAdd,
  cmdAudit,
  cmdDeprecate,
  cmdInfo,
  cmdInstall,
  cmdList,
  cmdLogin,
  cmdLogout,
  cmdOutdated,
  cmdPublish,
  cmdPublisher,
  cmdRemove,
  cmdSearch,
  cmdUnpublish,
  cmdWhoami,
} from './registry-commands';

export interface ExtendedCliIo extends CliIo {
  registryProvider?: RegistryProvider;
  loomHome?: string;
}

const HELP_TEXT = `Loom Toolchain CLI (Phase 5)

Usage:
  loom <command> [options]

Project Commands:
  new <name> [--template app|library|cli]     Create a new Loom project
  init [--template app|library|cli]           Initialize Loom in the current directory
  check [path] [--json] [--verify-lock]       Typecheck and validate a project or file
  build [path] [--target ...] [--out <dir>]   Compile to .tbapp or portable ES2022 JS
  run [path]                                  Run a portable script or prepare Toolbox preview
  test [files...] [--json]                    Discover and execute std/test test suites
  fmt [paths...] [--check | --write]          Format Loom source files canonically
  clean [path]                                Remove generated build artifacts (dist/)

Registry & Package Commands:
  login --handle <h> --secret <s>             Authenticate with a Loom package registry
  logout                                      End session and clear stored token
  whoami                                      Show current authenticated publisher
  search <query>                              Search published packages
  info <package>                              Inspect package metadata, versions & advisories
  add <package>[@range]                       Add dependency to project.loom & install
  remove <package>                            Remove dependency from project.loom & project.lock
  install [--verify-lock]                     Resolve, verify (SHA-256 + Ed25519) & install dependencies
  update                                      Update dependencies to latest satisfying versions
  list                                        List installed packages from project.lock
  outdated                                    Check for newer compatible & latest versions
  audit                                       Check advisories, yanked versions & key revocations
  publish [--license MIT]                     Check, test, pack, sign (Ed25519) & publish version
  unpublish <pkg>@<version> [--reason ...]    Yank a published version (preserves metadata)
  deprecate <pkg> [--message ...]             Mark a package as deprecated
  publisher <create|keygen|keys|revoke-key>   Manage publisher identity & Ed25519 signing keys

Global Options:
  --registry <dir|url>   Local registry directory or HTTPS registry URL
  --json                 Emit structured JSON output
  --help, -h             Show this help message
`;

function parseArgs(argv: string[]): { positional: string[]; flags: Map<string, string | boolean> } {
  const positional: string[] = [];
  const flags = new Map<string, string | boolean>();
  const valueFlags = new Set([
    '--template',
    '--target',
    '--out',
    '--mode',
    '--registry',
    '--handle',
    '--secret',
    '--license',
    '--key',
    '--reason',
    '--message',
    '--label',
    '--name',
    '--bio',
  ]);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith('--') && arg.includes('=')) {
      const eq = arg.indexOf('=');
      flags.set(arg.slice(0, eq), arg.slice(eq + 1));
    } else if (valueFlags.has(arg) && i + 1 < argv.length) {
      flags.set(arg, argv[++i]!);
    } else if (arg.startsWith('-')) {
      flags.set(arg, true);
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function getStringFlag(flags: Map<string, string | boolean>, key: string): string | undefined {
  const v = flags.get(key);
  return typeof v === 'string' ? v : undefined;
}

export async function runLoomCli(
  argv: string[],
  io: ExtendedCliIo = {
    cwd: process.cwd(),
    stdout: (l) => console.log(l),
    stderr: (l) => console.error(l),
  },
): Promise<CliCommandResult> {
  const { positional, flags } = parseArgs(argv);
  const cmd = positional[0];
  const rest = positional.slice(1);

  if (!cmd || cmd === 'help' || flags.has('--help') || flags.has('-h')) {
    io.stdout(HELP_TEXT);
    return { exitCode: 0 };
  }

  const json = Boolean(flags.get('--json'));
  const registryArg = getStringFlag(flags, '--registry');
  const isRemoteUrl = Boolean(registryArg && /^https?:\/\//i.test(registryArg));
  const registryDir = registryArg && !isRemoteUrl ? registryArg : undefined;
  const registryUrl = registryArg && isRemoteUrl ? registryArg : undefined;
  const verifyLock = Boolean(flags.get('--verify-lock'));

  const regCtx = {
    registryUrl,
    registryDir,
    provider: io.registryProvider,
    loomHome: io.loomHome,
    json,
  };

  switch (cmd) {
    case 'new': {
      const rawTpl = getStringFlag(flags, '--template') ?? 'app';
      if (!['app', 'library', 'cli'].includes(rawTpl)) {
        io.stderr(`Unknown template "${rawTpl}". Use: app, library, or cli.`);
        return { exitCode: 1 };
      }
      return cmdNew(rest[0] ?? '', rawTpl as ProjectTemplate, io);
    }
    case 'init': {
      const rawTpl = getStringFlag(flags, '--template') ?? 'app';
      if (!['app', 'library', 'cli'].includes(rawTpl)) {
        io.stderr(`Unknown template "${rawTpl}". Use: app, library, or cli.`);
        return { exitCode: 1 };
      }
      return cmdInit(rawTpl as ProjectTemplate, io);
    }
    case 'check':
      return cmdCheck(
        rest[0],
        {
          json,
          registryDir,
          verifyLock,
          targetOverride: getStringFlag(flags, '--target'),
        },
        io,
      );
    case 'build': {
      const modeRaw = getStringFlag(flags, '--mode');
      const mode = modeRaw === 'dev' ? 'dev' : 'prod';
      return cmdBuild(
        rest[0],
        {
          targetOverride: getStringFlag(flags, '--target'),
          outDir: getStringFlag(flags, '--out'),
          mode,
          json,
          registryDir,
          verifyLock,
        },
        io,
      );
    }
    case 'run':
      return cmdRun(rest[0], { registryDir, verifyLock }, io);
    case 'test':
      return cmdTest(rest, { json, registryDir, verifyLock }, io);
    case 'fmt':
      return cmdFmt(rest, { check: Boolean(flags.get('--check')), write: Boolean(flags.get('--write')) }, io);
    case 'clean':
      return cmdClean(rest[0], io);

    // Phase 5 Registry & Package Commands
    case 'login':
      return cmdLogin(
        { handle: getStringFlag(flags, '--handle') ?? rest[0], secret: getStringFlag(flags, '--secret') ?? rest[1] },
        regCtx,
        io,
      );
    case 'logout':
      return cmdLogout(regCtx, io);
    case 'whoami':
      return cmdWhoami(regCtx, io);
    case 'search':
      return cmdSearch(rest.join(' '), regCtx, io);
    case 'info':
      return cmdInfo(rest[0] ?? '', regCtx, io);
    case 'add':
      return cmdAdd(rest[0] ?? '', regCtx, io);
    case 'remove':
      return cmdRemove(rest[0] ?? '', regCtx, io);
    case 'install':
      return cmdInstall({ verifyLock, update: false }, regCtx, io);
    case 'update':
      return cmdInstall({ verifyLock: false, update: true }, regCtx, io);
    case 'list':
      return cmdList(regCtx, io);
    case 'outdated':
      return cmdOutdated(regCtx, io);
    case 'audit':
      return cmdAudit(regCtx, io);
    case 'publish':
      return cmdPublish(
        { license: getStringFlag(flags, '--license'), keyFingerprint: getStringFlag(flags, '--key') },
        regCtx,
        io,
      );
    case 'unpublish':
      return cmdUnpublish(rest[0] ?? '', { reason: getStringFlag(flags, '--reason') }, regCtx, io);
    case 'deprecate':
      return cmdDeprecate(rest[0] ?? '', { message: getStringFlag(flags, '--message') }, regCtx, io);
    case 'publisher':
      return cmdPublisher(
        rest[0] ?? '',
        rest.slice(1),
        {
          name: getStringFlag(flags, '--name'),
          secret: getStringFlag(flags, '--secret'),
          label: getStringFlag(flags, '--label'),
          reason: getStringFlag(flags, '--reason'),
          bio: getStringFlag(flags, '--bio'),
        },
        regCtx,
        io,
      );
    default:
      io.stderr(`Unknown command "${cmd}". Run \`loom --help\` for available commands.`);
      return { exitCode: 1 };
  }
}
