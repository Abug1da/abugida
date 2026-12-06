// Matches Tailwind default palette utilities (e.g. bg-red-500, text-slate-600/80, text-white, bg-black)
// and arbitrary literal color utilities (e.g. bg-[#fff], bg-[#0088cc]/50, text-[oklch(...)], border-[rgb(...)]/[0.5]).
// Variant prefixes are stripped in a single O(n) bracket-aware pass before testing this regex.
const LITERAL_COLOR_UTILITY_RE =
  /^(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|accent|caret|decoration|divide|placeholder|shadow)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\d{2,3})?|(?:black|white)|\[(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\([^\]]+\))\])(?:\/\d{1,3}|\/\[[^\]]+\])?$/;

// Matches bg-highlight (with optional opacity modifier) after variant prefixes are stripped.
const HIGHLIGHT_SURFACE_UTILITY_RE = /^bg-highlight(?:\/\d{1,3}|\/\[[^\]]+\])?$/;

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

// Splits a Tailwind class token at top-level colons in a single O(n) pass, keeping colons
// inside [...] and (...) and honoring backslash escapes, then returns the final utility.
function extractUtilityFromClassToken(token) {
  let squareDepth = 0;
  let parenDepth = 0;
  let escaped = false;
  let lastColon = -1;

  for (let i = 0; i < token.length; i++) {
    const ch = token[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === "[") {
      squareDepth++;
    } else if (ch === "]" && squareDepth > 0) {
      squareDepth--;
    } else if (ch === "(") {
      parenDepth++;
    } else if (ch === ")" && parenDepth > 0) {
      parenDepth--;
    } else if (ch === ":" && squareDepth === 0 && parenDepth === 0) {
      lastColon = i;
    }
  }

  const utility = lastColon === -1 ? token : token.slice(lastColon + 1);
  return utility.replace(/^!|!$/g, "");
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
    .filter((token) => token.length > 0 && pattern.test(extractUtilityFromClassToken(token)));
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
  pattern: LITERAL_COLOR_UTILITY_RE,
  checkStyleLiteral: true,
});

const noHighlightSurface = createClassTokenRule({
  messageId: "noHighlightSurface",
  message:
    'Avoid highlight surface "{{token}}". --highlight is a small decorative highlight, never a surface.',
  pattern: HIGHLIGHT_SURFACE_UTILITY_RE,
  checkStyleLiteral: false,
});

function findVariableInScope(sourceCode, identifierNode) {
  let scope = sourceCode.getScope(identifierNode);
  while (scope) {
    const found = scope.set.get(identifierNode.name);
    if (found) return found;
    scope = scope.upper;
  }
  return null;
}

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
      const variable = findVariableInScope(sourceCode, identifierNode);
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

    function inspectConflictUpdateConfig(arg, seen = new Set()) {
      const node = unwrapExpression(arg);
      if (!node || seen.has(node)) return;
      seen.add(node);

      if (node.type === "ObjectExpression") {
        for (const prop of node.properties) {
          if (prop.type === "SpreadElement") {
            inspectConflictUpdateConfig(prop.argument, seen);
          } else if (getPropertyKeyName(prop) === "set") {
            inspectArg(prop.value);
          }
        }
      } else if (node.type === "ConditionalExpression") {
        inspectConflictUpdateConfig(node.consequent, seen);
        inspectConflictUpdateConfig(node.alternate, seen);
      } else if (node.type === "LogicalExpression") {
        inspectConflictUpdateConfig(node.left, seen);
        inspectConflictUpdateConfig(node.right, seen);
      } else if (node.type === "Identifier") {
        for (const init of resolveLocalInitializers(node)) {
          inspectConflictUpdateConfig(init, seen);
        }
      }
    }

    return {
      CallExpression(node) {
        if (
          node.callee.type === "MemberExpression" &&
          !node.callee.computed &&
          node.callee.property.type === "Identifier"
        ) {
          const methodName = node.callee.property.name;
          if (methodName === "set" || methodName === "values") {
            inspectArg(node.arguments[0]);
          } else if (methodName === "onConflictDoUpdate") {
            inspectConflictUpdateConfig(node.arguments[0]);
          }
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
const ALLOWED_PREAMBLE_CALL_NAMES = new Set([
  "getSession",
  "getViewer",
  "getCurrentUser",
  "getUser",
  "auth",
  "headers",
  "cookies",
  "Boolean",
]);
const HTTP_METHOD_NAMES = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const NEXT_ROUTE_CONFIG_EXPORTS = new Set([
  "metadata",
  "viewport",
  "dynamic",
  "dynamicParams",
  "revalidate",
  "fetchCache",
  "runtime",
  "preferredRegion",
  "maxDuration",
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

function unwrapAwaitAndChain(node) {
  let current = unwrapExpression(node);
  while (current && (current.type === "AwaitExpression" || current.type === "ChainExpression")) {
    current = unwrapExpression(current.type === "AwaitExpression" ? current.argument : current.expression);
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
  const expr = unwrapAwaitAndChain(node);
  return Boolean(expr && expr.type === "CallExpression" && ADMIN_GUARD_NAMES.has(getCalleeName(expr.callee)));
}

function isAbortCall(node) {
  const expr = unwrapAwaitAndChain(node);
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

function isNullishLiteral(node) {
  const expr = unwrapExpression(node);
  if (!expr) return false;
  if (expr.type === "Literal" && expr.value === null) return true;
  return expr.type === "Identifier" && expr.name === "undefined";
}

/**
 * Classifies an expression's admin authorization polarity:
 * - "requires-admin": expr === true implies caller is an admin (every non-admin evaluates to false).
 * - "denies-non-admin": every non-admin evaluates to true (taking the true branch denies every non-admin).
 * - null: does not reliably separate admins from all non-admins.
 */
function evaluateAdminCondition(rawNode, adminVarPolarities) {
  const node = unwrapChain(rawNode);
  if (!node) return null;

  if (
    node.type === "MemberExpression" &&
    !node.computed &&
    node.property.type === "Identifier" &&
    node.property.name === "isAdmin"
  ) {
    return "requires-admin";
  }

  if (
    node.type === "BinaryExpression" &&
    (node.operator === "===" || node.operator === "!==") &&
    ((isRoleMember(node.left) && isAdminString(node.right)) ||
      (isAdminString(node.left) && isRoleMember(node.right)))
  ) {
    return node.operator === "===" ? "requires-admin" : "denies-non-admin";
  }

  if (node.type === "UnaryExpression" && node.operator === "!") {
    const inner = evaluateAdminCondition(node.argument, adminVarPolarities);
    if (inner === "requires-admin") return "denies-non-admin";
    if (inner === "denies-non-admin") return "requires-admin";
    return null;
  }

  if (node.type === "LogicalExpression" && (node.operator === "&&" || node.operator === "||")) {
    const left = evaluateAdminCondition(node.left, adminVarPolarities);
    const right = evaluateAdminCondition(node.right, adminVarPolarities);
    if (node.operator === "&&") {
      if (left === "requires-admin" || right === "requires-admin") return "requires-admin";
      if (left === "denies-non-admin" && right === "denies-non-admin") return "denies-non-admin";
      return null;
    }
    if (left === "denies-non-admin" || right === "denies-non-admin") return "denies-non-admin";
    if (left === "requires-admin" && right === "requires-admin") return "requires-admin";
    return null;
  }

  if (node.type === "Identifier") {
    return adminVarPolarities.get(node.name) ?? null;
  }

  if (
    node.type === "CallExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "Boolean" &&
    node.arguments.length === 1
  ) {
    return evaluateAdminCondition(node.arguments[0], adminVarPolarities);
  }

  return null;
}

function isDenialResponseTest(rawNode, denialResponseVars) {
  const node = unwrapChain(rawNode);
  if (!node) return false;
  if (node.type === "Identifier") {
    return denialResponseVars.has(node.name);
  }
  if (
    node.type === "CallExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "Boolean" &&
    node.arguments.length === 1
  ) {
    return isDenialResponseTest(node.arguments[0], denialResponseVars);
  }
  if (
    node.type === "BinaryExpression" &&
    (node.operator === "!==" || node.operator === "!=") &&
    ((isDenialResponseTest(node.left, denialResponseVars) && isNullishLiteral(node.right)) ||
      (isNullishLiteral(node.left) && isDenialResponseTest(node.right, denialResponseVars)))
  ) {
    return true;
  }
  if (node.type === "LogicalExpression" && node.operator === "||") {
    return (
      isDenialResponseTest(node.left, denialResponseVars) ||
      isDenialResponseTest(node.right, denialResponseVars)
    );
  }
  return false;
}

function combineBothBranchGuards(left, right) {
  if (left === "none" || right === "none") return "none";
  if (left === "aborts" && right === "aborts") return "aborts";
  return "returns";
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
    const sourceCode = context.sourceCode;
    const visitorKeys = sourceCode.visitorKeys;

    function resolveLexicalFunction(identifierNode, seenVars = new Set()) {
      const variable = findVariableInScope(sourceCode, identifierNode);
      if (!variable || seenVars.has(variable) || variable.defs.length === 0) return null;
      seenVars.add(variable);

      const def = variable.defs[0];
      if (def.type === "FunctionName" && isFunctionNode(def.node)) {
        return def.node;
      }
      if (def.type === "Variable" && def.node.type === "VariableDeclarator" && def.node.init) {
        const hasReassignment = variable.references.some(
          (ref) => ref.isWrite() && ref.identifier !== def.node.id,
        );
        if (hasReassignment) return null;
        const init = unwrapExpression(def.node.init);
        if (isFunctionNode(init)) return init;
        if (init && init.type === "Identifier") {
          return resolveLexicalFunction(init, seenVars);
        }
      }
      return null;
    }

    function analyzeCallGuard(rawExpr, visited) {
      const expr = unwrapAwaitAndChain(rawExpr);
      if (!expr || expr.type !== "CallExpression") return "none";
      if (isAdminGuardCall(expr)) return "aborts";
      const callee = unwrapChain(expr.callee);
      if (callee && callee.type === "Identifier") {
        const helperFn = resolveLexicalFunction(callee);
        if (helperFn && !visited.has(helperFn)) {
          const nextVisited = new Set(visited);
          nextVisited.add(helperFn);
          return analyzeFunctionAdminGuard(helperFn, nextVisited);
        }
      }
      return "none";
    }

    function isBenignPreambleExpression(rawNode) {
      const node = unwrapExpression(rawNode);
      if (!node || typeof node !== "object") return true;
      if (isFunctionNode(node)) return true;
      if (
        node.type === "AssignmentExpression" ||
        node.type === "UpdateExpression" ||
        node.type === "NewExpression"
      ) {
        return false;
      }
      if (node.type === "CallExpression") {
        const name = getCalleeName(node.callee);
        if (!name || !ALLOWED_PREAMBLE_CALL_NAMES.has(name)) return false;
        return node.arguments.every((arg) => isBenignPreambleExpression(arg));
      }
      const keys = visitorKeys[node.type] ?? [];
      for (const key of keys) {
        const child = node[key];
        if (Array.isArray(child)) {
          for (const item of child) {
            if (item && typeof item.type === "string" && !isBenignPreambleExpression(item)) {
              return false;
            }
          }
        } else if (child && typeof child.type === "string") {
          if (!isBenignPreambleExpression(child)) return false;
        }
      }
      return true;
    }

    function statementExitKind(stmt, visited) {
      if (!stmt) return "none";
      if (stmt.type === "ThrowStatement") return "aborts";
      if (stmt.type === "ReturnStatement") return "returns";
      if (stmt.type === "ExpressionStatement") {
        if (isAbortCall(stmt.expression)) return "aborts";
        if (analyzeCallGuard(stmt.expression, visited) === "aborts") return "aborts";
        return "none";
      }
      if (stmt.type === "BlockStatement") {
        for (const inner of stmt.body) {
          const kind = statementExitKind(inner, visited);
          if (kind !== "none") return kind;
        }
        return "none";
      }
      if (stmt.type === "IfStatement") {
        return combineBothBranchGuards(
          statementExitKind(stmt.consequent, visited),
          statementExitKind(stmt.alternate, visited),
        );
      }
      return "none";
    }

    function analyzeStatements(statements, adminVarPolarities, denialResponseVars, visited) {
      for (const stmt of statements) {
        if (!stmt || stmt.type === "EmptyStatement" || stmt.type === "FunctionDeclaration") {
          continue;
        }

        if (stmt.type === "VariableDeclaration") {
          for (const decl of stmt.declarations) {
            if (!decl.init) continue;
            const callGuard = analyzeCallGuard(decl.init, visited);
            if (callGuard === "aborts") return "aborts";
            if (callGuard === "returns") {
              if (decl.id.type === "Identifier") {
                denialResponseVars.add(decl.id.name);
              }
              continue;
            }
            if (!isBenignPreambleExpression(decl.init)) {
              return "none";
            }
            if (decl.id.type === "Identifier") {
              const polarity = evaluateAdminCondition(decl.init, adminVarPolarities);
              if (polarity) adminVarPolarities.set(decl.id.name, polarity);
            }
          }
          continue;
        }

        if (stmt.type === "ExpressionStatement") {
          const expr = unwrapExpression(stmt.expression);
          if (expr && expr.type === "Literal" && typeof expr.value === "string") {
            // Directive such as "use server"
            continue;
          }
          if (analyzeCallGuard(stmt.expression, visited) === "aborts") {
            return "aborts";
          }
          if (expr && expr.type === "LogicalExpression") {
            const leftPolarity = evaluateAdminCondition(expr.left, adminVarPolarities);
            const rightAborts =
              isAbortCall(expr.right) || analyzeCallGuard(expr.right, visited) === "aborts";
            if (
              rightAborts &&
              ((expr.operator === "||" && leftPolarity === "requires-admin") ||
                (expr.operator === "&&" && leftPolarity === "denies-non-admin"))
            ) {
              return "aborts";
            }
          }
          return "none";
        }

        if (stmt.type === "IfStatement") {
          if (!isBenignPreambleExpression(stmt.test)) {
            return "none";
          }

          const polarity = evaluateAdminCondition(stmt.test, adminVarPolarities);
          if (polarity === "denies-non-admin") {
            const exitKind = statementExitKind(stmt.consequent, visited);
            if (exitKind !== "none") return exitKind;
          } else if (polarity === "requires-admin") {
            const exitKind = statementExitKind(stmt.alternate, visited);
            if (exitKind !== "none") return exitKind;
          } else if (isDenialResponseTest(stmt.test, denialResponseVars)) {
            const exitKind = statementExitKind(stmt.consequent, visited);
            if (exitKind !== "none") return exitKind;
          }

          if (stmt.alternate) {
            const consequentStmts =
              stmt.consequent.type === "BlockStatement" ? stmt.consequent.body : [stmt.consequent];
            const alternateStmts =
              stmt.alternate.type === "BlockStatement" ? stmt.alternate.body : [stmt.alternate];
            const both = combineBothBranchGuards(
              analyzeStatements(
                consequentStmts,
                new Map(adminVarPolarities),
                new Set(denialResponseVars),
                visited,
              ),
              analyzeStatements(
                alternateStmts,
                new Map(adminVarPolarities),
                new Set(denialResponseVars),
                visited,
              ),
            );
            if (both !== "none") return both;
          }

          return "none";
        }

        if (stmt.type === "BlockStatement") {
          const nested = analyzeStatements(
            stmt.body,
            new Map(adminVarPolarities),
            new Set(denialResponseVars),
            visited,
          );
          if (nested !== "none") return nested;
          return "none";
        }

        if (stmt.type === "TryStatement") {
          const tryGuard = analyzeStatements(
            stmt.block.body,
            new Map(adminVarPolarities),
            new Set(denialResponseVars),
            visited,
          );
          if (tryGuard !== "none") {
            if (!stmt.handler) return tryGuard;
            const catchExit = statementExitKind(stmt.handler.body, visited);
            if (catchExit !== "none") return combineBothBranchGuards(tryGuard, catchExit);
          }
          return "none";
        }

        if (stmt.type === "ReturnStatement") {
          if (stmt.argument) {
            const callGuard = analyzeCallGuard(stmt.argument, visited);
            if (callGuard !== "none") return "returns";
          }
          return "none";
        }

        return "none";
      }

      return "none";
    }

    function analyzeFunctionAdminGuard(fnNode, visited) {
      if (!fnNode || !fnNode.body) return "none";
      if (fnNode.body.type === "BlockStatement") {
        return analyzeStatements(fnNode.body.body, new Map(), new Set(), visited);
      }
      const callGuard = analyzeCallGuard(fnNode.body, visited);
      if (callGuard !== "none") return callGuard;
      return "none";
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
        const entrypoints = [];
        const unverifiedExports = [];

        for (const stmt of programNode.body) {
          if (stmt.type === "ExportDefaultDeclaration") {
            const decl = unwrapExpression(stmt.declaration);
            if (isFunctionNode(decl)) {
              entrypoints.push({ node: stmt, fn: decl });
            } else if (decl && decl.type === "Identifier") {
              const target = resolveLexicalFunction(decl);
              if (target) {
                entrypoints.push({ node: stmt, fn: target });
              } else {
                unverifiedExports.push(stmt);
              }
            } else {
              unverifiedExports.push(stmt);
            }
          } else if (stmt.type === "ExportNamedDeclaration" && stmt.exportKind !== "type") {
            if (stmt.source) {
              for (const spec of stmt.specifiers) {
                if (spec.type === "ExportSpecifier" && spec.exportKind !== "type") {
                  const exportedName =
                    spec.exported.type === "Identifier" ? spec.exported.name : spec.exported.value;
                  if (!NEXT_ROUTE_CONFIG_EXPORTS.has(exportedName)) {
                    unverifiedExports.push(spec);
                  }
                }
              }
            } else if (stmt.declaration) {
              if (stmt.declaration.type === "FunctionDeclaration") {
                entrypoints.push({ node: stmt.declaration, fn: stmt.declaration });
              } else if (stmt.declaration.type === "VariableDeclaration") {
                for (const decl of stmt.declaration.declarations) {
                  if (decl.id.type === "Identifier" && decl.init) {
                    const init = unwrapExpression(decl.init);
                    if (isFunctionNode(init)) {
                      entrypoints.push({ node: decl, fn: init });
                    } else if (init && init.type === "Identifier") {
                      const target = resolveLexicalFunction(init);
                      if (target) {
                        entrypoints.push({ node: decl, fn: target });
                      } else if (HTTP_METHOD_NAMES.has(decl.id.name)) {
                        unverifiedExports.push(decl);
                      }
                    } else if (HTTP_METHOD_NAMES.has(decl.id.name)) {
                      unverifiedExports.push(decl);
                    }
                  }
                }
              }
            } else {
              for (const spec of stmt.specifiers) {
                if (
                  spec.type === "ExportSpecifier" &&
                  spec.exportKind !== "type" &&
                  spec.local.type === "Identifier"
                ) {
                  const target = resolveLexicalFunction(spec.local);
                  const exportedName =
                    spec.exported.type === "Identifier" ? spec.exported.name : spec.exported.value;
                  if (target) {
                    entrypoints.push({ node: spec, fn: target });
                  } else if (!NEXT_ROUTE_CONFIG_EXPORTS.has(exportedName)) {
                    const localVar = findVariableInScope(sourceCode, spec.local);
                    const isImported = Boolean(
                      localVar && localVar.defs.some((def) => def.type === "ImportBinding"),
                    );
                    if (isImported || HTTP_METHOD_NAMES.has(exportedName)) {
                      unverifiedExports.push(spec);
                    }
                  }
                }
              }
            }
          } else if (stmt.type === "ExportAllDeclaration" && stmt.exportKind !== "type") {
            unverifiedExports.push(stmt);
          }
        }

        if (entrypoints.length === 0 && unverifiedExports.length === 0) {
          context.report({ node: programNode, messageId: "missingAdminCheck" });
          return;
        }

        for (const node of unverifiedExports) {
          context.report({ node, messageId: "missingAdminCheck" });
        }

        for (const entry of entrypoints) {
          const result = analyzeFunctionAdminGuard(entry.fn, new Set([entry.fn]));
          if (result === "none") {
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
