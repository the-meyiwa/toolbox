import readline from 'node:readline/promises';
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
  getEffectiveDefaultRegistry,
  getLoomCacheDir,
  getLoomHomeDir,
  loadUserConfig,
  saveUserConfig,
} from './config';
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
import { createTerminalStyle } from './terminal';
import {
  LOOM_MIN_NODE_VERSION,
  LOOM_OFFICIAL_REGISTRY_URL,
  LOOM_OFFICIAL_WEBSITE_URL,
  LOOM_PACKAGE_NAME,
  LOOM_SPEC_VERSION,
  LOOM_VERSION,
} from './version';

export interface ExtendedCliIo extends CliIo {
  registryProvider?: RegistryProvider;
  loomHome?: string;
  interactive?: boolean;
}

const HELP_TEXT = `Loom Toolchain CLI v${LOOM_VERSION}

Usage:
  loom <command> [options]

Project Commands:
  new [name] [--template cli|library|app]     Create a new Loom project (default: cli)
  init [--template cli|library|app]           Initialize Loom in the current directory
  check [path] [--json] [--verify-lock]       Typecheck and validate a project or file
  build [path] [--target ...] [--out <dir>]   Compile to ES2022 JS or Toolbox .tbapp
  run [path] [-- <args...>]                   Compile and run a Loom program or file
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
  config <get|set|path>                       Inspect or update user-level Loom configuration

Global Options:
  --registry <dir|url>   Local registry directory or HTTPS registry URL
  --json                 Emit structured JSON output
  --no-color             Disable ANSI terminal colors
  --version, -v          Show Loom CLI and runtime version info
  --help, -h             Show this help message (or \`loom <command> --help\`)

Registry: ${LOOM_OFFICIAL_REGISTRY_URL}
Website:  ${LOOM_OFFICIAL_WEBSITE_URL}
`;

const COMMAND_HELP: Record<string, string> = {
  new: `Usage: loom new [name] [--template cli|script|library|app|toolbox]\n\nCreate a new Loom project directory with starter source, tests, project.loom, project.lock, .gitignore, and README.md.\nDefault template: cli (standalone runnable script).`,
  init: `Usage: loom init [--template cli|script|library|app|toolbox]\n\nInitialize a Loom project in the current directory without overwriting existing files.`,
  check: `Usage: loom check [path] [--target script|library|toolbox] [--verify-lock] [--json]\n\nTypecheck and validate a Loom project or single .loom file.`,
  build: `Usage: loom build [path] [--target script|library|toolbox] [--out <dir>] [--mode dev|prod] [--verify-lock] [--json]\n\nCompile a Loom project to portable ES2022 JS (+ source map) or a Toolbox .tbapp package.`,
  run: `Usage: loom run [path] [--verify-lock] [--json] [-- <args...>]\n\nCompile and execute a standalone Loom program or single .loom file.`,
  test: `Usage: loom test [files...] [--verify-lock] [--json]\n\nDiscover and execute std/test test suites.`,
  fmt: `Usage: loom fmt [paths...] [--check | --write]\n\nFormat Loom source files canonically.`,
  clean: `Usage: loom clean [path]\n\nRemove generated build artifacts (dist/).`,
  add: `Usage: loom add <package>[@range] [--registry <url|dir>] [--json]\n\nAdd a dependency to project.loom, verify integrity & signature, and update project.lock.`,
  remove: `Usage: loom remove <package> [--json]\n\nRemove a dependency from project.loom and update project.lock.`,
  install: `Usage: loom install [--verify-lock] [--registry <url|dir>] [--json]\n\nResolve, verify (SHA-256 + Ed25519), and install dependencies from project.loom / project.lock.`,
  update: `Usage: loom update [--registry <url|dir>] [--json]\n\nUpdate dependencies to the latest SemVer-satisfying versions and refresh project.lock.`,
  list: `Usage: loom list [--json]\n\nList installed dependencies recorded in project.lock.`,
  outdated: `Usage: loom outdated [--registry <url|dir>] [--json]\n\nCheck for newer compatible and latest versions in the registry.`,
  audit: `Usage: loom audit [--registry <url|dir>] [--json]\n\nAudit installed dependencies for security advisories, yanked versions, and revoked signing keys.`,
  login: `Usage: loom login --handle <handle> --secret <secret> [--registry <url>]\n\nAuthenticate with a Loom package registry and save an opaque token to user credentials (0600).`,
  logout: `Usage: loom logout [--registry <url>]\n\nRevoke the current registry session and remove the stored local token.`,
  whoami: `Usage: loom whoami [--registry <url>] [--json]\n\nDisplay the currently authenticated publisher for the target registry.`,
  search: `Usage: loom search <query> [--registry <url>] [--json]\n\nSearch published packages in the Loom Registry.`,
  info: `Usage: loom info <package> [--registry <url>] [--json]\n\nInspect package metadata, versions, publisher info, and security advisories.`,
  publish: `Usage: loom publish [--license MIT] [--key <fingerprint>] [--registry <url>] [--json]\n\nTypecheck, test, pack deterministically, sign with Ed25519, and publish the current package version.`,
  unpublish: `Usage: loom unpublish <package>@<version> [--reason <text>] [--registry <url>]\n\nYank a published version so new installs skip it while preserving audit metadata.`,
  deprecate: `Usage: loom deprecate <package> [--message <text>] [--registry <url>]\n\nMark a package as deprecated with an explanatory message.`,
  publisher: `Usage: loom publisher <create|keygen|keys|revoke-key> [args...]\n\nManage publisher accounts and Ed25519 signing keys.`,
  config: `Usage: loom config <get|set|path> [key] [value]\n\nInspect or update non-secret Loom user configuration (e.g. defaultRegistry, trustPolicy).`,
};

function normalizeTemplate(raw: string | undefined): ProjectTemplate | null {
  if (!raw || raw === 'cli' || raw === 'script') return 'cli';
  if (raw === 'library' || raw === 'lib') return 'library';
  if (raw === 'app' || raw === 'toolbox') return 'app';
  return null;
}

function parseArgs(argv: string[]): {
  positional: string[];
  flags: Map<string, string | boolean>;
  passthrough: string[];
} {
  const positional: string[] = [];
  const flags = new Map<string, string | boolean>();
  const passthrough: string[] = [];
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

  let inPassthrough = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (inPassthrough) {
      passthrough.push(arg);
      continue;
    }
    if (arg === '--') {
      inPassthrough = true;
      continue;
    }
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
  return { positional, flags, passthrough };
}

function getStringFlag(flags: Map<string, string | boolean>, key: string): string | undefined {
  const v = flags.get(key);
  return typeof v === 'string' ? v : undefined;
}

async function promptInteractiveProjectSetup(
  defaultTemplate: ProjectTemplate,
): Promise<{ name: string; template: ProjectTemplate } | null> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const name = (await rl.question('Project name (e.g. hello-world): ')).trim();
    if (!name) return null;
    const tplRaw = (await rl.question(`Template [cli/library/app] (${defaultTemplate}): `)).trim();
    const tpl = normalizeTemplate(tplRaw || defaultTemplate) ?? defaultTemplate;
    return { name, template: tpl };
  } finally {
    rl.close();
  }
}

function cmdVersion(json: boolean, loomHome: string | undefined, io: CliIo): CliCommandResult {
  const info = {
    name: LOOM_PACKAGE_NAME,
    version: LOOM_VERSION,
    specVersion: LOOM_SPEC_VERSION,
    minNodeVersion: LOOM_MIN_NODE_VERSION,
    nodeVersion: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    defaultRegistry: getEffectiveDefaultRegistry(loomHome),
    configDir: getLoomHomeDir(loomHome),
    cacheDir: getLoomCacheDir(loomHome),
  };
  if (json) {
    io.stdout(JSON.stringify(info, null, 2));
  } else {
    io.stdout(
      `loom ${info.version} (spec ${info.specVersion}, node v${info.nodeVersion}, ${info.platform}/${info.arch})`,
    );
  }
  return { exitCode: 0 };
}

function cmdConfig(
  sub: string,
  args: string[],
  loomHome: string | undefined,
  json: boolean,
  io: CliIo,
): CliCommandResult {
  if (!sub || sub === 'get') {
    const cfg = loadUserConfig(loomHome);
    const effectiveRegistry = getEffectiveDefaultRegistry(loomHome);
    const view = {
      configDir: getLoomHomeDir(loomHome),
      cacheDir: getLoomCacheDir(loomHome),
      defaultRegistry: effectiveRegistry,
      configuredRegistry: cfg.defaultRegistry,
      trustPolicy: cfg.trustPolicy,
      registries: cfg.registries,
    };
    if (json) {
      io.stdout(JSON.stringify(view, null, 2));
    } else if (args[0] === 'defaultRegistry') {
      io.stdout(effectiveRegistry);
    } else if (args[0] === 'trustPolicy') {
      io.stdout(cfg.trustPolicy);
    } else {
      io.stdout(`Config directory:  ${view.configDir}`);
      io.stdout(`Cache directory:   ${view.cacheDir}`);
      io.stdout(`Default registry:  ${view.defaultRegistry}`);
      io.stdout(`Trust policy:      ${view.trustPolicy}`);
    }
    return { exitCode: 0 };
  }

  if (sub === 'path') {
    io.stdout(getLoomHomeDir(loomHome));
    return { exitCode: 0 };
  }

  if (sub === 'set') {
    const key = args[0];
    const value = args[1];
    if (!key || !value) {
      io.stderr('Usage: loom config set <defaultRegistry|trustPolicy> <value>');
      return { exitCode: 1 };
    }
    const cfg = loadUserConfig(loomHome);
    if (key === 'defaultRegistry') {
      if (!/^https?:\/\//i.test(value)) {
        io.stderr('Error: defaultRegistry must be an http:// or https:// URL.');
        return { exitCode: 1 };
      }
      cfg.defaultRegistry = value.trim().replace(/\/+$/, '');
      saveUserConfig(cfg, loomHome);
      io.stdout(`Updated defaultRegistry -> ${cfg.defaultRegistry}`);
      return { exitCode: 0 };
    }
    if (key === 'trustPolicy') {
      if (value !== 'strict' && value !== 'warn-unsigned') {
        io.stderr('Error: trustPolicy must be "strict" or "warn-unsigned".');
        return { exitCode: 1 };
      }
      cfg.trustPolicy = value;
      saveUserConfig(cfg, loomHome);
      io.stdout(`Updated trustPolicy -> ${cfg.trustPolicy}`);
      return { exitCode: 0 };
    }
    io.stderr(`Unknown config key "${key}". Supported keys: defaultRegistry, trustPolicy.`);
    return { exitCode: 1 };
  }

  io.stderr(`Unknown config action "${sub}". Use: get, set, or path.`);
  return { exitCode: 1 };
}

export async function runLoomCli(
  argv: string[],
  io: ExtendedCliIo = {
    cwd: process.cwd(),
    stdout: (l) => console.log(l),
    stderr: (l) => console.error(l),
  },
): Promise<CliCommandResult> {
  const { positional, flags, passthrough } = parseArgs(argv);
  const cmd = positional[0];
  const rest = positional.slice(1);

  const json = Boolean(flags.get('--json'));
  const style = createTerminalStyle({ noColorFlag: Boolean(flags.get('--no-color')), json });

  // Global --version / -v / version
  if (!cmd && (flags.has('--version') || flags.has('-v'))) {
    return cmdVersion(json, io.loomHome, io);
  }
  if (cmd === 'version') {
    return cmdVersion(json, io.loomHome, io);
  }

  // Help handling (`loom`, `loom --help`, `loom help <cmd>`, `loom <cmd> --help`)
  if (!cmd || (cmd === 'help' && rest.length === 0)) {
    io.stdout(HELP_TEXT);
    return { exitCode: 0 };
  }
  if (cmd === 'help' && rest[0]) {
    const topic = COMMAND_HELP[rest[0]];
    if (topic) {
      io.stdout(topic);
      return { exitCode: 0 };
    }
    io.stderr(style.red(`Unknown help topic "${rest[0]}". Run \`loom --help\` for available commands.`));
    return { exitCode: 1 };
  }
  if (flags.has('--help') || flags.has('-h')) {
    io.stdout(COMMAND_HELP[cmd] ?? HELP_TEXT);
    return { exitCode: 0 };
  }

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
      const rawTpl = getStringFlag(flags, '--template');
      const tpl = normalizeTemplate(rawTpl);
      if (!tpl) {
        io.stderr(`Unknown template "${rawTpl}". Use: cli (default), library, or app.`);
        return { exitCode: 1 };
      }
      let projectName = rest[0] ?? '';
      let chosenTpl = tpl;
      const canPrompt =
        !projectName &&
        !flags.has('--yes') &&
        !flags.has('-y') &&
        (io.interactive ?? Boolean(process.stdin?.isTTY && process.stdout?.isTTY));
      if (canPrompt) {
        const answers = await promptInteractiveProjectSetup(tpl);
        if (!answers) {
          io.stderr('Aborted: project name is required.');
          return { exitCode: 1 };
        }
        projectName = answers.name;
        chosenTpl = answers.template;
      }
      return cmdNew(projectName, chosenTpl, io);
    }
    case 'init': {
      const rawTpl = getStringFlag(flags, '--template');
      const tpl = normalizeTemplate(rawTpl);
      if (!tpl) {
        io.stderr(`Unknown template "${rawTpl}". Use: cli (default), library, or app.`);
        return { exitCode: 1 };
      }
      return cmdInit(tpl, io);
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
      return cmdRun(rest[0], { registryDir, verifyLock, json, scriptArgs: passthrough }, io);
    case 'test':
      return cmdTest(rest, { json, registryDir, verifyLock }, io);
    case 'fmt':
      return cmdFmt(rest, { check: Boolean(flags.get('--check')), write: Boolean(flags.get('--write')) }, io);
    case 'clean':
      return cmdClean(rest[0], io);
    case 'config':
      return cmdConfig(rest[0] ?? 'get', rest.slice(1), io.loomHome, json, io);

    // Registry & Package Commands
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
      io.stderr(style.red(`Unknown command "${cmd}". Run \`loom --help\` for available commands.`));
      return { exitCode: 1 };
  }
}
