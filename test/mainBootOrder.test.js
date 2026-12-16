import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Linter } from 'eslint';

function listJs(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) listJs(full, out);
    else if (ent.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('src/ has zero top-level TDZ references evaluated before declaration', () => {
  const mainSrc = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

  const bindPos = mainSrc.indexOf('bindCombatEvents(');
  const modePos = mainSrc.indexOf('createModeControllers(');
  assert.ok(bindPos > 0 && modePos > 0);
  for (const name of [
    'clearInput', 'pauseGame', 'resumeFromPause', 'resetMobileAim',
    'updateMobileAim', 'syncTouchAimButton', 'rotateView', 'startVote', 'stopVote', 'onTap',
  ]) {
    const defPos = mainSrc.indexOf(`const ${name} =`);
    assert.ok(defPos > 0, `${name} forwarder exists in src/main.js`);
    assert.ok(defPos < modePos, `${name} declared before createModeControllers`);
    assert.ok(defPos < bindPos, `${name} declared before bindCombatEvents`);
  }

  const tdzPlugin = {
    rules: {
      'no-top-level-tdz': {
        create(context) {
          const isDeferred = (node) => {
            for (let p = node.parent; p; p = p.parent) {
              if (p.type === 'FunctionDeclaration' || p.type === 'FunctionExpression' || p.type === 'ArrowFunctionExpression') {
                return true;
              }
            }
            return false;
          };
          return {
            'Program:exit'() {
              const moduleScope = context.sourceCode.scopeManager.scopes.find((s) => s.type === 'module');
              if (!moduleScope) return;
              for (const variable of moduleScope.variables) {
                const def = variable.defs[0];
                if (!def || def.type !== 'Variable' || def.parent?.kind === 'var') continue;
                const initEnd = def.node.range[1];
                for (const ref of variable.references) {
                  if (!ref.isRead() || ref.init) continue;
                  const id = ref.identifier;
                  if (id.range[0] >= initEnd) continue;
                  if (id.parent?.type === 'UnaryExpression' && id.parent.operator === 'typeof') continue;
                  if (!isDeferred(id)) {
                    context.report({
                      node: id,
                      message: `'${variable.name}' is evaluated at module top level before its declaration (TDZ).`,
                    });
                  }
                }
              }
            },
          };
        },
      },
    },
  };

  const linter = new Linter({ configType: 'flat' });
  const root = new URL('../src', import.meta.url).pathname;
  const allErrors = [];
  for (const file of listJs(root)) {
    const src = fs.readFileSync(file, 'utf8');
    const errs = linter.verify(src, [{
      languageOptions: { ecmaVersion: 2024, sourceType: 'module' },
      plugins: { tdz: tdzPlugin },
      rules: { 'tdz/no-top-level-tdz': 'error' },
    }]);
    for (const e of errs) {
      allErrors.push(`${path.relative(root, file)}:${e.line}:${e.column} ${e.message}`);
    }
  }
  assert.deepEqual(allErrors, [], 'No module-level TDZ evaluations in src/**/*.js');
});
