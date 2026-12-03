import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ResolverFactory } from 'rolldown/experimental';
import { parseSync, Visitor } from 'rolldown/utils';
import { afterAll, describe, expect, it } from 'vitest';

const sourceRoot = dirname(fileURLToPath(import.meta.url));
const moduleResolver = new ResolverFactory({
  extensions: ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'],
  extensionAlias: {
    '.js': ['.js', '.ts', '.tsx'],
    '.jsx': ['.jsx', '.tsx'],
    '.mjs': ['.mjs', '.mts'],
    '.cjs': ['.cjs', '.cts'],
  },
});

function readProject(root: string) {
  const modules = new Map<string, string>();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name)) continue;
    const path = join(entry.parentPath, entry.name);
    const file = './' + relative(root, path).split(sep).join('/');
    if (!isTestCode(file)) modules.set(file, readFileSync(path, 'utf8'));
  }
  return { root, modules };
}

const production = readProject(sourceRoot);

const allowedPackages = {
  application: new Map([['@tanstack/react-query', ['queryOptions', 'infiniteQueryOptions']]]),
  infrastructure: new Map<string, readonly string[]>(),
};

interface Dependency {
  path: string;
  names: readonly string[];
}

const everyExport = ['*'];

function dependencies(file: string, source: string): Dependency[] {
  const parsed = parseSync(file, source);
  expect(parsed.errors, file).toEqual([]);
  const result: Dependency[] = [];
  const visitor = new Visitor({
    ImportDeclaration: (node) => {
      const names = node.specifiers.map((specifier) => {
        if (specifier.type === 'ImportDefaultSpecifier') return 'default';
        if (specifier.type === 'ImportNamespaceSpecifier') return '*';
        return exportName(specifier.imported);
      });
      result.push({ path: node.source.value, names });
    },
    ExportNamedDeclaration: (node) => {
      if (node.source) {
        result.push({ path: node.source.value, names: node.specifiers.map(({ local }) => exportName(local)) });
      }
    },
    ExportAllDeclaration: (node) => {
      result.push({ path: node.source.value, names: everyExport });
    },
    TSImportType: (node) => {
      let name = node.qualifier;
      while (name?.type === 'TSQualifiedName') name = name.left;
      result.push({ path: node.source.value, names: name ? [name.name] : everyExport });
    },
    TSExternalModuleReference: (node) => {
      result.push({ path: node.expression.value, names: everyExport });
    },
    MemberExpression: (node) => {
      if (node.object.type !== 'MetaProperty' || node.object.meta.name !== 'import') return;
      const property = node.property;
      if (
        (!node.computed && property.type === 'Identifier' && property.name === 'glob') ||
        (node.computed && property.type === 'Literal' && property.value === 'glob')
      ) {
        result.push({ path: 'import.meta.glob()', names: everyExport });
      }
    },
    ImportExpression: (node) => {
      if (node.source.type !== 'Literal' || typeof node.source.value !== 'string') {
        throw new Error(`${file}: imports must have a statically checkable path`);
      }
      result.push({ path: node.source.value, names: everyExport });
    },
  });
  visitor.visit(parsed.program);
  return result;
}

function exportName(name: { type: 'Identifier'; name: string } | { type: 'Literal'; value: string }): string {
  return name.type === 'Literal' ? name.value : name.name;
}

function violations(file: string, source: string, project = production): string[] {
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
  return dependencies(file, source)
    .filter((dependency) => {
      const target = importTarget(file, dependency.path, project.root);
      const targetFeature = /^\/features\/([^/]+)\/(domain|application|infrastructure|presentation)(\/|$)/.exec(target);
      const targetLayer = targetFeature?.[2];
      const compositionRoot = target === '/app' || target.startsWith('/app/') || /^\/main(?:\.[jt]sx?)?$/.test(target);
      if (isTestCode(target)) return true;
      if (shared) return target.startsWith('/features/') || compositionRoot;
      if (!feature) return false;
      const [, featureName, layer] = feature;
      if (targetFeature && targetFeature[1] !== featureName && targetLayer !== 'application') return true;
      if (
        (layer === 'application' || layer === 'infrastructure') &&
        !innerLayerMayImport(target, dependency, allowedPackages[layer], project)
      ) {
        return true;
      }
      if (layer === 'domain') {
        const ownDomain = `/features/${featureName}/domain/`;
        return target !== ownDomain.slice(0, -1) && !target.startsWith(ownDomain);
      }
      if (layer === 'application') {
        return targetLayer === 'infrastructure' || targetLayer === 'presentation' || compositionRoot;
      }
      if (layer === 'presentation') {
        return targetLayer === 'infrastructure' || compositionRoot;
      }
      if (layer === 'infrastructure') {
        return targetLayer === 'presentation' || compositionRoot;
      }
      return false;
    })
    .map((dependency) => `${file} -> ${dependency.path}`);
}

function innerLayerMayImport(
  target: string,
  dependency: Dependency,
  allowed: ReadonlyMap<string, readonly string[]>,
  project: ReturnType<typeof readProject>,
  checked = new Set<string>(),
): boolean {
  if (/[?#]/.test(dependency.path)) return false;
  if (!target.startsWith('/')) {
    const names = allowed.get(target);
    return names !== undefined && dependency.names.length > 0 && dependency.names.every((name) => names.includes(name));
  }

  const file = '.' + target;
  const source = project.modules.get(file);
  if (source === undefined || !file.endsWith('.ts')) return false;
  if (!target.startsWith('/shared/') || checked.has(file)) return true;
  checked.add(file);
  return dependencies(file, source).every((next) =>
    innerLayerMayImport(importTarget(file, next.path, project.root), next, allowed, project, checked),
  );
}

function importTarget(file: string, specifier: string, root = sourceRoot): string {
  if (!specifier.startsWith('.') && !specifier.startsWith('/')) return specifier;
  const path = specifier.split(/[?#]/, 1)[0];
  const directory = dirname(resolve(root, file));
  const request = path.startsWith('/') ? resolve(root, '..', '.' + path) : path;
  const resolved = moduleResolver.sync(directory, request).path ?? resolve(directory, request);
  return '/' + relative(root, resolved).split(sep).join('/');
}

/** A feature may consume another feature's application API, but the dependencies must stay acyclic. */
function featureCycles(production: [string, string][]): string[] {
  const graph = new Map<string, Set<string>>();
  const featureName = (file: string) => /^\.?\/features\/([^/]+)\//.exec(file)?.[1];
  for (const [file, source] of production) {
    const from = featureName(file);
    if (!from) continue;
    const targets = graph.get(from) ?? new Set<string>();
    graph.set(from, targets);
    for (const dependency of dependencies(file, source)) {
      const to = featureName(importTarget(file, dependency.path));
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

function isTestCode(file: string): boolean {
  const path = file.startsWith('./') ? file.slice(1) : file;
  return path === '/test' || path.startsWith('/test/') || /\.(test|spec)(\.[cm]?[jt]sx?)?$/.test(path);
}

describe('frontend architecture', () => {
  const fixtureDirectory = mkdtempSync(join(tmpdir(), 'revue-architecture-'));
  afterAll(() => rmSync(fixtureDirectory, { recursive: true, force: true }));
  const fixtureRoot = join(fixtureDirectory, 'src');
  const fixtureFiles = {
    './features/account/domain/account.ts': 'export type AccountId = string;',
    './features/account/application/commands.ts': 'export interface AccountCommands {}',
    './features/account/application/extra.mts': "export { useEffect } from 'react';",
    './features/account/application/rules.generated.ts': 'export const key = 1;',
    './shared/navigation/paths.ts': "export const home = '/';",
    './shared/navigation/useHome.ts': "import { useState } from 'react';",
    './shared/navigation/index.ts': "export * from './useHome';",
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

  it('keeps the domain pure and wires adapters only at the application root', () => {
    const modules = [...production.modules];
    expect(modules.length).toBeGreaterThan(0);
    expect(modules.flatMap(([file, source]) => violations(file, source))).toEqual([]);
    expect(featureCycles(modules)).toEqual([]);
  });

  it('detects framework imports, type imports and dynamic adapter imports', () => {
    expect(violations('./features/study/domain/example.ts', "import type { ReactNode } from 'react';")).toHaveLength(1);
    expect(violations('./features/catalog/application/example.ts', "import('../infrastructure/http');")).toHaveLength(
      1,
    );
    expect(violations('./shared/example.ts', "export * from '../app/App';")).toHaveLength(1);
  });

  it.each([
    ['application', "type Client = import('../infrastructure/http').Client;"],
    ['presentation', "type Client = typeof import('../infrastructure/http');"],
    ['domain', "type Component = import('react').ReactNode;"],
  ])('checks inline type imports in a account %s layer', (layer, source) => {
    expect(violations(`./features/account/${layer}/example.ts`, source)).toHaveLength(1);
  });

  it('keeps HTTP adapters independent of presentation', () => {
    expect(violations('./features/account/infrastructure/http.ts', "import '../presentation/form';")).toHaveLength(1);
  });

  it('checks TypeScript import-equals declarations', () => {
    expect(violations('./features/account/domain/example.ts', "import type React = require('react');")).toHaveLength(1);
  });

  it.each(['application', 'infrastructure', 'presentation'])(
    'keeps the %s layer out of the browser entry point',
    (layer) => {
      expect(violations(`./features/account/${layer}/example.ts`, "import '../../../main';")).toHaveLength(1);
    },
  );

  it('rejects production files outside the declared architecture', () => {
    expect(violations('./accountClient.ts', 'export const value = 1;')).toHaveLength(1);
    expect(violations('./features/account/client.ts', 'export const value = 1;')).toHaveLength(1);
  });

  it.each([
    ['domain', "import type { AccountId } from './account';"],
    ['application', "import type { AccountId } from '../domain/account';"],
    ['infrastructure', "import type { AccountCommands } from '../application/commands';"],
    ['presentation', "import type { AccountCommands } from '../application/commands';"],
  ])('allows inward dependencies in a account %s layer', (layer, source) => {
    expect(violations(`./features/account/${layer}/example.ts`, source, fixtures)).toEqual([]);
  });

  it('rejects imports that cannot be checked statically', () => {
    expect(() => violations('./features/account/presentation/form.ts', 'import(adapterPath);')).toThrow(
      'imports must have a statically checkable path',
    );
  });

  it.each(['application', 'presentation'])('keeps shared/%s independent of feature code', (folder) => {
    expect(
      violations(`./shared/${folder}/example.ts`, "import '../../features/catalog/application/publicContent';"),
    ).toHaveLength(1);
  });

  it.each([
    ['./features/account/presentation/form.ts', "import '../../../test/accountGateway';"],
    ['./app/example.ts', "import './example.test';"],
    ['./app/example.ts', "export * from './example.spec';"],
  ])('rejects production imports of excluded test code from %s', (file, source) => {
    expect(violations(file, source)).toHaveLength(1);
  });

  it('keeps domain files within the no-DOM TypeScript compilation', () => {
    expect(violations('./features/account/domain/clock.tsx', 'export const title = document.title;')).toHaveLength(1);
  });

  it('allows app composition in subfolders named after a feature layer', () => {
    expect(violations('./app/presentation/example.ts', "import '../../features/account/infrastructure/http';")).toEqual(
      [],
    );
  });

  it.each([
    ['application', "import '../infrastructure';"],
    ['presentation', "import '../infrastructure';"],
    ['infrastructure', "import '../presentation';"],
    ['application', "import '../../../app';"],
  ])('checks directory index imports from the %s layer', (layer, source) => {
    expect(violations(`./features/account/${layer}/example.ts`, source)).toHaveLength(1);
  });

  it('allows a domain to import its own directory index', () => {
    expect(violations('./features/account/domain/example.ts', "import type { AccountId } from '../domain';")).toEqual(
      [],
    );
  });
  it.each(['domain', 'infrastructure', 'presentation'])('rejects another feature’s %s internals', (layer) => {
    expect(violations('./features/study/presentation/example.ts', `import '../../catalog/${layer}';`)).toHaveLength(1);
  });

  it('allows another feature’s application contract', () => {
    expect(
      violations(
        './features/study/presentation/example.ts',
        "import type { PublicContentReader } from '../../catalog/application/publicContent';",
      ),
    ).toEqual([]);
  });

  it('rejects a cycle through otherwise allowed application imports', () => {
    expect(
      featureCycles([
        ['./features/study/application/trial.ts', "import '../../catalog/application/publicContent';"],
        ['./features/catalog/application/publicContent.ts', "export * from '../../study/application/trial';"],
      ]),
    ).toEqual(['study -> catalog -> study']);
  });

  it('finds indirect feature cycles, including literal dynamic imports', () => {
    expect(
      featureCycles([
        ['./features/study/application/trial.ts', "import('../../catalog/application/publicContent');"],
        ['./features/catalog/application/publicContent.ts', "import '../../account/application/account';"],
        ['./features/account/application/account.ts', "import '../../study/application/trial';"],
      ]),
    ).toEqual(['study -> catalog -> account -> study']);
  });

  it('allows multiple features to use the same application API without a cycle', () => {
    expect(
      featureCycles([
        ['./features/study/application/trial.ts', "import '../../catalog/application/publicContent';"],
        ['./features/account/application/account.ts', "import '../../catalog/application/publicContent';"],
        ['./features/catalog/application/publicContent.ts', 'export type SetKey = string;'],
      ]),
    ).toEqual([]);
  });

  it.each([
    ['application', "import '@tanstack/react-query/package.json';"],
    ['application', "const modules = import.meta.glob('./*.tsx');"],
    ['application', "import { useQuery } from '@tanstack/react-query';"],
    ['application', "import { useEffect } from 'react';"],
    ['application', "import type { ReactNode } from 'react';"],
    ['application', "type Client = import('@tanstack/react-query').QueryClient;"],
    ['application', "export { useQuery } from '@tanstack/react-query';"],
    ['application', "export * from '@tanstack/react-query';"],
    ['infrastructure', "import { queryOptions } from '@tanstack/react-query';"],
    ['infrastructure', "import ky from 'ky';"],
  ])('rejects unlisted packages and names in the %s layer: %s', (layer, source) => {
    expect(violations(`./features/account/${layer}/example.ts`, source)).toHaveLength(1);
  });

  it.each(['./rules.generated', './rules.generated.js'])('resolves %s to its TypeScript source', (path) => {
    expect(violations('./features/account/application/example.ts', `import '${path}';`, fixtures)).toEqual([]);
  });

  it('discovers and rejects runnable files outside the allowed application extension', () => {
    const file = './features/account/application/extra.mts';
    expect([...fixtures.modules].flatMap(([path, source]) => violations(path, source, fixtures))).toContain(
      `${file}: application code must use .ts because JSX belongs in presentation`,
    );
  });

  it('allows a qualified inline type import of a listed factory', () => {
    expect(
      violations(
        './features/catalog/application/example.ts',
        "type Factory = typeof import('@tanstack/react-query').queryOptions;",
      ),
    ).toEqual([]);
  });

  it('allows the query option factories that other features reuse', () => {
    expect(
      violations(
        './features/catalog/application/example.ts',
        "import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';",
      ),
    ).toEqual([]);
  });

  it.each([
    ['application', '../../../shared'],
    ['infrastructure', '../../../../support/wrapper'],
    ['application', '../../../shared/navigation/paths.ts?url'],
    ['application', '../../../shared/ui/glob'],
    ['application', '../../../shared/navigation/useHome'],
    ['application', '../../../shared/navigation'],
    ['infrastructure', '../../../shared/ui/Notice'],
    ['infrastructure', '../../../shared/ui/theme'],
  ])('rejects UI code that the %s layer reaches through %s', (layer, path) => {
    expect(violations(`./features/account/${layer}/example.ts`, `import '${path}';`, fixtures)).toHaveLength(1);
  });

  it('allows UI-free shared code in inner layers and any shared code in presentation', () => {
    expect(
      violations('./features/account/infrastructure/example.ts', "import '../../../shared/http/request';", fixtures),
    ).toEqual([]);
    expect(
      violations('./features/account/presentation/example.ts', "import '../../../shared/navigation';", fixtures),
    ).toEqual([]);
  });

  it.each([
    ['application', "import './styles.css';"],
    ['infrastructure', "import rules from '../domain/rules.json';"],
    ['application', "import help from './help.md?raw';"],
  ])('rejects files other than TypeScript modules in the %s layer: %s', (layer, source) => {
    expect(violations(`./features/account/${layer}/example.ts`, source)).toHaveLength(1);
  });

  it.each(['application', 'infrastructure'])('keeps JSX out of the %s layer', (layer) => {
    expect(violations(`./features/account/${layer}/example.tsx`, 'export const value = 1;')).toHaveLength(1);
  });
});
