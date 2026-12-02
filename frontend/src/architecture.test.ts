import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBuilder, createIdResolver } from 'vite';
import { rolldown } from 'rolldown';
import { viteImportGlobPlugin } from 'rolldown/experimental';
import { parseSync, Visitor } from 'rolldown/utils';
import { API, SymbolFlags } from 'typescript/unstable/sync';
import { SyntaxKind } from 'typescript/unstable/ast';
import { afterAll, describe, expect, it } from 'vitest';

const sourceRoot = dirname(fileURLToPath(import.meta.url));
const globImport = 'import.meta.glob()';

async function browserResolver(root: string) {
  const builder = await createBuilder({ root: dirname(root), mode: 'production' });
  const client = builder.environments.client;
  const resolveId = createIdResolver(client.config, { isProduction: true });
  const resolveRequire = createIdResolver(client.config, { isProduction: true, isRequire: true });
  return (specifier: string, importer: string, isRequire = false) =>
    (isRequire ? resolveRequire : resolveId)(client, specifier, importer);
}

function readProject(root: string) {
  const sources: Record<string, string> = {};
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name)) continue;
    const path = join(entry.parentPath, entry.name);
    const file = './' + relative(root, path).split(sep).join('/');
    if (!isTestCode(file)) sources[file] = readFileSync(path, 'utf8');
  }
  return { root, sources, resolveId: browserResolver(root), uiGlobals: implicitUiDependencies(root, sources) };
}

function implicitUiDependencies(root: string, sources: Record<string, string>): Map<string, string> {
  const found = new Map<string, string>();
  const config = resolve(root, '../tsconfig.json');
  const api = new API({ cwd: dirname(config) });
  try {
    const project = api.updateSnapshot({ openProjects: [config] }).getProject(config);
    if (!project) throw new Error(`Cannot load TypeScript project at ${config}`);
    const candidates = Object.keys(sources).filter((file) =>
      /^\.\/(?:shared|features\/[^/]+\/(?:domain|application|infrastructure))\/.*\.ts$/.test(file),
    );
    for (const name of ['React', 'ReactDOM', 'ReactDOMServer']) {
      const symbol = project.checker.resolveName(name, SymbolFlags.Namespace | SymbolFlags.Alias);
      if (!symbol?.declarations.some((node) => node.kind === SyntaxKind.NamespaceExportDeclaration)) continue;
      for (const file of candidates) {
        if (project.checker.getReferencesToSymbolInFile(resolve(root, file), symbol).length > 0) found.set(file, name);
      }
    }
  } finally {
    api.close();
  }
  return found;
}

const project = readProject(sourceRoot);
const { sources } = project;

const allowedPackages = {
  application: new Map([['@tanstack/react-query', ['queryOptions', 'infiniteQueryOptions']]]),
  infrastructure: new Map<string, readonly string[]>(),
};

interface Dependency {
  path: string;
  names: readonly string[];
  isRequire?: boolean;
}

const everyExport = ['*'];

function parseDependencies(file: string, source: string) {
  const parsed = parseSync(file, source);
  expect(parsed.errors, file).toEqual([]);
  const imports: Dependency[] = [];
  let usesRequire = false;
  const visitor = new Visitor({
    Identifier: (node) => {
      if (node.name === 'require') usesRequire = true;
    },
    ImportDeclaration: (node) => {
      const names = node.specifiers.map((specifier) => {
        if (specifier.type === 'ImportDefaultSpecifier') return 'default';
        if (specifier.type === 'ImportNamespaceSpecifier') return '*';
        return exportName(specifier.imported);
      });
      imports.push({ path: node.source.value, names });
    },
    ExportNamedDeclaration: (node) => {
      if (node.source) {
        imports.push({ path: node.source.value, names: node.specifiers.map(({ local }) => exportName(local)) });
      }
    },
    ExportAllDeclaration: (node) => {
      imports.push({ path: node.source.value, names: everyExport });
    },
    TSImportType: (node) => {
      let name = node.qualifier;
      while (name?.type === 'TSQualifiedName') name = name.left;
      imports.push({ path: node.source.value, names: name ? [name.name] : everyExport });
    },
    TSExternalModuleReference: (node) => {
      imports.push({ path: node.expression.value, names: everyExport, isRequire: true });
    },
    MemberExpression: (node) => {
      if (node.object.type !== 'MetaProperty' || node.object.meta.name !== 'import') return;
      const property = node.property;
      if (
        (!node.computed && property.type === 'Identifier' && property.name === 'glob') ||
        (node.computed && property.type === 'Literal' && property.value === 'glob')
      ) {
        imports.push({ path: globImport, names: everyExport });
      }
    },
    ImportExpression: (node) => {
      if (node.source.type !== 'Literal' || typeof node.source.value !== 'string') {
        throw new Error(`${file}: imports must have a statically checkable path`);
      }
      imports.push({ path: node.source.value, names: everyExport });
    },
  });
  visitor.visit(parsed.program);
  return { imports, usesRequire };
}

async function dependencies(file: string, source: string, root: string): Promise<Dependency[]> {
  const parsed = parseDependencies(file, source);
  let imports = parsed.imports;
  if (!parsed.usesRequire && !imports.some((dependency) => dependency.path === globImport)) return imports;
  const required: Dependency[] = [];

  const entry = resolve(root, file);
  const bundle = await rolldown({
    input: entry,
    plugins: [
      {
        name: 'architecture-source',
        resolveId(id, importer, options) {
          if (!importer) return id === entry ? entry : null;
          if (options.kind === 'require-call') required.push({ path: id, names: everyExport, isRequire: true });
          return { id, external: true };
        },
        load: (id) => (id === entry ? source : null),
      },
      viteImportGlobPlugin({ root: dirname(root) }),
      {
        name: 'architecture-glob-imports',
        transform(code, id) {
          if (id === entry) imports = parseDependencies(file, code).imports;
        },
      },
    ],
  });
  try {
    await bundle.generate({});
  } finally {
    await bundle.close();
  }
  return [...imports, ...required];
}

function exportName(name: { type: 'Identifier'; name: string } | { type: 'Literal'; value: string }): string {
  return name.type === 'Literal' ? name.value : name.name;
}

async function violations(file: string, source: string, tree = project): Promise<string[]> {
  const feature = /^\.\/features\/([^/]+)\/(domain|application|infrastructure|presentation)\//.exec(file);
  const shared = file.startsWith('./shared/');
  if (file !== './main.tsx' && !file.startsWith('./app/') && !shared && !feature) {
    return [`${file}: production code must live in app, a feature layer or shared`];
  }
  if (feature?.[2] === 'domain' && !file.endsWith('.ts')) {
    return [`${file}: domain code must use .ts so the no-DOM compilation checks it`];
  }
  if ((feature?.[2] === 'application' || feature?.[2] === 'infrastructure') && !file.endsWith('.ts')) {
    return [`${file}: ${feature[2]} code must use .ts because JSX belongs in presentation`];
  }
  const uiGlobal = tree.uiGlobals.get(file);
  if (feature && uiGlobal) return [`${file} -> ${uiGlobal}`];
  const rejected = [];
  const layer = feature?.[2];
  for (const dependency of await dependencies(file, source, tree.root)) {
    const target = await importTarget(file, dependency, tree);
    if (dependency.path === globImport || violatesLayer(target, feature, shared)) {
      rejected.push(dependency.path);
    } else if (
      (layer === 'application' || layer === 'infrastructure') &&
      !(await innerLayerMayImport(target, dependency, allowedPackages[layer], tree))
    ) {
      rejected.push(dependency.path);
    }
  }
  return rejected.map((path) => `${file} -> ${path}`);
}

function violatesLayer(target: string, feature: RegExpExecArray | null, shared: boolean): boolean {
  if (isTestCode(target)) return true;
  const compositionRoot = target === '/app' || target.startsWith('/app/') || /^\/main(?:\.[jt]sx?)?$/.test(target);
  if (shared) return target.startsWith('/features/') || compositionRoot;
  if (!feature) return false;
  const [, featureName, layer] = feature;
  const targetFeature = /^\/features\/([^/]+)\/(domain|application|infrastructure|presentation)(\/|$)/.exec(target);
  const targetLayer = targetFeature?.[2];
  if (targetFeature && targetFeature[1] !== featureName && targetLayer !== 'application') return true;
  if (layer === 'domain') {
    const ownDomain = `/features/${featureName}/domain`;
    return target !== ownDomain && !target.startsWith(ownDomain + '/');
  }
  if (compositionRoot) return true;
  if (layer === 'application') return targetLayer === 'infrastructure' || targetLayer === 'presentation';
  return layer === 'presentation' ? targetLayer === 'infrastructure' : targetLayer === 'presentation';
}

async function innerLayerMayImport(
  target: string,
  dependency: Dependency,
  allowed: ReadonlyMap<string, readonly string[]>,
  project: ReturnType<typeof readProject>,
  checked = new Set<string>(),
): Promise<boolean> {
  if (modulePath(dependency.path) !== dependency.path) return false;
  if (!target.startsWith('/')) {
    const names = allowed.get(target);
    return names !== undefined && dependency.names.length > 0 && dependency.names.every((name) => names.includes(name));
  }

  const file = '.' + target;
  const source = project.sources[file];
  if (source === undefined || isTestCode(file) || !file.endsWith('.ts')) return false;
  if (project.uiGlobals.has(file)) return false;
  if (!target.startsWith('/shared/') || checked.has(file)) return true;
  checked.add(file);
  for (const next of await dependencies(file, source, project.root)) {
    const resolved = await importTarget(file, next, project);
    if (!(await innerLayerMayImport(resolved, next, allowed, project, checked))) return false;
  }
  return true;
}

function modulePath(specifier: string): string {
  const start = specifier.startsWith('#') ? 1 : 0;
  const suffix = specifier.slice(start).search(/[?#]/);
  return suffix === -1 ? specifier : specifier.slice(0, start + suffix);
}

async function importTarget(file: string, { path: specifier, isRequire }: Dependency, tree = project): Promise<string> {
  const local = specifier.startsWith('.') || specifier.startsWith('/');
  const path = modulePath(specifier);
  const importer = resolve(tree.root, file);
  const resolveId = await tree.resolveId;
  const resolved = await resolveId(path, importer, isRequire);
  if (!local) {
    if (!resolved) return specifier;
    const packageName = /^(?:@[^/]+\/)?[^/]+/.exec(specifier)?.[0];
    const installed = resolved.split('/node_modules/').at(-1);
    if (installed?.startsWith(packageName + '/')) return specifier;
  }
  const unresolved = path.startsWith('/') ? resolve(tree.root, '..', '.' + path) : resolve(dirname(importer), path);
  return (
    '/' +
    relative(tree.root, resolved ?? unresolved)
      .split(sep)
      .join('/')
  );
}

/** A feature may consume another feature's application API, but the dependencies must stay acyclic. */
async function featureCycles(production: [string, string][]): Promise<string[]> {
  const graph = new Map<string, Set<string>>();
  const featureName = (file: string) => /^\.?\/features\/([^/]+)\//.exec(file)?.[1];
  for (const [file, source] of production) {
    const from = featureName(file);
    if (!from) continue;
    const targets = graph.get(from) ?? new Set<string>();
    graph.set(from, targets);
    for (const dependency of await dependencies(file, source, project.root)) {
      const to = featureName(await importTarget(file, dependency));
      if (to && to !== from) targets.add(to);
    }
  }

  const checked = new Set<string>();
  const path: string[] = [];
  const cycles: string[] = [];
  function visit(feature: string) {
    const cycleStart = path.indexOf(feature);
    if (cycleStart !== -1) {
      cycles.push([...path.slice(cycleStart), feature].join(' -> '));
      return;
    }
    if (checked.has(feature)) return;
    path.push(feature);
    for (const target of graph.get(feature) ?? []) visit(target);
    path.pop();
    checked.add(feature);
  }
  for (const feature of graph.keys()) visit(feature);
  return cycles;
}

async function architectureViolations(modules: [string, string][]): Promise<string[]> {
  const layerViolations = await Promise.all(modules.map(([file, source]) => violations(file, source)));
  return [...layerViolations.flat(), ...(await featureCycles(modules))];
}

function isTestCode(file: string): boolean {
  const path = file.startsWith('./') ? file.slice(1) : file;
  return path === '/test' || path.startsWith('/test/') || /\.(test|spec)(\.[cm]?[jt]sx?)?$/.test(path);
}

describe('frontend architecture', () => {
  it('keeps search field and bulk selection row styling in shared UI', () => {
    const production = Object.entries(sources).filter(([file]) => !isTestCode(file));
    const searchOwners: string[] = [];
    for (const [file, source] of production) {
      if (!source.includes('search')) continue;
      const visitor = new Visitor({
        JSXAttribute(node) {
          if (
            node.name.type === 'JSXIdentifier' &&
            node.name.name === 'type' &&
            node.value?.type === 'Literal' &&
            node.value.value === 'search'
          ) {
            searchOwners.push(file);
          }
        },
      });
      visitor.visit(parseSync(file, source).program);
    }
    expect(searchOwners).toEqual(['./shared/ui/SearchField.tsx']);

    const rowOwners = production.filter(([, source]) => source.includes('bulk-selection-row')).map(([file]) => file);
    expect(rowOwners).toEqual(['./shared/ui/bulkSelectionStyles.ts']);
  });

  it('keeps the domain pure and wires adapters only at the application root', () => {
    const production = Object.entries(sources);
    expect(production.length).toBeGreaterThan(0);
    return expect(architectureViolations(production)).resolves.toEqual([]);
  });

  const fixtureDirectory = mkdtempSync(join(tmpdir(), 'revue-architecture-'));
  const fixtureRoot = join(fixtureDirectory, 'src');
  const fixtureFiles = {
    '../package.json': JSON.stringify({
      imports: {
        '#conditional': {
          require: './src/features/account/infrastructure/reader.ts',
          import: './src/features/account/application/commands.ts',
        },
        '#paths': './src/shared/navigation/paths.ts',
        '#screen': './src/features/account/presentation/Screen.tsx',
      },
    }),
    '../tsconfig.json': JSON.stringify({
      compilerOptions: { types: [], skipLibCheck: true },
      files: [join(dirname(fileURLToPath(import.meta.resolve('@types/react/package.json'))), 'index.d.ts')],
      include: ['src/**/*.ts'],
    }),
    './features/account/application/implicit.ts': 'export type View = React.ReactNode;',
    './features/account/infrastructure/reader.ts': 'export const read = String;',
    './features/account/infrastructure/local.ts':
      'namespace React { export type ReactNode = string; } export type View = React.ReactNode;',
    './shared/ui/view.ts': 'export type View = React.JSX.Element;',
    './features/account/domain/account.ts': 'export type AccountId = string;',
    './features/account/application/commands.ts': 'export interface AccountCommands {}',
    './features/account/presentation/Screen.tsx': 'export const Screen = () => <p />;',
    './features/account/application/extra.mts': "export { useEffect } from 'react';",
    './features/account/application/rules.generated.ts': 'export const key = 1;',
    './shared/navigation/paths.ts': "export const home = '/';",
    './shared/navigation/useHome.ts': "import { useState } from 'react';",
    './shared/navigation/index.ts': "export * from './useHome';",
    './shared/formatter/package.json': '{"main":"./plain.ts","browser":"./component.tsx"}',
    './features/account/application/remap/package.json': JSON.stringify({
      browser: { '@tanstack/react-query': '../../../../shared/ui/Notice.tsx' },
    }),
    './shared/safe-formatter/package.json': '{"main":"../formatter/component.tsx","browser":"../formatter/plain.ts"}',
    './shared/formatter/plain.ts': 'export const format = String;',
    './shared/formatter/component.tsx': 'export const format = () => <p />;',
    './shared/index.ts': "export * from './navigation';",
    './shared/http/request.ts': "import { home } from '../navigation/paths';",
    './shared/ui/Notice.tsx': 'export const Notice = () => <p />;',
    './shared/ui/theme.ts': "import './theme.css';",
    './shared/ui/glob.ts': "export const components = import.meta.glob('./*.tsx');",
    '../support/wrapper.ts': "export { useState } from 'react';",
  };
  for (const [file, source] of Object.entries(fixtureFiles)) {
    const path = resolve(fixtureRoot, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
  }
  const fixtures = readProject(fixtureRoot);

  it('detects framework imports, type imports and dynamic adapter imports', async () => {
    expect(
      await violations('./features/study/domain/example.ts', "import type { ReactNode } from 'react';"),
    ).toHaveLength(1);
    expect(
      await violations('./features/catalog/application/example.ts', "import('../infrastructure/http');"),
    ).toHaveLength(1);
    expect(await violations('./shared/example.ts', "export * from '../app/App';")).toHaveLength(1);
  });

  it.each([
    ['application', "type Client = import('../infrastructure/http').Client;"],
    ['presentation', "type Client = typeof import('../infrastructure/http');"],
    ['domain', "type Component = import('react').ReactNode;"],
  ])('checks inline type imports in a account %s layer', async (layer, source) => {
    expect(await violations(`./features/account/${layer}/example.ts`, source)).toHaveLength(1);
  });

  it('keeps HTTP adapters independent of presentation', async () => {
    expect(
      await violations('./features/account/infrastructure/http.ts', "import '../presentation/form';"),
    ).toHaveLength(1);
  });

  it('checks TypeScript import-equals declarations', async () => {
    expect(
      await violations('./features/account/domain/example.ts', "import type React = require('react');"),
    ).toHaveLength(1);
  });

  it.each(['application', 'infrastructure', 'presentation'])(
    'keeps the %s layer out of the browser entry point',
    async (layer) => {
      expect(await violations(`./features/account/${layer}/example.ts`, "import '../../../main';")).toHaveLength(1);
    },
  );

  it('rejects production files outside the declared architecture', async () => {
    expect(await violations('./accountClient.ts', 'export const value = 1;')).toHaveLength(1);
    expect(await violations('./features/account/client.ts', 'export const value = 1;')).toHaveLength(1);
  });

  it.each([
    ['domain', "import type { AccountId } from './account';"],
    ['application', "import type { AccountId } from '../domain/account';"],
    ['infrastructure', "import type { AccountCommands } from '../application/commands';"],
    ['presentation', "import type { AccountCommands } from '../application/commands';"],
  ])('allows inward dependencies in a account %s layer', async (layer, source) => {
    expect(await violations(`./features/account/${layer}/example.ts`, source, fixtures)).toEqual([]);
  });

  it('rejects imports that cannot be checked statically', async () => {
    await expect(violations('./features/account/presentation/form.ts', 'import(adapterPath);')).rejects.toThrow(
      'imports must have a statically checkable path',
    );
  });

  it.each(['application', 'presentation'])('keeps shared/%s independent of feature code', async (folder) => {
    expect(
      await violations(`./shared/${folder}/example.ts`, "import '../../features/catalog/application/publicContent';"),
    ).toHaveLength(1);
  });

  it.each([
    ['./features/account/presentation/form.ts', "import '../../../test/accountGateway';"],
    ['./app/example.ts', "import './example.test';"],
    ['./app/example.ts', "export * from './example.spec';"],
  ])('rejects production imports of excluded test code from %s', async (file, source) => {
    expect(await violations(file, source)).toHaveLength(1);
  });

  it('keeps domain files within the no-DOM TypeScript compilation', async () => {
    expect(
      await violations('./features/account/domain/clock.tsx', 'export const title = document.title;'),
    ).toHaveLength(1);
  });

  it('checks a shared glob even when only presentation consumes it', async () => {
    const source =
      "export const screens = import.meta.glob('../../features/account/presentation/*.tsx', { eager: true });";
    expect(await violations('./shared/ui/screens.ts', source, fixtures)).toHaveLength(1);
  });

  it('allows globs whose matched files stay inside the layer rules', async () => {
    const source = "export const paths = import.meta.glob('../navigation/paths.ts', { eager: true });";
    expect(await violations('./shared/ui/screens.ts', source, fixtures)).toEqual([]);
  });

  it('uses the browser entry for allowed shared code and remapped package imports', async () => {
    const file = './features/account/application/remap/example.ts';
    expect(await violations(file, "import '../../../../shared/safe-formatter';", fixtures)).toEqual([]);
    expect(await violations(file, "import { queryOptions } from '@tanstack/react-query';", fixtures)).toHaveLength(1);
  });

  it('checks bundled CommonJS imports using their require conditions', async () => {
    const file = './features/account/presentation/screen.cjs';
    expect(await violations(file, "module.exports = require('../infrastructure/reader');", fixtures)).toHaveLength(1);
    expect(await violations(file, "module.exports = require('../application/commands');", fixtures)).toEqual([]);
    expect(await violations(file, "module.exports = require('#conditional');", fixtures)).toHaveLength(1);
    expect(await violations(file, "import('#conditional');", fixtures)).toEqual([]);
    expect(
      await violations(file, "module.exports = (require) => require('../infrastructure/reader');", fixtures),
    ).toEqual([]);
  });

  it('checks package-import mappings against the resolved layer', async () => {
    const file = './features/account/application/example.ts';
    expect(await violations(file, "export * from '#paths';", fixtures)).toEqual([]);
    expect(await violations(file, "export * from '#screen';", fixtures)).toHaveLength(1);
    expect(await violations(file, "import '#paths?url';", fixtures)).toHaveLength(1);
  });

  it('checks ambient React types directly and through shared modules while allowing a local namespace', async () => {
    const implicit = './features/account/application/implicit.ts';
    const local = './features/account/infrastructure/local.ts';
    expect(await violations(implicit, fixtures.sources[implicit], fixtures)).toHaveLength(1);
    expect(await violations(local, fixtures.sources[local], fixtures)).toEqual([]);
    expect(await violations(local, "import '../../../shared/ui/view';", fixtures)).toHaveLength(1);
  });

  it('checks assets loaded by an inner-layer glob', async () => {
    const source = "export const urls = import.meta.glob('../../../shared/navigation/paths.ts', { query: '?url' });";
    expect(await violations('./features/account/application/example.ts', source, fixtures)).toHaveLength(1);
  });

  it('allows app composition in subfolders named after a feature layer', async () => {
    expect(
      await violations('./app/presentation/example.ts', "import '../../features/account/infrastructure/http';"),
    ).toEqual([]);
  });

  it.each([
    ['application', "import '../infrastructure';"],
    ['presentation', "import '../infrastructure';"],
    ['infrastructure', "import '../presentation';"],
    ['application', "import '../../../app';"],
  ])('checks directory index imports from the %s layer', async (layer, source) => {
    expect(await violations(`./features/account/${layer}/example.ts`, source)).toHaveLength(1);
  });

  it('allows a domain to import its own directory index', async () => {
    expect(
      await violations('./features/account/domain/example.ts', "import type { AccountId } from '../domain';"),
    ).toEqual([]);
  });
  it.each(['domain', 'infrastructure', 'presentation'])('rejects another feature’s %s internals', async (layer) => {
    expect(
      await violations('./features/study/presentation/example.ts', `import '../../catalog/${layer}';`),
    ).toHaveLength(1);
  });

  it('allows another feature’s application contract', async () => {
    expect(
      await violations(
        './features/study/presentation/example.ts',
        "import type { PublicContentReader } from '../../catalog/application/publicContent';",
      ),
    ).toEqual([]);
  });

  it('rejects a cycle through otherwise allowed application imports', async () => {
    expect(
      await featureCycles([
        ['./features/study/application/trial.ts', "import '../../catalog/application/publicContent';"],
        ['./features/catalog/application/publicContent.ts', "export * from '../../study/application/trial';"],
      ]),
    ).toEqual(['study -> catalog -> study']);
  });

  it('finds indirect feature cycles, including literal dynamic imports', async () => {
    expect(
      await featureCycles([
        ['./features/study/application/trial.ts', "import('../../catalog/application/publicContent');"],
        ['./features/catalog/application/publicContent.ts', "import '../../account/application/account';"],
        ['./features/account/application/account.ts', "import '../../study/application/trial';"],
      ]),
    ).toEqual(['study -> catalog -> account -> study']);
  });

  it('allows multiple features to use the same application API without a cycle', async () => {
    expect(
      await featureCycles([
        ['./features/study/application/trial.ts', "import '../../catalog/application/publicContent';"],
        ['./features/account/application/account.ts', "import '../../catalog/application/publicContent';"],
        ['./features/catalog/application/publicContent.ts', 'export type SetKey = string;'],
      ]),
    ).toEqual([]);
  });

  it.each([
    ['application', "import '@tanstack/react-query/package.json';"],
    ['application', "import { useQuery } from '@tanstack/react-query';"],
    ['application', "import { useEffect } from 'react';"],
    ['application', "import type { ReactNode } from 'react';"],
    ['application', "type Client = import('@tanstack/react-query').QueryClient;"],
    ['application', "export { useQuery } from '@tanstack/react-query';"],
    ['application', "export * from '@tanstack/react-query';"],
    ['infrastructure', "import { queryOptions } from '@tanstack/react-query';"],
    ['infrastructure', "import ky from 'ky';"],
  ])('rejects unlisted packages and names in the %s layer: %s', async (layer, source) => {
    expect(await violations(`./features/account/${layer}/example.ts`, source)).toHaveLength(1);
  });

  it.each(['./rules.generated', './rules.generated.js'])('resolves %s to its TypeScript source', async (path) => {
    expect(await violations('./features/account/application/example.ts', `import '${path}';`, fixtures)).toEqual([]);
  });

  it('discovers and rejects runnable files outside the allowed application extension', async () => {
    const file = './features/account/application/extra.mts';
    const results = await Promise.all(
      Object.entries(fixtures.sources).map(([path, source]) => violations(path, source, fixtures)),
    );
    expect(results.flat()).toContain(`${file}: application code must use .ts because JSX belongs in presentation`);
  });

  it('allows a qualified inline type import of a listed factory', async () => {
    expect(
      await violations(
        './features/catalog/application/example.ts',
        "type Factory = typeof import('@tanstack/react-query').queryOptions;",
      ),
    ).toEqual([]);
  });

  it('allows the query option factories that other features reuse', async () => {
    expect(
      await violations(
        './features/catalog/application/example.ts',
        "import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';",
      ),
    ).toEqual([]);
  });

  it.each([
    ['application', '../../../shared/formatter'],
    ['application', '../../../shared'],
    ['infrastructure', '../../../../support/wrapper'],
    ['application', '../../../shared/navigation/paths.ts?url'],
    ['application', '../../../shared/ui/glob'],
    ['application', '../../../shared/navigation/useHome'],
    ['application', '../../../shared/navigation'],
    ['infrastructure', '../../../shared/ui/Notice'],
    ['infrastructure', '../../../shared/ui/theme'],
  ])('rejects UI code that the %s layer reaches through %s', async (layer, path) => {
    expect(await violations(`./features/account/${layer}/example.ts`, `import '${path}';`, fixtures)).toHaveLength(1);
  });

  it('allows UI-free shared code in inner layers and any shared code in presentation', async () => {
    expect(
      await violations(
        './features/account/infrastructure/example.ts',
        "import '../../../shared/http/request';",
        fixtures,
      ),
    ).toEqual([]);
    expect(
      await violations('./features/account/presentation/example.ts', "import '../../../shared/navigation';", fixtures),
    ).toEqual([]);
  });

  it.each([
    ['application', "import './styles.css';"],
    ['infrastructure', "import rules from '../domain/rules.json';"],
    ['application', "import help from './help.md?raw';"],
  ])('rejects files other than TypeScript modules in the %s layer: %s', async (layer, source) => {
    expect(await violations(`./features/account/${layer}/example.ts`, source)).toHaveLength(1);
  });

  it.each(['application', 'infrastructure'])('keeps JSX out of the %s layer', async (layer) => {
    expect(await violations(`./features/account/${layer}/example.tsx`, 'export const value = 1;')).toHaveLength(1);
  });

  afterAll(() => rmSync(fixtureDirectory, { recursive: true, force: true }));
});
