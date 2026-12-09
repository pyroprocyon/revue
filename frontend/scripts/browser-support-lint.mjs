import bcd from '@mdn/browser-compat-data' with { type: 'json' };
import supportedBrowsers from '../supported-browsers.json' with { type: 'json' };

const GLOBAL_INSTANCES = {
  window: 'Window',
  document: 'Document',
  navigator: 'Navigator',
  history: 'History',
  location: 'Location',
  screen: 'Screen',
  performance: 'Performance',
  visualViewport: 'VisualViewport',
  crypto: 'Crypto',
  localStorage: 'Storage',
  sessionStorage: 'Storage',
  customElements: 'CustomElementRegistry',
};
const KEYBOARD_HINT_ATTRIBUTES = new Set(['autocapitalize', 'autocorrect', 'enterkeyhint', 'inputmode', 'spellcheck']);
const TYPE_ONLY_WRAPPERS = new Set([
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

function compatAt(path) {
  let entry = bcd;
  for (const key of path) entry = entry?.[key];
  return entry?.__compat;
}

const VERSION = /^≤?\d+(\.\d+)*$/;

function versionParts(version) {
  if (!VERSION.test(version)) throw new Error(`Can't compare browser version "${version}"`);
  return version.replace('≤', '').split('.').map(Number);
}

function atOrBefore(version, limit) {
  const [parts, limitParts] = [versionParts(version), versionParts(limit)];
  for (let index = 0; index < Math.max(parts.length, limitParts.length); index += 1) {
    const difference = (parts[index] ?? 0) - (limitParts[index] ?? 0);
    if (difference !== 0) return difference < 0;
  }
  return true;
}

function supportsFromVersionOn(statement, version) {
  const { version_added: added } = statement;
  if (statement.flags || statement.prefix || statement.alternative_name || statement.partial_implementation)
    return false;
  if (statement.version_removed || added === false || added === 'preview') return false;
  return atOrBefore(added, version);
}

function supportedFrom(compat, browser, version) {
  const statements = [compat.support[browser]].flat();
  return statements.some((statement) => supportsFromVersionOn(statement, version));
}

function knownBrowsers(browsers) {
  for (const browser of Object.keys(browsers)) {
    if (!bcd.browsers[browser]) throw new Error(`MDN has no browser named "${browser}"`);
  }
  return browsers;
}

function isGlobal(context, identifier) {
  const scope = context.sourceCode.getScope(identifier);
  const reference = scope.references.find((item) => item.identifier === identifier);
  return reference !== undefined && (reference.resolved === null || reference.resolved.defs.length === 0);
}

function isFeatureCheck(node) {
  const { parent } = node;
  switch (parent.type) {
    case 'UnaryExpression':
      return parent.operator === 'typeof' || parent.operator === '!';
    case 'IfStatement':
    case 'ConditionalExpression':
      return parent.test === node;
    case 'LogicalExpression':
      return parent.left === node;
    default:
      return false;
  }
}

function withoutTypeOnlyWrappers(node) {
  let expression = node;
  while (TYPE_ONLY_WRAPPERS.has(expression.type)) expression = expression.expression;
  return expression;
}

const browserSupport = {
  meta: {
    type: 'problem',
    schema: [{ type: 'object', properties: { browsers: { type: 'object' } }, additionalProperties: false }],
  },
  create(context) {
    const browsers = knownBrowsers(context.options[0]?.browsers ?? supportedBrowsers);
    const report = (node, feature, paths) => {
      const compats = paths.map(compatAt).filter(Boolean);
      const missing = Object.entries(browsers).filter(([browser, version]) =>
        compats.some((compat) => !supportedFrom(compat, browser, version)),
      );
      if (missing.length === 0) return;
      const names = missing.map(([browser, version]) => `${bcd.browsers[browser].name} ${version}`);
      context.report({ node, message: `${feature} isn't fully supported in ${names.join(', ')}.` });
    };
    const checkGlobal = (identifier, ownPaths = []) => {
      if (!isGlobal(context, identifier)) return;
      const { name } = identifier;
      report(identifier, name, [['javascript', 'builtins', name], ['api', name], ['api', 'Window', name], ...ownPaths]);
    };
    const checkConstructor = (identifier) =>
      checkGlobal(identifier, [
        ['javascript', 'builtins', identifier.name, identifier.name],
        ['api', identifier.name, identifier.name],
      ]);
    return {
      MemberExpression(node) {
        const object = withoutTypeOnlyWrappers(node.object);
        if (object.type !== 'Identifier') return;
        checkGlobal(object);
        const { property } = node;
        if (node.computed || property.type !== 'Identifier' || isFeatureCheck(node) || !isGlobal(context, object))
          return;
        const instance = GLOBAL_INSTANCES[object.name];
        report(node, `${object.name}.${property.name}`, [
          ['javascript', 'builtins', object.name, property.name],
          ['api', object.name, `${property.name}_static`],
          ...(instance ? [['api', instance, property.name]] : []),
        ]);
      },
      'CallExpression > Identifier.callee': checkGlobal,
      'NewExpression > Identifier.callee': checkConstructor,
      'BinaryExpression[operator="instanceof"] > Identifier.right': checkGlobal,
      ':matches(ClassDeclaration, ClassExpression) > Identifier.superClass': checkGlobal,
      JSXOpeningElement(node) {
        if (node.name.type !== 'JSXIdentifier' || !/^[a-z]/.test(node.name.name)) return;
        const tag = node.name.name;
        report(node.name, `<${tag}>`, [['html', 'elements', tag]]);
        for (const attribute of node.attributes) {
          if (attribute.type !== 'JSXAttribute' || attribute.name.type !== 'JSXIdentifier') continue;
          const name = attribute.name.name.toLowerCase();
          if (KEYBOARD_HINT_ATTRIBUTES.has(name)) continue;
          const markup = [
            ['html', 'elements', tag, name],
            ['html', 'global_attributes', name],
          ];
          report(attribute, `The ${name} attribute`, [...markup, ['api', 'HTMLElement', attribute.name.name]]);
          const value =
            attribute.value?.type === 'JSXExpressionContainer' ? attribute.value.expression : attribute.value;
          if (value?.type !== 'Literal' || typeof value.value !== 'string') continue;
          report(
            value,
            `${name}="${value.value}"`,
            markup.map((path) => [...path, value.value]),
          );
        }
      },
    };
  },
};

export default { meta: { name: 'revue' }, rules: { 'browser-support': browserSupport } };
