const TAILWIND_COLOR_PREFIXES =
  "(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|accent|caret|decoration|divide|placeholder|shadow)";

const TAILWIND_PALETTE_NAMES =
  "(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)";

const TAILWIND_OPACITY_SUFFIX = "(?:/\\d{1,3}|/\\[[^\\]]+\\])?";

// Matches Tailwind default palette classes (e.g. bg-red-500, hover:text-slate-600/80, text-white, bg-black)
// and arbitrary literal color classes (e.g. bg-[#fff], bg-[#0088cc]/50, text-[oklch(...)], border-[rgb(...)]/[0.5]).
const LITERAL_COLOR_CLASS_RE = new RegExp(
  `^(?:[a-z0-9\\-[\\]()/:]+:)*${TAILWIND_COLOR_PREFIXES}-(?:${TAILWIND_PALETTE_NAMES}(?:-\\d{2,3})?|(?:black|white)|\\[(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\\([^\\]]+\\))\\])${TAILWIND_OPACITY_SUFFIX}$`,
);

// Matches bg-highlight (with optional variant prefix or opacity modifier).
const HIGHLIGHT_SURFACE_CLASS_RE = /^(?:[a-z0-9\-[\]()/:]+:)*bg-highlight(?:\/\d{1,3}|\/\[[^\]]+\])?$/;

// Matches raw CSS color literals inside JSX style={{ ... }} objects.
const CSS_COLOR_LITERAL_RE = /(?:#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab)\s*\()/;

const CLASS_MAP_HELPER_NAMES = new Set(["cn", "clsx", "twMerge"]);

function unwrapExpression(node) {
  let current = node;
  while (
    current &&
    (current.type === "TSAsExpression" ||
      current.type === "TSSatisfiesExpression" ||
      current.type === "TSNonNullExpression" ||
      current.type === "TSTypeAssertion" ||
      current.type === "ParenthesizedExpression")
  ) {
    current = current.expression;
  }
  return current;
}

function extractStaticStrings(rawNode, { objectKeysAsClasses = false } = {}) {
  const node = unwrapExpression(rawNode);
  if (!node) return [];
  if (node.type === "Literal" && typeof node.value === "string") {
    return [{ node, value: node.value }];
  }
  if (node.type === "TemplateLiteral") {
    return node.quasis.map((q) => ({ node: q, value: q.value.raw }));
  }
  if (node.type === "JSXExpressionContainer") {
    return extractStaticStrings(node.expression, { objectKeysAsClasses });
  }
  if (node.type === "ConditionalExpression") {
    return [
      ...extractStaticStrings(node.consequent, { objectKeysAsClasses }),
      ...extractStaticStrings(node.alternate, { objectKeysAsClasses }),
    ];
  }
  if (node.type === "LogicalExpression") {
    return [
      ...extractStaticStrings(node.left, { objectKeysAsClasses }),
      ...extractStaticStrings(node.right, { objectKeysAsClasses }),
    ];
  }
  if (node.type === "ArrayExpression") {
    return node.elements.flatMap((el) =>
      el ? extractStaticStrings(el, { objectKeysAsClasses }) : [],
    );
  }
  if (node.type === "ObjectExpression") {
    return node.properties.flatMap((prop) => {
      if (prop.type === "SpreadElement") {
        return extractStaticStrings(prop.argument, { objectKeysAsClasses });
      }
      if (prop.type !== "Property") return [];
      if (objectKeysAsClasses) {
        if (!prop.computed) {
          const keyName = getPropertyKeyName(prop);
          return keyName ? [{ node: prop.key, value: keyName }] : [];
        }
        return extractStaticStrings(prop.key, { objectKeysAsClasses: false });
      }
      return extractStaticStrings(prop.value, { objectKeysAsClasses: false });
    });
  }
  if (node.type === "CallExpression") {
    const calleeName = node.callee.type === "Identifier" ? node.callee.name : null;
    if (calleeName && CLASS_MAP_HELPER_NAMES.has(calleeName)) {
      return node.arguments.flatMap((arg) =>
        extractStaticStrings(arg, { objectKeysAsClasses: true }),
      );
    }
    if (calleeName === "cva") {
      return node.arguments.flatMap((arg) =>
        extractStaticStrings(arg, { objectKeysAsClasses: false }),
      );
    }
  }
  return [];
}

function findMatchingClassTokens(str, pattern) {
  return str
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && pattern.test(t));
}

/** @returns {import("eslint").Rule.RuleModule} */
function createClassTokenRule({ messageId, message, pattern, checkStyleLiteral }) {
  return {
    meta: {
      type: "problem",
      docs: { description: message },
      schema: [],
      messages: { [messageId]: message },
    },
    create(context) {
      function checkStrings(entries) {
        for (const { node, value } of entries) {
          for (const token of findMatchingClassTokens(value, pattern)) {
            context.report({ node, messageId, data: { token } });
          }
        }
      }

      return {
        JSXAttribute(node) {
          const attrName = node.name && node.name.type === "JSXIdentifier" ? node.name.name : null;
          if (attrName === "className" && node.value) {
            checkStrings(extractStaticStrings(node.value));
          }
          if (checkStyleLiteral && attrName === "style" && node.value) {
            for (const { node: strNode, value } of extractStaticStrings(node.value)) {
              const match = value.match(CSS_COLOR_LITERAL_RE);
              if (match) {
                context.report({ node: strNode, messageId, data: { token: match[0] } });
              }
            }
          }
        },
        CallExpression(node) {
          if (node.callee.type === "Identifier" && node.callee.name === "cva") {
            for (const arg of node.arguments) {
              checkStrings(extractStaticStrings(arg));
            }
          }
        },
      };
    },
  };
}

function getPropertyKeyName(prop) {
  if (prop.type !== "Property" || prop.computed) return null;
  if (prop.key.type === "Identifier") return prop.key.name;
  if (prop.key.type === "Literal" && typeof prop.key.value === "string") return prop.key.value;
  return null;
}

const noLiteralColors = createClassTokenRule({
  messageId: "noLiteralColor",
  message:
    'Avoid literal color "{{token}}". Use semantic theme tokens from src/app/globals.css (e.g. bg-background, text-primary, text-destructive).',
  pattern: LITERAL_COLOR_CLASS_RE,
  checkStyleLiteral: true,
});

const noHighlightSurface = createClassTokenRule({
  messageId: "noHighlightSurface",
  message:
    'Avoid highlight surface "{{token}}". --highlight is a small decorative highlight, never a surface.',
  pattern: HIGHLIGHT_SURFACE_CLASS_RE,
  checkStyleLiteral: false,
});

/** @type {import("eslint").Rule.RuleModule} */
const noDirectRoleMutation = {
  meta: {
    type: "problem",
    docs: { description: "Disallow mutating user.role outside scripts/admin-grant.ts and src/lib/auth/admin-grant.ts." },
    schema: [],
    messages: {
      noDirectRoleMutation:
        "Do not set `role` directly in database writes. Grant or revoke admin access only via `bun run admin:grant` (src/lib/auth/admin-grant.ts).",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;

    function resolveLocalInitializers(identifierNode) {
      let scope = sourceCode.getScope(identifierNode);
      let variable = null;
      while (scope) {
        const found = scope.set.get(identifierNode.name);
        if (found) {
          variable = found;
          break;
        }
        scope = scope.upper;
      }
      if (!variable) return [];

      const expressions = [];
      for (const def of variable.defs) {
        if (def.type === "Variable" && def.node.type === "VariableDeclarator" && def.node.init) {
          expressions.push(def.node.init);
        }
      }
      for (const ref of variable.references) {
        if (ref.isWrite() && ref.writeExpr && !expressions.includes(ref.writeExpr)) {
          expressions.push(ref.writeExpr);
        }
      }
      return expressions;
    }

    function inspectArg(arg, seen = new Set()) {
      const node = unwrapExpression(arg);
      if (!node || seen.has(node)) return;
      seen.add(node);

      if (node.type === "ObjectExpression") {
        for (const prop of node.properties) {
          if (prop.type === "SpreadElement") {
            inspectArg(prop.argument, seen);
          } else if (getPropertyKeyName(prop) === "role") {
            context.report({ node: prop, messageId: "noDirectRoleMutation" });
          }
        }
      } else if (node.type === "ArrayExpression") {
        for (const el of node.elements) inspectArg(el, seen);
      } else if (node.type === "ConditionalExpression") {
        inspectArg(node.consequent, seen);
        inspectArg(node.alternate, seen);
      } else if (node.type === "LogicalExpression") {
        inspectArg(node.left, seen);
        inspectArg(node.right, seen);
      } else if (node.type === "Identifier") {
        for (const init of resolveLocalInitializers(node)) {
          inspectArg(init, seen);
        }
      }
    }

    return {
      CallExpression(node) {
        if (
          node.callee.type === "MemberExpression" &&
          !node.callee.computed &&
          node.callee.property.type === "Identifier" &&
          (node.callee.property.name === "set" || node.callee.property.name === "values")
        ) {
          inspectArg(node.arguments[0]);
        }
      },
    };
  },
};

const ADMIN_GUARD_NAMES = new Set(["requireAdmin", "assertAdmin"]);
const ACCESS_ABORT_NAMES = new Set([
  "requireAdmin",
  "assertAdmin",
  "redirect",
  "permanentRedirect",
  "notFound",
  "forbidden",
  "unauthorized",
]);

function isFunctionNode(node) {
  return Boolean(
    node &&
      (node.type === "FunctionDeclaration" ||
        node.type === "FunctionExpression" ||
        node.type === "ArrowFunctionExpression"),
  );
}

function unwrapChain(node) {
  let current = unwrapExpression(node);
  while (current && current.type === "ChainExpression") {
    current = unwrapExpression(current.expression);
  }
  return current;
}

function getCalleeName(rawCallee) {
  const callee = unwrapChain(rawCallee);
  if (!callee) return null;
  if (callee.type === "Identifier") return callee.name;
  if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier") {
    return callee.property.name;
  }
  return null;
}

function isAdminGuardCall(node) {
  const expr = unwrapChain(node);
  return Boolean(expr && expr.type === "CallExpression" && ADMIN_GUARD_NAMES.has(getCalleeName(expr.callee)));
}

function isAbortCall(node) {
  let expr = unwrapExpression(node);
  while (expr && expr.type === "AwaitExpression") {
    expr = unwrapExpression(expr.argument);
  }
  expr = unwrapChain(expr);
  return Boolean(expr && expr.type === "CallExpression" && ACCESS_ABORT_NAMES.has(getCalleeName(expr.callee)));
}

function isRoleMember(node) {
  const expr = unwrapChain(node);
  return Boolean(
    expr &&
      expr.type === "MemberExpression" &&
      !expr.computed &&
      expr.property.type === "Identifier" &&
      expr.property.name === "role",
  );
}

function isAdminString(node) {
  const expr = unwrapExpression(node);
  return Boolean(expr && expr.type === "Literal" && expr.value === "admin");
}

function isAdminPredicate(rawNode, adminVarNames) {
  const node = unwrapChain(rawNode);
  if (!node) return false;
  if (
    node.type === "MemberExpression" &&
    !node.computed &&
    node.property.type === "Identifier" &&
    node.property.name === "isAdmin"
  ) {
    return true;
  }
  if (
    node.type === "BinaryExpression" &&
    (node.operator === "===" || node.operator === "!==") &&
    ((isRoleMember(node.left) && isAdminString(node.right)) ||
      (isAdminString(node.left) && isRoleMember(node.right)))
  ) {
    return true;
  }
  if (node.type === "UnaryExpression" && node.operator === "!") {
    return isAdminPredicate(node.argument, adminVarNames);
  }
  if (node.type === "LogicalExpression" && (node.operator === "&&" || node.operator === "||")) {
    return isAdminPredicate(node.left, adminVarNames) || isAdminPredicate(node.right, adminVarNames);
  }
  if (node.type === "Identifier") {
    return adminVarNames.has(node.name);
  }
  if (
    node.type === "CallExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "Boolean" &&
    node.arguments.length === 1
  ) {
    return isAdminPredicate(node.arguments[0], adminVarNames);
  }
  return false;
}

function statementTerminatesOrAborts(stmt) {
  if (!stmt) return false;
  if (stmt.type === "ReturnStatement" || stmt.type === "ThrowStatement") return true;
  if (stmt.type === "ExpressionStatement") return isAbortCall(stmt.expression);
  if (stmt.type === "BlockStatement") return stmt.body.some(statementTerminatesOrAborts);
  if (stmt.type === "IfStatement") {
    return (
      statementTerminatesOrAborts(stmt.consequent) &&
      Boolean(stmt.alternate && statementTerminatesOrAborts(stmt.alternate))
    );
  }
  return false;
}

/** @type {import("eslint").Rule.RuleModule} */
const requireAdminGuard = {
  meta: {
    type: "problem",
    docs: { description: "Every /admin route, page, layout, or server action must verify admin role on the server." },
    schema: [],
    messages: {
      noClientEntry: "/admin page, layout, route, and action files must run on the server (no \"use client\").",
      missingAdminCheck:
        "Every /admin page, layout, route, or server action must explicitly check admin role on the server (e.g. requireAdmin(), viewer.isAdmin, or role === \"admin\").",
    },
  },
  create(context) {
    const visitorKeys = context.sourceCode.visitorKeys;

    function hasAccessControllingAdminCheck(fnNode, outerFunctions, visited) {
      if (!fnNode || !fnNode.body) return false;

      const localFunctions = new Map(outerFunctions);
      if (fnNode.body.type === "BlockStatement") {
        for (const stmt of fnNode.body.body) {
          if (stmt.type === "FunctionDeclaration" && stmt.id) {
            localFunctions.set(stmt.id.name, stmt);
          } else if (stmt.type === "VariableDeclaration") {
            for (const decl of stmt.declarations) {
              if (decl.id.type === "Identifier" && decl.init) {
                const init = unwrapExpression(decl.init);
                if (isFunctionNode(init)) localFunctions.set(decl.id.name, init);
              }
            }
          }
        }
      }

      const adminVarNames = new Set();

      if (fnNode.type === "ArrowFunctionExpression" && fnNode.body.type !== "BlockStatement") {
        const bodyExpr = unwrapExpression(fnNode.body);
        if (bodyExpr && bodyExpr.type === "ConditionalExpression" && isAdminPredicate(bodyExpr.test, adminVarNames)) {
          return true;
        }
      }

      function walk(node) {
        if (!node || typeof node !== "object") return false;
        if (isFunctionNode(node) && node !== fnNode) return false;

        if (
          node.type === "VariableDeclarator" &&
          node.id.type === "Identifier" &&
          node.init &&
          isAdminPredicate(node.init, adminVarNames)
        ) {
          adminVarNames.add(node.id.name);
        }

        if (node.type === "CallExpression") {
          if (isAdminGuardCall(node)) return true;
          if (node.callee.type === "Identifier") {
            const helperFn = localFunctions.get(node.callee.name);
            if (helperFn && !visited.has(helperFn)) {
              const nextVisited = new Set(visited);
              nextVisited.add(helperFn);
              if (hasAccessControllingAdminCheck(helperFn, outerFunctions, nextVisited)) return true;
            }
          }
        }

        if (
          node.type === "IfStatement" &&
          isAdminPredicate(node.test, adminVarNames) &&
          (statementTerminatesOrAborts(node.consequent) || statementTerminatesOrAborts(node.alternate))
        ) {
          return true;
        }

        if (node.type === "ReturnStatement" && node.argument) {
          const arg = unwrapExpression(node.argument);
          if (arg && arg.type === "ConditionalExpression" && isAdminPredicate(arg.test, adminVarNames)) {
            return true;
          }
        }

        if (node.type === "ExpressionStatement") {
          const expr = unwrapExpression(node.expression);
          if (
            expr &&
            expr.type === "LogicalExpression" &&
            (expr.operator === "||" || expr.operator === "&&") &&
            isAdminPredicate(expr.left, adminVarNames) &&
            isAbortCall(expr.right)
          ) {
            return true;
          }
        }

        const keys = visitorKeys[node.type] ?? [];
        for (const key of keys) {
          const child = node[key];
          if (Array.isArray(child)) {
            for (const item of child) {
              if (item && typeof item.type === "string" && walk(item)) return true;
            }
          } else if (child && typeof child.type === "string") {
            if (walk(child)) return true;
          }
        }
        return false;
      }

      return walk(fnNode.body);
    }

    return {
      ExpressionStatement(node) {
        if (
          node.parent &&
          node.parent.type === "Program" &&
          node.expression.type === "Literal" &&
          node.expression.value === "use client"
        ) {
          context.report({ node, messageId: "noClientEntry" });
        }
      },
      Program(programNode) {
        const localFunctions = new Map();
        const entrypoints = [];
        const pendingRefs = [];

        for (const stmt of programNode.body) {
          if (stmt.type === "FunctionDeclaration" && stmt.id) {
            localFunctions.set(stmt.id.name, stmt);
          } else if (stmt.type === "VariableDeclaration") {
            for (const decl of stmt.declarations) {
              if (decl.id.type === "Identifier" && decl.init) {
                const init = unwrapExpression(decl.init);
                if (isFunctionNode(init)) localFunctions.set(decl.id.name, init);
              }
            }
          } else if (stmt.type === "ExportDefaultDeclaration") {
            const decl = unwrapExpression(stmt.declaration);
            if (isFunctionNode(decl)) {
              if (decl.type === "FunctionDeclaration" && decl.id) {
                localFunctions.set(decl.id.name, decl);
              }
              entrypoints.push({ node: stmt, fn: decl });
            } else if (decl && decl.type === "Identifier") {
              pendingRefs.push({ node: stmt, refName: decl.name });
            }
          } else if (stmt.type === "ExportNamedDeclaration" && stmt.exportKind !== "type") {
            if (stmt.declaration) {
              if (stmt.declaration.type === "FunctionDeclaration") {
                if (stmt.declaration.id) {
                  localFunctions.set(stmt.declaration.id.name, stmt.declaration);
                }
                entrypoints.push({ node: stmt.declaration, fn: stmt.declaration });
              } else if (stmt.declaration.type === "VariableDeclaration") {
                for (const decl of stmt.declaration.declarations) {
                  if (decl.id.type === "Identifier" && decl.init) {
                    const init = unwrapExpression(decl.init);
                    if (isFunctionNode(init)) {
                      localFunctions.set(decl.id.name, init);
                      entrypoints.push({ node: decl, fn: init });
                    } else if (init && init.type === "Identifier") {
                      pendingRefs.push({ node: decl, refName: init.name });
                    }
                  }
                }
              }
            } else if (!stmt.source) {
              for (const spec of stmt.specifiers) {
                if (
                  spec.type === "ExportSpecifier" &&
                  spec.exportKind !== "type" &&
                  spec.local.type === "Identifier"
                ) {
                  pendingRefs.push({ node: spec, refName: spec.local.name });
                }
              }
            }
          }
        }

        for (const pending of pendingRefs) {
          const target = localFunctions.get(pending.refName);
          if (target) {
            entrypoints.push({ node: pending.node, fn: target });
          }
        }

        if (entrypoints.length === 0) {
          context.report({ node: programNode, messageId: "missingAdminCheck" });
          return;
        }

        for (const entry of entrypoints) {
          if (!hasAccessControllingAdminCheck(entry.fn, localFunctions, new Set([entry.fn]))) {
            context.report({ node: entry.node, messageId: "missingAdminCheck" });
          }
        }
      },
    };
  },
};

const abugidaPlugin = {
  meta: { name: "eslint-plugin-abugida" },
  rules: {
    "no-literal-colors": noLiteralColors,
    "no-highlight-surface": noHighlightSurface,
    "no-direct-role-mutation": noDirectRoleMutation,
    "require-admin-guard": requireAdminGuard,
  },
};

export default abugidaPlugin;
