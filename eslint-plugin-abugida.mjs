const TAILWIND_COLOR_PREFIXES =
  "(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|accent|caret|decoration|divide|placeholder|shadow)";

const TAILWIND_PALETTE_NAMES =
  "(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)";

// Matches Tailwind default palette classes (e.g. bg-red-500, hover:text-slate-600/80, text-white, bg-black)
// and arbitrary literal color classes (e.g. bg-[#fff], text-[oklch(...)], border-[rgb(...)]).
const LITERAL_COLOR_CLASS_RE = new RegExp(
  `^(?:[a-z0-9\\-[\\]()/:]+:)*${TAILWIND_COLOR_PREFIXES}-(?:${TAILWIND_PALETTE_NAMES}(?:-\\d{2,3})?(?:/\\d{1,3}|/\\[[^\\]]+\\])?|(?:black|white)(?:/\\d{1,3}|/\\[[^\\]]+\\])?|\\[(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\\([^\\]]+\\))\\])$`,
);

// Matches bg-highlight (with optional variant prefix or opacity modifier).
const HIGHLIGHT_SURFACE_CLASS_RE = /^(?:[a-z0-9\-[\]()/:]+:)*bg-highlight(?:\/\d{1,3}|\/\[[^\]]+\])?$/;

// Matches raw CSS color literals inside JSX style={{ ... }} objects.
const CSS_COLOR_LITERAL_RE = /(?:#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab)\s*\()/;

const CLASS_HELPER_NAMES = new Set(["cn", "cva", "clsx", "twMerge"]);

function extractStaticStrings(node) {
  if (!node) return [];
  if (node.type === "Literal" && typeof node.value === "string") {
    return [{ node, value: node.value }];
  }
  if (node.type === "TemplateLiteral") {
    return node.quasis.map((q) => ({ node: q, value: q.value.raw }));
  }
  if (node.type === "JSXExpressionContainer") {
    return extractStaticStrings(node.expression);
  }
  if (node.type === "ConditionalExpression") {
    return [...extractStaticStrings(node.consequent), ...extractStaticStrings(node.alternate)];
  }
  if (node.type === "LogicalExpression") {
    return [...extractStaticStrings(node.left), ...extractStaticStrings(node.right)];
  }
  if (node.type === "ArrayExpression") {
    return node.elements.flatMap((el) => (el ? extractStaticStrings(el) : []));
  }
  if (node.type === "ObjectExpression") {
    return node.properties.flatMap((prop) =>
      prop.type === "Property" ? extractStaticStrings(prop.value) : [],
    );
  }
  if (node.type === "CallExpression") {
    const calleeName = node.callee.type === "Identifier" ? node.callee.name : null;
    if (calleeName && CLASS_HELPER_NAMES.has(calleeName)) {
      return node.arguments.flatMap((arg) => extractStaticStrings(arg));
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
    function inspectArg(arg) {
      if (!arg) return;
      if (arg.type === "ObjectExpression") {
        for (const prop of arg.properties) {
          if (getPropertyKeyName(prop) === "role") {
            context.report({ node: prop, messageId: "noDirectRoleMutation" });
          }
        }
      } else if (arg.type === "ArrayExpression") {
        for (const el of arg.elements) inspectArg(el);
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
    let hasAdminCheck = false;

    function isRoleMember(node) {
      return (
        node &&
        node.type === "MemberExpression" &&
        !node.computed &&
        node.property.type === "Identifier" &&
        node.property.name === "role"
      );
    }

    function isAdminString(node) {
      return node && node.type === "Literal" && node.value === "admin";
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
      Identifier(node) {
        if (node.name === "requireAdmin" || node.name === "assertAdmin") {
          hasAdminCheck = true;
        }
      },
      MemberExpression(node) {
        if (!node.computed && node.property.type === "Identifier" && node.property.name === "isAdmin") {
          hasAdminCheck = true;
        }
      },
      BinaryExpression(node) {
        if (
          (node.operator === "===" || node.operator === "!==") &&
          ((isRoleMember(node.left) && isAdminString(node.right)) ||
            (isAdminString(node.left) && isRoleMember(node.right)))
        ) {
          hasAdminCheck = true;
        }
      },
      "Program:exit"(node) {
        if (!hasAdminCheck) {
          context.report({ node, messageId: "missingAdminCheck" });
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
