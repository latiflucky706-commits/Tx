
"use strict";

/*
 * TX Programming Language
 * Compiler v0.1.0
 *
 * Pipeline:
 * TX -> TypeScript -> JavaScript
 */

const TXCompiler = (() => {
  const VERSION = "0.1.0";

  // Basic TX types
  const TYPES = [
    "string",
    "number",
    "boolean",
    "any",
    "unknown",
    "void",
    "null",
    "undefined",
    "object"
  ];

  function diagnostic(message, line, column, severity = "error") {
    return {
      message,
      line,
      column,
      severity
    };
  }

  // Check matching brackets while ignoring strings and comments.
  function checkBrackets(source) {
    const errors = [];
    const stack = [];

    const pairs = {
      ")": "(",
      "]": "[",
      "}": "{"
    };

    let quote = null;
    let line = 1;
    let column = 0;
    let lineComment = false;
    let blockComment = false;
    let escaped = false;

    for (let i = 0; i < source.length; i++) {
      const char = source[i];
      const next = source[i + 1];

      column++;

      if (char === "\n") {
        line++;
        column = 0;
        lineComment = false;
        continue;
      }

      if (lineComment) continue;

      if (blockComment) {
        if (char === "*" && next === "/") {
          blockComment = false;
          i++;
          column++;
        }
        continue;
      }

      if (quote) {
        if (escaped) {
          escaped = false;
          continue;
        }

        if (char === "\\") {
          escaped = true;
          continue;
        }

        if (char === quote) quote = null;
        continue;
      }

      if (char === "/" && next === "/") {
        lineComment = true;
        i++;
        column++;
        continue;
      }

      if (char === "/" && next === "*") {
        blockComment = true;
        i++;
        column++;
        continue;
      }

      if (char === '"' || char === "'" || char === "`") {
        quote = char;
        continue;
      }

      if ("([{".includes(char)) {
        stack.push({ char, line, column });
      } else if (")]}" .includes(char)) {
        const last = stack.pop();

        if (!last || last.char !== pairs[char]) {
          errors.push(
            diagnostic(
              `Unexpected closing bracket '${char}'.`,
              line,
              column
            )
          );
        }
      }
    }

    for (const item of stack) {
      errors.push(
        diagnostic(
          `Unclosed bracket '${item.char}'.`,
          item.line,
          item.column
        )
      );
    }

    return errors;
  }

  // Basic type checking for variable declarations.
  function checkVariableTypes(source) {
    const errors = [];

    const pattern =
      /\b(?:let|const|var)\s+([a-zA-Z_$][\w$]*)\s*:\s*(string|number|boolean)\s*=\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|true|false|null|-?\d+(?:\.\d+)?)/g;

    let match;

    while ((match = pattern.exec(source)) !== null) {
      const [, name, declaredType, value] = match;

      let actualType;

      if (value.startsWith('"') || value.startsWith("'")) {
        actualType = "string";
      } else if (value === "true" || value === "false") {
        actualType = "boolean";
      } else if (value === "null") {
        actualType = "null";
      } else {
        actualType = "number";
      }

      if (declaredType !== actualType) {
        const before = source.slice(0, match.index);
        const lines = before.split("\n");

        errors.push(
          diagnostic(
            `Variable '${name}' expects '${declaredType}' but received '${actualType}'.`,
            lines.length,
            lines[lines.length - 1].length + 1
          )
        );
      }
    }

    return errors;
  }

  // Main compiler function.
  function compile(source) {
    if (typeof source !== "string") {
      return {
        success: false,
        version: VERSION,
        typescript: null,
        diagnostics: [
          diagnostic("TX source must be a string.", 1, 1)
        ]
      };
    }

    const diagnostics = [
      ...checkBrackets(source),
      ...checkVariableTypes(source)
    ];

    const success = !diagnostics.some(
      item => item.severity === "error"
    );

    return {
      success,
      version: VERSION,

      // TX v0.1 uses TypeScript-compatible syntax.
      // Later versions will add TX-specific transformations.
      typescript: success ? source : null,

      diagnostics
    };
  }

  return {
    version: VERSION,
    types: TYPES,
    compile
  };
})();

// Node.js support
if (typeof module !== "undefined" && module.exports) {
  module.exports = TXCompiler;
}

// Browser support
if (typeof globalThis !== "undefined") {
  globalThis.TXCompiler = TXCompiler;
}
